import * as d3 from 'd3';
import { CONFIG, STATE, VIEW3D, TARIFF_SCALE, HS_SHORT, vsAllBand } from './config.js';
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

// Economies whose official UN name takes "the" in running text (UN editorial practice), for Data.nameIn. An explicit list, not a
// rule: names in the inverted official form keep no article ("Iran (Islamic Republic of)", "Netherlands (Kingdom of the)",
// "Bolivia (Plurinational State of)", "Venezuela (Bolivarian Republic of)", "Micronesia (Federated States of)"), nor do Czechia,
// Maldives, Seychelles, the China special administrative regions and the territories named as a pair ("Wallis and Futuna Islands",
// "South Georgia and the South Sandwich Islands", "Heard Island and McDonald Islands"). The EU's name already carries it.
const REGION_WITH_THE = new Set(['Americas', 'Caribbean']);
const NAME_WITH_THE = new Set([
    'RUS', 'USA', 'GBR', 'COD', 'COG', 'CAF', 'DOM', 'KOR', 'PRK', 'LAO', 'SYR', 'TZA', 'MDA', 'ARE', 'PHL', 'BHS', 'GMB', 'NER',
    'SDN', 'COM', 'PSE', 'VAT',
    // island groups and territories named "... Islands" / "... Territory" / "Isle of ..."
    'VGB', 'CYM', 'CCK', 'COK', 'FLK', 'FRO', 'MHL', 'MNP', 'SLB', 'TCA', 'UMI', 'VIR', 'IOT', 'ATF', 'IMN',
]);
const comparableTariffEditions = new Set(['H3', 'H4', 'H5', 'H6']);

// The profile's sentence for an economy that also exports the goods (Data.exporterNote): its imports may understate what it uses
export const exporterSentence = (ex) => `It also exports this equipment (exports worth ${Math.round(ex.share * 100)}% of its imports), so its imports may understate what it uses.`;
// An EU member's supplier concentration is the EU's (Data.hhi): one line wherever it is shown
// The MFN average on the goods against the economy's own MFN average on all goods, in one sentence (the profile, the Tariffs
// tooltip): "5.7 points below its average for all goods (17.2%, 2021)"; null without both rates
export const vsAllWords = (iso) => {
    const v = Data.mfnVsAll(iso);
    if (!v) return null;
    const ref = `${STATE.countries[iso]?.eu ? 'the EU’s' : 'its'} average for all goods (${v.all.toFixed(1)}%, ${v.year})`;
    return v.diff === 0 ? `The same as ${ref}` : `${Math.abs(v.diff).toFixed(1)} points ${v.diff > 0 ? 'above' : 'below'} ${ref}`;
};

