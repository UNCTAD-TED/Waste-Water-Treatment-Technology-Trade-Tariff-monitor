// The story: the message in chapters told over the full-screen map, then the way into the explorer.
// It is the first screen (a link with a view in its hash opens the explorer directly). Scrolling moves from chapter to
// chapter; each chapter sets one map scene (layer, camera, walls). Every figure is computed here from the loaded data
// for the reference view (all 16 goods, MFN, latest year, world), so the words always match the dashboard.
// The story points at groups (need quarters, the least developed countries), never at a single economy.
// Comparisons across economies count the European Union once (one common tariff; Data.units). People = UN population × JMP.
import * as d3 from 'd3';
import { CONFIG, STATE, VIEW3D, TARIFF_SCALE, tariffColor, ppSpan, fmtDuty } from './config.js';
import { Data, SETS } from './data.js';
import { Map3D } from './map3d.js';
import { prefersReducedMotion } from './motion.js';
import { initSearch } from './search.js';
import { downloadMapPNG } from './snapshot.js';

const $ = (id) => document.getElementById(id);
const money = (v) => (v >= 1e9 ? `$${(v / 1e9).toFixed(v >= 1e11 ? 0 : 1)} billion` : `$${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)} million`);
const ppl = (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)} billion` : `${Math.round(v / 1e6)} million`);
const pct = (v, d = 1) => `${v.toFixed(d)}%`;
// UNCTAD's input to the conference (the question the conference chapter quotes)
const UNCTAD_INPUT = 'https://sdgs.un.org/sites/default/files/2025-11/UNCTAD%20inputs_0.pdf';
// Terms explained where they first appear (a dotted underline, the explanation on hover / long press)
const MFN = '<abbr title="Most-favoured-nation tariff: the rate an economy applies to imports from all WTO members, before any preferential agreement">MFN</abbr>';
const HS = '<abbr title="Harmonized System: the international 6-digit classification of traded goods">HS</abbr>';
// A chapter's own link: #story=N opens the story on that chapter (the address is then made bare again)
const chapterLink = (i) => `${location.origin}${location.pathname}${i ? `#story=${i}` : ''}`;
const share = (v) => `${Math.round(v)}%`;
// Figures that count up when their chapter comes in: data-n = value, data-f = format
const num = (v, f, txt) => `<span class="st-n" data-n="${v}" data-f="${f}">${txt}</span>`;
const FMT = {
    x: (v) => `${v.toFixed(1)}×`,
    usd2: (v) => `$${v.toFixed(2)}`,
    duty: (v) => fmtDuty(v, true),          // estimated duties: two significant figures, $870 million
    bn0: (v) => `$${Math.round(v / 1e9)} billion`,
    pct0: (v) => `${Math.round(v)}%`,
    pct1: (v) => `${v.toFixed(1)}%`,
    int: (v) => `${Math.round(v)}`,
    bn1: (v) => `${(v / 1e9).toFixed(1)} billion`,
    in10: (v) => `${Math.round(v)} in 10`,
    pp: (v) => `$${v < 9.95 ? v.toFixed(1) : Math.round(v)}`,      // imports per person: $5.6, $133
};

export const Story = {
    init({ onExplore, onSelect, onMethodology }) {
        this.onExplore = onExplore;
        this.onSelect = onSelect;
        this.onMethodology = onMethodology;
        this.el = $('story');
        this.scroller = this.el.querySelector('.st-scroll');
        this.el.querySelectorAll('.st-top [data-st-explore]').forEach(b => b.addEventListener('click', () => this.onExplore()));
        this.el.querySelectorAll('.st-top [data-st-method]').forEach(b => b.addEventListener('click', () => this.onMethodology()));
        this.scroller.addEventListener('scroll', () => {
            if (this._raf) return;
            this._raf = requestAnimationFrame(() => { this._raf = null; this._progress(); });
        }, { passive: true });
        window.addEventListener('resize', () => { if (this.isOpen()) this._scene(this.step, false); });
        document.addEventListener('keydown', (e) => {
            if (!this.isOpen() || e.target.closest('input, select, textarea')) return;
            const go = { ArrowDown: 1, PageDown: 1, ' ': 1, ArrowUp: -1, PageUp: -1 }[e.key];
            if (go) { e.preventDefault(); this.goTo(Math.max(0, Math.min(this.steps.length - 1, (this.step ?? 0) + go))); }
        });
    },

    isOpen() { return document.body.classList.contains('story'); },

    // Opens on chapter `at` (0 = the cover; a #story=N link). `saved` is the explorer state to give back on the way out.
    async open(at = 0) {
        await Data.loadYear(CONFIG.defaultYear);     // the story is about the latest year, whatever the explorer showed
        this._saved = this.isOpen() ? this._saved : {
            year: STATE.year, product: STATE.product, region: STATE.region, lens: STATE.lens, tab: STATE.tab,
            focusedIso: STATE.focusedIso, exp: STATE.selectedExporters, imp: STATE.selectedImporters, group: STATE.group,
        };
        // the story draws the map itself (lens 'story': need on the ground, circles = duties coloured by tariff)
        Object.assign(STATE, {
            year: CONFIG.defaultYear, product: 'all', duty: 'MFN', region: 'Global', importerNeed: 'all', lens: 'story', tab: 'map',
            flowMetric: 'duty', focusedIso: null, selectedExporters: new Set(), selectedImporters: new Set(), group: null,
        });
        Map3D.setGroundMode('need');
        Map3D.setFocus(null);
        document.body.classList.add('story');
        Map3D.resize();            // the map is full width now: the camera framing below needs the new frustum
        history.replaceState(null, '', location.pathname + location.search);   // a reload comes back to the story
        this.step = null;
        this._build();
        const i = Math.max(0, Math.min(this.steps.length - 1, at | 0));
        this.scroller.scrollTop = i ? this.steps[i].offsetTop : 0;
        this._mark(i);
    },

    close() {
        const s = this._saved || {};
        document.body.classList.remove('story');
        delete document.body.dataset.chapter;
        Object.assign(STATE, {
            year: s.year ?? CONFIG.defaultYear, product: s.product ?? 'all', duty: 'MFN', region: s.region ?? 'Global',
            lens: s.lens && s.lens !== 'story' ? s.lens : 'tariffs', tab: s.tab ?? 'map',
            importerNeed: 'all', focusedIso: s.focusedIso ?? null, storyNodes: 'duty',
            selectedExporters: s.exp ?? new Set(), selectedImporters: s.imp ?? new Set(), group: s.group ?? null,
        });
        Map3D.resize();
        Map3D.setEmphasis(null);
        Map3D.setNodesVisible(true);
        Map3D.setFocus(STATE.focusedIso);
        this._saved = null;
    },

    goTo(i) {
        const el = this.steps[i];
        if (el) el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    },

    // ── The figures ────────────────────────────────────────────────────
    // The words are written for one reference view (all 16 goods, latest year, world). STATE holds something else after
    // the explorer (another year or goods) or in the spare-parts chapter, so the view is set again before any figure is
    // computed. Synchronous (nothing can change it in between); open() has loaded the year's flows.
    _reference() {
        Object.assign(STATE, { year: CONFIG.defaultYear, product: 'all' });
        Data.computeTariffView();
        Data.buildFlows();
        Map3D.setTariffScale();
        Map3D.setWallValues(Object.fromEntries(Object.entries(STATE.tariffView).map(([iso, t]) => [iso, t.value])), false);
    },

    _facts() {
        const water = STATE.water;
        const q3 = Data.highNeedThreshold();
        const high = Object.keys(water).filter(iso => water[iso].without >= q3);
        const highSet = new Set(high);
        let imp = 0, impHi = 0, duty = 0, dutyHi = 0;
        for (const d of STATE.allFlows) {
            imp += d.value; duty += d.duty ?? 0;
            if (highSet.has(d.importer)) { impHi += d.value; dutyHi += d.duty ?? 0; }
        }

        // Median tariff by need quartile (equal-count quarters of the economies with both figures, the EU counted once,
        // as in the pipeline's check)
        const q = Data.needTariffQuartiles();
        const needs = q.pts.map(p => p.need).sort(d3.ascending);
        const e = [0.25, 0.5, 0.75].map(k => d3.quantileSorted(needs, k));
        const bin = (n) => (n <= e[0] ? 0 : n <= e[1] ? 1 : n <= e[2] ? 2 : 3);
        const stairs = [0, 1, 2, 3].map(k => d3.median(q.pts.filter(p => bin(p.need) === k), p => p.tariff));
        stairs[0] = q.lowMedian; stairs[3] = q.highMedian;      // the same two figures as the KPI strip

        // The story speaks of groups, never of one economy: an economy's own figures are in the explorer, where the reader picks it.
        // The "high need · high tariff" group (the dashboard's scatter): need at least the top-quarter cut-off, tariff above the
        // median economy. Compared with the best-access quarter (the same cut as the duties per $100 below).
        // The best-access side counts the EU once (its members share one tariff): the scatter draws it as one dot.
        const b = Data.burden();
        const hh = b.pts.filter(p => p.need >= b.needHigh && p.tariff > b.tariffHigh);
        const highT = b.pts.filter(p => p.need >= b.needHigh);
        const lowT = b.units.filter(p => p.need <= Data.lowNeedThreshold());
        const exceptions = highT.filter(p => p.tariff <= b.tariffHigh).sort((a, c) => a.tariff - c.tariff);
        const group = {
            pts: b.units, hh, n: hh.length, of: highT.length, nLow: lowT.length, lowAbove: lowT.filter(p => p.tariff > b.tariffHigh).length,
            africa: hh.filter(p => STATE.countries[p.iso]?.region === 'Africa').length,
            ldc: hh.filter(p => STATE.countries[p.iso]?.ldc).length,
            people: Data.peopleWithoutSum(hh.map(p => p.iso)),
            exceptions, needHigh: b.needHigh, tariffHigh: b.tariffHigh,
        };

        // People without safely managed drinking water (UN population 2024 × the JMP share). Only the economies with a
        // WHO/UNICEF estimate can be counted, so every total is a floor. `above`: those living where the tariff is above
        // the median economy's; `top2` discloses how much of it the two largest account for (by share, never by name).
        const counted = Object.keys(water).filter(iso => Data.peopleWithout(iso) != null);
        const withT = counted.filter(iso => STATE.tariffView[iso]);
        const aboveT = withT.filter(iso => STATE.tariffView[iso].value > TARIFF_SCALE.median);
        const people = {
            n: counted.length, total: Data.peopleWithoutSum(counted), high: Data.peopleWithoutSum(high),
            withT: Data.peopleWithoutSum(withT), above: Data.peopleWithoutSum(aboveT),
        };
        people.aboveShare = people.above / people.withT * 100;
        people.top2 = d3.sum(aboveT.map(iso => Data.peopleWithout(iso)).sort(d3.descending).slice(0, 2)) / people.above * 100;

        // The least developed countries (the UN group, all of them): their tariffs and need
        const ldcIsos = Object.keys(STATE.countries).filter(iso => STATE.countries[iso].ldc);
        const ldcT = ldcIsos.filter(iso => STATE.tariffView[iso]), ldcW = ldcIsos.filter(iso => water[iso]);
        const ldc = {
            isos: ldcIsos, n: ldcIsos.length, nT: ldcT.length, above: ldcT.filter(iso => STATE.tariffView[iso].value > b.tariffHigh).length,
            nW: ldcW.length, majority: ldcW.filter(iso => water[iso].without >= 50).length, people: Data.peopleWithoutSum(ldcW),
        };

        // Duties actually paid on every $100 imported (estimated duties ÷ imports, all partners): the burden, by group
        const tot = Data.importerTotals();
        const lowSet = Object.keys(water).filter(iso => water[iso].without <= Data.lowNeedThreshold());
        const per = { world: Data.dutyPer100(Object.keys(tot)), high: Data.dutyPer100(high), low: Data.dutyPer100(lowSet), ldc: Data.dutyPer100(ldcIsos) };
        // How concentrated the highest-need duties are: the two largest payers' share, and what the others pay
        const payers = high.filter(iso => tot[iso]).sort((a, c) => tot[c].duty - tot[a].duty);
        const conc = { top2: d3.sum(payers.slice(0, 2), iso => tot[iso].duty) / per.high.duty * 100, rest: Data.dutyPer100(payers.slice(2)), nRest: payers.length - 2 };
        // What they would pay at the rate of the best-access economies
        const atLow = per.high.value * (per.high.per100 - per.low.per100) / 100;

        // Who has no estimate: drawn hatched
        const noData = Object.keys(STATE.walls).filter(iso => !water[iso]);

        // Spare parts against the machines they keep running: the median tariff where access is least and best (the same
        // quarters as the tariff chapter, the EU counted once). The map raises the walls of the parts.
        const pq = Data.needTariffQuartiles('parts'), mq = Data.needTariffQuartiles('machines');
        const pm = pq && mq && { parts: [pq.lowMedian, pq.highMedian], machines: [mq.lowMedian, mq.highMedian] };

        // Imports per person (needs every economy's imports: trend.json): the median economy of each group (2022-2024 average), and
        // how the highest-need economies' imports grew, 2022-2024 against 2010-2012 (yearly averages), with what the two largest
        // importers account for
        let pp = null, growth = null;
        if (STATE.trend) {
            const all = Object.keys(STATE.trend), y0 = CONFIG.years.slice(0, CONFIG.ppYears.length), y1 = CONFIG.ppYears;
            pp = { low: Data.perPersonMedian(lowSet), world: Data.perPersonMedian(all), high: Data.perPersonMedian(high), ldc: Data.perPersonMedian(ldcIsos) };
            const sum = (isos, y) => d3.sum(isos, iso => Data.importsAvg(iso, null, y));
            const big = high.slice().sort((a, c) => Data.importsAvg(c, null, y1) - Data.importsAvg(a, null, y1));
            growth = {
                y0: ppSpan(y0), y1: ppSpan(y1),
                world: sum(all, y1) / sum(all, y0), high: sum(high, y1) / sum(high, y0),
                top2: sum(big.slice(0, 2), y1) / sum(high, y1) * 100, rest: sum(big.slice(2), y1) / sum(big.slice(2), y0), nRest: big.length - 2,
            };
        }
        // How current the tariffs are: the latest tariff year and how many economies have it
        const tYears = Object.values(STATE.tariffs).map(t => t.MFN?.year).filter(Boolean);
        const tYear = Math.max(...tYears);
        return {
            year: STATE.year, q3, high, nHigh: high.length, people,
            hi: q.highMedian, lo: q.lowMedian, nEU: q.nEU, climbs: stairs.every((v, i) => i === 0 || v >= stairs[i - 1]),
            tYear, nTYear: tYears.filter(y => y === tYear).length, nTariff: tYears.length,
            majority: Object.values(water).filter(w => w.without >= 50).length,
            highAfrica: high.filter(iso => STATE.countries[iso]?.region === 'Africa').length,
            highLdc: high.filter(iso => STATE.countries[iso]?.ldc).length,
            imp, impHi, duty, dutyHi, impShare: impHi / imp * 100, dutyShare: dutyHi / duty * 100,
            stairs, gap: q.highMedian / q.lowMedian, median: TARIFF_SCALE.median, nPts: q.n,
            pp, growth, per, conc, atLow, ldc,
            noData, nMap: Object.keys(STATE.walls).length, nWater: Object.keys(water).length,
            pm, group,
        };
    },

    // ── Chapters ───────────────────────────────────────────────────────
    _build() {
        this._reference();
        const f = this.f = this._facts();
        const times = (v) => (v >= 1.9 && v < 2.1 ? 'twice' : `${v.toFixed(1)} times`);
        // A cover figure opens the chapter that backs it (its number is filled in below, once the chapters are known)
        const backedBy = (kind) => `<span class="st-num-go" data-st-to="${kind}"></span>`;
        // "7 in 10" when the share sits near a tenth, else the percentage
        const tenths = f.people.aboveShare / 10;
        const inTen = Math.abs(tenths - Math.round(tenths)) <= 0.25
            ? num(Math.round(tenths), 'in10', FMT.in10(Math.round(tenths))) : num(f.people.aboveShare, 'pct0', FMT.pct0(f.people.aboveShare));
        // Each chapter: the finding and what it means as the headline, then one line on why it matters (.st-why), then the evidence.
        // Groups only: the story names no economy. The cover's three figures: people (need), the tariff gap in levels, the money.
        const ch = [
            {   // 0 · the claim
                kind: 'claim', cls: 'st-hero', html: `
                <p class="st-event">UN 2026 Water Conference · SDG 6</p>
                <p class="st-eyebrow">Trade in water and wastewater treatment equipment · ${f.year}</p>
                <h1>Where water is least safe, the tools to make it safe face the <span class="c-hi">highest tariffs</span></h1>
                <p class="st-lead">Pumps, filters, aerators, meters and controls for treating water (many also used in industry) cross borders worth ${num(f.imp, 'bn0', money(f.imp))} a year.
                    The economies that need them most apply the highest tariffs on them: a cost on the way to safe drinking water for all by 2030 (SDG 6.1).</p>
                <div class="st-nums">
                    <button type="button" class="st-num" data-st-go="walls"><b class="c-need">${inTen}</b><span>of the people without safely managed drinking water live where these tariffs are above the world median</span>${backedBy('walls')}</button>
                    <button type="button" class="st-num" data-st-go="walls"><b class="c-hi">${num(f.hi, 'pct1', pct(f.hi))}</b><span>median tariff where safe water is scarcest, against ${pct(f.lo)} where it is most available</span>${backedBy('walls')}</button>
                    <button type="button" class="st-num" data-st-go="pays"><b class="c-duty">${num(f.dutyHi, 'duty', fmtDuty(f.dutyHi, true))}</b><span>a year at most in duties at ${MFN} rates for the ${f.nHigh} highest-need economies</span>${backedBy('pays')}</button>
                </div>
                <div class="st-cta">
                    <button class="st-down" type="button" data-st-next>Scroll to see the evidence <span aria-hidden="true">↓</span></button>
                    <button class="btn-line" type="button" data-st-explore>Skip to the data <span aria-hidden="true">→</span></button>
                </div>` },
            {   // 1 · need
                kind: 'need', title: 'Safe drinking water', html: `
                <h2>${num(f.people.high, 'bn1', ppl(f.people.high))} people lack safely managed drinking water in the ${f.nHigh} economies where ${f.q3 >= 50 ? 'most go without it' : `at least ${pct(f.q3, 0)} go without it`}</h2>
                <p class="st-why">This is where the need for safe water is greatest, and where the price of the equipment matters most.</p>
                <p>Safely managed means water on the premises, available when needed and free from contamination; worldwide, ${ppl(f.people.total)} people lack it.
                    Coloured on the map: the ${f.nHigh} economies where at least ${pct(f.q3, 0)} of the population go without it.
                    ${f.highAfrica} of them are in Africa; ${f.highLdc} are least developed countries.
                    WHO/UNICEF report an estimate for ${f.nWater} of the ${f.nMap} economies on the map; the other ${f.noData.length}, hatched, cannot be counted,
                    so the totals here are a floor.</p>
                <p class="st-foot">People: UN population ${f.year} × the WHO/UNICEF share without safely managed drinking water.</p>
                <div class="st-key"><span class="st-ramp">${CONFIG.need.colors.slice(3).map(c => `<i style="background:${c}"></i>`).join('')}</span>
                    <span>${pct(f.q3, 0)} to 100% without safely managed drinking water</span>
                    <span class="st-hatch"></span><span>no estimate</span></div>` },
            {   // 2 · the equipment: what reaches each person (no tariff colour yet: tariffs come in the next chapter)
                kind: 'trade', title: 'The equipment', html: f.pp?.high && f.pp.low ? `
                <h2>Where water is least safe, economies import the least of this equipment: ${num(f.pp.high.median, 'pp', FMT.pp(f.pp.high.median))} per person a year, against ${FMT.pp(f.pp.low.median)} where access is best</h2>
                <p class="st-why">Imports are lowest where the need is greatest, and the tariff is added to every purchase.</p>
                <p>The bars: imports of the 16 goods tracked here per person, a year, ${f.growth.y1} average, for the median economy of each group.
                    The map: each economy's imports per person (circles) over the share of its people without safely managed drinking water (colour).</p>
                <div class="st-chart st-ladder st-pp">${this._perPerson(f)}</div>
                <p class="st-foot">Imports from all partners, a year, ${f.growth.y1} average ÷ UN population ${f.year}. The members of the European Union in a group count as one;
                    economies whose trade is recorded under a partner's are left out.
                    The ${f.nHigh} highest-need economies import ${times(f.growth.high)} as much a year as in ${f.growth.y0}, but ${share(f.growth.top2)} of it goes to two large economies;
                    the other ${f.growth.nRest} import ${times(f.growth.rest)} as much, the world ${times(f.growth.world)} as much. Some of these goods also serve industry.</p>
                <div class="st-key"><span class="st-dot pp"></span><span>Circles: imports per person, economies of ${VIEW3D.perPersonMinPop / 1e6} million people or more</span></div>` : `
                <h2>Where water is least safe, economies import the least of this equipment</h2>
                <p class="st-wait">Loading the imports of every economy…</p>` },
            {   // 3 · tariffs
                kind: 'walls', title: 'The tariff walls', html: `
                <h2>Where water is least safe, the median tariff is ${num(f.hi, 'pct1', pct(f.hi))}, against ${pct(f.lo)} where it is safest</h2>
                <p class="st-why">Unlike rainfall or geography, a tariff is a policy choice.</p>
                <p>Taller walls show higher ${MFN} tariffs on this equipment.
                    <span class="c-lo">Pale peach</span> shows lower tariffs and <span class="c-hi">deeper red</span> shows higher tariffs. The median is ${pct(f.median)}.
                    ${inTen} of the people without safely managed drinking water live where the tariff is above the median.</p>
                <div class="st-chart st-stairs">${this._stairs(f)}</div>
                <p class="st-foot">Source: UNCTAD calculations based on WITS/TRAINS (latest MFN tariffs, ${f.tYear} for ${f.nTYear * 2 > f.nTariff ? 'most' : f.nTYear} economies)
                    and WHO/UNICEF JMP 2024. Simple average over 16 water-treatment products (HS 6-digit)${f.nEU ? '; the EU counted as one' : ''}.</p>` },
            f.group.n && {   // 4 · who they are: the high need · high tariff economies
                kind: 'group', title: `${f.group.n} economies`, html: `
                <h2>For the highest-need economies, high tariffs are the rule: ${num(f.group.n, 'int', f.group.n)} of the ${f.group.of} with tariff data</h2>
                <p class="st-why">Among the ${f.group.nLow} economies with the best access, only ${f.group.lowAbove} tariff${f.group.lowAbove === 1 ? ' is' : 's are'} that high.</p>
                <p>Each dot is an economy: across, the share of its population without safely managed drinking water; up, its MFN tariff on this equipment.
                    Top right: at least ${pct(f.group.needHigh, 0)} without, and a tariff above the ${pct(f.group.tariffHigh)} median.
                    ${f.group.africa} of these ${f.group.n} economies are in Africa and ${f.group.ldc} are least developed countries;
                    together they are home to ${ppl(f.group.people)} people without safely managed drinking water.</p>
                <div class="st-chart st-scatter">${this._scatter(f)}</div>
                <p class="st-foot">${f.group.exceptions.length ? `${f.group.exceptions.length} of the highest-need economies keep their tariff at or below the median: high need does not have to mean high tariffs. ` : ''}The European Union is one dot (one common tariff).
                    On the map: the highest-need economies, circles = duties paid, coloured by tariff.</p>` },
            f.pm && {   // 5 · spare parts against the machines they keep running (each product's own tariffs are in the explorer)
                kind: 'parts', title: 'Spare parts', html: `
                <h2>${this._partsHead(f)}</h2>
                <p class="st-why">Spare parts keep water systems running: the tariff is paid again on every repair.</p>
                <p>Where access to safe drinking water is best, the median is ${pct(f.pm.parts[0])} on the parts and ${pct(f.pm.machines[0])} on the machines.</p>
                <div class="st-chart st-ladder st-pm">${this._partsBars(f)}</div>
                <p class="st-foot">Spare parts: of pumps, of compressors and fans, and of filters (${HS} ${SETS.parts.codes.join(', ')}); machines: the pumps, compressors
                    and filters themselves (HS ${SETS.machines.codes.join(', ')}). Median MFN tariff (simple average of the codes) in the quarter of economies with the least
                    and with the best access, the EU counted once. Each product's own tariffs: choose it under Goods in the explorer.
                    On the map: the tariff walls for the spare parts.</p>` },
            f.per.high && {   // 6 · who pays: the highest-need economies' share of the duties, and the duties on every $100 by group
                kind: 'pays', title: 'Who pays', html: `
                <h2>The highest-need economies pay ${times(f.dutyShare / f.impShare)} their share of the duties: up to ${num(f.dutyHi, 'duty', fmtDuty(f.dutyHi, true))} a year at ${MFN} rates</h2>
                <p class="st-why">At the best-access rate (${FMT.usd2(f.per.low.per100)} on every $100), they would pay up to ${fmtDuty(f.atLow, true)} less a year.</p>
                <p>In ${f.year}, the ${f.nHigh} highest-need economies bought ${pct(f.impShare)} of world imports of this equipment and paid ${pct(f.dutyShare)} of the duties on it.
                    ${f.per.ldc ? `The ${f.ldc.n} least developed countries, home to ${ppl(f.ldc.people)} people without safely managed drinking water, paid ${FMT.usd2(f.per.ldc.per100)}
                    on every $100: $1 of every $${Math.round((100 + f.per.ldc.per100) / f.per.ldc.per100)} they spend on it, ${times(f.per.ldc.per100 / f.per.low.per100)} the rate where access is best.` : ''}</p>
                <div class="st-chart st-ladder">${this._ladder(f)}</div>
                <p class="st-foot">Duties on every $100 = estimated duties ÷ the value of imports (actual trade, MFN tariffs: an upper bound).
                    Two large importers account for ${share(f.conc.top2)} of the highest-need economies' duties; the other ${f.conc.nRest} pay ${FMT.usd2(f.conc.rest.per100)} on every $100.</p>
                <div class="st-key"><span class="st-dot"></span><span>Circles: duties paid by each of the highest-need economies, coloured by its tariff</span></div>` },
            {   // 7 · the conference: UNCTAD's own question, quoted (a fact about UNCTAD's input, not a recommendation of the story)
                kind: 'unctad', title: 'At the conference', html: `
                <h2>Spare parts and consumables: the question UNCTAD brings to the UN 2026 Water Conference</h2>
                <p class="st-why">In its input to the conference, UNCTAD notes that tariff structures influence access to water-treatment technologies.</p>
                <blockquote class="st-quote">“Should import-facilitation measures for water-treatment technologies be expanded to cover maintenance parts and consumables
                    to avoid system failure and enhance long-term performance?”</blockquote>
                <p class="st-foot">UNCTAD’s contribution to the concept papers of the conference’s interactive dialogues (theme F, Investments for Water).
                    The conference meets in Abu Dhabi on 8–10 December 2026. <a href="${UNCTAD_INPUT}" target="_blank" rel="noopener">Read UNCTAD’s input (PDF)</a>
                    ${f.group.n ? `On the map: the ${f.group.n} economies where need and tariffs are both high (chapter 4).` : ''}</p>` },
            {   // 8 · the way in: the reader's own economy
                kind: 'end', cls: 'st-end', html: `
                <h2>What does the tariff cost your economy?</h2>
                <p>Find an economy to see its need, its tariffs, the duties it pays and who supplies it, from ${CONFIG.years[0]} to ${f.year}.</p>
                <div class="search st-search">
                    <input id="st-search-input" type="search" placeholder="Find an economy…" autocomplete="off" aria-label="Find an economy" aria-controls="st-search-list" aria-expanded="false">
                    <ul id="st-search-list" class="search-list hidden" role="listbox"></ul>
                </div>
                <div class="st-cta">
                    <button class="st-btn" type="button" data-st-explore>Explore the data <span aria-hidden="true">→</span></button>
                    <button class="btn-line" type="button" data-st-method>Methodology</button>
                </div>
                <p class="st-src"><strong>Source:</strong> UNCTAD calculations based on UN Comtrade, WITS/TRAINS (MFN tariffs, latest year: ${f.tYear} for ${f.nTYear} of ${f.nTariff} economies),
                    WHO/UNICEF JMP 2024 and UN World Population Prospects 2024. Duties are estimated as trade value × the importer's MFN tariff on each product:
                    an upper bound, as tariff preferences and duty exemptions are not counted; intra-EU trade is duty-free.
                    In comparisons across economies the European Union counts once.</p>` },
        ].filter(Boolean);
        this.chapters = ch;
        const n = ch.length - 2;      // numbered chapters (not the claim, not the way in)
        // Every chapter but the way in can be passed on: its own link, and its map as an image with the headline and the sources
        const shareRow = (i) => `<div class="st-share" role="group" aria-label="Share this chapter">
                <button type="button" data-st-link="${i}">Copy link to this ${i ? 'chapter' : 'story'}</button>
                <button type="button" data-st-png="${i}">Save the map as an image</button></div>`;
        this.scroller.innerHTML = ch.map((c, i) => `<article class="st-step ${c.cls || ''}" data-step="${i}" data-kind="${c.kind}">
                <div class="st-text">${c.title ? `<p class="st-count"><b>${i}</b> / ${n} · ${c.title}</p>` : ''}${c.html}${c.kind === 'end' ? '' : shareRow(i)}</div>
            </article>`).join('');
        this.steps = [...this.scroller.querySelectorAll('.st-step')];
        this.scroller.querySelectorAll('[data-st-link]').forEach(b => b.addEventListener('click', () => this._copyLink(b)));
        this.scroller.querySelectorAll('[data-st-png]').forEach(b => b.addEventListener('click', () => this._savePNG(+b.dataset.stPng)));
        this.scroller.querySelectorAll('[data-st-explore]').forEach(b => b.addEventListener('click', () => this.onExplore()));
        this.scroller.querySelectorAll('[data-st-method]').forEach(b => b.addEventListener('click', () => this.onMethodology()));
        this.scroller.querySelector('[data-st-next]')?.addEventListener('click', () => this.goTo(1));
        // The cover's figures open the chapters that back them
        const at = (kind) => ch.findIndex(c => c.kind === kind);
        this.scroller.querySelectorAll('[data-st-to]').forEach(s => { s.textContent = at(s.dataset.stTo) > 0 ? `Chapter ${at(s.dataset.stTo)} ↓` : ''; });
        this.scroller.querySelectorAll('[data-st-go]').forEach(b => b.addEventListener('click', () => { if (at(b.dataset.stGo) > 0) this.goTo(at(b.dataset.stGo)); }));
        initSearch('st-search-input', 'st-search-list', (iso) => this.onSelect(iso));
        this.el.querySelector('.st-bars').innerHTML = ch.map((c, i) => `<button type="button" data-go="${i}" aria-label="${i === 0 ? 'Start' : i === ch.length - 1 ? 'Explore the data' : `Chapter ${i}: ${c.title}`}"></button>`).join('');
        this.el.querySelectorAll('.st-bars [data-go]').forEach(b => b.addEventListener('click', () => this.goTo(+b.dataset.go)));
        // The equipment chapter needs every economy's imports: fill it in when they arrive (the reader stays where they are)
        if (!STATE.trend) Data.loadTrend().then(() => {
            if (!this.isOpen()) return;
            const s = this.step, top = this.scroller.scrollTop;
            this._build();
            this.scroller.scrollTop = top;
            this.step = null;
            this._mark(s ?? 0, false);
        });
    },

    async _copyLink(b) {
        const label = b.textContent;
        try { await navigator.clipboard.writeText(chapterLink(+b.dataset.stLink)); b.textContent = 'Link copied'; } catch { b.textContent = 'Copy failed'; }
        setTimeout(() => { b.textContent = label; }, 2200);
    },

    // The chapter's map (the part beside or above the text) with its headline, why it matters and the sources
    async _savePNG(i) {
        const art = this.steps[i];
        if (!art) return;
        // the image is this chapter's map: its button sits at the end of its text, where (on a phone above all) the next chapter
        // may already be on, so its scene is set again first (no motion) and drawn before the export
        if (this.step !== i) {
            await this._mark(i, false);
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        }
        const pads = this._pads();
        // the cover's text column is wider than the chapters'
        const left = i === 0 && !pads.phone ? Math.round(art.querySelector('.st-text').getBoundingClientRect().right + 24) : pads.left;
        const bottom = pads.bottom;
        downloadMapPNG({
            title: art.querySelector('h1, h2')?.textContent.replace(/\s+/g, ' ').trim(),
            subtitle: art.querySelector('.st-why')?.textContent.replace(/\s+/g, ' ').trim(),
            cropLeft: left, cropBottom: bottom, file: `wwt_story_${i}_${art.dataset.kind}.png`,
        });
    },

    // The tariffs for the two water-access groups use the same scale as the map.
    _stairs(f) {
        const bars = [['Best access', f.lo], ['Least access', f.hi]];
        const max = f.hi * 1.08;
        return `<div class="sb-row">${bars.map(([l, v]) => `<div class="sb">
                <span class="sb-v ${v > f.median ? 'c-hi' : 'c-lo'}">${pct(v)}</span>
                <span class="sb-bar"><i style="height:${(v / max * 100).toFixed(1)}%;background:${tariffColor(v)}"></i></span>
                <span class="sb-l">${l}</span></div>`).join('')}</div>`;
    },

    // Rows of bars: [label, value, text, class]; one scale for all rows (or `max`, to share it with other rows)
    _bars(rows, color, title = () => '', max = Math.max(...rows.map(r => r[1]))) {
        return rows.map(([l, v, t, cls = '']) => `<div class="ld ${cls}" title="${title(l, v)}"><span class="ld-l">${l}</span>
            <span class="ld-b"><i style="width:${(v / max * 100).toFixed(1)}%;background:${color(v, cls)}"></i></span>
            <span class="ld-v">${t}</span></div>`).join('');
    },

    // Imports per person, by group (the median economy): the best-access quarter, the world, the highest-need economies, the LDCs
    _perPerson(f) {
        const rows = [['Economies with the best access', f.pp.low], ['World', f.pp.world], [`The ${f.nHigh} highest-need economies`, f.pp.high, 'on'], ['Least developed countries', f.pp.ldc]]
            .filter(r => r[1]).map(([l, v, cls]) => [l, v.median, FMT.pp(v.median), cls, v.n]);
        return this._bars(rows, () => CONFIG.arcRate.colors[2], (l, v) => `${l}: ${FMT.pp(v)} per person, the median of ${rows.find(r => r[0] === l)[4]} economies`);
    },

    // Duties paid on every $100 imported, by group: the best-access quarter, the world, the highest-need economies, the LDCs
    _ladder(f) {
        const rows = [['Economies with the best access', f.per.low], ['World', f.per.world], [`The ${f.nHigh} highest-need economies`, f.per.high, 'on'], ['Least developed countries', f.per.ldc, 'on']]
            .filter(r => r[1]).map(([l, v, cls]) => [l, v.per100, FMT.usd2(v.per100), cls]);
        return this._bars(rows, (v, cls) => CONFIG.arcRate.colors[cls ? 4 : 3]);
    },

    // Spare parts against their machines, where access is least and where it is best (tariff colours: above / below the median)
    _partsBars(f) {
        const max = Math.max(...f.pm.parts, ...f.pm.machines);
        const group = (head, k) => `<div class="ld-h">${head}</div>${this._bars([
            ['Machines', f.pm.machines[k], pct(f.pm.machines[k])], ['Spare parts', f.pm.parts[k], pct(f.pm.parts[k]), 'on']], tariffColor, () => '', max)}`;
        return group('Where access to safe drinking water is least', 1) + group('Where it is best', 0);
    },

    // Need (across) against tariff (up), one dot per economy. The group's corner is outlined; no economy is named
    // (each dot's name is in its tooltip).
    _scatter(f) {
        const g = f.group, W = 420, H = 250, m = { l: 34, r: 10, t: 22, b: 30 }, YMAX = 25;
        const x = d3.scaleLinear().domain([0, 100]).range([m.l, W - m.r]);
        const y = d3.scaleLinear().domain([-1, YMAX]).range([H - m.b, m.t]);
        const yOf = (p) => y(Math.min(p.tariff, YMAX));
        const hhSet = new Set(g.hh.map(p => p.iso));
        const dots = g.pts.slice().sort((a, c) => a.need - c.need).map((p, i) => `<circle class="sc-d${hhSet.has(p.iso) ? ' hh' : ''}"
            cx="${x(p.need).toFixed(1)}" cy="${yOf(p).toFixed(1)}" r="${hhSet.has(p.iso) ? 4 : 3.2}" fill="${tariffColor(p.tariff)}" style="--i:${i}"><title>${pct(p.need, 0)} without, tariff ${pct(p.tariff)}</title></circle>`).join('');
        const ticks = (vals, fn) => vals.map(fn).join('');
        return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter of ${g.pts.length} economies: share without safely managed drinking water against MFN tariff. ${g.n} are in the high need and high tariff corner.">
            <g class="sc-ax">${ticks([0, 5, 10, 15, 20, 25], v => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}%</text>`)}
                ${ticks([0, 25, 50, 75, 100], v => `<text x="${x(v)}" y="${H - m.b + 15}" text-anchor="middle">${v}%</text>`)}
                <text x="${W - m.r}" y="${H - 2}" text-anchor="end">without safely managed drinking water →</text>
                <text x="${m.l - 30}" y="${m.t - 10}">↑ MFN tariff</text></g>
            <line class="sc-med" x1="${m.l}" x2="${W - m.r}" y1="${y(g.tariffHigh)}" y2="${y(g.tariffHigh)}"/>
            <text class="sc-med-l" x="${m.l + 4}" y="${y(g.tariffHigh) - 4}">median ${pct(g.tariffHigh)}</text>
            <rect class="sc-q" x="${x(g.needHigh)}" y="${y(YMAX)}" width="${x(100) - x(g.needHigh)}" height="${y(g.tariffHigh) - y(YMAX)}"/>
            <g>${dots}</g>
            <text class="sc-q-l" x="${W - m.r - 4}" y="${y(YMAX) + 13}" text-anchor="end">${g.n} economies</text>
        </svg>`;
    },

    // Spare parts against their machines where access is least, in words chosen by the figures
    _partsHead(f) {
        const p = f.pm.parts[1], m = f.pm.machines[1];
        const run = 'the machines they keep running';
        const tail = Math.abs(p - m) <= 0.25 ? `as high as on ${run}`
            : p > m ? `higher than on ${run} (${pct(m)})`
                : p >= m * 0.85 ? `nearly as high as on ${run} (${pct(m)})` : `against ${pct(m)} on ${run}`;
        return `Where water is least safe, spare parts face a median tariff of ${num(p, 'pct1', pct(p))}, ${tail}`;
    },

    // ── Scroll → chapter → scene ───────────────────────────────────────
    // The chapter whose top has passed 55% of the screen is the one that is on
    _progress() {
        const sc = this.scroller;
        const k = sc.scrollTop / Math.max(1, sc.scrollHeight - sc.clientHeight);
        this.el.style.setProperty('--st-p', Math.min(1, Math.max(0, k)).toFixed(3));
        let i = 0;
        this.steps.forEach((st, j) => { if (st.offsetTop - sc.scrollTop <= sc.clientHeight * 0.55) i = j; });
        this._mark(i);
    },

    _mark(i, animate = true) {
        if (i == null || i === this.step) return;
        this.step = i;
        this.steps.forEach((st, j) => st.classList.toggle('on', j === i));
        this.el.querySelectorAll('.st-bars [data-go]').forEach((b, j) => b.classList.toggle('on', j === i));
        if (animate) this._countUp(this.steps[i]);
        return this._scene(i, animate);
    },

    _countUp(root) {
        root.querySelectorAll('.st-n').forEach(el => {
            const v = +el.dataset.n, fmt = FMT[el.dataset.f];
            if (!fmt || prefersReducedMotion()) return;
            const t0 = performance.now();
            const tick = (now) => {
                const k = d3.easeCubicOut(Math.min(1, (now - t0) / 900));
                el.textContent = fmt(v * k);
                if (k < 1) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });
    },

    // Where the text sits: a column on the left (desktop) or a sheet at the bottom (phone); the camera frames the rest
    _pads() {
        const phone = window.matchMedia('(max-width: 767px)').matches;
        const col = this.el.querySelector('.st-step:not(.st-hero) .st-text');
        const r = col?.getBoundingClientRect();
        const tall = phone && ['claim', 'end'].includes(document.body.dataset.chapter);
        return phone ? { left: 0, bottom: Math.round(window.innerHeight * (tall ? 0.66 : 0.48)), phone }
            : { left: r ? Math.round(r.right + 32) : 0, bottom: 0, phone };
    },

    // One scene per chapter. Scenes only set state and the camera; App.update draws.
    async _scene(i, animate) {
        const token = this._token = (this._token || 0) + 1;
        const app = window.App, f = this.f, kind = this.chapters[i]?.kind || 'claim';
        document.body.dataset.chapter = kind;
        const view = ['walls', 'parts'].includes(kind) ? '3d' : '2d';
        const product = kind === 'parts' ? 'parts' : 'all';
        const reproduct = STATE.product !== product;
        if (reproduct) { STATE.product = product; Data.computeTariffView(); Map3D.setTariffScale(); }
        // Each map shows what its headline says: no arcs; circles = imports per person (the equipment) or duties paid
        STATE.flowView = 'importers';
        STATE.flowMetric = 'duty';
        STATE.storyNodes = kind === 'trade' ? 'perPerson' : 'duty';
        STATE.importerNeed = ['group', 'pays'].includes(kind) ? 'high' : 'all';     // only the group's importers get a circle
        Map3D.setEmphasis(['need', 'group', 'pays'].includes(kind) ? f.high : kind === 'unctad' ? f.group.hh.map(p => p.iso) : null);
        Map3D.setNodesVisible(['trade', 'group', 'pays', 'end'].includes(kind));
        const rise = view === '3d' && STATE.view !== '3d';
        if (rise) Map3D.setWallValues({}, false);                 // the walls come up out of the ground
        STATE.view = view;
        document.body.classList.toggle('view-2d', view === '2d');
        if (Map3D.mode !== view) Map3D.setMode(view, animate);
        await app.update({ walls: false });
        if (token !== this._token) return;
        if (rise || reproduct) {
            const vals = {};
            for (const [iso, t] of Object.entries(STATE.tariffView)) vals[iso] = t.value;
            Map3D.setWallValues(vals, animate && view === '3d', rise ? 1800 : 1200);
        }

        const { left, bottom, phone } = this._pads();
        const elev = view === '3d' ? 52 : 89.9;
        const box = Map3D.container.getBoundingClientRect();
        // World chapters: the west of the Americas may run under the fading edge of the veil, so the map can be larger
        const under = phone ? 0 : 150;
        const fit = Map3D.fitZoom(box.width - left + under - 24, box.height - bottom - 70, elev);
        const world = [CONFIG.geoLonOffset + 4, 6, phone ? fit * 1.25 : fit, left - under];
        const heroLeft = phone ? 0 : Math.round(this.steps[0].querySelector('.st-text').getBoundingClientRect().right);
        const cam = {
            claim: phone ? [28, 4, fit * 2.4] : [42, 6, 1.35, heroLeft - 60],      // the opening: Africa to South Asia, where need is greatest
            need: world, trade: world, pays: world, group: world, unctad: world,
            end: phone ? world : [42, 6, 1.35, heroLeft - 60],
            walls: [20, 4, phone ? 2.6 : 1.9, left],
            parts: [34, 8, phone ? 2.2 : 1.45, left],
        }[kind] || world;
        Map3D.frameLonLat(cam[0], cam[1], cam[2], cam[3] ?? left, bottom, animate, kind === 'claim' ? 2200 : 1600, elev);
    },
};
