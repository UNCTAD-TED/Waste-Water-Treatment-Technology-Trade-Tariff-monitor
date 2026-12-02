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

await page.goto(BASE + '#y=2024&p=all&r=Global');     // a link with a view opens the explorer (no hash = the story)
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
const S = (fn) => page.evaluate(fn);
const validation = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), '..', 'scripts', 'validation.json'), 'utf8'));
const arcsIn = () => S(() => window.__STATE.filteredFlows.length);
const lens = async (l) => { await page.click(`#lens-group [data-lens="${l}"]`); await page.waitForTimeout(700); };
const tab = async (t) => { await page.click(`#tab-group [data-tab="${t}"]`); await page.waitForTimeout(700); };

// Default: the Tariffs lens on the flat map, the world profile on the right
ok(await S(() => window.__STATE.lens === 'tariffs' && window.__STATE.tab === 'map' && window.__STATE.view === '2d' && window.Map3D.groundMode === 'tariff'),
    'default: Tariffs lens, Map view, 2D, ground coloured by tariff');
ok(/median 4\.0%/.test(await page.textContent('#legend-content')) && Math.abs(await S(() => window.__TARIFF_SCALE.median) - validation.people_without_2024.median_tariff_eu_once) < 0.01,
    'tariff colour scale is centred on the median economy, the EU counted once (4.0%, = pipeline)');
ok(!page.url().includes('v=') && !page.url().includes('l=') && !(await page.isVisible('#wall-scale')), 'default link carries no lens, no view (no wall ruler)');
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
ok(await page.textContent('#kpi-duty') === fmtB(validation.duty_2024_MFN.total), `JS duty total = pipeline (${await page.textContent('#kpi-duty')})`);
ok(await page.textContent('#kpi-duty-high') === fmtM(validation.duty_2024_MFN.high_need_importers), `JS high-need duty = pipeline (${await page.textContent('#kpi-duty-high')})`);
ok(await page.textContent('#kpi-need-high') === '6.4%' && await page.textContent('#kpi-need-low') === '2.7%' && await page.textContent('#kpi-need-gap') === '2.4×',
    'global MFN quartile medians 6.4 / 2.7 (2.4×), the EU counted once');
ok(/est\. duties \(MFN\)/.test(await page.textContent('#kpi-duty-label')), 'the duty KPI says it is an estimate at MFN rates');
ok(await arcsIn() === 0, `Tariffs lens draws no arcs (${await arcsIn()})`);

// Duties paid: circles sized by duties, plain ground; pointing at an economy previews its suppliers
await lens('duties');
ok(page.url().includes('l=duties') && await S(() => window.Map3D.groundMode === 'plain' && window.Map3D.nodeGroup.children.filter(m => m.userData.iso).length > 100),
    'Duties paid lens: plain ground, one circle per paying importer, l=duties in the link');
{
    const box0 = await page.locator('#map-container').boundingBox();
    const sp0 = await S(() => window.Map3D.screenOf('IND'));
    await page.mouse.move(box0.x + sp0.x, box0.y + sp0.y + 3);
    await page.waitForTimeout(700);
    ok(await S(() => window.Map3D.hoverArcObjects?.length || 0) > 0, 'Duties paid: pointing at India previews its supplier arcs');
    await page.mouse.move(5, 5);
}

// Trade flows: into the highest-need economies (15 corridors), all economies (40), by region
await lens('flows');
ok(await arcsIn() === 15 && await page.isVisible('#into-group'), `Trade flows: 15 largest corridors into the highest-need economies (${await arcsIn()})`);
await page.click('#into-group [data-into="all"]'); await page.waitForTimeout(500);
ok(await arcsIn() === 40 && page.url().includes('fi=all'), `Trade flows into all economies: 40 corridors (${await arcsIn()})`);
await page.click('#show-group [data-show="regions"]'); await page.waitForTimeout(500);
ok(await S(() => window.__STATE.filteredFlows.every(d => d.importerRegion)) && await arcsIn() <= 14 && page.url().includes('fs=regions'), `Trade flows by region: grouped arcs (${await arcsIn()})`);
await page.click('#show-group [data-show="corridors"]');
await page.click('#into-group [data-into="high"]'); await page.waitForTimeout(400);

// Safe water: the need map, no arcs, no wall labels
await lens('water');
ok(await S(() => window.Map3D.groundMode === 'need') && await arcsIn() === 0 && await page.locator('.lbl-wall').count() === 0, 'Safe water lens: need on the ground, nothing else');

