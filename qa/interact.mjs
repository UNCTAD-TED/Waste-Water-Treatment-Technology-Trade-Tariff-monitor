// QA: drive the main interactions and report console errors / failed assertions.
import fs from 'node:fs';
import path from 'node:path';
import { BASE_URL, SHOTS_DIR, launch } from './_browser.mjs';

const BASE = process.argv[2] || BASE_URL;
const OUT = SHOTS_DIR;
fs.mkdirSync(OUT, { recursive: true });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const problems = [];
page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
page.on('pageerror', e => problems.push('pageerror: ' + e.message));
const flowYears = new Set();
let trendRequests = 0;
page.on('request', r => {
    const m = r.url().match(/data\/flows\/(\d{4})\.json/);
    if (m) flowYears.add(m[1]);
    if (/data\/trend\.json/.test(r.url())) trendRequests++;
});
const ok =(cond, msg) => { if (!cond) problems.push('FAIL: ' + msg); else console.log('ok  ', msg); };

await page.goto(BASE + '#y=2024&p=all&r=Global&v=3d');     // an older 3D link opens the flat explorer
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
const S = (fn) => page.evaluate(fn);
const validation = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), '..', 'scripts', 'validation.json'), 'utf8'));
const arcsIn = () => S(() => window.__STATE.filteredFlows.length);
const lens = async (l) => { await page.click(`#lens-group [data-lens="${l}"]`); await page.waitForTimeout(700); };
const tab = async (t) => { await page.click(`#tab-group [data-tab="${t}"]`); await page.waitForTimeout(700); };

// Default: the Tariffs lens on the flat map, the world profile on the right
ok(await S(() => window.__STATE.lens === 'tariffs' && window.__STATE.tab === 'map' && window.__STATE.view === '2d' && window.Map3D.groundMode === 'tariff'),
    'default: Tariffs lens, Map view, 2D, ground coloured by tariff');
ok(await page.locator('#map-container').getAttribute('data-projection') === 'natural-earth'
    && await page.locator('.map3d-basemap .map-world').count() === 1
    && await page.locator('.map3d-basemap circle[data-iso="MUS"]').count() === 1,
    'the Explorer uses a single Natural Earth SVG map with accessible island dots');
ok(await page.locator('#legend-content .lg-tariff-zero').isVisible() && Math.abs(await S(() => window.__TARIFF_SCALE.median) - validation.people_without_2024.median_tariff_eu_once) < 0.01,
    'tariff colour scale is centred on the median economy, the EU counted once (4.0%, = pipeline)');
ok(!page.url().includes('v=') && !page.url().includes('l=') && !(await page.isVisible('#wall-scale'))
    && await page.locator('#dim-group, #cmp-side, #view-flat').count() === 0,
    'legacy 3D link is normalized to the flat explorer with no map-mode controls');
ok(await page.textContent('#panel-country-name') === 'World' && await page.locator('#panel-body .si-partner-row').count() >= 12, 'profile: the world, with its rankings');
ok(!(await page.$('#duty-group')) && !(await page.$('#display-btn')) && !(await page.$('#imp-btn')) && await S(() => window.__STATE.duty === 'MFN'),
    'gone: applied-tariff switch, Options popover, exporter / importer pickers (MFN only)');

const tot2024 = await S(async () => {
    const raw = await (await fetch('data/flows/2024.json')).json();
    return raw.reduce((a, [, , v]) => a + v.reduce((x, y) => x + y, 0), 0);
});
ok(Math.abs(tot2024 - validation.world_total_by_year['2024']) / validation.world_total_by_year['2024'] < 1e-6,
    `2024 flow total matches pipeline (${tot2024} vs ${validation.world_total_by_year['2024']})`);
// estimated duties in two significant figures (src/config.js fmtDuty: $6.7B, $870M; "$870 million" in the story's words)
const sig3 = (x) => x.toFixed(x >= 99.95 ? 0 : x >= 9.995 ? 1 : 2);      // trade values keep three (fmtUSD)
const fmtB = (v) => '$' + sig3(v / 1e9) + 'B';
const two = (x) => (x >= 9.95 ? String(Math.round(x)) : x.toFixed(1));
const fmtD = (v, words = false) => { const r = Number(v.toPrecision(2)); return r >= 1e9 ? `$${two(r / 1e9)}${words ? ' billion' : 'B'}` : `$${two(r / 1e6)}${words ? ' million' : 'M'}`; };
ok(await page.textContent('#panel-duty') === fmtD(validation.duty_2024_MFN.total), `Profile duty total = pipeline, two significant figures (${await page.textContent('#panel-duty')})`);
ok(await page.textContent('#panel-duty-high') === fmtD(validation.duty_2024_MFN.high_need_importers), `Profile high-need duty = pipeline (${await page.textContent('#panel-duty-high')})`);
const QM = validation.need_quartile_median_tariff, qHi = `${QM[3].toFixed(1)}%`, qLo = `${QM[0].toFixed(1)}%`, qGap = `${(QM[3] / QM[0]).toFixed(1)}×`;
ok(await page.textContent('#panel-need-high') === qHi && await page.textContent('#panel-need-low') === qLo && await page.textContent('#panel-tariff-gap') === qGap,
    `global MFN quartile medians ${qHi} / ${qLo} (${qGap}) = pipeline, the EU counted once`);
ok(await page.getByText('Duties at MFN rates, an upper bound', { exact: true }).isVisible(), 'the profile labels duties "at MFN rates, an upper bound"');
ok(await arcsIn() === 0, `Tariffs lens draws no arcs (${await arcsIn()})`);

ok(await page.locator('.lens-btn[data-lens="duties"]').count() === 0, 'estimated duties are in profiles and no longer have a map lens');

// Trade flows: the 20 / 50 / 100 largest routes (the switch above the map, n= when not 20), coloured by the direction of trade
// (four chips switch each direction off and on). A region: the largest routes inside it (exporter and importer both in the region)
const WR = validation.within_region_2024;
const DEVS = ['north-south', 'south-north', 'south-south', 'north-north'];
const routeFacts = () => S(() => {
    const all = window.__STATE.allFlows, tot = all.reduce((a, d) => a + d.value, 0), sh = window.__STATE.filteredFlows, C = window.__CONFIG;
    const count = (v) => sh.filter(d => d.flowCategory === v).length;
    return { n: sh.length, share: sh.reduce((a, d) => a + d.value, 0) / tot, routes: all.length,
        dev: Object.fromEntries(['north-south', 'south-north', 'south-south', 'north-north'].map(c => [c, count(c)])),
        colours: window.Map3D.arcObjects.every(a => '#' + a.line.material.userData.base.getHexString() === C.flowColors[a.flow.flowCategory]),
        widths: (() => { const a = window.Map3D.arcObjects.slice().sort((x, y) => x.flow.value - y.flow.value); return a[0].width < a[a.length - 1].width; })(),
        title: document.querySelector('.lg-routes .lg-h')?.textContent.trim() || '' };
});
const devSame = (got, want) => DEVS.every(c => got[c] === want[c]) && DEVS.reduce((a, c) => a + got[c], 0);
await lens('flows');
let rf = await routeFacts();
ok(rf.n === 20 && await page.isVisible('#count-group') && await page.locator('#into-group, .into-btn').count() === 0 && !page.url().includes('n=')
    && rf.routes === WR.routes && Math.abs(rf.share - WR.top['20'].share) < 1e-4 && devSame(rf.dev, WR.top['20'].by_development) === 20 && rf.title.startsWith('20 largest routes'),
    `Trade flows: "20 largest routes" by default, ${(rf.share * 100).toFixed(1)}% of world value, by direction ${DEVS.map(c => rf.dev[c]).join('/')} (= pipeline, sum 20; the importer switch is gone)`);
ok(rf.colours && rf.widths && await page.locator('.lg-flow[data-cat]').count() === 4 && await page.locator('.lg-by, .lg-route-by, .lg-flow[data-cls]').count() === 0
    && !page.url().includes('rc=') && await S(() => !('routeBy' in window.__STATE) && !('routeFilters' in window.__STATE) && !('routeSchemes' in window.__CONFIG)),
    'Trade flows: routes coloured by direction of trade, four direction chips and no other colouring (no region colouring, no switch, no rc=)');
// the legend's direction chips switch routes off and on, as before
const southSouth = () => S(() => window.Map3D.arcObjects.filter(a => a.flow.flowCategory === 'south-south').length);
const ss = await southSouth();
await page.click('.lg-flow[data-cat="south-south"]'); await page.waitForTimeout(500);
const ssOff = await southSouth(), ssN = await arcsIn(), ssPressed = await page.getAttribute('.lg-flow[data-cat="south-south"]', 'aria-pressed');
await page.click('.lg-flow[data-cat="south-south"]'); await page.waitForTimeout(500);
ok(ss > 0 && ssOff === 0 && ssN === 20 && ssPressed === 'false' && await southSouth() === ss && await page.locator('.lg-widths svg').count() >= 2
    && (await page.textContent('.lg-hint')).includes('Select an economy to see its suppliers, or a route to see its trade year by year'),
    `Trade flows legend: Developing → developing routes off and on (${ss} → ${ssOff} → ${await southSouth()}, still 20 drawn), width key and click hint drawn`);
