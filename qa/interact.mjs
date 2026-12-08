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
// money in three significant figures, as src/config.js fmtUSD
const sig3 = (x) => x.toFixed(x >= 99.95 ? 0 : x >= 9.995 ? 1 : 2);
const fmtB = (v) => '$' + sig3(v / 1e9) + 'B';
const fmtM = (v) => '$' + sig3(v / 1e6) + 'M';
ok(await page.textContent('#panel-duty') === fmtB(validation.duty_2024_MFN.total), `Profile duty total = pipeline (${await page.textContent('#panel-duty')})`);
ok(await page.textContent('#panel-duty-high') === fmtM(validation.duty_2024_MFN.high_need_importers), `Profile high-need duty = pipeline (${await page.textContent('#panel-duty-high')})`);
ok(await page.textContent('#panel-need-high') === '6.4%' && await page.textContent('#panel-need-low') === '2.7%' && await page.textContent('#panel-tariff-gap') === '2.4×',
    'global MFN quartile medians 6.4 / 2.7 (2.4×), the EU counted once');
ok(await page.getByText('Estimated MFN duties', { exact: true }).isVisible(), 'the profile labels duties as estimates at MFN rates');
ok(await arcsIn() === 0, `Tariffs lens draws no arcs (${await arcsIn()})`);

ok(await page.locator('.lens-btn[data-lens="duties"]').count() === 0, 'estimated duties are in profiles and no longer have a map lens');

// Trade flows: the 15 largest corridors into the highest-need economies, or the 25 largest into all economies
await lens('flows');
ok(await arcsIn() === 15 && await page.isVisible('#into-group'), `Trade flows: 15 largest corridors into the highest-need economies (${await arcsIn()})`);
await page.click('#into-group [data-into="all"]'); await page.waitForTimeout(500);
ok(await arcsIn() === 25 && page.url().includes('fi=all'), `Trade flows into all economies: 25 corridors (${await arcsIn()})`);
// each route takes the colour of its direction of trade (developed / developing, as in the SHC monitor), wider when larger
ok(await S(() => window.Map3D.arcObjects.every(a => '#' + a.line.material.userData.base.getHexString() === window.__CONFIG.flowColors[a.flow.flowCategory])
    && (() => { const a = window.Map3D.arcObjects.slice().sort((x, y) => x.flow.value - y.flow.value); return a[0].width < a[a.length - 1].width; })()),
    'Trade flows: routes coloured by direction of trade, width growing with value');
// the legend's direction rows switch routes off and on
const southSouth = () => S(() => window.Map3D.arcObjects.filter(a => a.flow.flowCategory === 'south-south').length);
const ss = await southSouth();
await page.click('.lg-flow[data-cat="south-south"]'); await page.waitForTimeout(500);
const ssOff = await southSouth();
await page.click('.lg-flow[data-cat="south-south"]'); await page.waitForTimeout(500);
ok(ss > 0 && ssOff === 0 && await southSouth() === ss && await page.locator('.lg-widths svg').count() >= 2,
    `Trade flows legend: Developing → developing routes off and on (${ss} → ${ssOff} → ${await southSouth()}), width key drawn`);
await page.click('#into-group [data-into="high"]'); await page.waitForTimeout(400);
// the land shows supplier concentration (HHI of each importer's suppliers' shares, 2024, all goods) = the pipeline's
const hhi = await S(() => {
    const h = window.__Data.hhi(), v = Object.values(h).map(x => x.hhi).sort((a, b) => a - b);
    const bands = [0, 0, 0, 0];
    for (const x of v) bands[window.__Data.hhiBand(x)]++;
    return { n: v.length, median: (v[v.length >> 1] + v[(v.length - 1) >> 1]) / 2, bands, sample: Object.fromEntries(['KEN', 'IND', 'BRA', 'RUS', 'ETH', 'DEU'].map(i => [i, h[i]?.hhi])),
        ground: window.Map3D.groundMode };
});
const vh = validation.hhi_2024;
// "What the data say" (world profile, Trade flows): the highest-need economies' suppliers in sentences = the pipeline's figures
const ff = validation.flows_facts_2024, factsText = (await page.textContent('.facts-box')).replace(/\s+/g, ' ');
ok(factsText.includes(`supply ${Math.round(ff.south_share * 100)}% of the highest-need economies’ imports`) && factsText.includes(`China alone ${Math.round(ff.top_share * 100)}%`)
    && factsText.includes(`${ff.over_half_one_supplier} of the ${ff.with_hhi} with enough trade`) && factsText.includes(`is ${ff.median_hhi.toFixed(2)} `) && factsText.includes(`against ${ff.median_hhi_all.toFixed(2)} for all`),
    `Trade flows, what the data say: ${Math.round(ff.south_share * 100)}% from developing economies, China ${Math.round(ff.top_share * 100)}%, ${ff.over_half_one_supplier} of ${ff.with_hhi} over half from one supplier = the pipeline's`);