// 3D walls belong to the Tariffs lens: the switch is on the stage bar there, and only there
ok(!(await page.isVisible('#dim-group')), 'the flat map / 3D walls switch is hidden outside the Tariffs lens');
await lens('tariffs');
const zoom2d = await S(() => window.Map3D.camera.zoom);
await page.click('#dim-group [data-dim="3d"]'); await page.waitForTimeout(1800);
ok(await S(() => window.__STATE.lens === 'tariffs' && window.__STATE.view === '3d') && page.url().includes('v=3d') && await page.isVisible('#wall-scale'),
    '3D walls: Tariffs lens in 3D, v=3d in the link, wall ruler shown');
ok(await S(() => window.Map3D.camera.zoom) > zoom2d, '3D walls: framed closer than the flat map');
// the whole framed box is on the stage, and the world's walls fill most of its width
{
    const box = await S(() => {
        const M = window.Map3D, w = M.container.clientWidth;
        const xs = ['USA', 'BRA', 'ZAF', 'IND', 'AUS', 'JPN'].map(i => M.screenOf(i));
        return { w, h: M.container.clientHeight, xs };
    });
    ok(box.xs.every(p => p.x > 0 && p.x < box.w && p.y > 0 && p.y < box.h), '3D walls: the Americas to Japan and Australia are on the stage');
}
// Beside the walls: the Compare bubbles, linked both ways; they fold away
{
    const side = () => S(() => ({ shown: document.body.classList.contains('cmp-side'), folded: document.body.classList.contains('cmp-folded'),
        dots: document.querySelectorAll('#cmp-side circle.cmp-b').length, map: window.Map3D.container.clientWidth }));
    const open = await side();
    ok(open.shown && !open.folded && open.dots === 135, `3D walls: need against tariff beside the map (${open.dots} bubbles)`);
    const hit = await page.locator('#cmp-side circle.cmp-b[data-iso="ETH"]').boundingBox();
    await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2); await page.waitForTimeout(500);
    ok(await S(() => window.Map3D.hoverIso === 'ETH') && /Ethiopia/.test(await page.textContent('#cmp-side .sc-tip')), 'side bar: pointing at a bubble lights its walls');
    const box = await page.locator('#map-container').boundingBox();
    const sp = await S(() => window.Map3D.screenOf('TCD'));
    await page.mouse.move(box.x + sp.x, box.y + sp.y + 3); await page.waitForTimeout(800);
    ok(await S(() => document.querySelector('#cmp-side circle.cmp-b.hover')?.dataset.iso === 'TCD'), 'side bar: pointing at an economy on the map rings its bubble');
    await page.mouse.move(5, 5);
    await page.click('#cmp-side [data-color="region"]'); await page.waitForTimeout(1200);
    ok(await S(() => getComputedStyle(document.querySelector('#cmp-side circle.cmp-b[data-iso="ETH"]')).fill) === 'rgb(163, 95, 42)'
        && /Africa.*Oceania/.test(await page.textContent('#cmp-side-key')) && page.url().includes('cb=region'), 'side bar: bubbles coloured by region, cb=region in the link');
    await page.click('#cmp-side [data-color="tariff"]');
    await page.click('#cmp-fold'); await page.waitForTimeout(900);
    const folded = await side();
    ok(folded.folded && folded.map > open.map + 200 && await page.isVisible('#cmp-open') && !(await page.isVisible('#cmp-side-wrap')),
        `side bar folds to a tab, the map takes the width (${open.map} → ${folded.map} px)`);
    await page.click('#cmp-open'); await page.waitForTimeout(900);
    ok(!(await side()).folded && await page.isVisible('#cmp-side-wrap'), 'side bar opens again');
    const again = await page.locator('#cmp-side circle.cmp-b[data-iso="ETH"]').boundingBox();
    await page.mouse.click(again.x + again.width / 2, again.y + again.height / 2); await page.waitForTimeout(1500);
    ok(await page.textContent('#panel-country-name') === 'Ethiopia', 'side bar: a click selects the economy');
    await page.mouse.move(5, 5);
}
ok(await arcsIn() === 0, `3D walls: a selected economy draws no arcs over the walls (${await arcsIn()})`);
await page.click('#panel-close-btn'); await page.waitForTimeout(500);
await page.selectOption('#region-select', 'Africa'); await page.waitForTimeout(1200);
ok(await S(() => { const M = window.Map3D, d = M.valTex.image.data, st = (i) => d[M.isoIndex[i] * 4 + 2]; return st('BRA') === 4 && st('ETH') === 0; }),
    '3D walls: with a region chosen only its walls stand');
await page.selectOption('#region-select', 'Global'); await page.waitForTimeout(800);