const routeTimes = {};
for (const n of [100, 50]) {
    const t0 = Date.now();
    await page.click(`#count-group [data-count="${n}"]`);
    await page.waitForFunction((n) => window.Map3D.arcObjects.length === n, n, { timeout: 20000 });
    routeTimes[n] = Date.now() - t0;
    await page.waitForTimeout(300);
    rf = await routeFacts();
    ok(rf.n === n && page.url().includes(`n=${n}`) && Math.abs(rf.share - WR.top[n].share) < 1e-4 && devSame(rf.dev, WR.top[n].by_development) === n && rf.colours
        && rf.title.startsWith(`${n} largest routes`),
        `Trade flows: "${n} largest routes" (${routeTimes[n]} ms on software GL), ${(rf.share * 100).toFixed(1)}% of world value, by direction ${DEVS.map(c => rf.dev[c]).join('/')} (= pipeline), n=${n} in the link`);
}
ok(await S(() => window.App._nodeLabelIsos().length <= 10), 'Trade flows, 100 routes: the end labels stay ten at most');
// the link round trip: n=50 read back after a reload; then 20 again (the default, not written)
{
    const h = await S(() => location.hash);
    trendRequests = 0;          // a new page: trend.json is fetched again (the once-only check counts from here)
    await Promise.all([page.waitForEvent('load'), S(() => { location.hash = location.hash.replace(/^#/, '') + '&x=1'; })]);
    await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
    await page.waitForFunction(() => window.Map3D.arcObjects.length === 50, null, { timeout: 20000 });
    ok(h.includes('n=50') && await S(() => window.__STATE.routeCount === 50 && window.__STATE.lens === 'flows')
        && await page.getAttribute('#count-group [data-count="50"]', 'aria-pressed') === 'true' && page.url().includes('n=50'),
        'the link n=50 opens the 50 largest routes, its button pressed, n=50 kept in the link');
}
await page.click('#count-group [data-count="20"]'); await page.waitForTimeout(500);
ok(!page.url().includes('n=') && await arcsIn() === 20, 'Trade flows: back to 20 routes, n= dropped from the link');
// "What the data say": the share of imports from the importer's own region = the pipeline's
ok(await page.textContent('#panel-within') === `${Math.round(WR.world * 100)}%` && (await page.textContent('.facts-box')).includes('of imports come from an economy in the importer’s own region'),
    `What the data say: ${Math.round(WR.world * 100)}% of imports come from the importer's own region (= pipeline)`);
// a region: the largest routes INSIDE it (both ends in the region), the map framed on it, the widths and their key rescaled to
// its own largest route; its profile counts trade within the region
await S(() => { window.__wWorld = window.Map3D.arcWidth; });
await S(() => window.App.setRegion('Africa')); await page.waitForTimeout(2200);
const regionFacts = () => S(() => {
    const st = window.__STATE, M = window.Map3D, reg = st.region, inR = (i) => st.countries[i]?.region === reg, fl = st.filteredFlows;
    const top = Math.max(...fl.map(d => d.value));
    const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return Math.max(1, Math.floor(v / p)) * p; };
    const ends = M.arcObjects.flatMap(a => [a.curve.getPoint(0), a.curve.getPoint(1)]).map(p => p.clone().project(M.camera));
    return { n: fl.length, inside: fl.every(d => inR(d.exporter) && inR(d.importer)), arcs: M.arcObjects.length,
        scope: Math.abs(st.scopeValue - st.allFlows.filter(d => inR(d.exporter) && inR(d.importer)).reduce((a, d) => a + d.value, 0)) < 1,
        inView: ends.filter(p => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1).length / ends.length,
        full: Math.abs(M.arcWidth(top) - Math.max(...M.arcObjects.map(a => a.width))) < 1e-9, wasThin: window.__wWorld(top) < M.arcWidth(top),
        keyTop: nice(top), keyLabels: [...document.querySelectorAll('.lg-widths > span')].map(s => s.textContent.trim()),
        keyStroke: +document.querySelector('.lg-widths path')?.getAttribute('stroke-width'), keyW: Math.min(11, M.arcWidth(nice(top))),
        title: document.querySelector('.lg-routes .lg-h')?.textContent.trim() || '', note: document.querySelector('.lg-routes .lg-note')?.textContent || '',
        panel: document.getElementById('panel-body')?.textContent.replace(/\s+/g, ' ') || '' };
});
const shortUSD = (v) => '$' + (v >= 1e9 ? `${v / 1e9}B` : v >= 1e6 ? `${v / 1e6}M` : v >= 1e3 ? `${v / 1e3}k` : `${v}`);
const afN = WR.region_routes.Africa;
for (const n of [20, 50, 100]) {
    if (n !== 20) { await page.click(`#count-group [data-count="${n}"]`); await page.waitForFunction((k) => window.Map3D.arcObjects.length === k, Math.min(n, afN), { timeout: 20000 }); await page.waitForTimeout(300); }
    const af = await regionFacts();
    const want = Math.min(n, afN), title = afN >= n ? `${n} largest routes within Africa` : `All ${afN} routes within Africa`;
    ok(af.n === want && af.arcs === want && af.inside && af.scope && af.title.startsWith(title) && af.inView > 0.95,
        `Africa, ${n}: "${title}", every drawn route has both ends in Africa, the scope = trade inside Africa, ${Math.round(af.inView * 100)}% of the route ends on screen (the map framed on Africa)`);
    ok(af.full && af.wasThin && af.keyLabels[0] === shortUSD(af.keyTop) && Math.abs(af.keyStroke - af.keyW) < 0.06,
        `Africa, ${n}: widths rescaled to the region's own largest route (full width; thinner on the world's scale), the width key's top value ${af.keyLabels[0]} drawn at the width in use (${af.keyLabels.join(' / ')})`);
}
{
    const af = await regionFacts();
    ok(await page.textContent('#panel-within') === `${Math.round(WR.regions.Africa * 100)}%` && af.panel.includes('Imports within Africa') && af.note.includes('traded within Africa'),
        `Africa: ${Math.round(WR.regions.Africa * 100)}% of its imports from within Africa (= pipeline); the profile's "Imports within Africa"; the key's note on trade within Africa`);
}
// a region with fewer routes inside it than the count chosen: all of them, and the key says how many
{
    const few = Object.entries(WR.region_routes).filter(([, k]) => k < 100).sort((a, b) => a[1] - b[1])[0];
    if (few) {
        const [r, k] = few;
        await page.evaluate((r) => window.App.setRegion(r), r); await page.waitForTimeout(1500);
        await page.click('#count-group [data-count="100"]'); await page.waitForTimeout(800);
        const fr = await regionFacts();
        ok(fr.n === k && fr.inside && fr.title.startsWith(`All ${k} ${k === 1 ? 'route' : 'routes'} within ${r}`) && fr.note.includes(`Fewer than 100 routes within ${r}: all ${k} are drawn`),
            `${r}, 100 chosen: "All ${k} routes within ${r}" (= pipeline's ${k} routes inside it), the note says fewer than 100`);
    } else ok(true, 'every region has 100 routes or more inside it (no "All N routes" case in 2024)');
}
await page.click('#count-group [data-count="20"]'); await page.waitForTimeout(400);
await S(() => window.App.setRegion('Global')); await page.waitForTimeout(1000);
// A route's history: a click on a route opens the pair's trade 2010-2024 in the panel (bars; years known only from the supplier's
// report hatched), one sentence on its share, rt= in the link, the route highlighted; Back gives the world profile again
const PV = validation.pairs;
ok(PV.adds_up_to_trend && PV.importers_not_adding_up === 0,
    `pairs/: ${PV.importers} importer files, ${PV.pairs} pairs, the suppliers add up to trend.json for every importer and year (largest ${PV.largest_file}.json ${PV.largest_kb} KB, all ${PV.total_kb} KB)`);
const pct = (x) => `${Math.round(x * 100) || '<1'}%`;
for (const [k, smp] of PV.samples.entries()) {
    await page.evaluate((s) => {       // as a click on the drawn route does (App.onMapClick with an arc hit)
        const f = window.__STATE.allFlows.find(d => d.exporter === s.exporter && d.importer === s.importer);
        window.App.onMapClick({ type: 'arc', flow: f });
    }, smp);
    await page.waitForSelector('#pair-share', { timeout: 15000 });
    // wait for the bars to settle (they grow in once), then one bar per year with trade, each as tall as its value says
    await page.waitForFunction(() => [...document.querySelectorAll('.pair-bar')].every(b => b.getAnimations().every(a => a.playState === 'finished')), null, { timeout: 15000 });
    await page.waitForTimeout(300);
    const bars = await page.evaluate((s) => {
        const r = [...document.querySelectorAll('.pair-bar')].map(b => ({ y: +b.dataset.year, h: b.getBoundingClientRect().height }));
        const what = document.querySelector('.pair-what')?.textContent.replace(/\s+/g, ' ') || '';
        return { r, what, inName: window.__Data.nameIn(s.importer), exName: window.__Data.nameIn(s.exporter) };
    }, smp);
    const withV = smp.series.map((v, i) => [2010 + i, v]).filter(([, v]) => v > 0), peakV = Math.max(...smp.series), peakH = Math.max(...bars.r.map(b => b.h));
    ok(bars.r.length === withV.length && bars.r.every((b, i) => b.y === withV[i][0] && Math.abs(b.h / peakH - withV[i][1] / peakV) < 0.02)
        && bars.what.endsWith(`by ${bars.inName} from ${bars.exName}, by year`),
        `route ${k + 1}: one bar per year with trade (${bars.r.length} = pipeline), each as tall as its value once the bars settle; "${bars.what}"`);
    const pv = await page.evaluate((s) => {
        const ser = window.__Data.pairSeries(s.exporter, s.importer), a = window.Map3D.arcObjects.find(o => o.flow.exporter === s.exporter && o.flow.importer === s.importer);
        return { series: ser.map(r => r.v), mirrorBars: [...document.querySelectorAll('.pair-bar.pair-mirror')].map(r => +r.dataset.year),
            title: document.getElementById('panel-country-name').textContent, share: document.getElementById('pair-share').textContent.replace(/\s+/g, ' '),
            key: document.querySelector('.pair-key')?.textContent || '', hash: location.hash, alt: document.querySelector('.pair-chart')?.getAttribute('aria-label') || '',
            lit: !!a && a.line.material.color.equals(a.line.material.userData.base),
            duty: /duty|duties/i.test(document.querySelector('.pair-view').textContent.replace('so no duty is shown per route', '')),
            names: [window.__Data.name(s.exporter), window.__Data.name(s.importer), window.__Data.nameIn(s.exporter), window.__Data.nameIn(s.importer)] };
    }, smp);
    const [E, I, Ein, Iin] = pv.names;
    ok(JSON.stringify(pv.series) === JSON.stringify(smp.series) && pv.title === `${E} → ${I}` && pv.hash.includes(`rt=${smp.exporter}-${smp.importer}`) && pv.lit && !pv.duty,
        `route ${k + 1}, ${E} → ${I}: the series 2010-2024 = pipeline, rt= in the link, the route highlighted, no duty figure`);
    ok(pv.share.includes(`supplied ${pct(smp.latest[1])} of the imports of these goods by ${Iin} in ${smp.latest[0]}`) && (smp.first[0] === smp.latest[0] || pv.share.includes(`${pct(smp.first[1])} in ${smp.first[0]}`))
        && pv.alt.includes('First year') && pv.alt.includes('peak'),
        `route ${k + 1}: "${pv.share.trim()}" (= pipeline); the chart's text alternative gives first, latest and peak`);
    ok(JSON.stringify(pv.mirrorBars) === JSON.stringify(smp.mirror_years) && (smp.mirror_years.length === 0 || pv.key.includes(`Known only from the report of ${Ein}`)),
        `route ${k + 1}: years known only from the supplier's report hatched (${smp.mirror_years.join(', ') || 'none'}) = pipeline${smp.mirror_years.length ? ', with their key' : ''}`);
}
await page.click('.pair-back'); await page.waitForTimeout(700);
ok(await page.textContent('#panel-country-name') === 'World' && !page.url().includes('rt=') && await S(() => window.__STATE.pair === null),
    'Back: the world profile again, rt= dropped from the link');
// too small to chart: a pair under CONFIG.pairMinValue in every year says so and states its latest value
{
    const small = await S(async () => {
        // the largest 2024 route under $20,000 whose every year stays under the floor
        for (const f of window.__STATE.allFlows.filter(d => d.value < 2e4).sort((a, b) => b.value - a.value).slice(0, 40)) {
            await window.__Data.loadPairs(f.importer);
            const max = Math.max(...window.__Data.pairSeries(f.exporter, f.importer).map(r => r.v));
            if (max < window.__CONFIG.pairMinValue) return { exp: f.exporter, imp: f.importer, max };
        }
        return { max: Infinity };
    });
    await page.evaluate((p) => window.App.openPair(p), { exp: small.exp, imp: small.imp });
    await page.waitForSelector('#pair-share'); await page.waitForTimeout(300);
    const t = await page.textContent('.pair-view');
    ok(small.max < 1e6 && /too small to chart/.test(t) && /Latest:/.test(t) && await page.locator('.pair-chart').count() === 0,
        `a small route (${small.exp} → ${small.imp}, at most ${Math.round(small.max)} USD a year): "too small to chart" and its latest value, no chart`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    ok(await page.textContent('#panel-country-name') === 'World', 'Esc closes the route view');
}
// the land shows supplier concentration (HHI of each importer's suppliers' shares, 2024, all goods) = the pipeline's
const hhi = await S(() => {
    // the EU one supplier and one importer: counted once, every member carries its value and its colour
    const h = window.__Data.hhi(), v = Object.values(window.__Data.hhiUnits(h)).map(x => x.hhi).sort((a, b) => a - b);
    const bands = [0, 0, 0, 0];
    for (const x of v) bands[window.__Data.hhiBand(x)]++;
    const eu = Object.keys(window.__STATE.countries).filter(i => window.__STATE.countries[i].eu);
    return { n: v.length, median: (v[v.length >> 1] + v[(v.length - 1) >> 1]) / 2, bands, sample: Object.fromEntries(['KEN', 'IND', 'BRA', 'RUS', 'ETH', 'DEU'].map(i => [i, h[i]?.hhi])),
        euSame: eu.every(i => h[i]?.unit === 'EU' && h[i].hhi === h.DEU.hhi && window.Map3D.groundColor(i) === window.Map3D.groundColor('DEU')),
        euTop: h.DEU?.top, ground: window.Map3D.groundMode };
});
const vh = validation.hhi_2024;
// "What the data say" (world profile, Trade flows): the highest-need economies' suppliers in sentences = the pipeline's figures
const ff = validation.flows_facts_2024, factsText = (await page.textContent('.facts-box')).replace(/\s+/g, ' ');
ok(factsText.includes(`supply ${Math.round(ff.south_share * 100)}% of the imports of the highest-need economies`) && factsText.includes(`China alone ${Math.round(ff.top_share * 100)}%`)
    && factsText.includes(`${ff.over_half_one_supplier} of the ${ff.with_hhi} with enough trade`) && factsText.includes(`is ${ff.median_hhi.toFixed(2)} `) && factsText.includes(`against ${ff.median_hhi_all.toFixed(2)} for all`),
    `Trade flows, what the data say: ${Math.round(ff.south_share * 100)}% from developing economies, China ${Math.round(ff.top_share * 100)}%, ${ff.over_half_one_supplier} of ${ff.with_hhi} over half from one supplier = the pipeline's`);
// Experimental measures (economics.json, scripts/process_economics.py): the browser's figures = the pipeline's (2024, all goods)
const econ = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), '..', 'scripts', 'validation_economics.json'), 'utf8'));
// They are hidden (CONFIG.showExperimental off): not in the menu; their code still runs, so their figures are still checked here
ok(await S(() => window.__CONFIG.showExperimental === false) && await page.locator('#flow-map option[value="intensity"], #flow-map option[value="special"]').count() === 0
    && !/experimental/i.test(await page.locator('#flow-map').textContent()),
    'the experimental measures are hidden (CONFIG.showExperimental off): not in the Trade flows menu');
for (const [fn, key] of [['intensity', 'intensity_2024'], ['specialisation', 'specialisation_2024']]) {
    const got = await page.evaluate(async (fn) => {
        await window.__Data.loadEconomics();
        const v = window.__Data[fn](), e = Object.entries(v).filter(([k]) => k[0] !== '_').map(([k, x]) => [k, x.v]);
        const s = e.map(x => x[1]).sort((a, b) => a - b);
        return { n: e.length, median: (s[s.length >> 1] + s[(s.length - 1) >> 1]) / 2, sample: Object.fromEntries(e), world: v._world };
    }, fn);
    const want = econ[key];
    ok(Math.abs(got.median - want.median) < 1e-3 && got.n === want.economies
        && Object.entries(want.sample).every(([iso, x]) => Math.abs(got.sample[iso] - x) < 1e-3) && (key !== 'specialisation_2024' || Math.abs(got.world - want.world_share) < 1e-6),
        `experimental "${fn}" (hidden, its code kept): ${got.n} economies, median ${got.median.toFixed(3)} = the pipeline's`);
}
const method = await S(() => window.__METHODOLOGY || document.getElementById('methodology-body').textContent);
ok(!/gravity|elasticity|PPML/i.test(method) && !('gravity' in econ) && await page.locator('#flow-map option').count() === 4,
    'no gravity model: withdrawn on 8 December 2026 (its tariff effect could not be told from the EU single market), not in the menu or the methodology');
// market access: the duties an exporter's sales face, per $100 = the pipeline's (2024, all goods)
await page.selectOption('#flow-map', 'faced'); await page.waitForTimeout(900);
const fc = await S(() => { const v = window.__STATE.flowMapValues, e = Object.values(v).map(x => x.v).sort((a, b) => a - b);
    return { n: e.length, median: (e[e.length >> 1] + e[(e.length - 1) >> 1]) / 2, sample: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.v])) }; });
ok(page.url().includes('fm=faced') && fc.n === validation.faced_2024.exporters && Math.abs(fc.median - validation.faced_2024.median) < 1e-3
    && Object.entries(validation.faced_2024.sample).every(([iso, x]) => Math.abs(fc.sample[iso] - x) < 1e-3),
    `Trade flows map, duties exports face: ${fc.n} exporters, median $${fc.median.toFixed(2)} per $100 = the pipeline's`);