export const EU_HHI_NOTE = 'An EU member: the figure is the EU’s, as one importer buying from outside the EU.';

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

    // A route's history (Trade flows): one importer's suppliers year by year, fetched once per importer (public/data/pairs/IMP.json,
    // {y0, s: {exp: [[year_index, mirror_pct, [16 values]], ...]}}); null if the file is missing
    loadPairs(imp) {
        this._pairs ||= {};
        this._pairs[imp] ||= getJSON(`data/pairs/${imp}.json`).catch(() => null).then(d => { (STATE.pairs ||= {})[imp] = d; return d; });
        return this._pairs[imp];
    },

    // The pair's imports of the selected goods per year, and the importer's imports from all its suppliers (the same file: they add
    // up to trend.json, checked by the pipeline); `mirror`: the year's value is known only from the supplier's report (FOB).
    // null until loadPairs(imp) has resolved
    pairSeries(exp, imp, idx = this.productIndices()) {
        const d = STATE.pairs?.[imp];
        if (!d) return null;
        const yrs = CONFIG.years, out = yrs.map(y => ({ y, v: 0, all: 0, mirror: false, mirrorPct: 0 }));
        const sum = (vals) => { let v = 0; for (const k of idx) v += vals[k]; return v; };
        for (const [e, rows] of Object.entries(d.s)) {
            for (const [yi, mp, vals] of rows) {
                const r = out[yi], v = sum(vals);
                r.all += v;
                if (e === exp && v > 0) { r.v = v; r.mirrorPct = mp; r.mirror = mp === 100; }
            }
        }
        return out;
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

    // The MFN average on the goods against the economy's MFN average on all goods (World Bank WDI, paired by the pipeline with
    // the year of its rates, else the nearest within two years; EU members carry the EU's): the difference in points, rounded
    // to one decimal. Must match scripts/process_wwt.py (mfn_vs_all_goods).
    mfnVsAll(iso, idx = this.productIndices()) {
        const t = this.tariffFor(iso, 'MFN', idx), all = STATE.tariffs[iso]?.MFN?.all;
        if (!t || !all) return null;
        return { diff: Math.round((t.value - all[0]) * 10) / 10, all: all[0], year: all[1] };
    },

    // The Tariffs map against all goods: economies per band (CONFIG.tariffMaps.vsall), the EU counted once. Must match the
    // pipeline's mfn_vs_all_goods.bands (all goods)
    vsAllBands(idx = this.productIndices()) {
        const u = this.units(Object.keys(STATE.tariffs).map(iso => ({ iso, tariff: this.mfnVsAll(iso, idx)?.diff })).filter(e => e.tariff != null));
        const n = CONFIG.tariffMaps.vsall.colors.map(() => 0);
        for (const x of u) n[vsAllBand(x.tariff)]++;
        return n;
    },

    // How many economies tax the goods above their own all-goods MFN average, the EU counted once
    mfnVsAllCount(isos = Object.keys(STATE.tariffs), idx = this.productIndices()) {
        const u = this.units(isos.map(iso => ({ iso, tariff: this.mfnVsAll(iso, idx)?.diff })).filter(e => e.tariff != null));
        const sign = (d) => Math.round(d * 10) / 10;
        return { n: u.length, above: u.filter(x => sign(x.tariff) > 0).length, below: u.filter(x => sign(x.tariff) < 0).length };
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

    // The year of an economy's latest schedule in tariffs.json (the profile's rates; an old schedule withheld by
    // CONFIG.tariffMinYear counts too, as the profile shows it), or null when tariffs.json has none
    latestTariffYear(iso) {
        const t = STATE.tariffs[iso];
        return (t?.MFN || t?.MFN_old)?.year ?? null;
    },

    // The Tariffs map, one number per economy and year: for the year of an economy's latest schedule (and the latest-available
    // snapshot) the map shows the profile's rate from tariffs.json; the annual WITS file (tariffs-annual.json) supplies the
    // earlier years only. It is never read for a year after the latest schedule, nor for an economy without a schedule in
    // tariffs.json, except the named years of CONFIG.annualOnlyTariffs (Mayotte before it entered the EU customs territory).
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
        for (const iso of Object.keys(STATE.tariffs)) {                 // latest schedule this year: the profile's rate
            const t = this.latestTariffYear(iso) === STATE.year && this.tariffFor(iso, STATE.tariffs[iso].MFN ? 'MFN' : 'MFN_old', idx);
            if (t) view[iso] = { ...t, latest: true };
        }
        for (const [iso, rows] of Object.entries(annual)) {
            const latest = this.latestTariffYear(iso);
            if (latest === STATE.year) continue;                         // drawn above (or no rate for these goods: no data)
            if (latest == null ? !(STATE.year <= CONFIG.annualOnlyTariffs[iso]) : STATE.year > latest) continue;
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

    // Imports of the 16 goods (or of the HS indices `idx`) from all partners in one year (trend.json); null until it has loaded
    importsOf(iso, year = CONFIG.defaultYear, idx = null) {
        const rec = STATE.trend?.[iso];
        if (!STATE.trend) return null;
        if (!rec) return 0;
        const n = STATE.products.hs.length, yi = CONFIG.years.indexOf(year);
        let v = 0;
        if (idx) for (const k of idx) v += rec[0][yi * n + k];
        else for (let k = 0; k < n; k++) v += rec[0][yi * n + k];
        return v;
    },
    // Exports of the goods to all partners in one year (trend.json, the second array; same layout as importsOf)
    exportsOf(iso, year = CONFIG.defaultYear, idx = null) {
        const rec = STATE.trend?.[iso];
        if (!STATE.trend) return null;
        if (!rec) return 0;
        const n = STATE.products.hs.length, yi = CONFIG.years.indexOf(year);
        let v = 0;
        for (const k of idx || d3.range(n)) v += rec[1][yi * n + k];
        return v;
    },
    // The yearly average of imports (or exports) over several years (default CONFIG.ppYears, 2022-2024; a year without trade counts
    // as zero); null until trend.json has loaded
    importsAvg(iso, idx = null, years = CONFIG.ppYears) {
        if (!STATE.trend) return null;
        return d3.sum(years, y => this.importsOf(iso, y, idx)) / years.length;
    },
    exportsAvg(iso, idx = null, years = CONFIG.ppYears) {
        if (!STATE.trend) return null;
        return d3.sum(years, y => this.exportsOf(iso, y, idx)) / years.length;
    },
    // The years of CONFIG.ppYears that count for an economy's imports per person: not those in which neither it nor a main supplier
    // reported (countries.json `incomplete`); none for the open ship registries (CONFIG.shipRegistry). Must match the pipeline's pp_imp.
    ppYearsOf(iso) {
        if (CONFIG.shipRegistry.includes(iso)) return [];
        const inc = STATE.countries[iso]?.incomplete || {};
        return CONFIG.ppYears.filter(y => !inc[y]);
    },
    // An economy whose trade UN Comtrade records with another's (CONFIG.recordedWith), in a year: { with, since } or null
    recordedWith(iso, year = STATE.year) {
        const r = CONFIG.recordedWith[iso];
        return r && !(r.since > year) ? r : null;
    },
    // Why an economy has no imports per person (or, `needimp`, no place on the need and imports map): its true reasons, in words,
    // null when it has a figure. Said in the tooltips of both maps and in the profile.
    ppNoData(iso, needimp = false) {
        const c = STATE.countries[iso];
        if (!c) return 'Not in the data';
        const out = [], last = CONFIG.ppYears[CONFIG.ppYears.length - 1], rw = this.recordedWith(iso, last);
        const years = (ys) => ys.length < 2 ? `${ys[0]}` : `${ys.slice(0, -1).join(', ')} and ${ys[ys.length - 1]}`;
        if (CONFIG.shipRegistry.includes(iso)) out.push('An open ship registry: its recorded imports include equipment delivered to ships registered there, so imports per person are not shown');
        else if (rw) out.push(`Its trade is recorded with that of ${this.nameIn(rw.with)}${rw.since ? ` since ${rw.since}` : ''}: no imports of its own`);
        else if (!this.ppYearsOf(iso).length) out.push(`In ${years(CONFIG.ppYears)} neither it nor its main supplier reported their trade: its imports are incomplete`);
        else if (!c.pop) out.push('No UN population figure (UN World Population Prospects 2024)');
        else if (!(this.ppImports(iso) > 0)) out.push(`No imports of the selected goods on record in ${years(CONFIG.ppYears)}`);
        if (needimp && this.needOf(iso) == null) out.push('No WHO/UNICEF estimate of safely managed drinking water');
        return out.length ? out.join('; ') : null;
    },
    // The yearly average of imports over those years; null if none is left
    ppImports(iso, idx = null) {
        const yrs = this.ppYearsOf(iso);
        return yrs.length ? this.importsAvg(iso, idx, yrs) : null;
    },
    // Imports per person (the 2022-2024 average ÷ UN population 2024); null without both. An economy whose trade is recorded under
    // a partner's (a territory, a customs union with a neighbour) reports no imports of its own and is left out.
    perPerson(iso, idx = null) {
        const pop = STATE.countries[iso]?.pop, v = this.ppImports(iso, idx);
        return pop && v > 0 ? v / pop : null;
    },
    // The median economy's imports per person across a group, the EU's members in the group counted as one (their imports ÷
    // their population), as in every comparison across economies. Must match scripts/process_wwt.py (imports_per_person_2024).
    perPersonMedian(isos, idx = null) {
        const vals = [];
        let ev = 0, ep = 0;
        for (const iso of isos) {
            const pop = STATE.countries[iso]?.pop, v = this.ppImports(iso, idx);
            if (!pop || !(v > 0)) continue;
            if (STATE.countries[iso].eu) { ev += v; ep += pop; } else vals.push(v / pop);
        }
        if (ep) vals.push(ev / ep);
        return vals.length ? { median: d3.median(vals), n: vals.length } : null;
    },

    dev(iso) { return STATE.countries[iso]?.dev || 'south'; },
    region(iso) { return STATE.countries[iso]?.region || 'Other'; },
    name(iso) { return STATE.countries[iso]?.name || (iso === 'EU' ? 'the European Union' : iso); },

    // The name in running text: the official UN name with the definite article where UN editorial practice gives it one
    // ("neither Belarus nor the Russian Federation"). Headings, labels, tables and map labels keep the bare name (Data.name).
    // `start` capitalises the article at the start of a sentence.
    nameIn(iso, start = false) {
        const n = this.name(iso);
        if (!NAME_WITH_THE.has(iso) || n.startsWith('the ')) return start ? n.charAt(0).toUpperCase() + n.slice(1) : n;
        return `${start ? 'The' : 'the'} ${n}`;
    },
    // A region's or a subregion's name in running text: "the Americas", "the Caribbean"; headings keep the bare name
    regionIn(r, start = false) {
        const n = REGION_WITH_THE.has(r) ? `the ${r}` : r;
        return start ? n.charAt(0).toUpperCase() + n.slice(1) : n;
    },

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

    // The share of imports (the selected year and goods) that comes from the importer's own region (one of the five regions of
    // countries.json): for the world (each importer against its own region) or for one region's importers. Trade between EU
    // members counts like any other (within Europe). = the pipeline's within_region_2024
    withinRegion(region = 'Global', flows = STATE.allFlows) {
        let all = 0, within = 0;
        for (const d of flows) {
            const r = STATE.countries[d.importer]?.region;
            if (region !== 'Global' && r !== region) continue;
            all += d.value;
            if (r && r === STATE.countries[d.exporter]?.region) within += d.value;
        }
        return all ? within / all : null;
    },

    filterFlows() {
        let flows = STATE.allFlows;
        // a region: the trade inside it (exporter and importer both in the region)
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
        if (flowMap) shown = shown.slice(0, STATE.routeCount);
        STATE.routesLargest = shown.length;
        // a route whose history is open stays drawn (and highlighted) even when it is not among the largest
        const p = flowMap && STATE.pair;
        if (p && !shown.some(d => d.exporter === p.exp && d.importer === p.imp)) {
            const f = STATE.allFlows.find(d => d.exporter === p.exp && d.importer === p.imp);
            if (f) shown = [...shown, f];
        }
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
        const suppliers = {}, markets = {};     // trade value only: duties stay a total for the importer
        for (const [e, i, vals] of raw) {
            if (e !== iso && i !== iso) continue;
            let v = 0;
            for (const k of idx) v += vals[k];
            if (!v) continue;
            if (i === iso) {
                imp += v; suppliers[e] = (suppliers[e] || 0) + v;
                duty += this.dutyOn(e, i, vals, idx) ?? 0;
            }
            if (e === iso) { exp += v; markets[i] = (markets[i] || 0) + v; }
        }
        return { imp, exp, suppliers, markets, duty: dutyKnown ? duty : null };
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
    // (0–1; 1 = a single supplier), 1/HHI the equivalent number of equal suppliers, and the largest suppliers. The EU is one
    // entity: its 27 members are one supplier, and one importer whose suppliers are outside the EU (trade between members is not
    // counted); each member carries the EU's figure (`unit: 'EU'`). Importers below CONFIG.hhi.minImports (enough trade to
    // measure) are left out: a few shipments make the index jumpy. Must match scripts/process_wwt.py (hhi_2024).
    hhi() {
        if (this._hhiKey === STATE.allFlows) return this._hhi;
        const by = {};       // importer (the EU once) -> { supplier (the EU once): value }
        for (const f of STATE.allFlows) {
            const i = this.euUnit(f.importer), e = this.euUnit(f.exporter);
            if (i === 'EU' && e === 'EU') continue;
            const s = (by[i] ||= {});
            s[e] = (s[e] || 0) + f.value;
        }
        const out = {};
        for (const [iso, s] of Object.entries(by)) {
            const r = this._concentration(s);
            if (!r) continue;
            if (iso !== 'EU') out[iso] = r;
            else for (const m of this.euMembers()) out[m] = { ...r, unit: 'EU' };
        }
        this._hhiKey = STATE.allFlows;
        return (this._hhi = out);
    },
    // The HHI of one importer's suppliers ({ supplier: value }), null under CONFIG.hhi.minImports; `top3` = [[supplier, share]]
    _concentration(s) {
        const t = d3.sum(Object.values(s));
        if (!(t >= CONFIG.hhi.minImports)) return null;
        const ranked = Object.entries(s).sort((a, b) => b[1] - a[1]);
        const h = d3.sum(ranked, ([, v]) => (v / t) ** 2);
        return { hhi: h, eq: 1 / h, n: ranked.length, imp: t, top: ranked[0][0], topShare: ranked[0][1] / t,
            top3: ranked.slice(0, 3).map(([e, v]) => [e, v / t]) };
    },
    // Supplier concentration with the EU counted once (its members' shared figure under 'EU'): medians and ranks across economies
    hhiUnits(h = this.hhi()) {
        const out = {};
        for (const [iso, x] of Object.entries(h)) out[x.unit || iso] = x;
        return out;
    },
    euUnit(iso) { return STATE.countries[iso]?.eu ? 'EU' : iso; },
    euMembers() { return Object.keys(STATE.countries).filter(iso => STATE.countries[iso].eu); },
    hhiBand(h) { return d3.bisectRight(CONFIG.hhi.bands, h); },
    // Trade flows, in figures one can quote, for a set of importers (the active year and goods): who supplies them (developing
    // economies' share, the largest supplier), how many buy over half from one supplier, their median supplier concentration
    // against all importers'. The EU is one supplier and one importer, as in Data.hhi (trade between its members is left out);
    // the importers counted are those with enough trade to measure (CONFIG.hhi.minImports), the EU once.
    // Must match scripts/process_wwt.py (flows_facts_2024, the highest-need economies, all goods).
    flowFacts(members) {
        let imp = 0, south = 0;
        const by = {};
        for (const f of STATE.allFlows) {
            if (!members.has(f.importer)) continue;
            const e = this.euUnit(f.exporter);
            if (e === 'EU' && this.euUnit(f.importer) === 'EU') continue;
            imp += f.value;
            if (this.dev(f.exporter) !== 'north') south += f.value;
            by[e] = (by[e] || 0) + f.value;
        }
        if (!imp) return null;
        const [topIso, topV] = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
        const h = this.hhi();
        const units = Object.entries(this.hhiUnits(Object.fromEntries([...members].filter(iso => h[iso]).map(iso => [iso, h[iso]]))))
            .map(([id, x]) => ({ id, ...x }));
        return {
            imp, southShare: south / imp, top: topIso, topShare: topV / imp, n: units.length, units,
            over50: units.filter(x => x.topShare > 0.5).length,
            medianHHI: units.length ? d3.median(units, x => x.hhi) : null, medianAll: d3.median(Object.values(this.hhiUnits(h)), x => x.hhi),
        };
    },
    // An importer's supplier concentration in every year loaded, for the selected goods: [{ y, hhi, top, topShare, imp, … }]
    // (years with less than CONFIG.hhi.minImports of imports are left out, as on the map). The EU is one supplier and, for a
    // member, one importer buying from outside the EU, as in Data.hhi.
    hhiTrend(iso, idx = this.productIndices()) {
        const out = [], unit = this.euUnit(iso);
        for (const y of CONFIG.years) {
            const raw = STATE.flowsByYear[y];
            if (!raw) continue;
            const by = {};
            for (const [e, i, vals] of raw) {
                if (this.euUnit(i) !== unit) continue;
                const s = this.euUnit(e);
                if (s === 'EU' && unit === 'EU') continue;
                let v = 0;
                for (const k of idx) v += vals[k];
                if (v > 0) by[s] = (by[s] || 0) + v;
            }
            const r = this._concentration(by);
            if (r) out.push({ y, ...r });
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

    // ── Imports per person, need and imports (Trade flows map; validated data, not experimental) ──
    // Imports per person of the selected goods, always the CONFIG.ppYears average (2022-2024) ÷ the population of 2024: the
    // population is UN WPP 2024 only, so another year's imports would be divided by a later population. Every economy with a
    // population and imports of its own (re-export hubs included); `imp` = its yearly average; `_median` = the median economy, the
    // EU counted once (perPersonMedian: for all goods, the story's world figure).
    // Needs trend.json. Must match scripts/process_wwt.py (imports_per_person_map_2024).
    perPersonMap() {
        if (this._ppKey === STATE.product && this._ppTrend === STATE.trend) return this._pp;
        const idx = this.productIndices(), out = {};
        for (const [iso, c] of Object.entries(STATE.countries)) {
            const v = this.perPerson(iso, idx);
            if (v != null) out[iso] = { v, imp: this.ppImports(iso, idx), pop: c.pop };
        }
        out._median = this.perPersonMedian(Object.keys(out), idx)?.median ?? null;
        this._ppKey = STATE.product; this._ppTrend = STATE.trend;
        return (this._pp = out);
    },
    // Need and imports: the share of people without safely managed drinking water against imports per person (above), each against
    // its median across the economies with both, the EU counted once as in Data.units (share population-weighted; imports per person
    // = its members' imports ÷ their population); its members take its class. Above = above the median. v = the class's index in
    // CONFIG.flowMaps.needimp.classes: 0 share above, imports below; 1 above, above; 2 below, below; 3 below, above. `_split` = the
    // two medians, the number of units and of units per class. Must match scripts/process_wwt.py (need_and_imports_2024).
    needAndImports() {
        const pp = this.perPersonMap();
        if (this._niOf === pp) return this._ni;
        const units = [], eu = { imp: 0, pop: 0, needPop: 0, members: [] };
        for (const [iso, x] of Object.entries(pp)) {
            const need = iso[0] === '_' ? null : this.needOf(iso);
            if (need == null) continue;
            if (STATE.countries[iso].eu) { eu.imp += x.imp; eu.pop += x.pop; eu.needPop += need * x.pop; eu.members.push(iso); }
            else units.push({ iso, need, pp: x.v });
        }
        if (eu.pop) units.push({ iso: 'EU', need: eu.needPop / eu.pop, pp: eu.imp / eu.pop, members: eu.members });
        const need = d3.median(units, u => u.need), per = d3.median(units, u => u.pp);
        const counts = [0, 0, 0, 0], out = {};
        for (const u of units) {
            const v = (u.need > need ? 0 : 2) + (u.pp > per ? 1 : 0);
            counts[v]++;
            const unit = u.members ? { eu: true, need: u.need, pp: u.pp } : null;
            for (const iso of u.members || [u.iso]) out[iso] = { v, need: this.needOf(iso), pp: pp[iso].v, unit };
        }
        out._split = { need, pp: per, n: units.length, counts };
        this._niOf = pp;
        return (this._ni = out);
    },
    // An economy that also exports the goods: its exports (the goods selected, the CONFIG.ppYears average, as imports per person) are
    // more than CONFIG.exporterNoteShare of its imports, so its imports may understate what it uses (a sentence in the profile; the
    // map is not changed). Per economy, EU members one by one. null without imports. Must match scripts/process_wwt.py (exporter_note).
    exporterNote(iso, idx = this.productIndices()) {
        const imp = this.importsAvg(iso, idx), exp = this.exportsAvg(iso, idx);
        if (!(imp > 0)) return null;
        return exp > CONFIG.exporterNoteShare * imp ? { exp, imp, share: exp / imp } : null;
    },

    // What the Trade flows land shows: { iso: { v, … } } for STATE.flowMap (perperson and needimp need trend.json)
    flowMapValues() {
        const m = STATE.flowMap;
        if (m === 'faced') return this.faced();
        if (m === 'intensity') return this.intensity();
        if (m === 'special') return this.specialisation();
        if (m === 'perperson') return this.perPersonMap();
        if (m === 'needimp') return this.needAndImports();
        return Object.fromEntries(Object.entries(this.hhi()).map(([iso, h]) => [iso, { ...h, v: h.hhi }]));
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