await page.selectOption('#product-select', 'filtration'); await page.waitForTimeout(500);
ok(page.url().includes('p=filtration'), 'deep link records product');
await page.selectOption('#region-select', 'Europe'); await page.waitForTimeout(1500);
ok(await page.textContent('#kpi-scope') === 'Europe' && await page.textContent('#panel-country-name') === 'Europe', 'region filter updates the KPI scope and the profile');
const wallLbls = await page.$$eval('.lbl-wall .lw-name', els => els.map(e => e.textContent));
ok(!wallLbls.some(n => /Algeria|Ethiopia|Brazil|Iran/.test(n)), `wall labels follow region (${wallLbls.join(', ')})`);
await page.selectOption('#year-select', '2012');
await page.waitForFunction(() => location.hash.includes('y=2012'), null, { timeout: 8000 }).catch(() => {});
ok(page.url().includes('y=2012'), 'year select: ' + page.url().split('#')[1]);
await page.selectOption('#region-select', 'Global');
await page.selectOption('#product-select', 'all');
await page.selectOption('#year-select', '2024'); await page.waitForTimeout(800);
await page.click('#dim-group [data-dim="2d"]'); await page.waitForTimeout(1200);
ok(await S(() => window.__STATE.view === '2d') && !page.url().includes('v='), 'Flat map: back to 2D, no view in the link');
{
    // a view the reader has chosen survives the switch; Reset frames the scope again
    // (the camera animates; on slow software GL a fixed wait reads it mid-flight, so wait until the zoom stops changing)
    const settled = async () => { let last = -1; for (let i = 0; i < 60; i++) { const z = await S(() => window.Map3D.camera.zoom); if (Math.abs(z - last) < 1e-9) return z; last = z; await page.waitForTimeout(300); } return last; };
    // the switch to the flat map may still be moving the camera, and a zoom pressed meanwhile is overwritten: press again until the view has zoomed in
    const start = await settled();
    for (let attempt = 0; attempt < 4; attempt++) {
        await page.click('#view-zoom-in'); await page.click('#view-zoom-in');
        let zoomed = false;
        for (let i = 0; i < 10 && !zoomed; i++) { await page.waitForTimeout(300); zoomed = await S(() => window.Map3D.camera.zoom) > start * 1.3; }
        if (zoomed) break;
    }
    const own = await settled();
    await page.click('#dim-group [data-dim="3d"]'); await page.waitForTimeout(300);
    const kept = await settled();
    await page.click('#view-reset'); await page.waitForTimeout(300); await settled();
    const framed = await S(() => ({ zoom: window.Map3D.camera.zoom, moved: window.Map3D.moved }));
    ok(Math.abs(kept - own) < 1e-6 && framed.zoom < own && !framed.moved, `3D walls: a zoomed view is kept (${own.toFixed(2)}), Reset frames it again (${framed.zoom.toFixed(2)})`);
    await page.click('#dim-group [data-dim="2d"]'); await page.waitForTimeout(1200);
}

// Names: the official UN (M49) ones, on map labels too; the search finds them without accents or curly apostrophes
ok(await S(() => { const c = window.__STATE.countries; return c.COD.name === 'Democratic Republic of the Congo' && c.USA.name === 'United States of America'
    && c.TWN.name === 'China, Taiwan Province of' && Object.values(c).every(x => x.short === x.name); }), 'names: official UN (M49) names everywhere, map labels included');
await page.fill('#search-input', "cote d'iv");
await page.waitForTimeout(200);
ok(/Côte d’Ivoire/.test(await page.textContent('#search-list')), 'search finds "Côte d’Ivoire" typed as "cote d\'iv"');
await page.fill('#search-input', '');

// Find an economy → its profile; in Trade flows, its suppliers or its markets
await page.fill('#search-input', 'Ken');
await page.waitForTimeout(200);
ok(/Kenya/.test(await page.textContent('#search-list')), 'search lists Kenya for "Ken"');
await page.keyboard.press('Enter');
await page.waitForTimeout(1200);
ok(await page.textContent('#panel-country-name') === 'Kenya' && page.url().includes('c=KEN'), 'search opens Kenya\'s profile (c=KEN)');
await lens('flows');
ok(await page.isVisible('#dir-group') && await arcsIn() > 0 && await S(() => window.__STATE.filteredFlows.every(d => d.importer === 'KEN')), `Trade flows: Kenya's suppliers (${await arcsIn()} arcs)`);
await page.click('#dir-group [data-dir="exp"]'); await page.waitForTimeout(500);
ok(page.url().includes('fd=exp') && await S(() => window.__STATE.filteredFlows.every(d => d.exporter === 'KEN')), 'Its markets: Kenya\'s exports');
await page.click('#dir-group [data-dir="imp"]');
await page.click('#panel-close-btn'); await page.waitForTimeout(500);
ok(await page.textContent('#panel-country-name') === 'World', 'closing the economy gives the world profile back');
await lens('tariffs');