// Experimental measures (economics.json, scripts/process_economics.py): the browser's figures = the pipeline's (2024, all goods)
const econ = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), '..', 'scripts', 'validation_economics.json'), 'utf8'));
for (const [fm, key] of [['intensity', 'intensity_2024'], ['special', 'specialisation_2024'], ['potential', 'gravity']]) {
    await page.selectOption('#flow-map', fm); await page.waitForTimeout(900);
    const got = await S(() => {
        const v = window.__STATE.flowMapValues, e = Object.entries(v).filter(([k]) => k[0] !== '_').map(([k, x]) => [k, x.v]);
        const s = e.map(x => x[1]).sort((a, b) => a - b);
        return { n: e.length, median: (s[s.length >> 1] + s[(s.length - 1) >> 1]) / 2, sample: Object.fromEntries(e), world: v._world, ground: window.Map3D.groundMode };
    });
    const want = econ[key];
    const med = key === 'gravity' ? want.ratio_median : want.median;
    ok(got.ground === 'hhi' && page.url().includes(`fm=${fm}`) && Math.abs(got.median - med) < 1e-3 && (key === 'gravity' ? got.n === want.importers : got.n === want.economies)
        && Object.entries(want.sample).every(([iso, x]) => Math.abs(got.sample[iso] - x) < 1e-3) && (key !== 'specialisation_2024' || Math.abs(got.world - want.world_share) < 1e-6),
        `Trade flows map, experimental "${fm}": ${got.n} economies, median ${got.median.toFixed(3)} = the pipeline's`);
}
const method = await S(() => window.__METHODOLOGY || document.getElementById('methodology-body').textContent);
ok(Object.entries(econ.gravity.coef).every(([k, v]) => method.includes(`${v} (${econ.gravity.se[k]})`)) && method.includes(`pseudo-R² ${econ.gravity.pseudo_r2}`),
    'methodology: the gravity model estimates = scripts/validation_economics.json');
ok(Object.entries(econ.gravity.panel.coef).every(([k, v]) => method.includes(`${v} (${econ.gravity.panel.se[k]})`)), 'methodology: the panel estimates = scripts/validation_economics.json');
// market access: the duties an exporter's sales face, per $100 = the pipeline's (2024, all goods)
await page.selectOption('#flow-map', 'faced'); await page.waitForTimeout(900);
const fc = await S(() => { const v = window.__STATE.flowMapValues, e = Object.values(v).map(x => x.v).sort((a, b) => a - b);
    return { n: e.length, median: (e[e.length >> 1] + e[(e.length - 1) >> 1]) / 2, sample: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.v])) }; });
ok(page.url().includes('fm=faced') && fc.n === validation.faced_2024.exporters && Math.abs(fc.median - validation.faced_2024.median) < 1e-3
    && Object.entries(validation.faced_2024.sample).every(([iso, x]) => Math.abs(fc.sample[iso] - x) < 1e-3),
    `Trade flows map, duties exports face: ${fc.n} exporters, median $${fc.median.toFixed(2)} per $100 = the pipeline's`);
await page.selectOption('#flow-map', 'hhi'); await page.waitForTimeout(700);
ok(!page.url().includes('fm='), 'Trade flows map: back to supplier concentration (the default, not in the link)');
ok(hhi.ground === 'hhi' && hhi.n === vh.economies && Math.abs(hhi.median - vh.median) < 1e-4 && hhi.bands.join() === vh.bands.join()
    && Object.entries(vh.sample).every(([iso, x]) => Math.abs(hhi.sample[iso] - x) < 1e-4) && await page.locator('.lg-hhi .lg-swatch').count() === 5,
    `Trade flows: the map colours supplier concentration (HHI) = pipeline (${hhi.n} economies, median ${hhi.median.toFixed(3)}, bands ${hhi.bands.join('/')})`);