// imports per person (2024, all goods: every economy with a population and imports of its own; the median economy with the EU once)
await page.selectOption('#flow-map', 'perperson'); await page.waitForTimeout(900);
{
    const vp = validation.imports_per_person_map_2024;
    const got = await S(() => {
        const v = window.__STATE.flowMapValues, b = window.__CONFIG.flowMaps.perperson.bands, e = Object.entries(v).filter(([k]) => k[0] !== '_');
        const bands = b.concat(Infinity).map(() => 0);
        for (const [, x] of e) bands[b.filter(t => x.v >= t).length]++;
        return { n: e.length, median: v._median, bands, sample: Object.fromEntries(e.map(([k, x]) => [k, x.v])), ground: window.Map3D.groundMode };
    });
    ok(got.ground === 'hhi' && page.url().includes('fm=perperson') && got.n === vp.economies && Math.abs(got.median - vp.median_eu_once) < 1e-3
        && got.bands.join() === vp.bands.join() && Object.entries(vp.sample).every(([iso, x]) => Math.abs(got.sample[iso] - x) < 1e-3)
        && await page.locator('.lg-land .lg-step').count() === 5 && /not equipment installed or in use/.test(await page.textContent('.lg-land .lg-note')),
        `Trade flows map, imports per person: ${got.n} economies, median economy $${got.median.toFixed(2)}, bands ${got.bands.join('/')} = the pipeline's`);
}
// need and imports: the share without safe water against imports per person, each against its median (the EU once, its members take
// its place), the four classes, a sample, no class without both values; the exporter note per economy = the pipeline's
await page.selectOption('#flow-map', 'needimp'); await page.waitForTimeout(900);
{
    const vn = validation.need_and_imports_2024;
    const got = await page.evaluate((sample) => {
        const v = window.__STATE.flowMapValues, s = v._split, cls = window.__CONFIG.flowMaps.needimp.classes, D = window.__Data;
        const both = Object.keys(v).filter(k => k[0] !== '_');
        return { s, ids: cls.map(c => c.id), sample: Object.fromEntries(sample.isos.map(iso => [iso, v[iso] ? cls[v[iso].v].id : null])),
            flagged: both.filter(iso => D.exporterNote(iso)).length, both: both.length,
            note: Object.fromEntries(['IND', 'BRA', 'MEX', 'DEU', 'ROU', 'ETH', 'NGA', 'ZAF', 'TUR'].map(iso => [iso, !!D.exporterNote(iso)])),
            colours: { DEU: window.Map3D.groundColor('DEU'), ROU: window.Map3D.groundColor('ROU'), ETH: window.Map3D.groundColor('ETH'), KEN: window.Map3D.groundColor('KEN') },
            want: { eu: cls.find(c => c.id === sample.eu)?.color, first: cls[0].color } };
    }, { isos: Object.keys(vn.sample), eu: vn.eu });
    const legend = (await page.textContent('.lg-land')).replace(/\s+/g, ' ');
    ok(page.url().includes('fm=needimp') && got.s.n === vn.units && Math.abs(got.s.need - vn.median_without_safe_water) < 1e-3 && Math.abs(got.s.pp - vn.median_imports_per_person) < 1e-3
        && got.ids.every((id, i) => got.s.counts[i] === vn.classes[id]) && Object.entries(vn.sample).every(([iso, c]) => got.sample[iso] === c)
        && got.colours.DEU === got.want.eu && got.colours.ROU === got.want.eu && got.colours.ETH === got.want.first && got.colours.KEN === null,
        `Trade flows map, need and imports: ${got.s.n} economies (the EU once), medians ${got.s.need.toFixed(2)}% and $${got.s.pp.toFixed(2)}, classes ${got.s.counts.join('/')} = the pipeline's; EU members take the EU's class`);
    ok(got.both === vn.exporter_note.economies_with_both && got.flagged === vn.exporter_note.flagged && Object.entries(vn.exporter_note.sample).every(([iso, f]) => got.note[iso] === f),
        `need and imports: ${got.flagged} of ${got.both} economies with both values also export the goods (over ${vn.exporter_note.share * 100}% of their imports) = the pipeline's`);
    ok(await page.locator('.lg-quad .lq-cell').count() === 4 && legend.includes(`median $${got.s.pp.toFixed(1)}`) && legend.includes(`median ${got.s.need.toFixed(1)}%`)
        && !/\bgap\b|high need|low need|shortfall/i.test(legend + await page.locator('.lg-land .lg-note').evaluate(n => n.textContent) + await page.locator('#flow-map').textContent()),
        'need and imports: a 2 × 2 key stating both medians; no "gap", "high/low need" or "shortfall" in the legend or the menu');
}
await page.selectOption('#flow-map', 'hhi'); await page.waitForTimeout(700);
ok(!page.url().includes('fm='), 'Trade flows map: back to supplier concentration (the default, not in the link)');
ok(hhi.ground === 'hhi' && hhi.n === vh.economies && Math.abs(hhi.median - vh.median) < 1e-4 && hhi.bands.join() === vh.bands.join()
    && Object.entries(vh.sample).every(([iso, x]) => Math.abs(hhi.sample[iso] - x) < 1e-4) && await page.locator('.lg-land .lg-step').count() === 4 && await page.locator('.lg-land .lg-nodata').count() === 1,
    `Trade flows: the map colours supplier concentration (HHI) = pipeline (${hhi.n} economies, the EU once, median ${hhi.median.toFixed(3)}, bands ${hhi.bands.join('/')})`);
ok(hhi.euSame && Math.abs(hhi.sample.DEU - vh.eu_value) < 1e-4 && hhi.euTop === vh.eu_top_supplier,
    `supplier concentration: the EU is one importer (extra-EU imports, HHI ${vh.eu_value}, largest supplier ${vh.eu_top_supplier}); its 27 members carry its value and colour`);

// Safe water: the need map, no arcs, no wall labels
await lens('water');
ok(await S(() => window.Map3D.groundMode === 'need') && await arcsIn() === 0 && await page.locator('.lbl-wall').count() === 0, 'Safe water lens: need on the ground, no routes, no wall labels');
// circles: the number of people without safely managed drinking water per economy (EU members each); none under the floor
{
    const pc = await S(() => {
        const P = window.__CONFIG.peopleCircles, D = window.__Data, isos = Object.keys(window.__STATE.water);
        const discs = window.Map3D.nodeGroup.children.filter(o => o.userData.iso);
        const drawn = discs.reduce((a, o) => a + D.peopleWithout(o.userData.iso), 0);
        const below = isos.map(i => D.peopleWithout(i)).filter(v => v != null && v < P.min);
        return { n: discs.length, drawn, below: below.reduce((a, v) => a + v, 0), nBelow: below.length, keys: document.querySelectorAll('.lg-people .lg-pc svg circle').length,
            floor: document.querySelector('.lg-people')?.textContent.includes('none under 1 million'), eu: discs.some(o => window.__STATE.countries[o.userData.iso]?.eu) };
    });
    const tot = validation.people_without_2024.total;
    ok(pc.n > 50 && Math.abs(pc.drawn + pc.below - tot) / tot < 1e-6 && pc.keys === 2 && pc.floor && pc.eu,
        `Safe water: ${pc.n} circles for ${(pc.drawn / 1e9).toFixed(3)} billion people without safely managed water; with the ${pc.nBelow} economies under 1 million (${(pc.below / 1e6).toFixed(1)} million) = the pipeline's ${(tot / 1e9).toFixed(3)} billion; size key with two sizes and the floor (keys ${pc.keys}, floor ${pc.floor}, EU members drawn ${pc.eu})`);
    const tip = await S(() => { window.App.showTooltip({ type: 'country', iso: 'ETH' }, { clientX: 40, clientY: 40 }); const t = document.getElementById('tooltip').textContent.replace(/\s+/g, ' '); window.App.showTooltip(null); return t; });
    ok(/People without it\s*\d/.test(tip), `Safe water tooltip: the number of people ("${(tip.match(/People without it[^A-Z]*/) || [''])[0].trim()}")`);
}

await lens('tariffs');
ok(await S(() => window.__STATE.view === '2d' && window.Map3D.groundMode === 'tariff'), 'switching back to the Tariffs lens keeps the flat map');
// Tariffs, Colour "Against its average for all goods": the difference in points, diverging bands, tm= in the link (= pipeline)
{
    const MV = validation.mfn_vs_all_goods;
    ok(await page.locator('#tariff-map-fld').isVisible() && await page.locator('#tariff-map option').count() === 2, 'Tariffs: a Colour field with two options');
    await page.selectOption('#tariff-map', 'vsall'); await page.waitForTimeout(700);
    const vs = await S(() => {
        const D = window.__Data, eu = Object.keys(window.__STATE.countries).filter(i => window.__STATE.countries[i].eu && window.__STATE.vsAllValues[i] != null);
        return { mode: window.Map3D.groundMode, bands: D.vsAllBands(), sample: Object.fromEntries(['ETH', 'KEN', 'NGA', 'IND', 'BRA', 'USA', 'CHN', 'DEU'].map(i => [i, D.mfnVsAll(i)?.diff])),
            euSame: eu.length === 27 && eu.every(i => window.__STATE.vsAllValues[i] === window.__STATE.vsAllValues.DEU && window.Map3D.groundColor(i) === window.Map3D.groundColor('DEU')),
            note: [...document.querySelectorAll('#legend-content .lg-note')].map(n => n.textContent).join(' '), steps: document.querySelectorAll('#legend-content .lg-step').length };
    });
    // the browser rounds the unrounded difference to one decimal; the sample's average is rounded to two (China: 4.2725 -> 4.27, so -3.15 vs -3.1)
    const sampleOk = Object.entries(MV.sample).every(([i, [avg, , all]]) => Math.abs(vs.sample[i] - (avg - all)) < 0.0551);
    ok(vs.mode === 'vsall' && page.url().includes('tm=vsall') && JSON.stringify(vs.bands) === JSON.stringify(MV.bands) && sampleOk && vs.euSame && vs.steps === 6
        && /says nothing about why/.test(vs.note) && /positive number means these goods are taxed more/.test(vs.note),
        `Tariffs against all goods: bands ${vs.bands.join('/')} (the EU once) = pipeline, sample = pipeline, the 27 EU members carry the EU's value, the (i) says what is compared, tm=vsall (mode ${vs.mode}, EU ${vs.euSame}, steps ${vs.steps}, sample ${sampleOk}, note ${/says nothing about why/.test(vs.note)}, ${page.url().split('#')[1]})`);
    const tip = await S(() => { window.App.showTooltip({ type: 'country', iso: 'ETH' }, { clientX: 40, clientY: 40 }); const t = document.getElementById('tooltip').textContent.replace(/\s+/g, ' '); window.App.showTooltip(null); return t; });
    ok(tip.includes('5.7 points below its average for all goods (17.2%, 2021)'), 'Tariffs against all goods: the tooltip reuses the profile sentence (Ethiopia: 5.7 points below its average for all goods)');
    await page.selectOption('#tariff-map', 'mfn'); await page.waitForTimeout(700);
    ok(!page.url().includes('tm=') && await S(() => window.Map3D.groundMode === 'tariff'), 'Tariffs: back to the MFN rate (the default, not in the link)');
}

// One number per economy and year: the Tariffs map shows the profile's rate (tariffs.json) for the default year (the latest-available
// snapshot) and for the year of each economy's latest schedule; the annual WITS file fills the earlier years only (Data.computeMapTariffView)
{
    const view = async (y) => {
        await page.evaluate((year) => window.App.setYear(year), y); await page.waitForTimeout(900);
        return S(() => {
            const D = window.__Data, st = window.__STATE, prof = (iso) => D.tariffFor(iso, st.tariffs[iso]?.MFN ? 'MFN' : 'MFN_old');
            const isos = Object.keys(st.countries), val = (o) => (o ? Math.round(o.value * 1e6) / 1e6 : null);
            return { year: st.year, snapshot: st.mapTariffUsesSnapshot,
                // default year: map = the comparable profile figure (tariffView) for every economy, old schedules included as no data
                offDefault: isos.filter(iso => val(st.mapTariffView[iso]) !== val(st.tariffView[iso])),
                // the year of an economy's latest schedule: map = the profile's rate
                latest: isos.filter(iso => D.latestTariffYear(iso) === st.year).map(iso => [iso, val(st.mapTariffView[iso]), val(prof(iso))]),
                drawn: Object.keys(st.mapTariffView), old: ['TKM', 'ERI', 'DJI'].filter(iso => st.mapTariffView[iso] || st.tariffView[iso]) };
        });
    };
    const d = await view(2024), y23 = await view(2023), y21 = await view(2021), y14 = await view(2014), y12 = await view(2012);
    const latestOk = (v) => v.latest.length > 0 && v.latest.every(([, m, p]) => m === p);
    const none = (v, isos) => isos.every(iso => !v.drawn.includes(iso));
    const tip = await S(() => { window.App.showTooltip({ type: 'country', iso: 'MYT' }, { clientX: 40, clientY: 40 }); const t = document.getElementById('tooltip').textContent.replace(/\s+/g, ' '); window.App.showTooltip(null); return t; });
    await view(2023);
    const tipChe = await S(() => { window.App.showTooltip({ type: 'country', iso: 'CHE' }, { clientX: 40, clientY: 40 }); const t = document.getElementById('tooltip').textContent.replace(/\s+/g, ' '); window.App.showTooltip(null); return t; });
    await view(2024);
    const srb = y21.latest.find(([iso]) => iso === 'SRB');
    ok(d.snapshot && d.offDefault.length === 0 && d.old.length === 0,
        `Tariffs map, default year: the map's value = the profile's for every economy (${d.drawn.length} drawn, ${d.offDefault.length} off); the schedules before 2015 are no data on the map and in the rankings`);
    ok(!y23.snapshot && latestOk(y23) && latestOk(y21) && latestOk(y14) && srb && srb[1] === srb[2] && none(y23, ['FSM', 'GIB', 'KIR', 'SOM']) && none(y21, ['FSM', 'GIB', 'KIR'])
        && y12.drawn.includes('MYT') && none(y14, ['MYT']) && /Its latest rates, as in its profile/.test(tipChe) && /MFN tariff \(2012\)/.test(tip),
        `Tariffs map, the year of each economy's latest rates = its profile (2023: ${y23.latest.length}, 2021: ${y21.latest.length} incl. Serbia ${srb?.[1]}%, 2014: ${y14.latest.length} incl. Djibouti's old schedule); `
        + 'no economy without rates of its own (FSM, GIB, KIR, SOM) except Mayotte before 2014; the tooltip says so');
}