// Country profile
await S(() => window.App.focusCountry('ETH'));
await page.waitForTimeout(1500);
ok(await page.textContent('#panel-country-name') === 'Ethiopia', 'profile opens for Ethiopia');
ok(/11\.5%/.test(await page.textContent('#panel-body')), 'profile shows the tariff');
{
    const body = (await page.textContent('#panel-body')).replace(/\s+/g, ' ');
    ok(/MFN tariff compared/.test(body) && /Highest-need economies \(median\)/.test(body) && /Least developed countries \(median\)/.test(body) && /World \(median\) 4\.0%/.test(body),
        'profile compares the tariff with its region, the highest-need economies, the LDCs and the world (EU once)');
    ok(/known only from the exporters' reports/.test(body), 'profile: Ethiopia\'s 2024 imports are flagged as mirror data');
    ok(/million people/.test(body), 'profile: people without safely managed drinking water');
}
await page.screenshot({ path: path.join(OUT, 'i1-ethiopia.png') });
await page.waitForSelector('#panel-body svg[aria-label="Imports and exports trend"]', { timeout: 10000 });
ok(trendRequests === 1, `trend.json loaded once (${trendRequests} request)`);
ok(flowYears.size < 15, `the map views do not load every year (${flowYears.size} of 15 flows files so far)`);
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
await page.click('#view-reset'); await page.waitForTimeout(1500);
{
    const box = await page.locator('#map-container').boundingBox();
    const sp = await S(() => window.Map3D.screenOf('TCD'));
    await page.mouse.move(box.x + sp.x, box.y + sp.y + 4);
    await page.waitForTimeout(700);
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
    ok(r.n === 10 && /Who supplies the highest-need economies/.test(r.head) && /China since 2021/.test(r.head) && page.url().includes('t=race'),
        `Over time: 10 bars, "${r.head.match(/Largest supplier:[^.]*$/)?.[0] || ''}"`);
}
await page.click('#race-who [data-race="buyers"]'); await page.waitForTimeout(800);
ok(page.url().includes('rw=buyers') && /largest buyers/i.test(await page.textContent('#race-head')), 'Over time: buyers');
await page.click('#race-who [data-race="suppliers"]');
await page.selectOption('#year-select', '2012'); await page.waitForTimeout(1500);
ok(/2012/.test(await page.textContent('#race-svg .race-year')), 'Over time follows the year');
await page.selectOption('#year-select', '2024'); await page.waitForTimeout(800);

// Compare: one bubble per economy with both figures; the high need · high tariff corner
await tab('compare');
{
    const c = await S(() => ({ n: document.querySelectorAll('#cmp-svg circle.cmp-b').length, hh: document.querySelectorAll('#cmp-svg circle.cmp-b.hh').length }));
    ok(c.n === 135 && c.hh === 26, `Compare: ${c.n} bubbles (one per importer), ${c.hh} in the corner`);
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
    ok(!page.url().includes('cb=') && /median 4\.0%/.test(await page.textContent('#cmp-colors')), 'Compare: back to the tariff colours');
    await page.click('#panel-close-btn'); await page.waitForTimeout(300);
}

// An old link (before the lenses) opens on the matching lens
await Promise.all([page.waitForEvent('load'), S(() => { location.hash = 'y=2024&p=all&d=MFN&r=Global&f=top'; })]);
await page.waitForFunction(() => window.__wwtReady === true, null, { timeout: 60000 });
await page.waitForTimeout(800);
ok(await S(() => window.__STATE.lens === 'flows') && await arcsIn() === 15, 'old link f=top opens Trade flows into the highest-need economies');
await lens('tariffs');

// Animation, time line, legend, methodology
await page.click('#anim-btn');
await page.waitForTimeout(4500);
const y = await page.inputValue('#year-select');
ok(+y >= 2010 && +y <= 2024, `animation advancing (year ${y})`);
await page.click('#anim-btn');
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
await page.click('#methodology-btn');
ok(await page.isVisible('#methodology-modal .method-section'), 'methodology modal opens');
{
    const m = await page.textContent('#methodology-modal');
    ok(/Terms/.test(m) && /Most-favoured-nation/.test(m) && /Version and data/.test(m) && /The European Union counts once/.test(m),
        'methodology: terms, the EU counted once (with the sensitivity table), version and data');
}
await page.keyboard.press('Escape');

// Version, link previews, the data package
ok(/Version 1\.0/.test(await page.textContent('#release')), 'footer shows the release');
{
    const logos = await S(() => [...document.querySelectorAll('a.logo-link')].map(a => ({ href: a.href, target: a.target, rel: a.rel, logo: !!a.querySelector('img[alt*="UNCTAD"]') })));
    ok(logos.length === 2 && logos.every(l => l.href === 'https://unctad.org/' && l.target === '_blank' && /noopener/.test(l.rel) && l.logo),
        'the UNCTAD logo (story and explorer) links to unctad.org in a new tab');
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
    ok(await page.evaluate(() => document.body.classList.contains('story') && location.hash === ''), 'Story button opens the story again');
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