// Safe water: the need map, no arcs, no wall labels
await lens('water');
ok(await S(() => window.Map3D.groundMode === 'need') && await arcsIn() === 0 && await page.locator('.lbl-wall').count() === 0, 'Safe water lens: need on the ground, nothing else');

await lens('tariffs');
ok(await S(() => window.__STATE.view === '2d' && window.Map3D.groundMode === 'tariff'), 'switching back to the Tariffs lens keeps the flat map');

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
await waitForRoutes('importer');
ok(await page.isVisible('#dir-group') && await animatedRoutes.count() > 0 && await animatedRoutes.count() === await routeCount()
    && await animatedRoutes.evaluateAll(paths => paths.every(path => path.dataset.importer === 'KEN'
        && /^#[0-9a-f]{6}$/.test(path.getAttribute('stroke')) && path.getAnimations().some(a => a.playState === 'running'))),
    'Every visible route into Kenya carries moving dashes (in its direction-of-trade colour) on the Tariffs map');
await page.click('#dir-group [data-dir="exp"]');
await waitForRoutes('exporter');
ok(page.url().includes('fd=exp') && await animatedRoutes.count() > 0
    && await animatedRoutes.evaluateAll(paths => paths.every(path => path.dataset.exporter === 'KEN')),
    'Switching to exports animates routes out of Kenya and records direction in the link');
await lens('flows');
ok(await page.isVisible('#dir-group') && await arcsIn() > 0, 'Trade flows retains the country routes');
// Trade access (experimental) in Kenya's profile: four measures and the tariff simulator (at 0%: imports grow by the model's elasticity)
await page.click('#profile-shortcut-access'); await page.waitForTimeout(1500);
// the concentration trend needs every year's flows: only on request (a button, checked below), so the map views load one year
ok(await page.locator('[data-load-years]').count() === 1, 'Trade access: the 2010-2024 concentration trend waits for a click');
const sim = await S(() => {
    const box = document.querySelector('.acc-sim'), d = box?.dataset;
    if (!d) return null;
    const s = document.getElementById('sim-tariff'); s.value = 0; s.dispatchEvent(new Event('input', { bubbles: true }));
    const f = (1 / (1 + d.t0 / 100)) ** d.el, imp1 = d.imp * (1 - d.hit) + d.imp * d.hit * f;
    return { rows: document.querySelectorAll('.acc-row').length, out: document.getElementById('sim-out').textContent, imp1, el: +d.el };
});
ok(sim && sim.rows === 4 && sim.out.includes(fmtM(sim.imp1)) && /\$0\b/.test(sim.out) && Math.abs(sim.el - econ.gravity.elasticity.panel) < 1e-9,
    `Trade access (experimental): 4 measures; at a 0% tariff imports ${fmtM(sim?.imp1 ?? 0)}, no duty revenue (elasticity ${sim?.el})`);
await page.click('#profile-shortcut-access'); await page.waitForTimeout(300);
await page.click('#dir-group [data-dir="imp"]');
await page.click('#panel-close-btn'); await page.waitForTimeout(500);
ok(await page.textContent('#panel-country-name') === 'World', 'closing the economy gives the world profile back');
await lens('tariffs');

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
ok(await page.getByRole('table', { name: 'Import duties by supplier' }).isVisible(),
    'the Import duties shortcut opens duties by supplier');
ok(/11\.5%/.test(await page.textContent('#panel-body')), 'profile shows the tariff');
ok(await page.getByText('Includes mirror data', { exact: true }).isVisible(), 'Ethiopia’s imports card flags mirror data');
await profileSection('comparison').click();
ok(!await page.getByRole('table', { name: 'Import duties by supplier' }).isVisible(),
    'opening Tariff Comparison closes Import Duties');
{
    const body = (await page.textContent('#panel-body')).replace(/\s+/g, ' ');
    ok(/MFN tariff compared/.test(body) && /Highest-need economies \(median\)/.test(body) && /Least developed countries \(median\)/.test(body) && /World \(median\) 4\.0%/.test(body),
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
{
    const mix = await S(() => {
        const d = window.__STATE.allFlows.find(x => x.exporter === 'CAN' && x.importer === 'ETH');
        return d ? { top: window.__Data.corridorMix(d).top[0], rate: d.duty / d.value * 100 } : null;
    });
    ok(mix && mix.top.hs === '842121' && mix.top.rate === 30 && mix.top.share > 85 && Math.abs(mix.rate - 29.1) < 0.1,
        `CAN→ETH mix: ${mix?.top.hs} ${mix?.top.share.toFixed(0)}% at ${mix?.top.rate}%, effective ${mix?.rate.toFixed(1)}%`);
}
await page.click('#panel-close-btn');
await page.click('#export-btn');
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#export-menu [data-export="countries"]')]);
await dl2.saveAs(path.join(OUT, await dl2.suggestedFilename()));
ok(true, 'countries CSV downloaded: ' + (await dl2.suggestedFilename()));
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
    ok(c.n === 135 - 27 + 1 && c.hh === 26 && await page.locator('#cmp-svg circle.cmp-b[data-iso="EU"]').count() === 1 && /^26 economies combine/.test(await page.textContent('#cmp-head h2')),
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
    ok(!page.url().includes('cb=') && /MFN tariff/.test(await page.textContent('#cmp-colors')) && /median tariff 4\.0%/.test(await page.textContent('#cmp-svg')), 'Compare: back to the tariff colours');
    // the second chart (experimental): imports against the gravity model, its headline = the pipeline's
    await page.click('#cchart-group [data-cchart="gravity"]'); await page.waitForTimeout(1500);
    const cg = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), '..', 'scripts', 'validation_economics.json'), 'utf8')).compare_gravity;
    const gh = await page.textContent('#cmp-head');
    ok(page.url().includes('cc=gravity') && gh.startsWith(`${cg.under} of the ${cg.high_need} highest-need economies`) && gh.includes(fmtB(cg.under_actual)) && gh.includes(fmtB(cg.under_predicted))
        && gh.includes(fmtB(cg.gain_without_mfn)) && gh.includes(fmtB(cg.gain_without_mfn_panel)) && await page.locator('#cmp-svg circle.cmp-b[data-iso="EU"]').count() === 1 && !(await page.isVisible('#bubble-group')),
        `Compare, imports × model: ${cg.under} of ${cg.high_need} highest-need economies below the prediction, ${fmtB(cg.gain_without_mfn)} more without MFN tariffs = the pipeline's`);
    // the headline does not follow the goods chosen (the model is all goods): the same with filtration only
    await page.selectOption('#product-select', 'filtration'); await page.waitForTimeout(1200);
    ok((await page.textContent('#cmp-head')).includes(fmtB(cg.gain_without_mfn)), 'Compare, imports × model: the headline keeps the model goods (all 16) when other goods are chosen');
    await page.selectOption('#product-select', 'all'); await page.waitForTimeout(800);
    await page.click('#cchart-group [data-cchart="need"]'); await page.waitForTimeout(800);
    await page.click('#panel-close-btn'); await page.waitForTimeout(300);
}

