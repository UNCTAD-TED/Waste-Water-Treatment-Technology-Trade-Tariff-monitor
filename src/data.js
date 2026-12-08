import * as d3 from 'd3';
import { CONFIG, STATE, VIEW3D, TARIFF_SCALE, HS_SHORT } from './config.js';
import { Groups } from './groups.js';

const getJSON = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
};

// HS lines that are parts of the machines of their group (pumps, compressors, filters, instruments)
export const PART_CODES = new Set(['841391', '841490', '842199', '902790']);
// The story's spare-parts chapter: the parts of pumps, of compressors and fans, and of filters, against those machines
// (product keys 'parts' and 'machines'; scripts/process_wwt.py checks the same sets)
export const SETS = {
    parts: { codes: ['841391', '841490', '842199'], label: 'Spare parts of pumps, compressors and filters' },
    machines: { codes: ['841350', '841370', '841440', '841480', '842121'], label: 'Pumps, compressors and filters' },
};

// HS2022 changed the scope of these codes. Use the comparable subset for
// group averages, and require an HS2022 observation when viewing one alone.
const changedTariffCodes = new Set(['841480', '841490', '842199', '902789']);
const comparableTariffEditions = new Set(['H3', 'H4', 'H5', 'H6']);

export const Data = {
    async loadAll() {
        const [countries, products, tariffs, water, walls, topo, annualTariffs] = await Promise.all([
            getJSON('data/countries.json'),
            getJSON('data/products.json'),
            getJSON('data/tariffs.json'),
            getJSON('data/water.json'),
            getJSON('data/walls.json'),
            getJSON(CONFIG.geoJsonUrl),
            getJSON('data/tariffs-annual.json'),
        ]);
        Object.assign(STATE, { countries, products, tariffs, water, walls, topo, annualTariffs });
        STATE.m49ToIso = {};
        for (const [iso, c] of Object.entries(countries)) {
            if (c.m49) STATE.m49ToIso[String(+c.m49)] = iso;
        }
        await this.loadYear(STATE.year);
    },

    async loadYear(year) {
        if (!STATE.flowsByYear[year]) {
            STATE.flowsByYear[year] = await getJSON(`data/flows/${year}.json`);
        }
        return STATE.flowsByYear[year];
    },

    // Warm the cache for the animation and the country CSV so they never wait on the network.
    prefetchAll() {
        return Promise.all(CONFIG.years.map(y => this.loadYear(y).catch(() => null)));
    },

    // Per-economy import/export totals for every year (small; the panel trend needs no flows/YYYY.json).
    // One request however many callers ask (the time line at start-up, the country panel, the CSV export).
    loadTrend() {
        this._trend ||= getJSON('data/trend.json').then(t => (STATE.trend = t));
        return this._trend;
    },

    // Imports and exports of the selected goods per year, or null until loadTrend() has resolved.
    trendOf(iso, idx = this.productIndices()) {
        if (!STATE.trend) return null;
        const rec = STATE.trend[iso];
        const n = STATE.products.hs.length;
        return CONFIG.years.map((y, yi) => {
            let imp = 0, exp = 0;
            if (rec) for (const k of idx) { imp += rec[0][yi * n + k]; exp += rec[1][yi * n + k]; }
            return { y, imp, exp };
        });
    },

    // ── Product selection → HS index list ────────────────────────────────
    productIndices(product = STATE.product) {
        const { hs, groups } = STATE.products;
        if (product === 'all') return hs.map((_, i) => i);
        if (SETS[product]) return SETS[product].codes.map(c => hs.indexOf(c));
        const g = groups.find(x => x.id === product);
        if (g) return g.codes.map(c => hs.indexOf(c));
        const i = hs.indexOf(product);
        return i >= 0 ? [i] : hs.map((_, j) => j);
    },

    productLabel(product = STATE.product) {
        const { hs, groups, desc } = STATE.products;
        if (product === 'all') return `All ${hs.length} water treatment goods`;
        if (SETS[product]) return `${SETS[product].label} (${SETS[product].codes.length} HS codes)`;
        const g = groups.find(x => x.id === product);
        if (g) return `${g.label} (${g.codes.length} HS codes)`;
        const i = hs.indexOf(product);
        return i >= 0 ? `${HS_SHORT[product] || desc[i]} (HS ${product})` : product;
    },

    groupOf(code) {
        return STATE.products.groups.find(g => g.codes.includes(code));
    },

    // Simple average of the available HS6 rates for the selected products.
    tariffFor(iso, duty = STATE.duty, idx = this.productIndices()) {
        const rec = STATE.tariffs[iso]?.[duty];
        if (!rec) return null;
        const vals = idx.map(i => rec.r[i]).filter(v => v != null);
        if (!vals.length) return null;
        return { value: d3.mean(vals), year: rec.year, n: vals.length };
    },

    computeTariffView() {
        const idx = this.productIndices();
        const view = {};
        for (const iso of Object.keys(STATE.tariffs)) {
            const t = this.tariffFor(iso, STATE.duty, idx);
            if (t) view[iso] = t;
        }
        STATE.tariffView = view;
        // colour centre = the median economy, the EU counted once (see units)
        TARIFF_SCALE.set(d3.median(this.units(Object.entries(view).map(([iso, t]) => ({ iso, tariff: t.value }))), u => u.tariff));
        return view;
    },

    computeMapTariffView() {
        const annual = STATE.annualTariffs[STATE.year];
        STATE.mapTariffUsesSnapshot = !annual;
        if (!annual) {
            STATE.mapTariffView = STATE.tariffView;
            return;
        }
        const idx = this.productIndices();
        const code = i => STATE.products.hs[i];
        const changed = i => changedTariffCodes.has(code(i));
        const selected = idx.length > 1 ? idx.filter(i => !changed(i)) : idx;
        const view = {};
        for (const [iso, rows] of Object.entries(annual)) {
            const rates = selected.flatMap(i => {
                const [value, edition] = rows[i] ?? [];
                const compatible = changed(i) ? edition === 'H6'
                    : comparableTariffEditions.has(edition) || (edition === 'H2' && code(i) !== '841989');
                return Number.isFinite(value) && compatible ? [value] : [];
            });
            if (rates.length) view[iso] = { value: d3.mean(rates), year: STATE.year, n: rates.length };
        }
        STATE.mapTariffView = view;
        STATE.mapTariffProductCount = selected.length;
    },

    // Comparisons across economies (medians, need quarters, the story's scatter) count the EU once: its 27 members apply
    // one common external tariff, so counting them one by one would put 27 identical rates in the best-access quarter.
    // `entries` = [{iso, tariff, need?}]; EU members are replaced by one entry 'EU': tariff = the members' mean (they are
    // identical), need = the share of the EU population without safely managed drinking water, `rep` = a member whose
    // tariff record stands for the EU. Must match scripts/process_wwt.py (unit_pts).
    units(entries) {
        const out = [], eu = [];
        for (const e of entries) (STATE.countries[e.iso]?.eu ? eu : out).push(e);
        if (!eu.length) return out;
        const weighed = eu.filter(e => e.need != null && STATE.countries[e.iso].pop);
        const popSum = d3.sum(weighed, e => STATE.countries[e.iso].pop);
        out.push({
            iso: 'EU', eu: true, members: eu.map(e => e.iso), rep: eu[0].iso,
            tariff: d3.mean(eu, e => e.tariff),
            need: 'need' in eu[0] ? (popSum ? d3.sum(weighed, e => e.need * STATE.countries[e.iso].pop) / popSum : null) : undefined,
        });
        return out;
    },

    unitName(u) { return u.iso === 'EU' ? `European Union (${u.members.length} members, one common tariff)` : this.name(u.iso); },

    needOf(iso) { return STATE.water[iso]?.without ?? null; },

    // People without safely managed drinking water: 2024 population (UN WPP) × the latest JMP share; null if either is missing
    peopleWithout(iso) {
        const w = STATE.water[iso], pop = STATE.countries[iso]?.pop;
        return w && pop ? pop * w.without / 100 : null;
    },
    peopleWithoutSum(isos) { return d3.sum(isos, iso => this.peopleWithout(iso) ?? 0); },

    // Imports of the 16 goods from all partners in one year (trend.json); null until it has loaded
    importsOf(iso, year = CONFIG.defaultYear) {
        const rec = STATE.trend?.[iso];
        if (!STATE.trend) return null;
        if (!rec) return 0;
        const n = STATE.products.hs.length, yi = CONFIG.years.indexOf(year);
        let v = 0;
        for (let k = 0; k < n; k++) v += rec[0][yi * n + k];
        return v;
    },
    // Imports per person (latest year ÷ UN population 2024); null without both. An economy whose trade is recorded under a
    // partner's (a territory, a customs union with a neighbour) reports no imports of its own and is left out.
    perPerson(iso) {
        const pop = STATE.countries[iso]?.pop, v = this.importsOf(iso);
        return pop && v > 0 ? v / pop : null;
    },
    // The median economy's imports per person across a group, the EU's members in the group counted as one (their imports ÷
    // their population), as in every comparison across economies. Must match scripts/process_wwt.py (imports_per_person_2024).
    perPersonMedian(isos) {
        const vals = [];
        let ev = 0, ep = 0;
        for (const iso of isos) {
            const pop = STATE.countries[iso]?.pop, v = this.importsOf(iso);
            if (!pop || !(v > 0)) continue;
            if (STATE.countries[iso].eu) { ev += v; ep += pop; } else vals.push(v / pop);
        }
        if (ep) vals.push(ev / ep);
        return vals.length ? { median: d3.median(vals), n: vals.length } : null;
    },

    dev(iso) { return STATE.countries[iso]?.dev || 'south'; },
    region(iso) { return STATE.countries[iso]?.region || 'Other'; },
    name(iso) { return STATE.countries[iso]?.name || iso; },

    category(exp, imp) {
        return `${this.dev(exp)}-${this.dev(imp)}`;
    },

    // ── Estimated duty burden ─────────────────────────────────────────────
    // Importer's HS-6 rates for the active duty type; a missing HS rate falls back to the
    // importer's mean available rate. null = no tariff data for the importer.
    rateVector(iso, duty = STATE.duty) {
        const key = `${iso}|${duty}`;
        this._rates ||= {};
        if (key in this._rates) return this._rates[key];
        const r = STATE.tariffs[iso]?.[duty]?.r;
        let out = null;
        if (r) {
            const av = r.filter(x => x != null);
            if (av.length) { const m = d3.mean(av); out = r.map(x => x ?? m); }
        }
        return (this._rates[key] = out);
    },

    // Duty on one exporter→importer flow (USD). Intra-EU trade is duty-free (customs union).
    dutyOn(exp, imp, vals, idx = this.productIndices()) {
        const rates = this.rateVector(imp);
        if (!rates) return null;
        if (STATE.countries[exp]?.eu && STATE.countries[imp]?.eu) return 0;
        let d = 0;
        for (const i of idx) d += vals[i] * rates[i] / 100;
        return d;
    },

    // World trade-weighted effective duty rate (%) for the active year / goods / measure:
    // all corridors worldwide whose importer has tariff data (independent of region or selections).
    worldEffectiveRate() {
        let d = 0, v = 0;
        for (const f of STATE.allFlows) if (f.duty != null) { d += f.duty; v += f.value; }
        return v ? d / v * 100 : 0;
    },

    // Active arc metric: 'duty' (estimated duties paid) or 'value' (trade value)
    mv(d) { return STATE.flowMetric === 'duty' ? (d.duty ?? 0) : d.value; },

    // ── Flows for the active year/product ────────────────────────────────
    buildFlows() {
        const raw = STATE.flowsByYear[STATE.year] || [];
        const idx = this.productIndices();
        const out = [];
        for (const [exp, imp, vals] of raw) {
            let v = 0;
            for (const i of idx) v += vals[i];
            if (v > 0) out.push({ exporter: exp, importer: imp, value: v, duty: this.dutyOn(exp, imp, vals, idx), flowCategory: this.category(exp, imp), vals });
        }
        STATE.allFlows = out;
        return out;
    },

    inScope(iso) {
        return STATE.region === 'Global' || this.region(iso) === STATE.region;
    },

    filterFlows() {
        let flows = STATE.allFlows;
        if (STATE.region !== 'Global') {
            flows = flows.filter(d => this.inScope(d.exporter) && this.inScope(d.importer));
        }
        if (STATE.selectedExporters.size) flows = flows.filter(d => STATE.selectedExporters.has(d.exporter));
        if (STATE.selectedImporters.size) flows = flows.filter(d => STATE.selectedImporters.has(d.importer));
        if (STATE.importerNeed === 'high') {
            const q3 = this.highNeedThreshold();
            flows = flows.filter(d => (this.needOf(d.importer) ?? -1) >= q3);
        } else if (STATE.importerNeed === 'ldc') {      // the story's least developed countries chapter
            flows = flows.filter(d => STATE.countries[d.importer]?.ldc);
        }
        // Importer circles: duties paid per importer in scope (independent of the focused economy)
        STATE.importerStats = this.importerStats(flows);

        // Focus mode: show the focused economy's own corridors (unless the user picked countries)
        const picked = STATE.selectedExporters.size || STATE.selectedImporters.size;
        const focus = STATE.focusedIso && !picked ? STATE.focusedIso : null;
        // the focused economy's own corridors: its suppliers (imports, the default) or its markets (exports)
        if (focus) flows = STATE.allFlows.filter(d => (STATE.focusDir === 'exp' ? d.exporter : d.importer) === focus);
        // an economic group: the routes into its members (or out of them), trade between members included
        const members = !focus && !picked && STATE.group && STATE.lens !== 'story' ? Groups.members(STATE.group) : null;
        if (members) flows = STATE.allFlows.filter(d => members.has(STATE.focusDir === 'exp' ? d.exporter : d.importer));

        STATE.scopeFlows = flows;
        STATE.totalScope = d3.sum(flows, d => this.mv(d));
        STATE.scopeValue = d3.sum(flows, d => d.value);
        STATE.scopeDuty = d3.sum(flows, d => d.duty ?? 0);
        STATE.scopeValueKnown = d3.sum(flows, d => (d.duty == null ? 0 : d.value));

        // A focus or a country pick shows the corridors using the automatic threshold.
        const view = (focus || picked || members) ? 'all' : STATE.flowView;
        STATE.arcView = view;
        STATE.effectiveThreshold = 0;
        const flowMap = STATE.lens === 'flows';
        let shown = [];
        if (view === 'all') {
            const thr = flowMap ? 0 : STATE.thresholdMode === 'auto' ? this.computeAutoThreshold(flows) : +STATE.thresholdMode * this.metricScale();
            STATE.effectiveThreshold = thr;
            shown = flows.filter(d => this.mv(d) >= thr && this.mv(d) > 0)
                .sort((a, b) => this.mv(b) - this.mv(a)).slice(0, 400)          // hard cap for the 3D scene
                .filter(d => STATE.flowFilters.has(d.flowCategory));
        } else if (view === 'top') {
            const q3 = this.highNeedThreshold();
            shown = flows.filter(d => (this.needOf(d.importer) ?? -1) >= q3 && this.mv(d) > 0)
                .sort((a, b) => this.mv(b) - this.mv(a)).slice(0, VIEW3D.topArcs);
        }
        if (flowMap) shown = shown.filter(d => STATE.flowFilters.has(d.flowCategory));   // the legend's direction switches
        if (flowMap) shown = shown.slice(0, VIEW3D.flowMapLimit);
        shown.forEach(d => { d.m = this.mv(d); });   // arc width measure for map3d
        STATE.filteredFlows = shown;
        STATE.nodeStats = this.nodeStats(shown.filter(d => d.importer));
        return shown;
    },

    // Duties paid and trade value per importer (only corridors whose importer has tariff data)
    importerStats(flows) {
        const s = {};
        for (const d of flows) {
            if (d.duty == null) continue;
            const r = (s[d.importer] ||= { duty: 0, value: 0 });
            r.duty += d.duty; r.value += d.value;
        }
        return s;
    },

    // Product mix of one corridor: why its effective rate differs from other corridors into the same importer.
    // Returns the largest HS lines (share of the corridor's value, importer's rate, whether the rate is imputed).
    corridorMix(d, n = 3) {
        if (!d.vals) return null;
        const { hs } = STATE.products;
        const raw = STATE.tariffs[d.importer]?.[STATE.duty]?.r;
        const rates = this.rateVector(d.importer);
        const free = STATE.countries[d.exporter]?.eu && STATE.countries[d.importer]?.eu;
        const rows = this.productIndices().filter(i => d.vals[i] > 0).map(i => ({
            hs: hs[i], share: d.vals[i] / d.value * 100,
            rate: free ? 0 : rates ? rates[i] : null,
            imputed: !free && !!rates && raw[i] == null,
            duty: free || !rates ? 0 : d.vals[i] * rates[i] / 100,
        })).sort((a, b) => b.share - a.share);
        return { top: rows.slice(0, n), rest: rows.length - n, count: rows.length };
    },

    // Same arc-count-capped adaptive threshold as the SHC monitor (DataLoader.computeAutoThreshold).
    computeAutoThreshold(flows, targetMax = VIEW3D.maxArcs) {
        const n = STATE.selectedExporters.size + STATE.selectedImporters.size + (STATE.focusedIso ? 1 : 0)
            + (STATE.importerNeed === 'high' ? 4 : 0);   // narrower scope -> lower floor
        const isRegional = STATE.region !== 'Global';
        let floor;
        if (n === 0 && !isRegional) floor = 10_000_000;
        else if (n <= 3) floor = 10_000;
        else if (n <= 10) floor = 100_000;
        else if (n <= 30) floor = 500_000;
        else floor = 1_000_000;
        if (isRegional && n === 0) floor = 1_000_000;
        floor *= this.metricScale();
        const above = flows.filter(d => this.mv(d) >= floor);
        if (above.length <= targetMax) return floor;
        return this.mv(above.slice().sort((a, b) => this.mv(b) - this.mv(a))[targetMax - 1]);
    },

    // Duties are ~2–10 % of trade value, so value floors/thresholds are scaled down in duty mode.
    metricScale() { return STATE.flowMetric === 'duty' ? 0.05 : 1; },

    nodeStats(flows) {
        const s = {};
        for (const d of flows) {
            const v = this.mv(d);
            (s[d.exporter] ||= { exp: 0, imp: 0 }).exp += v;
            (s[d.importer] ||= { exp: 0, imp: 0 }).imp += v;
        }
        return s;
    },

    // Country totals (all partners, not thresholded) for the active year/products
    countryTotals(iso, year = STATE.year, idx = this.productIndices()) {
        const raw = STATE.flowsByYear[year];
        if (!raw) return null;
        let imp = 0, exp = 0, duty = 0, dutyKnown = !!this.rateVector(iso);
        const suppliers = {}, markets = {}, supplierDuty = {};
        for (const [e, i, vals] of raw) {
            if (e !== iso && i !== iso) continue;
            let v = 0;
            for (const k of idx) v += vals[k];
            if (!v) continue;
            if (i === iso) {
                imp += v; suppliers[e] = (suppliers[e] || 0) + v;
                const d = this.dutyOn(e, i, vals, idx) ?? 0;
                duty += d; supplierDuty[e] = (supplierDuty[e] || 0) + d;
            }
            if (e === iso) { exp += v; markets[i] = (markets[i] || 0) + v; }
        }
        return { imp, exp, suppliers, markets, duty: dutyKnown ? duty : null, supplierDuty };
    },

    // Upper-quartile cut-off of need across all economies with a JMP estimate (global, fixed)
    highNeedThreshold() {
        if (this._q3 == null) this._q3 = d3.quantile(Object.values(STATE.water).map(w => w.without).sort(d3.ascending), 0.75);
        return this._q3;
    },

    // Lower-quartile cut-off of need (the quarter of economies with the best access), global and fixed like highNeedThreshold
    lowNeedThreshold() {
        if (this._q1 == null) this._q1 = d3.quantile(Object.values(STATE.water).map(w => w.without).sort(d3.ascending), 0.25);
        return this._q1;
    },

    // What is actually paid: imports and estimated duties of each importer with tariff data, all partners, this year / goods
    // (corridors into an importer without tariff data are left out of both, so duty ÷ value is a true rate)
    // A set of economies in the active year and goods: imports into the members (from outside and from each other), their
    // exports, the duties of members with tariff data, per member and per supplier; median MFN tariff with the EU counted once
    groupStats(members) {
        let imp = 0, inside = 0, exp = 0, duty = 0, covered = 0;
        const byMember = {}, suppliers = {};
        const rec = (iso) => (byMember[iso] ||= { imp: 0, exp: 0, duty: 0 });
        for (const f of STATE.allFlows) {
            const i = members.has(f.importer), e = members.has(f.exporter);
            if (i) {
                imp += f.value;
                if (e) inside += f.value;
                rec(f.importer).imp += f.value;
                if (f.duty != null) { duty += f.duty; covered += f.value; rec(f.importer).duty += f.duty; }
                suppliers[f.exporter] = (suppliers[f.exporter] || 0) + f.value;
            }
            if (e) { exp += f.value; rec(f.exporter).exp += f.value; }
        }
        const units = this.units([...members].filter(iso => STATE.tariffView[iso]).map(iso => ({ iso, tariff: STATE.tariffView[iso].value })));
        return { imp, inside, exp, duty, covered, byMember, suppliers, n: members.size,
            medianTariff: units.length ? d3.median(units, u => u.tariff) : null, people: this.peopleWithoutSum([...members]) };
    },

    // Supplier concentration per importer in the active year and goods: the Herfindahl–Hirschman index of its suppliers' shares
    // (0–1; 1 = a single supplier), 1/HHI the equivalent number of equal suppliers, and the largest supplier. Economies importing
    // less than CONFIG.hhi.minImports are left out (a few shipments make the index jumpy). Must match scripts/process_wwt.py (hhi_2024).
    hhi() {
        if (this._hhiKey === STATE.allFlows) return this._hhi;
        const by = {};
        for (const f of STATE.allFlows) (by[f.importer] ||= []).push(f);
        const out = {};
        for (const [iso, fs] of Object.entries(by)) {
            const t = d3.sum(fs, f => f.value);
            if (t < CONFIG.hhi.minImports) continue;
            let h = 0, top = fs[0];
            for (const f of fs) { h += (f.value / t) ** 2; if (f.value > top.value) top = f; }
            out[iso] = { hhi: h, eq: 1 / h, n: fs.length, imp: t, top: top.exporter, topShare: top.value / t };
        }
        this._hhiKey = STATE.allFlows;
        return (this._hhi = out);
    },
    hhiBand(h) { return d3.bisectRight(CONFIG.hhi.bands, h); },
    // Trade flows, in figures one can quote, for a set of importers (the active year and goods): who supplies them (developing
    // economies' share, the largest supplier), how many buy over half from one supplier, their median supplier concentration
    // against all importers'. Must match scripts/process_wwt.py (flows_facts_2024, the highest-need economies, all goods).
    flowFacts(members) {
        let imp = 0, south = 0;
        const by = {};
        for (const f of STATE.allFlows) {
            if (!members.has(f.importer)) continue;
            imp += f.value;
            if (this.dev(f.exporter) !== 'north') south += f.value;
            by[f.exporter] = (by[f.exporter] || 0) + f.value;
        }
        if (!imp) return null;
        const [topIso, topV] = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
        const h = this.hhi();
        const mine = [...members].map(iso => h[iso]).filter(Boolean);
        if (!mine.length) return null;
        return {
            imp, southShare: south / imp, top: topIso, topShare: topV / imp, n: mine.length,
            over50: mine.filter(x => x.topShare > 0.5).length,
            medianHHI: d3.median(mine, x => x.hhi), medianAll: d3.median(Object.values(h), x => x.hhi),
        };
    },
    // An importer's supplier concentration in every year loaded, for the selected goods: [{ y, hhi, top, topShare, imp }]
    // (years with less than CONFIG.hhi.minImports of imports are left out, as on the map)
    hhiTrend(iso, idx = this.productIndices()) {
        const out = [];
        for (const y of CONFIG.years) {
            const raw = STATE.flowsByYear[y];
            if (!raw) continue;
            const by = {};
            for (const [e, i, vals] of raw) {
                if (i !== iso) continue;
                let v = 0;
                for (const k of idx) v += vals[k];
                if (v > 0) by[e] = (by[e] || 0) + v;
            }
            const t = d3.sum(Object.values(by));
            if (t < CONFIG.hhi.minImports) continue;
            let h = 0, top = null;
            for (const [e, v] of Object.entries(by)) { h += (v / t) ** 2; if (!top || v > by[top]) top = e; }
            out.push({ y, hhi: h, top, topShare: by[top] / t, imp: t });
        }
        return out;
    },

    // ── Experimental trade economics (public/data/economics.json, scripts/process_economics.py) ──
    loadEconomics() {
        this._econ ||= getJSON('data/economics.json').then(e => { STATE.econ = e; return e; });
        return this._econ;
    },
    // GDP ('gdp') or total merchandise imports ('imports') of an economy in a year, else the latest of the two years before
    econAt(series, iso, year = STATE.year) {
        const s = STATE.econ?.[series]?.[iso], i = year - CONFIG.years[0];
        if (!s) return null;
        for (let k = i; k >= Math.max(0, i - 2); k--) if (s[k] != null) return { v: s[k], year: CONFIG.years[0] + k };
        return null;
    },
    // Imports of the selected goods in the active year, per importer (all partners)
    importsBy() {
        if (this._impKey === STATE.allFlows) return this._imp;
        const out = {};
        for (const f of STATE.allFlows) out[f.importer] = (out[f.importer] || 0) + f.value;
        this._impKey = STATE.allFlows;
        return (this._imp = out);
    },
    // Imports of the selected goods per $1,000 of GDP. Must match scripts/process_economics.py (intensity_2024).
    intensity() {
        const out = {};
        for (const [iso, v] of Object.entries(this.importsBy())) {
            const g = this.econAt('gdp', iso);
            if (g) out[iso] = { v: v / g.v * 1000, imp: v, gdp: g.v, gdpYear: g.year };
        }
        return out;
    },
    // The goods' share of the economy's total merchandise imports, over the same share for all the economies with both figures
    // (1 = the world's share). Must match scripts/process_economics.py (specialisation_2024).
    specialisation() {
        const by = this.importsBy(), rows = [];
        for (const [iso, v] of Object.entries(by)) { const t = this.econAt('imports', iso); if (t) rows.push([iso, v, t]); }
        const world = d3.sum(rows, r => r[1]) / d3.sum(rows, r => r[2].v);
        const out = { _world: world };
        for (const [iso, v, t] of rows) out[iso] = { v: v / t.v / world, share: v / t.v, tot: t.v, totYear: t.year };
        return out;
    },
    // Actual imports against the gravity model's prediction (2024, all goods; the model does not follow the year or the goods)
    potential() {
        const fit = STATE.econ?.gravity?.importers_fit || {};
        const out = {};
        for (const [iso, [a, p]] of Object.entries(fit)) if (p > 0) out[iso] = { v: a / p, actual: a, predicted: p };
        return out;
    },
    // Market access: the estimated MFN duties an exporter's sales of the goods face in its markets, per $100 exported (its
    // markets with tariff data; intra-EU trade duty-free), and its largest market. Exporters selling under CONFIG.hhi.minImports
    // are left out. Must match scripts/process_wwt.py (faced_2024).
    faced() {
        if (this._facedKey === STATE.allFlows) return this._faced;
        const by = {};
        for (const f of STATE.allFlows) {
            if (f.duty == null) continue;
            const r = (by[f.exporter] ||= { v: 0, duty: 0, top: null, topV: 0 });
            r.v += f.value; r.duty += f.duty;
            if (f.value > r.topV) { r.top = f.importer; r.topV = f.value; }
        }
        const out = {};
        for (const [iso, r] of Object.entries(by)) if (r.v >= CONFIG.hhi.minImports) out[iso] = { v: r.duty / r.v * 100, exp: r.v, duty: r.duty, top: r.top };
        this._facedKey = STATE.allFlows;
        return (this._faced = out);
    },

    // What the Trade flows land shows: { iso: { v, … } } for STATE.flowMap
    flowMapValues() {
        const m = STATE.flowMap;
        if (m === 'faced') return this.faced();
        if (m === 'intensity') return this.intensity();
        if (m === 'special') return this.specialisation();
        if (m === 'potential') return this.potential();
        return Object.fromEntries(Object.entries(this.hhi()).map(([iso, h]) => [iso, { ...h, v: h.hhi }]));
    },
    flowMapColor(v) {
        const fm = STATE.flowMap === 'hhi' ? CONFIG.hhi : CONFIG.flowMaps[STATE.flowMap];
        return fm.colors[d3.bisectRight(fm.bands, v)];
    },

    importerTotals() {
        if (this._totKey !== STATE.allFlows) { this._totKey = STATE.allFlows; this._tot = this.importerStats(STATE.allFlows); }
        return this._tot;
    },

    // Duty paid on every $100 imported by a set of importers (trade-weighted, actual trade); null when they import nothing
    dutyPer100(isos) {
        const tot = this.importerTotals();
        let d = 0, v = 0;
        for (const iso of isos) { const t = tot[iso]; if (t) { d += t.duty; v += t.value; } }
        return v ? { per100: d / v * 100, duty: d, value: v } : null;
    },

    // Median MFN tariff on each product by need quarter (equal-count quarters of the economies in scope with both figures,
    // as the staircase). Rows follow the technology groups; `part` marks the lines that are parts of the machines above them.
    productMatrix() {
        const q = this.needTariffQuartiles();
        if (!q) return null;
        const needs = q.pts.map(p => p.need).sort(d3.ascending);
        const e = [0.25, 0.5, 0.75].map(k => d3.quantileSorted(needs, k));
        const bin = (n) => (n <= e[0] ? 0 : n <= e[1] ? 1 : n <= e[2] ? 2 : 3);
        const { hs, groups } = STATE.products;
        return groups.map(g => ({
            group: g,
            rows: g.codes.map(code => {
                const k = hs.indexOf(code);
                const cells = [0, 1, 2, 3].map(b => d3.median(q.pts.filter(p => bin(p.need) === b), p => STATE.tariffs[p.rep || p.iso]?.MFN?.r[k] ?? undefined));
                return { code, k, part: PART_CODES.has(code), cells };
            }),
        }));
    },

    // Duties paid by importers in the global highest-need quarter, within the current scope
    dutyHighNeed(flows = STATE.scopeFlows || []) {
        const q3 = this.highNeedThreshold();
        let high = 0;
        for (const d of flows) if ((this.needOf(d.importer) ?? -1) >= q3) high += d.duty ?? 0;
        return high;
    },

    // ── The "high need · high tariff" group (analysis panel) ──
    // Economies with both a need and a tariff estimate (global). High need = the same top-quarter cut-off as the "Importers: High need"
    // switch (about the share at which a majority lacks safely managed water). High tariff = above the median economy, i.e. the red
    // side of the colour scale (TARIFF_SCALE.median). `tariffTop` is the stricter top-quarter tariff cut, used for a sensitivity note.
    // The low-need reference group is the bottom quarter of need.
    burden() {
        const pts = [];
        for (const [iso, t] of Object.entries(STATE.tariffView)) {
            const need = this.needOf(iso);
            if (need != null) pts.push({ iso, need, tariff: t.value });
        }
        const sorted = (k) => pts.map(p => p[k]).sort(d3.ascending);
        return {
            pts, n: pts.length,
            units: this.units(pts).filter(u => u.need != null),   // the same economies, the EU as one (the story's scatter)
            needHigh: this.highNeedThreshold(),
            needLow: d3.quantile(sorted('need'), 0.25),
            tariffHigh: TARIFF_SCALE.median,
            tariffTop: d3.quantile(sorted('tariff'), 0.75),
            missing: Object.keys(STATE.tariffView).filter(iso => this.needOf(iso) == null),   // tariff but no water estimate
        };
    },

    // ── The core message: tariffs by need quartile (economies with both figures, the EU counted once) ──
    // For the selected goods, or for `product` (e.g. the story's 'parts' and 'machines') without changing the view
    needTariffQuartiles(product = null) {
        const idx = product && this.productIndices(product);
        const all = [];
        for (const iso of Object.keys(product ? STATE.tariffs : STATE.tariffView)) {
            const need = this.needOf(iso);
            const t = product ? this.tariffFor(iso, 'MFN', idx) : STATE.tariffView[iso];
            if (need == null || !t || !this.inScope(iso)) continue;
            all.push({ iso, need, tariff: t.value });
        }
        const pts = this.units(all).filter(u => u.need != null);
        if (pts.length < 8) return null;
        const needs = pts.map(p => p.need).sort(d3.ascending);
        const q1 = d3.quantileSorted(needs, 0.25), q3 = d3.quantileSorted(needs, 0.75);
        const low = pts.filter(p => p.need <= q1), high = pts.filter(p => p.need >= q3);
        return {
            n: pts.length, nEU: pts.find(p => p.eu)?.members.length || 0,
            lowMedian: d3.median(low, p => p.tariff),
            highMedian: d3.median(high, p => p.tariff),
            q1, q3, pts,
        };
    },
};