// Data corrections (scripts/process_wwt.py, docs/METHODOLOGY.md "Data corrections"; what each rule touched: validation.json)
{
    const DC = validation.data_corrections;
    await S(() => window.__Data.loadTrend());
    const dc = await S(() => {
        const st = window.__STATE, C = window.__CONFIG, D = window.__Data, yi = (y) => C.years.indexOf(y), n = st.products.hs.length;
        const sumY = (iso, k, y) => { const r = st.trend[iso]; return r ? r[k].slice(yi(y) * n, (yi(y) + 1) * n).reduce((a, v) => a + v, 0) : 0; };
        return { ship: C.shipRegistry, minYear: C.tariffMinYear, srb: st.tariffs.SRB?.MFN?.year, srbView: !!st.tariffView.SRB, myt: !!st.tariffs.MYT,
            old: Object.fromEntries(['TKM', 'ERI', 'DJI'].map(i => [i, [st.tariffs[i]?.MFN_old?.year ?? null, !!st.tariffs[i]?.MFN, !!st.tariffView[i]]])),
            pp: Object.fromEntries(['MHL', 'LBR', 'BLR', 'IRN'].map(i => [i, [D.perPerson(i), D.ppYearsOf(i).join()]])),
            prk: [2018, 2024].map(y => sumY('PRK', 1, y)), sdn2010: sumY('SDN', 0, 2010), tls2013: sumY('TLS', 1, 2013),
            sids: Object.values(st.countries).filter(c => c.sids).length, bhr: st.countries.BHR?.sids,
            cafTca: (st.flowsByYear[2024] || []).some(([e, i]) => e === 'TCA' && i === 'CAF') };
    });
    ok(JSON.stringify(dc.ship) === JSON.stringify(Object.keys(DC.ship_registry)) && dc.minYear === DC.tariffs.min_year && dc.srb === DC.tariffs.serbia_mfn && dc.srbView && !dc.myt
        && Object.entries(dc.old).every(([i, [y, mfn, view]]) => y === DC.tariffs.older[i] && !mfn && !view),
        `data corrections: Serbia's tariff read (WITS 891, ${dc.srb}); Mayotte has none of its own; schedules before ${dc.minYear} (${Object.entries(dc.old).map(([i, [y]]) => `${i} ${y}`).join(', ')}) kept for the profile only; CONFIG = pipeline`);
    ok(dc.pp.MHL[0] === null && dc.pp.LBR[0] === null && dc.pp.BLR[0] === null && dc.pp.IRN[1] === '2022,2023' && dc.prk.every(v => v === 0) && dc.sdn2010 > 0
        && dc.tls2013 < 3e6 && !dc.cafTca && dc.sids === DC.sids_extra.sids_after && dc.bhr,
        `data corrections: no imports per person for the ship registries and Belarus (no year left), Iran over 2022-2023; no exports from the DPRK from 2018; Sudan's 2010 imports ${Math.round(dc.sdn2010 / 1e6)}M; Timor-Leste's 2013 exports ${Math.round(dc.tls2013 / 1e3)}K; no Turks and Caicos → Central African Republic route in 2024; ${dc.sids} SIDS (= pipeline)`);
    const profile = async (iso) => {
        await page.evaluate((i) => window.App.focusCountry(i), iso); await page.waitForTimeout(1200);
        return S(() => ({ text: document.getElementById('panel-body').textContent.replace(/\s+/g, ' '), none: document.querySelectorAll('.si-trend .trend-none').length }));
    };
    const tkm = await profile('TKM'), blr = await profile('BLR'), irq = await profile('IRQ'), sdn = await profile('SDN');
    const lbr = (await profile('LBR')).text;
    await S(() => window.App.focusCountry(null)); await page.waitForTimeout(600);
    ok(tkm.text.includes('MFN rates of 2002') && tkm.text.includes('Rates of 2002, from before 2015: not used in comparisons or estimates'),
        'Turkmenistan\'s profile: its 2002 schedule with its year, "Rates of 2002, from before 2015: not used in comparisons or estimates"');
    // names in running text take the article where UN editorial practice gives one (Data.nameIn); labels keep the bare official name
    const nm = await S(() => { const D = window.__Data; return [D.nameIn('RUS'), D.nameIn('USA', true), D.nameIn('IRN'), D.nameIn('NLD'), D.nameIn('ETH'), D.nameIn('TCA'), D.nameIn('EU', true), D.name('RUS')]; });
    ok(JSON.stringify(nm) === JSON.stringify(['the Russian Federation', 'The United States of America', 'Iran (Islamic Republic of)', 'Netherlands (Kingdom of the)', 'Ethiopia',
        'the Turks and Caicos Islands', 'The European Union', 'Russian Federation']), `names in sentences: ${nm.slice(0, 3).join(', ')}, …; labels bare (${nm[7]})`);
    ok(blr.none === 3 && blr.text.includes('In 2022, 2023 and 2024 neither Belarus nor the Russian Federation') && blr.text.includes('Neither side reported: 2022, 2023 and 2024'),
        `Belarus's Over time: 2022-2024 hatched (${blr.none}) with the key "Neither side reported" and one sentence`);
    ok(irq.text.includes('Its own report for 2022, 2023 and 2024 is much lower than its partners\' reports of the same trade; its imports may be understated'),
        'Iraq\'s profile: its own report far below its partners\' (2022-2024), one sentence');
    ok(sdn.text.includes('2010 and 2011 include what is now South Sudan (independent on 9 July 2011)'), 'Sudan\'s profile: 2010 and 2011 include what is now South Sudan');
    ok(lbr.includes('Its recorded imports include equipment delivered to ships registered there, so imports per person are not shown'),
        'Liberia\'s profile: ship-registry deliveries, imports per person not shown');
    await lens('flows');      // a route's history belongs to Trade flows
    await page.evaluate(() => window.App.openPair({ exp: 'RUS', imp: 'BLR' }));
    await page.waitForSelector('#pair-share', { timeout: 15000 }); await page.waitForTimeout(400);
    const pn = await S(() => ({ none: [...document.querySelectorAll('.pair-none')].map(r => +r.dataset.year), key: document.querySelector('.pair-key')?.textContent || '' }));
    await page.evaluate(() => window.App.openPair(null)); await page.waitForTimeout(500);
    await lens('tariffs');
    ok(pn.none.join() === '2022,2023,2024' && pn.key.includes('Neither side reported (2022, 2023 and 2024)'),
        `Russian Federation → Belarus: ${pn.none.join(', ')} marked "Neither side reported" in the route's history`);
}

await page.selectOption('#product-select', 'filtration'); await page.waitForTimeout(500);
ok(page.url().includes('p=filtration'), 'deep link records product');
await S(() => window.App.setRegion('Europe')); await page.waitForTimeout(1500);
ok(await page.textContent('#panel-country-name') === 'Europe' && await page.getByRole('button', { name: 'Clear region' }).isVisible(), 'legacy region scope appears in the profile and can be cleared');
await page.evaluate(year => window.App.setYear(Number(year)), '2012');
await page.waitForFunction(() => location.hash.includes('y=2012'), null, { timeout: 8000 }).catch(() => {});
ok(page.url().includes('y=2012'), 'year select: ' + page.url().split('#')[1]);
await page.getByRole('button', { name: 'Clear region' }).click();
await page.selectOption('#product-select', 'all');
await page.evaluate(year => window.App.setYear(Number(year)), '2024'); await page.waitForTimeout(800);
{
    const camera = () => S(() => {
        const { camera, controls } = window.Map3D;
        return { zoom: camera.zoom, x: controls.target.x, z: controls.target.z };
    });
    await page.click('#view-reset');
    await page.waitForFunction(() => window.Map3D.camera.zoom === 1);
    const center = await camera();
    const map = await page.locator('#map-container').boundingBox();
    const x = map.x + map.width / 2, y = map.y + map.height / 2;
    const pan = async (dx) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y, { steps: 6 });
        await page.mouse.up();
    };
    await page.click('#view-zoom-out');
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 600);
    await pan(150);
    ok(await camera().then(c => c.zoom === 1 && Math.abs(c.x - center.x) < 0.01 && Math.abs(c.z - center.z) < 0.01),
        'the single world remains centered at the 1× zoom floor');
    await page.click('#view-reset');
    await page.waitForFunction(() => Math.abs(window.Map3D.controls.target.x) < 0.01);
    await page.click('#view-zoom-in'); await page.click('#view-zoom-in');
    await pan(-150);
    const panned = await camera();
    ok(panned.zoom > 1 && panned.x > 0, 'zooming in allows horizontal panning');
    await page.click('#view-reset');
    await page.waitForFunction(() => window.Map3D.camera.zoom === 1);
    ok(await camera().then(c => Math.abs(c.x - center.x) < 0.01 && Math.abs(c.z - center.z) < 0.01), 'Reset restores the full world at 1×');
}

// Names: the official UN (M49) ones, on map labels too; the search finds them without accents or curly apostrophes
ok(await S(() => { const c = window.__STATE.countries; return c.COD.name === 'Democratic Republic of the Congo' && c.USA.name === 'United States of America'
    && c.TWN.name === 'China, Taiwan Province of' && Object.values(c).every(x => x.short === x.name); }), 'names: official UN (M49) names everywhere, map labels included');
await page.click('#scope-toggle');
ok(await page.locator('#scope-popover #search-input').isVisible() && await page.getByRole('group', { name: 'Regions' }).isVisible()
    && await page.getByRole('group', { name: 'Countries and territories' }).isVisible(),
    'the scope dropdown includes search, regions and countries');
ok((await page.locator('#search-list > [role="option"]').first().textContent()).trim() === 'World',
    'World is a standalone option before the Regions group');
await page.getByRole('option', { name: 'Africa', exact: true }).click();
await page.waitForURL(/r=Africa/);
ok(await page.textContent('#scope-value') === 'Africa', 'selecting a region updates the scope');
await page.click('#scope-toggle');
await page.fill('#search-input', 'World');
await page.locator('#search-input').press('Enter');
await page.waitForURL(/r=Global/);
await page.click('#scope-toggle');
await page.fill('#search-input', "cote d'iv");
await page.waitForTimeout(200);
ok(/Côte d’Ivoire/.test(await page.textContent('#search-list')), 'search finds "Côte d’Ivoire" typed as "cote d\'iv"');
await page.fill('#search-input', '');

// Find an economy → its profile and animated routes; imports or exports on any map lens
await page.fill('#search-input', 'Ken');
await page.waitForTimeout(200);
ok(/Kenya/.test(await page.textContent('#search-list')), 'search lists Kenya for "Ken"');
await page.locator('#search-input').press('Enter');
await page.waitForTimeout(1200);
ok(await page.textContent('#panel-country-name') === 'Kenya' && page.url().includes('c=KEN'), 'search opens Kenya\'s profile (c=KEN)');
const animatedRoutes = page.locator('.map3d-flow-motion path');
const routeCount = () => S(() => window.Map3D.arcObjects.length);
const waitForRoutes = (end) => page.waitForFunction((end) => {
    const paths = [...document.querySelectorAll('.map3d-flow-motion path')];
    return paths.length > 0 && paths.every(path => path.dataset[end] === 'KEN' && path.hasAttribute('d')
        && path.getAnimations().some(a => a.playState === 'running'));
}, end);
// No bilateral duty claims: the Tariffs map draws no routes, also with an economy focused (one MFN rate per importer)
ok(await routeCount() === 0 && await animatedRoutes.count() === 0 && !await page.isVisible('#dir-group'),
    'the Tariffs map draws no routes with Kenya focused, and hides the imports/exports switch');