// An old link (before the lenses) opens on the matching lens
await Promise.all([page.waitForEvent('load'), S(() => { location.hash = 'y=2024&p=all&d=MFN&r=Global&f=top'; })]);
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
await page.waitForTimeout(800);
ok(await S(() => window.__STATE.lens === 'flows') && await arcsIn() === 15, 'old link f=top opens Trade flows into the highest-need economies');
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
// the group's tariff simulator (experimental): all members' MFN tariffs cut by 100% leave no duty revenue and add imports
await page.waitForSelector('#sim-cut', { timeout: 10000 }).catch(() => {});
const gsim = await S(() => {
    const s = document.getElementById('sim-cut');
    if (!s) return null;
    s.value = 100; s.dispatchEvent(new Event('input', { bubbles: true }));
    return document.getElementById('sim-gout').textContent;
});
ok(gsim && /Imports\s*\+\$/.test(gsim) && /revenue\s*\$0(?![.\d])/.test(gsim), `LDC group: the tariff simulator at a 100% cut (${(gsim || '').replace(/\s+/g, ' ').trim().slice(0, 70)})`);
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
await page.waitForFunction(() => /7 in 10.*6\.4%.*\$871 million/s.test(document.querySelector('.st-hero')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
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
        // every economy whose name (or short name) appears in the story's words: the story speaks of groups only
        // (a dot's tooltip and the search list name economies on demand, so they are left out)
        named: (() => {
            const text = [...document.querySelectorAll('.st-step')].map(el => {
                const c = el.cloneNode(true);
                c.querySelectorAll('title, .search-list').forEach(n => n.remove());
                return c.textContent;
            }).join(' ').replace(/\s+/g, ' ');
            const esc = (n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return Object.values(window.__STATE.countries).flatMap(c => [c.name, c.short]).filter(Boolean)
                .filter((n, i, a) => a.indexOf(n) === i && new RegExp(`\\b${esc(n)}\\b`).test(text));
        })(),
        pays: document.querySelector('.st-step[data-kind="pays"]')?.textContent.replace(/\s+/g, ' '),
    }));
    ok(st.open && st.hash === '' && st.steps === 9, `story opens first, the address stays bare (${st.steps} steps: the cover, 7 chapters, the way in)`);
    ok(st.named.length === 0, `the story names no economy${st.named.length ? `: ${st.named.join(', ')}` : ''}`);
    ok(st.hh === 26 && /high tariffs are the rule: 26 of 38/.test(st.group) && /only 2 tariffs are that high/.test(st.group),
        `story: ${st.hh} economies in the high need · high tariff corner, 26 of 38 vs 2 of the best-access economies (the EU counted once)`);
    ok(/UN 2026 Water Conference/.test(st.hero) && /7 in 10/.test(st.hero) && /6\.4%/.test(st.hero) && /2\.7%/.test(st.hero) && /\$871 million/.test(st.hero),
        'story cover: the conference, 7 in 10 people, 6.4% vs 2.7%, $871 million');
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
        ok(/\$5\.6 per person a year, against \$133 where access is best/.test(st.trade) && /80% of it goes to two large economies/.test(st.trade) && /1\.6 times as much/.test(st.trade),
            'story: the equipment chapter: $5.6 against $133 per person, the growth with its concentration disclosed');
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
    ok(/least developed countries, home to .* paid \$6\.74 on every \$100/.test(st.pays) && /\$1 of every \$16/.test(st.pays) && /6\.4 times the rate/.test(st.pays),
        `story: who pays: the least developed countries pay $${st.f.per.ldc.per100.toFixed(2)} on every $100 (1 in 16 dollars, 6.4× the best-access rate)`);
    ok(/pay twice their share of the duties: \$871 million a year/.test(st.pays) && /\$680 million less a year/.test(st.pays) && /Two large importers account for 70%/.test(st.pays),
        'story: who pays: twice their share, $871 million, $680 million at the best-access rate, the two largest payers disclosed as a share');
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
    await page.click('#story-btn');
    await page.waitForTimeout(1500);
    await page.click('.st-top [data-st-explore]');
    await page.waitForTimeout(1500);
    ok(await page.evaluate(() => !document.body.classList.contains('story') && window.__STATE.view === '2d' && location.hash.includes('y=2024')), 'Explore the data: the explorer in 2D, the view written to the link');
    await page.click('#story-btn');
    await page.waitForTimeout(800);
    ok(await page.evaluate(() => document.body.classList.contains('story') && location.hash === ''), 'masthead Story opens the story again');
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
    await page.click('#story-btn');
    await page.waitForFunction(() => document.body.classList.contains('story') && window.__Story.f?.pp, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const viaExplorer = await storyFigures();
    ok(viaExplorer === refFigures, `Story button from 2012 · filtration: the story keeps the reference figures${viaExplorer === refFigures ? '' : `: ${viaExplorer} vs ${refFigures}`}`);
    await page.click('.st-top [data-st-explore]');
    await page.waitForTimeout(2000);
    ok(page.url().includes('y=2012') && page.url().includes('p=filtration'), 'leaving the story gives the explorer its year and goods back');
}

await browser.close();
console.log(problems.length ? '\nPROBLEMS:\n' + problems.join('\n') : '\nAll interaction checks passed, no console errors.');
process.exitCode = problems.length ? 1 : 0;   // so `npm test` and CI fail on any problem