await lens('flows');
await waitForRoutes('importer');
ok(await page.isVisible('#dir-group') && await animatedRoutes.count() > 0 && await animatedRoutes.count() === await routeCount()
    && await animatedRoutes.evaluateAll(paths => paths.every(path => path.dataset.importer === 'KEN'
        && /^#[0-9a-f]{6}$/.test(path.getAttribute('stroke')) && path.getAnimations().some(a => a.playState === 'running'))),
    'Every visible route into Kenya carries moving dashes (in its route-class colour) on the Trade flows map');
await page.click('#dir-group [data-dir="exp"]');
await waitForRoutes('exporter');
ok(page.url().includes('fd=exp') && await animatedRoutes.count() > 0
    && await animatedRoutes.evaluateAll(paths => paths.every(path => path.dataset.exporter === 'KEN')),
    'Switching to exports animates routes out of Kenya and records direction in the link');
// A route's tooltip: trade value only, no duty per route
{
    const tip = await S(() => {
        const f = window.Map3D.arcObjects[0].flow;
        const el = document.createElement('div');
        window.App._routeTip(el, f, { clientX: 10, clientY: 10 });
        return el.textContent.replace(/\s+/g, ' ');
    });
    ok(/Trade value/.test(tip) && !/duty/i.test(tip), `a route's tooltip shows its trade value and no duty ("${tip.trim().slice(0, 80)}…")`);
}
// Trade access in Kenya's profile: supplier concentration, then what no MFN tariff would save (= its estimated duties); the
// experimental measures hidden, so the section is not labelled experimental
await page.click('#profile-shortcut-access'); await page.waitForTimeout(1500);
// the concentration trend needs every year's flows: only on request (a button, checked below), so the map views load one year
ok(await page.locator('[data-load-years]').count() === 1, 'Trade access: the 2010-2024 concentration trend waits for a click');
const acc = await S(() => ({ rows: document.querySelectorAll('.acc-row').length, save: document.querySelector('.acc-save strong')?.textContent,
    duty: window.__Data.countryTotals('KEN').duty, sim: !!document.querySelector('#panel-body input[type="range"]'),
    label: document.querySelector('#profile-shortcut-access').textContent.trim(), exp: !!document.querySelector('#profile-detail .lg-exp') }));
ok(acc.rows === 2 && acc.save === fmtD(acc.duty) && !acc.sim && acc.label === 'Trade Access' && !acc.exp,
    `Trade Access (not experimental with the experimental measures hidden): supplier concentration; without the MFN tariff Kenya's importers save ${acc.save} = its estimated duties; no simulator`);
await page.click('#profile-shortcut-access'); await page.waitForTimeout(300);
await page.click('#dir-group [data-dir="imp"]');
await page.click('#panel-close-btn'); await page.waitForTimeout(500);
ok(await page.textContent('#panel-country-name') === 'World', 'closing the economy gives the world profile back');
await lens('tariffs');
ok(await page.textContent('#panel-vs-all') === String(validation.mfn_vs_all_goods.above)
    && (await page.textContent('.profile-vsall')).includes(`of the ${validation.mfn_vs_all_goods.units} economies with both rates`),
    `World profile: ${validation.mfn_vs_all_goods.above} of the ${validation.mfn_vs_all_goods.units} economies tax this equipment above their own MFN average for all goods (= pipeline)`);

// Country profile
await S(() => window.App.focusCountry('ETH'));
await page.waitForTimeout(1500);
ok(await page.textContent('#panel-country-name') === 'Ethiopia', 'profile opens for Ethiopia');
const profileSection = (section) => page.locator(`[data-profile-section="${section}"]`);
ok((await page.textContent('#panel-country-meta')).includes('Africa | 2024')
    && await page.locator('.profile-trade-cards .profile-trade-card').count() === 2
    && await page.locator('.profile-tariff-figure .profile-figure-rank').isVisible()
    && await page.locator('.panel-country-name-row #panel-close-btn').isVisible()
    && await page.locator('.panel-country-meta-row').getByRole('button', { name: 'Download country data (CSV)' }).isVisible()
    && await page.locator('[data-profile-section]').count() === 7
    && await profileSection('trend').getAttribute('aria-expanded') === 'true',
    'the country overview has a region and year row, close and CSV icons, and three summary cards');
await profileSection('duties').click();
ok(await page.getByRole('table', { name: 'Imports by supplier' }).isVisible()
    && !/duty|per \$100/i.test(await page.getByRole('table', { name: 'Imports by supplier' }).textContent()),
    'the Import duties shortcut opens the suppliers with their trade value only (no duty per supplier)');
ok(/11\.5%/.test(await page.textContent('#panel-body')), 'profile shows the tariff');
{
    const ty = await S(() => window.__STATE.tariffs.ETH.MFN.year);
    ok((await page.textContent('.profile-tariff-figure')).includes(`MFN rates of ${ty}, the latest available`),
        `the tariff card says the year of its rates in words ("MFN rates of ${ty}, the latest available")`);
    // MFN on these goods against the economy's average for all goods (WDI) = the pipeline; the world's count, the EU once
    const vs = validation.mfn_vs_all_goods, eth = vs.sample.ETH;
    const want = `${Math.abs(eth[0] - eth[2]).toFixed(1)} points ${eth[0] > eth[2] ? 'above' : 'below'} its average for all goods (${eth[2].toFixed(1)}%, ${eth[3]})`;
    const cnt = await S(() => window.__Data.mfnVsAllCount());
    ok((await page.textContent('.profile-tariff-figure')).includes(want) && cnt.n === vs.units && cnt.above === vs.above && cnt.below === vs.below,
        `against all goods: Ethiopia "${want}"; ${cnt.above} of ${cnt.n} economies above their own average (pipeline ${vs.above} of ${vs.units}, the EU once)`);
}
ok(await page.getByText('Includes mirror data', { exact: true }).isVisible(), 'Ethiopia’s imports card flags mirror data');
await profileSection('comparison').click();
ok(!await page.getByRole('table', { name: 'Imports by supplier' }).isVisible(),
    'opening Tariff Comparison closes Import Duties');
{
    const body = (await page.textContent('#panel-body')).replace(/\s+/g, ' ');
    ok(/MFN tariff compared/.test(body) && /Highest-need economies \(median\)/.test(body) && /Least developed countries \(median\)/.test(body) && body.includes(`World (median) ${validation.people_without_2024.median_tariff_eu_once.toFixed(1)}%`),
        'profile compares the tariff with its region, the highest-need economies, the LDCs and the world (EU once)');
}
await profileSection('water').click();
ok(/million people/.test(await page.textContent('#profile-detail')), 'profile: people without safely managed drinking water');
await page.screenshot({ path: path.join(OUT, 'i1-ethiopia.png') });
await profileSection('trend').click();
await page.waitForSelector('#panel-body .si-trend', { timeout: 10000 });
ok(/known only from the exporters' reports/.test((await page.textContent('#profile-detail')).replace(/\s+/g, ' ')),
    'the trend explains which of Ethiopia’s 2024 imports use mirror data');
ok(trendRequests === 1, `trend.json loaded once (${trendRequests} request)`);
ok(flowYears.size < 15, `the map views do not load every year (${flowYears.size} of 15 flows files so far)`);
// …and on request the Trade access section draws supplier concentration 2010-2024 (all years fetched)
await profileSection('access').click(); await page.waitForTimeout(1200);
await page.click('[data-load-years]');
await page.waitForSelector('.acc-trend svg path.acc-hhi', { timeout: 30000 }).catch(() => {});
ok(await page.locator('.acc-trend svg path.acc-hhi').count() === 1 && /Largest supplier:/.test(await page.textContent('.acc-trend')) && flowYears.size === 15,
    'Trade access: supplier concentration 2010-2024 (HHI and the largest supplier share), with who led at each end');
await profileSection('trend').click(); await page.waitForTimeout(300);
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#panel-export-btn')]);
const f = path.join(OUT, await dl.suggestedFilename());
await dl.saveAs(f);
const csv = fs.readFileSync(f, 'utf8');
ok(csv.split('\n').length > 50 && /^2010,/m.test(csv) && /^2024,/m.test(csv), `country CSV covers all years (${csv.split('\n').length} rows)`);
{
    // the rate's year beside the rate; a schedule from before 2015 in columns of its own (blank here)
    const cells = (l) => { const out = [''], q = { on: false }; for (const ch of l) { if (ch === '"') q.on = !q.on; else if (ch === ',' && !q.on) out.push(''); else out[out.length - 1] += ch; } return out; };
    const lines = csv.split('\n').filter(l => l && !/^\W*#/.test(l)), head = cells(lines[0].replace(/^\ufeff/, ''));
    const yi = head.indexOf('mfn_tariff_year'), ti = head.indexOf('mfn_tariff_pct');
    const withRate = lines.slice(1).map(cells).filter(c => c[ti] && c[ti] !== '');
    ok(yi === ti + 1 && head.includes('mfn_old_schedule_pct') && head.includes('mfn_old_schedule_year') && withRate.length > 0 && withRate.every(c => c[yi] === '2021'),
        `country CSV: mfn_tariff_year beside mfn_tariff_pct (Ethiopia's 2021 rates on ${withRate.length} rows), old-schedule columns present`);
}

// The precomputed trend must equal the sums of the per-year flow files (all goods and a single HS code)
const trendDiffs = await S(async () => {
    const D = window.__Data, St = window.__STATE;
    await D.loadTrend();
    const all = D.productIndices('all'), one = D.productIndices('842121');
    const diffs = [];
    for (const [yi, y] of St.products.years.entries()) {
        const raw = await D.loadYear(y);
        for (const iso of ['ETH', 'CAN', 'USA', 'CHN', 'DEU']) {
            const sum = { all: { imp: 0, exp: 0 }, one: { imp: 0, exp: 0 } };
            for (const [e, i, vals] of raw) {
                const v = vals.reduce((a, b) => a + b, 0);
                if (i === iso) { sum.all.imp += v; sum.one.imp += vals[one[0]]; }
                if (e === iso) { sum.all.exp += v; sum.one.exp += vals[one[0]]; }
            }
            const a = D.trendOf(iso, all)[yi], b = D.trendOf(iso, one)[yi];
            if (a.imp !== sum.all.imp || a.exp !== sum.all.exp || b.imp !== sum.one.imp || b.exp !== sum.one.exp) diffs.push(`${iso} ${y}`);
        }
    }
    return diffs;
});
ok(trendDiffs.length === 0, `trend.json equals the flows sums for ETH CAN USA CHN DEU x 15 years${trendDiffs.length ? ': ' + trendDiffs.join(', ') : ''}`);
await page.click('#panel-close-btn');
await page.click('#export-btn');
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#export-menu [data-export="countries"]')]);
await dl2.saveAs(path.join(OUT, await dl2.suggestedFilename()));
{
    const rows = fs.readFileSync(path.join(OUT, await dl2.suggestedFilename()), 'utf8').split('\n').filter(l => !/^\W*#/.test(l));
    const head = rows[0].replace(/^\ufeff/, '').split(','), col = (r, k) => r.split(',')[head.indexOf(k)];
    const tkm = rows.find(r => r.startsWith('TKM,')), ken = rows.find(r => r.startsWith('KEN,'));
    ok(tkm && col(tkm, 'mfn_tariff_pct') === '' && col(tkm, 'mfn_old_schedule_year') === '2002' && col(tkm, 'mfn_old_schedule_pct') === '0.00'
        && ken && col(ken, 'mfn_old_schedule_pct') === '' && col(ken, 'mfn_year') !== '',
        `countries CSV: an old schedule in its own columns (Turkmenistan ${tkm && col(tkm, 'mfn_old_schedule_pct')}%, ${tkm && col(tkm, 'mfn_old_schedule_year')}), mfn_tariff_pct blank for it`);
}
await page.click('#export-btn');
const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('#export-menu [data-export="png"]')]);
const pngPath = path.join(OUT, 'export-' + await dl3.suggestedFilename());
await dl3.saveAs(pngPath);
ok(fs.statSync(pngPath).size > 100000, `PNG export written (${Math.round(fs.statSync(pngPath).size / 1024)} KB)`);

// Hover picking on the tariff map
await page.click('#view-reset');
await page.waitForFunction(() => {
    const { camera, controls, ground } = window.Map3D;
    return camera.zoom === 1 && Math.abs(controls.target.x) < 0.01
        && Math.abs(controls.target.z - ground.position.z) < 0.01;
});
{
    const box = await page.locator('#map-container').boundingBox();
    const sp = await S(() => window.Map3D.screenOf('TCD'));
    await page.mouse.move(box.x + sp.x, box.y + sp.y + 4);
    await page.waitForFunction(() => document.querySelector('#tooltip .tt-title')?.textContent === 'Chad'
        && getComputedStyle(document.getElementById('tooltip')).display !== 'none');
    const tt = await page.textContent('#tooltip');
    ok(await S(() => getComputedStyle(document.getElementById('tooltip')).display !== 'none') && /Chad/.test(tt), 'tooltip picks the right country (Chad)');
    await page.screenshot({ path: path.join(OUT, 'i2-hover.png') });
    await page.mouse.move(5, 5);
}

// ── The other views ──
// Over time: the race of suppliers to the highest-need economies (every year's flows load on first use)
await tab('race');
await page.waitForSelector('#race-svg g.rb', { timeout: 30000 });
await page.waitForTimeout(800);
{
    const r = await S(() => ({ n: document.querySelectorAll('#race-svg g.rb').length, head: document.getElementById('race-head').textContent.replace(/\s+/g, ' '),
        first: document.querySelector('#race-svg g.rb .rb-n')?.textContent }));
    ok(r.n === 10 && /imports/.test(r.head) && /Largest supplier: China/.test(r.head) && page.url().includes('t=race'),
        'Trends: 10 bars and a summary of the selected year');
}
await page.click('#race-who [data-race="buyers"]'); await page.waitForTimeout(800);
ok(page.url().includes('rw=buyers') && /largest buyer:/i.test(await page.textContent('#race-head')), 'Trends: buyers');
await page.click('#race-who [data-race="suppliers"]');
await page.evaluate(year => window.App.setYear(Number(year)), '2012'); await page.waitForTimeout(1500);
ok(/2012/.test(await page.textContent('#race-svg .race-year')), 'Over time follows the year');
await page.evaluate(year => window.App.setYear(Number(year)), '2024'); await page.waitForTimeout(800);

// Compare: one bubble per economy with both figures; the high need · high tariff corner
await tab('compare');
{
    const c = await S(() => ({ n: document.querySelectorAll('#cmp-svg circle.cmp-b').length, hh: document.querySelectorAll('#cmp-svg circle.cmp-b.hh').length }));
    ok(c.n === validation.tariff_gap_sensitivity.eu_once.n && c.hh === 26 && await page.locator('#cmp-svg circle.cmp-b[data-iso="EU"]').count() === 1 && /^26 economies combine/.test(await page.textContent('#cmp-head h2')),
        `Compare: ${c.n} bubbles (one per economy, the EU as one), ${c.hh} in the corner, counted in the headline`);
    const hit = await page.locator('#cmp-svg circle.cmp-b[data-iso="ETH"]').boundingBox();
    await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2);
    await page.waitForTimeout(300);
    ok(await page.isVisible('#cmp-tip') && /Ethiopia/.test(await page.textContent('#cmp-tip')) && /11\.5%/.test(await page.textContent('#cmp-tip')), 'Compare: a bubble shows its numbers');
    await page.mouse.click(hit.x + hit.width / 2, hit.y + hit.height / 2);
    await page.waitForTimeout(800);
    ok(page.url().includes('c=ETH') && await page.textContent('#panel-country-name') === 'Ethiopia', 'Compare: a click opens the profile');
    await page.click('#bubble-group [data-bubble="imports"]'); await page.waitForTimeout(500);
    ok(page.url().includes('b=imports'), 'Compare: bubble size = imports');
    const fill = (iso) => S(`getComputedStyle(document.querySelector('#cmp-svg circle.cmp-b[data-iso="${iso}"]')).fill`);
    await page.click('#color-group [data-color="dev"]'); await page.waitForTimeout(1200);
    ok(await fill('ETH') === 'rgb(11, 79, 73)' && await fill('USA') === 'rgb(79, 179, 169)' && await fill('IND') === 'rgb(31, 138, 128)'
        && /Developed.*Developing.*Least developed/.test(await page.textContent('#cmp-colors')) && page.url().includes('cb=dev'),
        'Compare: bubble colour = development level (developed, developing, least developed), with its key');
    await page.click('#color-group [data-color="region"]'); await page.waitForTimeout(1200);
    ok(await fill('ETH') === 'rgb(163, 95, 42)' && await fill('USA') === 'rgb(137, 174, 55)' && /Africa.*Americas.*Asia.*Europe.*Oceania/.test(await page.textContent('#cmp-colors')),
        'Compare: bubble colour = region');
    // every economy has a region: those UNCTAD's classification leaves out take their UN M49 continent (scripts/m49_regions.py)
    const noRegion = await S(() => window.__Data.burden().pts.filter(p => !window.__STATE.countries[p.iso]?.region).length);
    ok(noRegion === 0 && validation.countries_without_region.length === 0 && await fill('STP') === 'rgb(163, 95, 42)' && await fill('TON') === 'rgb(16, 177, 202)'
        && !/No region recorded/.test(await page.textContent('#cmp-colors')),
        'Compare: every bubble has a region (Sao Tome and Principe in Africa, Tonga in Oceania), none grey');
    await page.click('#color-group [data-color="tariff"]'); await page.waitForTimeout(300);
    ok(!page.url().includes('cb=') && /MFN tariff/.test(await page.textContent('#cmp-colors')) && (await page.textContent('#cmp-svg')).includes(`median tariff ${validation.people_without_2024.median_tariff_eu_once.toFixed(1)}%`), 'Compare: back to the tariff colours');
    ok(!(await page.$('#cchart-group')), 'Compare: one chart (need against tariff); no gravity model');
    await page.click('#panel-close-btn'); await page.waitForTimeout(300);
}

// An old link (before the lenses) opens on the matching lens
await Promise.all([page.waitForEvent('load'), S(() => { location.hash = 'y=2024&p=all&d=MFN&r=Global&f=top'; })]);
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
await page.waitForTimeout(800);
ok(await S(() => window.__STATE.lens === 'flows' && window.__STATE.group === 'need' && window.__STATE.filteredFlows.every(f => window.__Groups.members('need').has(f.importer)))
    && await arcsIn() === 20, 'old link f=top opens Trade flows on the highest-need group: the 20 largest routes into its members');
await Promise.all([page.waitForEvent('load'), S(() => { location.hash = 'y=2024&p=all&r=Global&l=flows&fi=high'; })]);
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
await page.waitForTimeout(800);
ok(await S(() => window.__STATE.group === 'need') && page.url().includes('g=need') && !page.url().includes('fi='),
    'old link fi=high (the withdrawn Highest-need importers switch) opens the highest-need group, written as g=need');
// A link to a hidden experimental measure opens the default one (supplier concentration); a member's profile says the EU's figure is its own
await Promise.all([page.waitForEvent('load'), S(() => { location.hash = 'y=2024&p=all&r=Global&l=flows&fm=intensity&c=DEU'; })]);
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
await page.waitForTimeout(800);
ok(await S(() => window.__STATE.flowMap === 'hhi') && await page.inputValue('#flow-map') === 'hhi' && !page.url().includes('fm='),
    'old link fm=intensity (a hidden experimental measure) opens supplier concentration');
await page.click('#profile-shortcut-access'); await page.waitForTimeout(800);
ok((await page.textContent('#profile-detail')).includes('An EU member: the figure is the EU’s, as one importer buying from outside the EU.'),
    'supplier concentration in an EU member\'s profile (Germany): one line says the figure is the EU\'s');
// A link to the need and imports map comes back to it; a click opens the profile on Safe Water Access, which says where the economy
// stands against both medians in words, and for an economy that also exports the goods, that its imports may understate what it uses
await Promise.all([page.waitForEvent('load'), S(() => { location.hash = 'y=2024&p=all&r=Global&l=flows&fm=needimp'; })]);
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
await page.waitForTimeout(800);
ok(await S(() => window.__STATE.flowMap === 'needimp' && window.Map3D.groundMode === 'hhi' && window.__STATE.flowMapValues?._split) && page.url().includes('fm=needimp')
    && await page.inputValue('#flow-map') === 'needimp', 'deep link: fm=needimp opens the need and imports map and stays in the link');
for (const [iso, cls, exporter] of [['ETH', 'water_above_imports_below', false], ['DEU', 'water_below_imports_above', true]]) {
    await page.evaluate((iso) => window.App.focusCountry(iso), iso); await page.waitForTimeout(1200);
    const words = (await page.textContent('#profile-detail .ni-row')).replace(/\s+/g, ' ');
    const c = await page.evaluate((cls) => window.__CONFIG.flowMaps.needimp.classes.find(c => c.id === cls), cls);
    const want = `Share without safely managed drinking water ${c.water} the median; imports per person ${c.imports} the median`;
    ok(await page.getAttribute('[data-profile-section="water"]', 'aria-expanded') === 'true' && words.includes(want) && words.includes('Imports per person')
        && words.includes('It also exports this equipment') === exporter && !/\bgap\b|high need|low need|shortfall/i.test(words),
        `profile (need and imports): ${iso} opens on Safe Water Access: "${want}"${exporter ? ', and it also exports this equipment' : ''}`);
}
await page.click('#panel-close-btn'); await page.waitForTimeout(500);
await lens('tariffs');

// Economic groups and breakdowns (as in the SHC monitor's picker): the picker lists the regions with their subregions and the
// groups; a group's profile adds up its members (checked against the flows), the EU counted once in its median tariff
await page.click('#scope-toggle'); await page.waitForTimeout(300);
const pickerGroups = await page.locator('#search-list .scope-group').evaluateAll(gs => gs.map(g => g.firstElementChild.textContent));
const subRows = await page.locator('#search-list .scope-sub').count();
ok(pickerGroups.join('|') === 'Regions and subregions|Economic groups|Countries and territories' && subRows === validation.groups.subregions
    && await page.locator('#search-list [role="option"]', { hasText: 'Landlocked developing countries (LLDCs)' }).count() === 1,
    `picker: regions with their ${subRows} subregions, the economic groups, then the economies`);
await page.locator('#search-list [role="option"]', { hasText: 'Least developed countries (LDCs)' }).click(); await page.waitForTimeout(1200);
const ldc = await S(() => {
    const m = window.__Groups.members('ldc');
    const imp = window.__STATE.allFlows.filter(f => m.has(f.importer)).reduce((a, f) => a + f.value, 0);
    return { n: m.size, imp, emph: window.Map3D.emphasis?.size, all: [...m].every(iso => window.__STATE.countries[iso].ldc) };
});
ok(page.url().includes('g=ldc') && await page.textContent('#panel-country-name') === 'Least developed countries (LDCs)' && ldc.all
    && ldc.n === validation.groups.ldc && ldc.emph === ldc.n && await page.textContent('#panel-group-imp') === fmtB(ldc.imp),
    `LDC group: ${ldc.n} members stand out on the map, imports ${await page.textContent('#panel-group-imp')} = the flows into them (g=ldc)`);
ok(await page.locator('.bd-table').first().locator('tbody tr').count() >= 3 && await page.locator('.bd-table').nth(1).locator('tr[data-iso]').count() === 10,
    'LDC group: broken down by region and by member (10 largest importers first)');
// the group's profile: what no MFN tariff would save = the members' estimated duties; no simulator
const gsave = await S(() => ({ save: document.querySelector('.acc-save strong')?.textContent, duty: window.__Data.groupStats(window.__Groups.members('ldc')).duty,
    sim: !!document.querySelector('#panel-body input[type="range"]') }));
ok(gsave.save === fmtD(gsave.duty) && !gsave.sim, `LDC group: without MFN tariffs the members' importers save ${gsave.save} = their estimated duties`);
await lens('flows');
ok(await S(() => { const m = window.__Groups.members('ldc'); return window.__STATE.filteredFlows.length > 0 && window.__STATE.filteredFlows.every(f => m.has(f.importer)); }),
    'LDC group: Trade flows draws only routes into the members');
await lens('tariffs');
// World -> region -> subregion through the breakdown rows
await page.click('#panel-close-btn'); await page.waitForTimeout(1000);
await page.locator('.bd-table tr[data-region="Africa"]').click(); await page.waitForTimeout(1500);
await page.locator('.bd-table tr[data-group="sub:Eastern Africa"]').click(); await page.waitForTimeout(1500);
ok(await S(() => window.__STATE.group === 'sub:Eastern Africa' && window.__STATE.region === 'Global') && await page.textContent('#panel-country-name') === 'Eastern Africa'
    && page.url().includes('g=sub%3AEastern+Africa'),
    'breakdown rows: World → Africa → Eastern Africa (a subregion group, in the link)');
await page.click('#panel-close-btn'); await page.waitForTimeout(1000);
ok(await S(() => window.__STATE.group === null && window.Map3D.emphasis === null) && !page.url().includes('g='), 'closing a group goes back to the world');
// the story keeps no group (it draws no arcs and names no economy); the explorer gets its group back
await S(() => window.App.setGroup('ldc')); await page.waitForTimeout(1000);
await S(() => window.__Story.open(1)); await page.waitForTimeout(2500);
const inStory = await S(() => ({ group: window.__STATE.group, arcs: window.Map3D.arcObjects.length }));
await S(() => window.App.exploreFromStory()); await page.waitForTimeout(1500);
ok(inStory.group === null && inStory.arcs === 0 && await S(() => window.__STATE.group) === 'ldc',
    `the story drops the group (no arcs: ${inStory.arcs}) and the explorer gets it back`);
// Trends follows the group: the suppliers of the LDCs, official names only
await S(() => window.App.setGroup('ldc')); await page.waitForTimeout(600);
await S(() => window.App.setTab('race')); await page.waitForTimeout(4000);
const raceHead = await page.textContent('#race-head');
ok(/imports of the least developed countries/.test(raceHead) && !(await page.textContent('#race-svg')).includes('DRC'),
    `Trends with a group: ${raceHead.replace(/\s+/g, ' ').trim().slice(0, 60)}…`);
await S(() => window.App.setTab('map')); await page.waitForTimeout(600);
await S(() => window.App.setGroup(null)); await page.waitForTimeout(800);

// Timeline, legend, methodology
await page.waitForSelector('#tl .tl-area', { timeout: 15000 });
{
    const tl = await page.locator('#tl svg').boundingBox();
    const x2015 = await S(() => window.__Timeline.x(2015));
    await page.mouse.click(tl.x + x2015, tl.y + tl.height / 2);
    await page.waitForFunction(() => location.hash.includes('y=2015'), null, { timeout: 8000 }).catch(() => {});
    ok(page.url().includes('y=2015') && await page.inputValue('#year-select') === '2015', `clicking the time line chooses the year (${page.url().split('#')[1]})`);
}
await page.click('#legend-toggle');
ok(!(await page.isVisible('#legend-content')) && await page.isVisible('#legend-panel .lg-t'), 'legend folds to its title');
await page.click('#legend-toggle');
ok(await page.isVisible('#legend-content'), 'legend opens again');

// Methodology modal
await page.click('#footer-method');
ok(await page.isVisible('#methodology-modal .method-section'), 'methodology modal opens');
{
    const m = await page.textContent('#methodology-modal');
    ok(/Terms/.test(m) && /Most-favoured-nation/.test(m) && /Data sources and version/.test(m) && /The European Union counts once/.test(m),
        'methodology: terms, the EU counted once (with the sensitivity table), version and data');
}
await page.keyboard.press('Escape');
await page.click('#footer-method');
ok(await S(() => {
    const body = document.querySelector('#methodology-body');
    const sources = body.firstElementChild;
    return body.scrollTop === 0 && sources.querySelector('#methodology-sources') &&
        sources.textContent.includes('Duties are estimates at MFN rates');
}), 'footer Source & Methodology opens at the source note and MFN estimate');
await page.keyboard.press('Escape');

// Version, link previews, the data package
ok(/Version 1\.0/.test(await page.textContent('#release')), 'footer shows the release');
{
    const logos = await S(() => Array.from(document.querySelectorAll('.header-brands a'), a => ({ href: a.href, target: a.target, rel: a.rel, logo: !!a.querySelector('img[alt="SMEP Programme"]') })));
    ok(logos.length === 2 && logos.every(l => l.href === 'https://smepprogramme.org/' && l.target === '_blank' && /noopener/.test(l.rel) && l.logo),
        'the SMEP logo (story and explorer) links to smepprogramme.org in a new tab');
}
{
    const og = await S(async () => {
        const img = document.querySelector('meta[property="og:image"]')?.content || '';
        const zip = await fetch('data/download/wwt-dashboard-data.zip');
        const buf = new Uint8Array(await zip.arrayBuffer());
        return { img, card: document.querySelector('meta[name="twitter:card"]')?.content, pic: (await fetch('og-image.png')).ok,
            zip: zip.ok && buf.length > 10000 && buf[0] === 0x50 && buf[1] === 0x4b, all: !!document.querySelector('[data-export="all"][download]') };
    });
    ok(/^https:\/\/.+\/og-image\.png$/.test(og.img) && og.card === 'summary_large_image' && og.pic, `link preview: absolute og:image (${og.img}), large card, image served`);
    ok(og.zip && og.all, 'Export → Data package (ZIP) is served and linked');
}

// The story: first screen without a hash; its figures are the dashboard's (and the pipeline's)
await Promise.all([page.waitForEvent('load'), page.evaluate(() => { location.href = location.pathname; })]);
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
await page.waitForTimeout(1500);
// the claim's figures count up when it comes in (slow on software GL): wait for their final values
await page.waitForFunction(() => /7 in 10.*6\.4%.*\$870 million/s.test(document.querySelector('.st-hero')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
// the equipment chapter waits for every economy's imports (trend.json)
await page.waitForFunction(() => window.__Story.f?.pp, null, { timeout: 30000 }).catch(() => {});
// the figures the words are made of (checked again below, after other ways into the story)
const storyFigures = () => page.evaluate(() => {
    const f = window.__Story.f;
    return [f.year, f.imp, f.duty, f.dutyHi, f.hi, f.lo, f.median, f.group.n, f.group.of, f.people.above, f.per.high.per100].map(v => v.toFixed(3)).join(' ');
});
const refFigures = await storyFigures();
{
    const st = await page.evaluate(() => ({
        open: document.body.classList.contains('story'), hash: location.hash,
        steps: document.querySelectorAll('.st-step').length,
        hero: document.querySelector('.st-hero').textContent.replace(/\s+/g, ' '),
        f: (({ stairs, impShare, dutyShare, dutyHi, nHigh, gap, per, noData, nWater, people, group, nEU, nPts, pp, growth, pm }) =>
            ({ stairs, impShare, dutyShare, dutyHi, nHigh, gap, per, nNoData: noData.length, nWater, people, groupPeople: group.people, nEU, nPts, pp, growth, pm }))(window.__Story.f),
        cover: [...document.querySelectorAll('.st-hero [data-st-go]')].map(b => b.querySelector('.st-num-go')?.textContent),
        walls: document.querySelector('.st-step[data-kind="walls"]')?.textContent.replace(/\s+/g, ' '),
        trade: document.querySelector('.st-step[data-kind="trade"]')?.textContent.replace(/\s+/g, ' '),
        need: document.querySelector('.st-step[data-kind="need"]')?.textContent.replace(/\s+/g, ' '),
        unctad: document.querySelector('.st-step[data-kind="unctad"]')?.textContent.replace(/\s+/g, ' '),
        unctadLink: document.querySelector('.st-step[data-kind="unctad"] a')?.href,
        shares: document.querySelectorAll('.st-step .st-share').length,
        abbr: document.querySelectorAll('.st-step abbr[title]').length,
        parts: document.querySelector('.st-step[data-kind="parts"]')?.textContent.replace(/\s+/g, ' '),
        group: document.querySelector('.st-step[data-kind="group"]')?.textContent.replace(/\s+/g, ' '),
        hh: window.__Data.burden().pts.filter(p => p.need >= window.__Data.highNeedThreshold() && p.tariff > window.__Data.burden().tariffHigh).length,
        // every economy whose name (or short name) appears in the story's words, its hover texts (SVG <title>) and its title and
        // aria-label attributes: the story speaks of groups only (the last chapter's search list names economies on demand: left out)
        named: (() => {
            const text = [...document.querySelectorAll('.st-step')].map(el => {
                const c = el.cloneNode(true);
                c.querySelectorAll('.search-list').forEach(n => n.remove());
                const attrs = [...c.querySelectorAll('[title], [aria-label]')].flatMap(n => [n.getAttribute('title'), n.getAttribute('aria-label')]);
                return [c.textContent, ...attrs.filter(Boolean)].join(' ');
            }).join(' ').replace(/\s+/g, ' ');
            const esc = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return Object.values(window.__STATE.countries).flatMap(c => [c.name, c.short]).filter(Boolean)
                .filter((n, i, a) => a.indexOf(n) === i && new RegExp(`\\b${esc(n)}\\b`).test(text));
        })(),
        pays: document.querySelector('.st-step[data-kind="pays"]')?.textContent.replace(/\s+/g, ' '),
    }));
    ok(st.open && st.hash === '' && st.steps === 9, `story opens first, the address stays bare (${st.steps} steps: the cover, 7 chapters, the way in)`);
    ok(st.named.length === 0, `the story names no economy${st.named.length ? `: ${st.named.join(', ')}` : ''}`);
    ok(st.hh === 26 && /high tariffs are the rule: 26 of the 38 with tariff data/.test(st.group) && /only 2 tariffs are that high/.test(st.group),
        `story: ${st.hh} economies in the high need · high tariff corner, 26 of the 38 with tariff data vs 2 of the best-access economies (the EU counted once)`);
    ok(/UN 2026 Water Conference/.test(st.hero) && /7 in 10/.test(st.hero) && st.hero.includes(qHi) && st.hero.includes(qLo) && st.hero.includes(`${fmtD(validation.duty_2024_MFN.high_need_importers, true)}a year at most in duties at MFN rates`),
        `story cover: the conference, 7 in 10 people, ${qHi} vs ${qLo}, ${fmtD(validation.duty_2024_MFN.high_need_importers, true)} a year at most in duties at MFN rates`);
    const vq = validation.need_quartile_median_tariff;
    ok(st.f.stairs.every((v, i) => Math.abs(v - vq[i]) < 0.06) && st.f.nPts === validation.need_tariff_n && st.f.nEU === 27,
        `story staircase = pipeline need-quartile medians, the EU once (${st.f.stairs.map(v => v.toFixed(2)).join(' / ')} vs ${vq.join(' / ')}, ${st.f.nPts} economies)`);
    const vp = validation.people_without_2024, near = (a, b) => Math.abs(a - b) / b < 1e-6;
    ok(near(st.f.people.total, vp.total) && near(st.f.people.high, vp.high_need) && near(st.f.people.above, vp.above_median_tariff) && near(st.f.groupPeople, vp.high_need_high_tariff),
        `story: people without safely managed water = pipeline (${(st.f.people.total / 1e9).toFixed(2)} bn, ${(st.f.people.high / 1e9).toFixed(2)} bn in the highest-need, ${Math.round(st.f.people.aboveShare)}% above the median tariff)`);
    ok(/1\.2 billion people lack safely managed drinking water in the 40 economies where most go without it/.test(st.need) && /worldwide, 2\.0 billion people lack it/.test(st.need),
        'story: the need chapter counts people (1.2 billion in the 40, 2.0 billion worldwide)');
    ok(st.cover.join('|') === 'Chapter 3 ↓|Chapter 3 ↓|Chapter 6 ↓', `story cover: each figure opens the chapter behind it (${st.cover.join(', ')})`);
    // The equipment chapter: imports per person = the pipeline's (the median economy, the EU's members counted once)
    {
        const vp = validation.imports_per_person_2024, g = vp.growth_since_2010, f = st.f;
        const same = (a, b) => a && Math.abs(a.median - b.median) < 1e-3 && a.n === b.n;
        ok(f.pp && same(f.pp.low, vp.best_access) && same(f.pp.world, vp.world) && same(f.pp.high, vp.high_need) && same(f.pp.ldc, vp.ldc)
            && Math.abs(f.growth.high - g.high_need) < 1e-3 && Math.abs(f.growth.rest - g.high_need_without_top2) < 1e-3 && Math.abs(f.growth.top2 / 100 - g.high_need_top2_share) < 1e-3,
            `story: imports per person = pipeline (best access $${f.pp?.low.median.toFixed(1)}, world $${f.pp?.world.median.toFixed(1)}, highest-need $${f.pp?.high.median.toFixed(2)}, LDCs $${f.pp?.ldc.median.toFixed(2)})`);
        // the words as the story writes them, from the pipeline's figures (2022-2024 average; growth against 2010-2012)
        const usd = (v) => `$${v < 9.95 ? v.toFixed(1) : Math.round(v)}`, hi = usd(vp.high_need.median), lo = usd(vp.best_access.median);
        const want = [`${hi} per person a year, against ${lo} where access is best`, `${Math.round(g.high_need_top2_share * 100)}% of it goes to two large economies`,
            `import ${g.high_need_without_top2.toFixed(1)} times as much`, 'per person, a year, 2022–2024 average', 'as much a year as in 2010–2012'];
        const trade = st.trade.replace(/\s+/g, ' ');
        ok(want.every(w => trade.includes(w)),
            `story: the equipment chapter: ${hi} against ${lo} per person a year (2022–2024 average), the growth against 2010–2012 with its concentration disclosed`);
    }
    ok(/maintenance parts and consumables/.test(st.unctad) && /UNCTAD/.test(st.unctad) && /sdgs\.un\.org/.test(st.unctadLink || ''),
        'story: the conference chapter quotes UNCTAD\'s input and links to it');
    ok(st.shares === 8 && st.abbr >= 2 && /7 in 10 of the people/.test(st.walls)
        && /Source: UNCTAD calculations based on WITS\/TRAINS \(latest MFN tariffs, 2023 for most economies\) and WHO\/UNICEF JMP 2024\. Simple average over 16 water-treatment products \(HS 6-digit\); the EU counted as one\./.test(st.walls),
        `story: every chapter but the last can be shared (${st.shares}), MFN and HS explained in place, the tariff chapter ends on its one-line source`);
    ok(Math.abs(st.f.dutyHi - validation.duty_2024_MFN.high_need_importers) < 1 && st.f.nHigh === 40, `story: ${st.f.nHigh} highest-need economies paid $${(st.f.dutyHi / 1e6).toFixed(1)}M (pipeline)`);
    ok(Math.round(st.f.impShare) === 7 && Math.round(st.f.dutyShare) === 13, `story: they buy ${st.f.impShare.toFixed(1)}% of the equipment and pay ${st.f.dutyShare.toFixed(1)}% of the duties`);
    ok(Math.abs(st.f.per.high.duty - validation.duty_2024_MFN.high_need_importers) < 1 && Math.abs(st.f.per.world.duty - validation.duty_2024_MFN.total) < 1,
        `story: duties per $100 imported = pipeline duties ÷ imports (world $${st.f.per.world.per100.toFixed(2)}, highest-need $${st.f.per.high.per100.toFixed(2)})`);
    ok(/least developed countries, home to .* paid \$6\.58 on every \$100/.test(st.pays) && /\$1 of every \$16/.test(st.pays) && /6\.2 times the rate/.test(st.pays),
        `story: who pays: the least developed countries pay $${st.f.per.ldc.per100.toFixed(2)} on every $100 (1 in 16 dollars, 6.2× the best-access rate; $6.74 and 6.4× before the data corrections)`);
    ok(/pay twice their share of the duties: up to \$870 million a year at MFN rates/.test(st.pays) && /up to \$680 million less a year/.test(st.pays) && /Two large importers account for 70%/.test(st.pays),
        'story: who pays: twice their share, up to $870 million at MFN rates, up to $680 million less at the best-access rate, the two largest payers disclosed as a share');
    ok(st.f.nWater === validation.water_countries && st.f.nNoData === 243 - validation.water_countries, `story: ${st.f.nNoData} economies on the map have no WHO/UNICEF estimate (hatched)`);
    {
        const po = validation.tariff_gap_sensitivity.parts_only.quartile_median_tariff, mo = validation.tariff_gap_sensitivity.machines_only.quartile_median_tariff, pm = st.f.pm;
        const near2 = (a, b) => Math.abs(a - b) < 0.06;
        ok(pm && near2(pm.parts[0], po[0]) && near2(pm.parts[1], po[3]) && near2(pm.machines[0], mo[0]) && near2(pm.machines[1], mo[3])
            && /spare parts face a median tariff of 6\.7%, nearly as high as on the machines they keep running \(7\.4%\)/.test(st.parts),
            `story: spare parts against machines = pipeline (least access ${pm?.parts[1].toFixed(2)} vs ${pm?.machines[1].toFixed(2)}, best ${pm?.parts[0].toFixed(2)} vs ${pm?.machines[0].toFixed(2)})`);
    }
    {
        // Map data: special areas take the colour of the economy named by their colour-code; Jammu and Kashmir is neutral
        const px = await page.evaluate(() => {
            const M = window.Map3D, ctx = M.groundCanvas.getContext('2d');
            const at = (lon, lat) => { const p = M.texProjReal([lon, lat]); return [...ctx.getImageData(Math.round(p[0]), Math.round(p[1]), 1, 1).data].slice(0, 3).join(','); };
            return { kashmir: at(76.5, 34.6), arunachal: at(94.0, 28.0), india: at(79, 22) };
        });
        ok(px.arunachal === px.india && px.kashmir !== px.india, `map data: Arunachal Pradesh in India's colour, Jammu and Kashmir neutral (${px.arunachal} / ${px.india} / ${px.kashmir})`);
    }
    // The equipment chapter: one circle per economy (imports per person, one colour), no arcs
    await page.evaluate(() => { const sc = document.querySelector('.st-scroll'); sc.scrollTop = document.querySelector('.st-step[data-kind="trade"]').offsetTop; });
    await page.waitForTimeout(2500);
    ok(await page.evaluate(() => window.__STATE.storyNodes === 'perPerson' && window.Map3D.nodeGroup.visible && window.__STATE.filteredFlows.length === 0
        && window.Map3D.nodeGroup.children.filter(o => o.userData.iso).length > 120),
        'the equipment chapter: circles = imports per person for every economy of 1 million people or more, no arcs');
    await page.evaluate(() => { const sc = document.querySelector('.st-scroll'); sc.scrollTop = document.querySelectorAll('.st-step')[3].offsetTop; });
    await page.waitForTimeout(2500);
    ok(await page.evaluate(() => window.__STATE.view === '3d' && document.body.dataset.chapter === 'walls'), 'scrolling to chapter 3 raises the tariff walls (3D)');
    await page.evaluate(() => { const sc = document.querySelector('.st-scroll'); sc.scrollTop = document.querySelector('.st-step[data-kind="group"]').offsetTop; });
    await page.waitForTimeout(2500);
    ok(await page.evaluate(() => window.__STATE.view === '2d' && window.__STATE.importerNeed === 'high' && window.Map3D.nodeGroup.visible && document.querySelectorAll('.st-step.on .sc-d.hh').length === 26),
        'the 26-economies chapter: 2D, circles for the highest-need importers only, 26 dots in the corner');
    await page.evaluate(() => { const sc = document.querySelector('.st-scroll'); sc.scrollTop = document.querySelector('.st-step[data-kind="parts"]').offsetTop; });
    await page.waitForTimeout(2500);
    ok(await page.evaluate(() => window.__STATE.view === '3d' && window.__STATE.product === 'parts' && Object.values(window.__STATE.tariffView).every(t => t.n <= 3)),
        'the spare-parts chapter: the walls of the three parts codes');
    // Who pays: circles for the highest-need importers only, no arcs; the cover's duties figure opens this chapter
    await page.evaluate(() => { document.querySelector('.st-scroll').scrollTop = 0; });
    await page.waitForTimeout(1200);
    await page.click('.st-hero [data-st-go="pays"]');
    await page.waitForTimeout(3000);
    ok(await page.evaluate(() => document.body.dataset.chapter === 'pays' && window.__STATE.view === '2d' && window.__STATE.importerNeed === 'high' && window.Map3D.nodeGroup.visible
        && window.__STATE.filteredFlows.length === 0 && window.__STATE.storyNodes === 'duty'
        && Object.keys(window.__STATE.importerStats).length > 30 && Object.keys(window.__STATE.importerStats).every(iso => window.__STATE.water[iso]?.without >= window.__Data.highNeedThreshold())),
        'the cover duties figure opens "Who pays": 2D, circles for the highest-need importers only, no arcs');
    // The last chapter: find an economy, land on its profile in the explorer
    await page.evaluate(() => { const sc = document.querySelector('.st-scroll'); sc.scrollTop = sc.scrollHeight; });
    await page.waitForTimeout(1500);
    await page.fill('#st-search-input', 'Keny');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(2000);
    ok(await page.evaluate(() => !document.body.classList.contains('story') && location.hash.includes('c=KEN')) && await page.textContent('#panel-country-name') === 'Kenya',
        'story, last chapter: "Find an economy" opens the explorer on its profile');
    ok(await page.getAttribute('#story-btn', 'href') === 'https://unctad-ted.github.io/water-reuse-story/'
        && await page.getAttribute('#story-btn', 'target') === '_blank', 'masthead Story links to the Vercel storyboard in a new tab');
    await page.evaluate(() => window.__Story.open());
    await page.waitForTimeout(1500);
    await page.click('.st-top [data-st-explore]');
    await page.waitForTimeout(1500);
    ok(await page.evaluate(() => !document.body.classList.contains('story') && window.__STATE.view === '2d' && location.hash.includes('y=2024')), 'Explore the data: the explorer in 2D, the view written to the link');
    await page.evaluate(() => window.__Story.open());
    await page.waitForTimeout(800);
    ok(await page.evaluate(() => document.body.classList.contains('story') && location.hash === ''), 'opening the embedded story again clears the explorer hash');
    // A chapter's own link (#story=N): the story opens on that chapter, and the address is bare again
    await page.goto('about:blank');
    await page.goto(BASE + '#story=4');
    await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
    await page.waitForTimeout(2500);
    ok(await page.evaluate(() => document.body.classList.contains('story') && document.body.dataset.chapter === 'group'
        && document.querySelector('.st-step.on')?.dataset.step === '4' && location.hash === ''), 'a chapter link (#story=4) opens the story on that chapter, the address bare');
    // The figures are the reference view's however the story is reached. (1) A link to the spare-parts chapter: the story
    // is built again when trend.json arrives, while that chapter shows the parts
    await page.goto('about:blank');
    await page.goto(BASE + '#story=5');
    await page.waitForFunction(() => window.__wwtReady === true && window.__Story.f?.pp, null, { timeout: 60000 });
    await page.waitForTimeout(2500);
    const viaParts = await storyFigures();
    ok(viaParts === refFigures && await page.evaluate(() => document.body.dataset.chapter === 'parts' && window.__STATE.product === 'parts'
        && Object.values(window.__STATE.tariffView).every(t => t.n <= 3)),
        `#story=5: the story keeps the reference figures while the chapter shows the parts${viaParts === refFigures ? '' : `: ${viaParts} vs ${refFigures}`}`);
    // (2) From the explorer on another year and other goods; the explorer gets its view back on the way out
    await page.goto('about:blank');
    await page.goto(BASE + '#y=2012&p=filtration');
    await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
    await page.evaluate(() => window.__Story.open());
    await page.waitForFunction(() => document.body.classList.contains('story') && window.__Story.f?.pp, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const viaExplorer = await storyFigures();
    ok(viaExplorer === refFigures, `Embedded story from 2012 · filtration: the story keeps the reference figures${viaExplorer === refFigures ? '' : `: ${viaExplorer} vs ${refFigures}`}`);
    await page.click('.st-top [data-st-explore]');
    await page.waitForTimeout(2000);
    ok(page.url().includes('y=2012') && page.url().includes('p=filtration'), 'leaving the story gives the explorer its year and goods back');
}

// A route's own link (rt=EXP-IMP) opens its history on Trade flows; Back gives the economy profile the link also named
{
    const smp = validation.pairs.samples[1];
    await page.goto('about:blank');
    await page.goto(BASE + `#y=2024&p=all&r=Global&c=${smp.importer}&l=flows&rt=${smp.exporter}-${smp.importer}`);
    await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
    await page.waitForSelector('#pair-share', { timeout: 15000 });
    const names = await page.evaluate((s) => [window.__Data.name(s.exporter), window.__Data.name(s.importer)], smp);
    ok(await page.textContent('#panel-country-name') === `${names[0]} → ${names[1]}` && await S(() => window.__STATE.lens === 'flows'),
        `the link rt=${smp.exporter}-${smp.importer} opens the route's history on Trade flows`);
    await page.click('#panel-close-btn'); await page.waitForTimeout(700);
    ok(await page.textContent('#panel-country-name') === names[1] && page.url().includes(`c=${smp.importer}`) && !page.url().includes('rt='),
        `back from the route: ${names[1]}'s profile, as the link had it`);
}

// No figure on the per-person maps: each economy's true reason, in both maps' tooltips and in the profile (ship registry, every
// year incomplete, no population, trade recorded with another economy's, no need estimate)
{
    const tipSub = (iso) => page.evaluate((iso) => {
        window.App.showTooltip({ type: 'country', iso }, { clientX: 40, clientY: 40 });
        const t = document.getElementById('tt-pp-sub')?.textContent.replace(/\s+/g, ' ') || '';
        window.App.showTooltip(null);
        return t;
    }, iso);
    const bad = [];
    for (const [fm, want] of [
        ['perperson', { MHL: /open ship registry/, LBR: /open ship registry/, BLR: /In 2022, 2023 and 2024 neither it nor its main supplier reported their trade/,
            CCK: /No UN population figure/, MYT: /recorded with that of France since 2014/, LIE: /recorded with that of Switzerland/, PRI: /recorded with that of the United States of America/ }],
        ['needimp', { MHL: /open ship registry.*No WHO\/UNICEF estimate/, BLR: /neither it nor its main supplier/, CHN: /^No WHO\/UNICEF estimate/, MYT: /recorded with that of France/ }]]) {
        await page.goto('about:blank');
        await page.goto(BASE + `#y=2024&p=all&r=Global&l=flows&fm=${fm}`);
        await page.waitForFunction(() => window.__wwtReady === true && window.__STATE.trend, null, { timeout: 60000 });
        await page.waitForTimeout(800);
        for (const [iso, re] of Object.entries(want)) { const t = await tipSub(iso); if (!re.test(t)) bad.push(`${fm} ${iso}: "${t}"`); }
    }
    // the profile: the ship registry's note, Mayotte's trade recorded with France's (its $0), Belarus not placed for the reason the map gives
    const prof = async (iso, section) => {
        await page.evaluate((iso) => window.App.focusCountry(iso), iso); await page.waitForTimeout(1200);
        if (section) await page.evaluate((s) => { const b = document.querySelector(`[data-profile-section="${s}"]`); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); }, section);
        await page.waitForTimeout(400);
        return (await page.textContent('#panel-body')).replace(/\s+/g, ' ');
    };
    if (!/Its recorded imports include equipment delivered to ships registered there/.test(await prof('MHL', 'trend'))) bad.push('profile MHL: no ship-registry note');
    if (!/Since 2014 its trade is recorded with that of France in UN Comtrade, so it shows no imports or exports of its own from that year/.test(await prof('MYT', 'trend'))) bad.push('profile MYT: no note on its trade recorded with France');
    if (!/Its trade is recorded with that of Switzerland in UN Comtrade/.test(await prof('LIE', 'trend'))) bad.push('profile LIE: no note');
    const blr = await prof('BLR', 'water');
    if (!/Not placed: in 2022, 2023 and 2024 neither it nor its main supplier reported their trade/.test(blr) || /No figure: in/.test(blr)) bad.push('profile BLR: reason missing or said twice');
    ok(bad.length === 0, `no-data reasons: MHL/LBR ship registry, BLR every year incomplete, CCK no population, MYT/LIE/PRI trade recorded with another economy's, CHN no WHO/UNICEF estimate, in both maps' tooltips and the profile${bad.length ? ': ' + bad.join('; ') : ''}`);
}

// Groups and regions: sentences that hold for none, one or several (the EU group is one importer); no "0 of the 0", "1 economies";
// a region's panel says the base of each figure and puts its trade within the region beside all its economies' imports
{
    const degenerate = /\b0 of the 0\b|\b1 economies\b|\bof the 1 with\b|\b0 of the \d+ with\b|\b1 of the \d+ with enough trade to measure \([^)]*\) buy\b|\b1 (suppliers|routes|members)\b|NaN|undefined/;
    const bad = [];
    await page.goto('about:blank');
    await page.goto(BASE + '#y=2024&p=all&r=Global&l=flows');
    await page.waitForFunction(() => window.__wwtReady === true && window.__STATE.trend, null, { timeout: 60000 });
    const ids = await S(() => window.__Groups.all().map(g => g.id));
    let eu = '';
    for (const id of ids) {
        await page.evaluate((id) => window.App.setGroup(id), id); await page.waitForTimeout(700);
        const t = `${await page.textContent('#panel-country-meta')} ${(await page.textContent('#panel-body')).replace(/\s+/g, ' ')}`;
        const m = degenerate.exec(t);
        if (m) bad.push(`${id}: "${m[0]}"`);
        if (id === 'eu') eu = t;
    }
    await page.evaluate(() => window.App.setGroup(null)); await page.waitForTimeout(500);
    ok(bad.length === 0 && /Counted as one importer, the EU buys \d+% from its largest supplier, [^:]+: a supplier concentration of 0\.\d\d/.test(eu) && !/of the 1 with/.test(eu),
        `${ids.length} groups: no degenerate count; the EU group, one importer, in one sentence${bad.length ? ': ' + bad.join('; ') : ''}`);
    const rbad = [];
    for (const r of ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania']) {
        await page.evaluate((r) => window.App.setRegion(r), r); await page.waitForTimeout(900);
        const got = await page.evaluate((r) => {
            const D = window.__Data, txt = (s) => document.querySelector(s)?.textContent.replace(/\s+/g, ' ') || '';
            return { body: txt('#panel-body'), legend: txt('#legend-content'), within: txt('#panel-within'), share: txt('#panel-within-share'),
                card: txt('.profile-trade-card.imports h3'), want: Math.round(D.withinRegion(r) * 100), the: D.regionIn(r) };
        }, r);
        const m = degenerate.exec(got.body);
        if (m) rbad.push(`${r}: "${m[0]}"`);
        if (got.share !== `${got.want}%` || got.within !== `${got.want}%` || got.card !== `Imports within ${got.the}`) rbad.push(`${r}: share ${got.share} / ${got.within} / ${got.want}%, card "${got.card}"`);
        if (!got.body.includes(`${got.share} of the`) || !got.body.includes('its economies import from all partners') || !got.body.includes(`All imports ${2024}`)
            || !got.body.includes(`of the imports of ${got.the} come from an economy in ${got.the}`) || !got.legend.includes(`within ${got.the}`))
            rbad.push(`${r}: a base not said`);
        if (/\b(of|in|within) Americas\b|Americas’s|Americas's/.test(got.body + got.legend)) rbad.push(`${r}: "Americas" without its article`);
    }
    await page.evaluate(() => window.App.setRegion('Global')); await page.waitForTimeout(700);
    ok(rbad.length === 0, `5 regions: imports within the region beside all its economies' imports (the share = Data.withinRegion), every list and table says its base, "the Americas"${rbad.length ? ': ' + rbad.join('; ') : ''}`);
}

// Official names in running text: no possessive after an official name, and "the" where UN practice gives it, in the profile's
// sentences, a route's history (into and out of the economy) and the tooltips, for 12 economies
{
    const isos = ['USA', 'RUS', 'GBR', 'PHL', 'BHS', 'NLD', 'IRN', 'ARE', 'COD', 'CAF', 'TWN', 'MHL'];
    const bad = [], sentences = '#panel-body p, #panel-body li, #panel-body .acc-lead, #panel-body .si-note, #panel-body .si-caveat, #panel-body .pair-key';
    const check = (iso, name, withThe, text, where) => {
        if (text.includes(`${name}’s`) || text.includes(`${name}'s`)) bad.push(`${iso} ${where}: possessive`);
        if (withThe) {
            for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) {
                if (!/(^|[^A-Za-z])[Tt]he $/.test(text.slice(Math.max(0, i - 5), i))) { bad.push(`${iso} ${where}: "${text.slice(Math.max(0, i - 30), i + name.length)}"`); break; }
            }
        }
    };
    for (const iso of isos) {
        const [name, inText] = await page.evaluate((iso) => [window.__Data.name(iso), window.__Data.nameIn(iso)], iso);
        const withThe = inText !== name;
        await page.evaluate((iso) => window.App.focusCountry(iso), iso); await page.waitForTimeout(1200);
        let text = '';
        for (const s of await page.$$eval('[data-profile-section]', bs => bs.map(b => b.dataset.profileSection))) {
            await page.evaluate((s) => { const b = document.querySelector(`[data-profile-section="${s}"]`); if (b.getAttribute('aria-expanded') !== 'true') b.click(); }, s);
            await page.waitForTimeout(250);
            text += ' ' + (await page.$$eval(sentences, els => els.map(e => e.textContent).join(' | ')));
        }
        // the tooltips (the economy's own, on Trade flows and on the per-person map), then a route into it and one out of it
        text += ' ' + await page.evaluate((iso) => {
            window.App.showTooltip({ type: 'country', iso }, { clientX: 40, clientY: 40 });
            const t = [...document.querySelectorAll('#tooltip .tt-sub, #tooltip .tt-row, #tooltip .tt-foot')].map(e => e.textContent).join(' | ');
            window.App.showTooltip(null);
            return t;
        }, iso);
        for (const pair of await page.evaluate((iso) => {
            const fl = window.__STATE.allFlows, top = (f) => fl.filter(f).sort((a, b) => b.value - a.value)[0];
            const into = top(d => d.importer === iso && d.exporter !== iso), out = top(d => d.exporter === iso && d.importer !== iso);
            return [into && { exp: into.exporter, imp: iso }, out && { exp: iso, imp: out.importer }].filter(Boolean);
        }, iso)) {
            await page.evaluate((p) => window.App.openPair(p), pair);
            await page.waitForSelector('#pair-share, .pair-small', { timeout: 15000 }).catch(() => {});
            await page.waitForTimeout(300);
            text += ' ' + (await page.$$eval('#panel-body .pair-what, #panel-body .pair-share, #panel-body .pair-key, #panel-body .pair-small, #panel-body p',
                els => els.map(e => e.textContent).join(' | ')));
            await page.evaluate(() => window.App.openPair(null)); await page.waitForTimeout(300);
        }
        check(iso, name, withThe, text.replace(/\s+/g, ' '), 'sentences');
    }
    // the inverted official form keeps its words and the sentence is built around it
    await page.evaluate(() => window.App.openPair({ exp: 'TWN', imp: 'DOM' }));
    await page.waitForSelector('#pair-share, .pair-small', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(300);
    const twn = (await page.textContent('#panel-body')).replace(/\s+/g, ' ');
    if (!/Known only from the report of China, Taiwan Province of\b/.test(twn)) bad.push('TWN-DOM: "Known only from the report of China, Taiwan Province of" missing');
    await page.evaluate(() => window.App.openPair(null)); await page.waitForTimeout(300);
    await page.evaluate(() => window.App.focusCountry(null)); await page.waitForTimeout(500);
    ok(bad.length === 0, `official names in running text (${isos.join(' ')}): no possessive after a name, "the" where UN practice gives it, inverted names kept whole${bad.length ? ': ' + bad.join('; ') : ''}`);
}

// One sign style: the tooltip of the map "against its average for all goods" writes a true minus, as its key and the profile do
{
    await page.goto('about:blank');
    await page.goto(BASE + '#y=2024&p=all&r=Global&tm=vsall');
    await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
    await page.waitForTimeout(800);
    const iso = await S(() => Object.keys(window.__STATE.tariffs).find(i => (window.__Data.mfnVsAll(i)?.diff ?? 0) < -1));
    const v = await page.evaluate((iso) => {
        window.App.showTooltip({ type: 'country', iso }, { clientX: 40, clientY: 40 });
        const t = document.getElementById('tt-vsall')?.textContent || '';
        window.App.showTooltip(null);
        return t;
    }, iso);
    ok(/^\u2212\d+\.\d points$/.test(v) && !/-/.test(v), `"against all goods" tooltip: a true minus sign (${iso}: ${v})`);
}

// On a phone, Trends' and Compare's options wrap inside the screen, no economy's name is cut beside its bar, the headline clears the
// options and Compare's axis title clears the time line
{
    const p3 = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    p3.on('pageerror', e => problems.push('pageerror (phone views): ' + e.message));
    const bad = [];
    for (const [name, hash] of [['Trends', '&t=race'], ['Trends, buyers', '&t=race&rw=buyers'], ['Compare', '&t=compare']]) {
        await p3.goto(BASE + '#y=2024&p=all&r=Global' + hash);
        await p3.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
        await p3.waitForTimeout(3000);
        const m = await p3.evaluate(() => {
            const W = window.innerWidth, box = (el) => el?.getBoundingClientRect();
            const view = [...document.querySelectorAll('.view')].find(v => !v.classList.contains('hidden'));
            const opts = [...document.querySelectorAll('#race-opts, #compare-opts')].find(e => e.offsetParent);
            const out = [...opts.querySelectorAll('.btn-toggle')].filter(b => b.offsetParent && (box(b).right > W + 0.5 || box(b).left < -0.5)).map(b => b.textContent.trim());
            const cut = [...view.querySelectorAll('#race-svg .rb-n')].filter(t => box(t).left < 0).map(t => t.textContent);
            const xt = [...view.querySelectorAll('svg text')].find(t => /safely managed drinking water/.test(t.textContent));
            return { out, cut, h2: box(view.querySelector('h2'))?.top, opts: box(opts).bottom, xt: xt ? box(xt).bottom : null, tl: box(document.getElementById('timeline')).top };
        });
        if (m.out.length || m.cut.length || m.h2 < m.opts || (m.xt != null && m.xt > m.tl)) bad.push(`${name}: ${JSON.stringify(m)}`);
    }
    await p3.close();
    ok(bad.length === 0, `phone (390 px): Trends and Compare options inside the screen, no name cut beside its bar, the headline below the options, Compare's axis above the time line${bad.length ? ': ' + bad.join('; ') : ''}`);
}

// The PNG export's key wraps to the width of the image: for every colour option, at the desktop width and on a phone, each
// item of the key (its last one included, and the "no data" item every option has) lies inside the image (snapshot.js legendLayout)
{
    const options = [['tariffs:mfn', ''], ['tariffs:vsall', '&tm=vsall'], ['water', '&l=water']];
    for (const k of await page.$$eval('#flow-map option', os => os.map(o => o.value))) options.push([`flows:${k}`, `&l=flows&fm=${k}`]);
    const bad = [], seen = [];
    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        const p2 = await browser.newPage({ viewport: vp, acceptDownloads: true });
        p2.on('pageerror', e => problems.push('pageerror (PNG key): ' + e.message));
        for (const [name, hash] of options) {
            await p2.goto(BASE + '#y=2024&p=all&r=Global' + hash);
            await p2.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
            await p2.waitForTimeout(1500);
            const [d] = await Promise.all([p2.waitForEvent('download'), p2.$eval('#view-png', b => b.click())]);
            const file = path.join(OUT, `png-key-${vp.width}-${name.replace(':', '-')}.png`);
            await d.saveAs(file);
            const head = fs.readFileSync(file).subarray(16, 24), pw = head.readUInt32BE(0), ph = head.readUInt32BE(4);
            const L = await p2.evaluate(() => window.__pngLegend);
            const k = pw / L.width, last = L.items[L.items.length - 1], words = L.items.map(it => it.text).join(' ');
            const out = L.items.filter(it => it.x < 19.5 || it.x + it.w > L.width - 19.5 || it.y > L.footTop || it.y * k > ph);
            if (!L.items.length || out.length || Math.abs(ph - L.height * k) > 2 || !/\bdata\b|\$1M/.test(words))
                bad.push(`${vp.width} ${name}: ${out.length} outside (${out.map(it => it.text).join(' ')}), last "${last?.text}" at ${Math.round(last?.x + last?.w)} of ${L.width}`);
            seen.push(`${vp.width} ${name} ${L.lines} line${L.lines > 1 ? 's' : ''}`);
        }
        await p2.close();
    }
    ok(bad.length === 0, `PNG export: the key fits the image for ${options.length} colour options at 1440 and 390 px (${seen.join('; ')})${bad.length ? ': ' + bad.join('; ') : ''}`);
}

await browser.close();
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nAll interaction checks passed, no console errors.');
process.exitCode = problems.length ? 1 : 0;   // so `npm test` and CI fail on any problem
