// Where wastewater is treated (treatment.html): wastewater treatment plants on record and the people around them, for the
// world, a region or one economy. Data: public/data/treatment/ (scripts/process_treatment.py) and, for the context
// figures, the Trade & Tariff Monitor's countries.json, water.json and tariffs.json.
//
// Address: #r=Africa (a region) · #c=DZA (an economy) · &v=flat (the flat map) · &m=reach (columns coloured by the share of
// people with no plant on record within 10 km); no hash = the world.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '../styles/treatment.less';
import * as d3 from 'd3';
import { STATE, TARIFF_SCALE, fmtPct } from '../config.js';
import { initSearch } from '../search.js';
import { prefersReducedMotion } from '../motion.js';
import { TreatmentMap, decodeGrid, coarsen, DENSITY, REACH, LEVEL_COLORS, plantOuter } from './scene.js';
import { Strip } from './strip.js';

const REGIONS = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'];
const LEVEL_NAMES = ['Primary', 'Secondary', 'Advanced'];
const LEVEL_NOTES = ['settling: solids removed', 'biological: most organic matter removed', 'nutrients or pathogens removed as well'];
const QUALITY = ['reported', 'reported as population equivalent', 'estimated'];
// How the people served are known, in words
const quality = (q) => (q[2] >= 99 ? 'Every figure of people served here is an estimate by HydroWASTE; none is reported.'
    : `People served: ${q.map((v, i) => (v ? `${v}% ${['reported', 'population equivalents', 'estimated by HydroWASTE'][i]}` : null)).filter(Boolean).join(', ')}.`);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// People as the UN reports them: 1.2 billion, 163 million, 8.4 million, 52 thousand
const people = (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)} billion` : v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '')} million`
    : v >= 1e3 ? `${Math.round(v / 1e3)} thousand` : d3.format(',')(Math.round(v)));
const share = (v) => (v == null ? '—' : v < 10 && v > 0 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`);
const count = d3.format(',');

const D = {};                 // loaded data
const grids = new Map();      // iso -> decoded grid (or null)
const S = { kind: 'world', region: null, iso: null, levels: [true, true, true], mode: '3d', colour: 'density' };
let map, strip;

async function load() {
    const j = (p) => fetch(p).then(r => { if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); });
    const [summary, plants, cities, countries, water, tariffs, topo, world] = await Promise.all([
        j('data/treatment/summary.json'), j('data/treatment/plants.json'), j('data/treatment/cities.json'),
        j('data/countries.json'), j('data/water.json'), j('data/tariffs.json'), j('assets/worldmap-economies-4326.topo.json'),
        fetch('data/treatment/grid/world.bin').then(r => r.arrayBuffer()),
    ]);
    Object.assign(D, { summary, plants, cities, countries, water, tariffs, topo });
    D.worldFine = decodeGrid(world);
    D.worldCoarse = coarsen(D.worldFine);
    D.m49 = Object.fromEntries(Object.entries(countries).filter(([, c]) => c.m49).map(([iso, c]) => [String(+c.m49), iso]));
    D.colorCode = Object.fromEntries(topo.objects.economies.geometries.map(g => [g.properties.code, g.properties['color-code']]));

    // MFN tariff on the equipment: the simple average of the 16 HS codes (as the Monitor); colours centred on the median
    // economy, the EU's 27 members counted once (one common tariff)
    D.tariff = {};
    for (const [iso, t] of Object.entries(tariffs)) {
        const r = (t.MFN?.r || []).filter(v => v != null);
        if (r.length) D.tariff[iso] = d3.mean(r);
    }
    const eu = Object.keys(D.tariff).filter(k => countries[k]?.eu);
    const units = Object.keys(D.tariff).filter(k => !countries[k]?.eu).map(k => D.tariff[k]);
    if (eu.length) units.push(d3.mean(eu, k => D.tariff[k]));
    D.median = d3.median(units);
    TARIFF_SCALE.set(D.median);
    Object.assign(STATE, { countries, water, tariffs, walls: summary.economies });
}

const isoOfFeature = (f) => {
    const code = String(f.properties.code);
    const cc = /^\d+$/.test(code) ? code : D.colorCode[code];
    return cc ? D.m49[String(+cc)] || null : null;
};
const nameOf = (iso) => D.countries[iso]?.name || iso;
const ecoOf = (iso) => D.summary.economies[iso];

// ── Routing ──────────────────────────────────────────────────────────────────
function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    const c = h.get('c'), r = h.get('r');
    S.mode = h.get('v') === 'flat' ? 'flat' : '3d';
    S.colour = h.get('m') === 'reach' ? 'reach' : 'density';
    if (c && ecoOf(c)) Object.assign(S, { kind: 'economy', iso: c, region: ecoOf(c).region });
    else if (REGIONS.includes(r)) Object.assign(S, { kind: 'region', region: r, iso: null });
    else Object.assign(S, { kind: 'world', region: null, iso: null });
}
function go({ c = null, r = null } = {}) {
    const p = new URLSearchParams();
    if (c) p.set('c', c); else if (r) p.set('r', r);
    if (S.mode === 'flat') p.set('v', 'flat');
    if (S.colour === 'reach') p.set('m', 'reach');
    const h = p.toString();
    if (h === location.hash.slice(1)) return;
    if (h) location.hash = h; else history.pushState(null, '', location.pathname + location.search);
    if (!h) route();
}
// the map's settings (flat, colour) written to the address without reloading the place
function writeView() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (S.mode === 'flat') p.set('v', 'flat'); else p.delete('v');
    if (S.colour === 'reach') p.set('m', 'reach'); else p.delete('m');
    history.replaceState(null, '', p.toString() ? `#${p}` : location.pathname + location.search);
}
function setColour(k) {
    if (k === S.colour) return;
    S.colour = k;
    map.setColorBy(k);
    syncLegend();
    renderPanel();
    writeView();
}

async function gridOf(iso) {
    if (!grids.has(iso)) {
        const e = ecoOf(iso);
        grids.set(iso, e?.grid ? await fetch(`data/treatment/grid/${iso}.bin`).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => b && decodeGrid(b)) : null);
    }
    return grids.get(iso);
}

// A city's 1 km cells (cities.json column g names the file; 0 = none: the economy is drawn in 1 km cells already, or
// the city is not among those cut by scripts/extract_citycells.py)
const cityGrids = new Map();
function cityGrid(i) {
    const g = D.cities.g?.[i];
    if (!g) return Promise.resolve(null);
    if (!cityGrids.has(g)) {
        cityGrids.set(g, fetch(`data/treatment/city/${g}.bin`).then(r => (r.ok ? r.arrayBuffer() : null))
            .then(b => b && decodeGrid(b)).catch(() => null));
    }
    return cityGrids.get(g);
}
const inView = (i) => S.kind === 'economy' && D.plants.isos[D.cities.e[i]] === S.iso;

// A click on a city of the economy in view: fly to it, in 1 km cells where there are some
async function openCity(i) {
    const grid = await cityGrid(i);
    if (!inView(i)) return;                // the reader moved on meanwhile
    if (grid) map.setDetail(grid, { frame: true, key: i });
    else map.flyTo(D.cities.lon[i], D.cities.lat[i], 5);
}

// Zoomed in by hand: the 1 km cells of the nearest city within 40 km of the map's centre
function nearCity(lon, lat) {
    if (S.kind !== 'economy') return;
    const C = D.cities, idx = D.plants.isos.indexOf(S.iso), kx = 111.32 * Math.cos(lat * Math.PI / 180);
    let best = -1, bd = 40;
    for (let i = 0; i < C.name.length; i++) {
        if (C.e[i] !== idx || !C.g?.[i]) continue;
        const d = Math.hypot((C.lon[i] - lon) * kx, (C.lat[i] - lat) * 110.57);
        if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) cityGrid(best).then(g => { if (g && inView(best)) map.setDetail(g, { frame: false, key: best }); });
}

// Opening a place: from the world or a region into an economy, the camera first flies to it on the map in view (while
// its cells load) and the economy's own map then fades in; out of an economy, the wider map starts on it and pulls back.
// body.tp-moving lasts until the camera and the panel's figures have settled (qa/treatment.mjs waits for it).
let routeN = 0;
async function route(animate = true) {
    const n = ++routeN;
    const prev = { kind: S.kind, iso: S.iso, region: S.region };
    readHash();
    document.body.classList.add('tp-moving');
    const gridP = S.kind === 'economy' ? gridOf(S.iso) : null;
    if (animate && S.kind === 'economy' && prev.kind !== 'economy' && map.view) await map.flyToPlace(S.iso);
    let view;
    if (S.kind === 'economy') {
        view = { kind: 'economy', iso: S.iso, grid: await gridP, coords: D.countries[S.iso]?.coords || [0, 0] };
    } else if (S.kind === 'region') {
        const isos = Object.entries(D.summary.economies).filter(([, e]) => e.region === S.region).map(([k]) => k);
        view = {
            kind: 'region', region: S.region, grid: D.worldFine, regionIsos: new Set(isos),
            regionCoords: isos.filter(k => D.countries[k]?.coords).map(k => [k, D.countries[k].coords]),
            pops: Object.fromEntries(isos.map(k => [k, ecoOf(k).pop])),
        };
    } else {
        view = { kind: 'world', grid: D.worldCoarse };
    }
    if (n !== routeN) return;              // the reader moved on meanwhile
    map.mode = S.mode;
    map.colorBy = S.colour;
    map.show(view, { animate, from: prev.kind === 'economy' && S.kind !== 'economy' ? prev.iso : null });
    syncTools();
    const counted = renderPanel(true);
    renderLegend();
    strip.update({
        selected: S.iso, region: S.region,
        marks: {
            world: [D.summary.world.share, `World ${share(D.summary.world.share)}`],
            region: S.region ? [D.summary.regions[S.region].share, `${S.region} ${share(D.summary.regions[S.region].share)}`] : null,
        },
    });
    document.title = `${S.kind === 'world' ? 'World' : S.kind === 'region' ? S.region : nameOf(S.iso)} · Where Wastewater Is Treated`;
    $('tp-loading').classList.add('hidden');
    Promise.all([map.moving, counted]).then(() => { if (n === routeN) document.body.classList.remove('tp-moving'); });
}

// ── Panel ────────────────────────────────────────────────────────────────────
function levelRows(s) {
    return [2, 1, 0].map(lv => `
        <label class="tp-row tp-lvl" title="${LEVEL_NAMES[lv]} treatment: ${LEVEL_NOTES[lv]}">
            <input type="checkbox" data-lvl="${lv}" ${S.levels[lv] ? 'checked' : ''}>
            <span class="tp-key" style="--c:${LEVEL_COLORS[lv]}"></span>
            <span class="tp-row-name">${LEVEL_NAMES[lv]}</span>
            <span class="tp-bar"><i data-k="lvl${lv}" style="width:${Math.min(100, s.by[lv])}%;background:${LEVEL_COLORS[lv]}"></i></span>
            <span class="tp-row-val">${share(s.by[lv])}</span>
            <span class="tp-row-sub">${count(s.plants[lv])} plants</span>
        </label>`).join('');
}

// People with no plant on record within 10 km; the row colours the map by it (and back)
function reachSec(s) {
    if (s.far == null) return '';
    const on = S.colour === 'reach', km = D.summary.reachKm;
    return `<div class="tp-sec"><div class="tp-sec-h">Distance to a plant on record <small>share of all people</small></div>
        <button class="tp-row tp-link tp-reach${on ? ' on' : ''}" type="button" data-colour="${on ? 'density' : 'reach'}" aria-pressed="${on}">
            <span class="tp-row-name">No plant within ${km} km</span>
            <span class="tp-bar"><i data-k="reach" style="width:${Math.min(100, s.far)}%"></i></span>
            <span class="tp-row-val">${share(s.far)}</span>
            <span class="tp-row-sub">about ${people(s.farPop)} people · ${on ? 'shown on the map' : 'show them on the map'}</span></button>
        <p class="tp-note">A plant nearby is not a connection to it, and plants missing from the records make this share larger than it is.</p></div>`;
}

function headline(s, where) {
    const n = d3.sum(s.plants);
    if (!n) {
        return `<div class="tp-big"><b>None</b></div>
            <p class="tp-lede">no wastewater treatment plant is on record for ${esc(where)}</p>
            <p class="tp-sub">HydroWASTE lists none here; that does not mean there is none.</p>`;
    }
    return `<div class="tp-big"><b data-v="${s.share}">${share(s.share)}</b></div>
        <p class="tp-lede">of people are served by a wastewater treatment plant on record</p>
        <p class="tp-sub">${count(n)} plant${n > 1 ? 's' : ''} on record serve about ${people(s.served)} of ${people(s.pop)} people.</p>`;
}

// enter: a new place. Its figures move from the last place's: the headline counts to its share, the bars common to both
// (levels, distance) grow or shrink from their old length, the others grow from zero; the words rise in. Returns a
// promise that resolves when the headline has counted.
let lastBig = null;
function renderPanel(enter = false) {
    const panel = $('tp-panel');
    const before = new Map([...panel.querySelectorAll('.tp-bar i[data-k]')].map(el => [el.dataset.k, el.style.width]));
    const sum = D.summary;
    const crumbs = [`<a href="#" data-go="world">World</a>`];
    let html;
    if (S.kind === 'world') {
        const s = sum.world;
        html = `<h2 class="tp-place">World</h2>${headline(s, 'the world')}
            <div class="tp-sec"><div class="tp-sec-h">By level of treatment <small>share of all people · tick to show the plants</small></div>${levelRows(s)}</div>
            ${reachSec(s)}
            <div class="tp-sec"><div class="tp-sec-h">By region <small>share of people served</small></div>
            ${REGIONS.map(r => {
                const x = sum.regions[r];
                return `<button class="tp-row tp-link" data-go-region="${r}">
                    <span class="tp-row-name">${r}</span>
                    <span class="tp-bar"><i style="width:${x.share}%"></i></span>
                    <span class="tp-row-val">${share(x.share)}</span>
                    <span class="tp-row-sub">${count(d3.sum(x.plants))} plants</span></button>`;
            }).join('')}</div>
            <p class="tp-caveat">Records are thinnest where the need is greatest: in the least developed countries, every figure of people served is an estimate. A place without a recorded plant may still have one.</p>`;
    } else if (S.kind === 'region') {
        const s = sum.regions[S.region];
        crumbs.push(`<span>${S.region}</span>`);
        const gaps = Object.entries(sum.economies).filter(([, e]) => e.region === S.region)
            .map(([iso, e]) => ({ iso, e, gap: e.pop - e.served })).sort((a, b) => b.gap - a.gap).slice(0, 8);
        html = `<h2 class="tp-place">${S.region}</h2>${headline(s, S.region)}
            <div class="tp-sec"><div class="tp-sec-h">By level of treatment <small>share of all people · tick to show the plants</small></div>${levelRows(s)}</div>
            ${reachSec(s)}
            <div class="tp-sec"><div class="tp-sec-h">Most people not served <small>by a recorded plant</small></div>
            ${gaps.map(({ iso, e, gap }) => `<button class="tp-row tp-link" data-go-eco="${iso}">
                <span class="tp-row-name">${esc(nameOf(iso))}</span>
                <span class="tp-bar"><i style="width:${e.share || 0}%"></i></span>
                <span class="tp-row-val">${d3.sum(e.plants) ? share(e.share) : 'none'}</span>
                <span class="tp-row-sub">${people(gap)} not served</span></button>`).join('')}</div>
            <p class="tp-caveat">Bars: share of people served by a recorded plant. A low share can mean few plants or few records.</p>`;
    } else {
        const iso = S.iso, s = ecoOf(iso), name = nameOf(iso);
        if (s.region) crumbs.push(`<a href="#r=${s.region}">${s.region}</a>`);
        crumbs.push(`<span>${esc(name)}</span>`);
        const idx = D.plants.isos.indexOf(iso), C = D.cities;
        const top = [];
        for (let i = 0; i < C.name.length && top.length < 8; i++) if (C.e[i] === idx) top.push(i);
        const w = D.water[iso], t = D.tariff[iso];
        const q = s.q, estimated = q[2] >= 50;
        html = `<h2 class="tp-place">${esc(name)}</h2>${headline(s, name)}
            ${d3.sum(s.plants) ? `<div class="tp-sec"><div class="tp-sec-h">By level of treatment <small>share of all people · tick to show the plants</small></div>${levelRows(s)}</div>` : ''}
            ${reachSec(s)}
            ${top.length ? `<div class="tp-sec"><div class="tp-sec-h">Largest cities <small>plants on record within reach</small></div>
            ${top.map(i => `<button class="tp-row tp-link tp-cityrow" data-city="${i}">
                <span class="tp-row-name">${esc(C.name[i])}</span>
                <span class="tp-row-sub">${people(C.pop[i])}</span>
                <span class="tp-row-val ${C.n[i] ? '' : 'c-caveat'}">${C.n[i] ? `${C.n[i]} plant${C.n[i] > 1 ? 's' : ''}` : 'none on record'}</span></button>`).join('')}</div>` : ''}
            <div class="tp-sec tp-ctx"><div class="tp-sec-h">The same economy in the Trade &amp; Tariff Monitor</div>
                <p><b class="c-need">${w ? fmtPct(w.without) : '—'}</b> of people without safely managed drinking water <small>WHO/UNICEF JMP ${w?.year || ''}</small></p>
                <p><b class="${t != null && t > D.median ? 'c-hi' : ''}">${t == null ? '—' : fmtPct(t)}</b> MFN tariff on treatment equipment <small>${t == null ? '' : t > D.median ? 'above' : 'at or below'} the median economy, ${fmtPct(D.median)}</small></p>
                <a class="tp-more" href="./#y=2024&c=${iso}">Trade and tariffs for ${esc(name)} <span aria-hidden="true">&rarr;</span></a>
            </div>
            ${d3.sum(s.plants) ? `<p class="${estimated ? 'tp-caveat' : 'tp-note'}">${quality(q)}${s.raw > s.pop ? ' Capped at the population: population equivalents include industry.' : ''} A city without a recorded plant may still have one.</p>` : ''}`;
    }
    panel.innerHTML = `<nav class="tp-crumbs" aria-label="Where">${crumbs.join('<i>›</i>')}</nav>${html}`;
    const big = panel.querySelector('.tp-big b[data-v]'), from = lastBig ?? 0, to = big ? +big.dataset.v : 0;
    lastBig = to;
    if (!enter || prefersReducedMotion()) return Promise.resolve();
    panel.scrollTop = 0;
    panel.classList.remove('tp-enter');
    void panel.offsetWidth;                // restart the CSS animation
    panel.classList.add('tp-enter');
    const bars = [...panel.querySelectorAll('.tp-bar i')].map(el => [el, el.style.width]);
    for (const [el] of bars) el.style.width = before.get(el.dataset.k) ?? '0%';
    void panel.offsetWidth;
    for (const [el, w] of bars) el.style.width = w;          // .tp-bar i has a CSS transition on its width
    if (!big || from === to) return Promise.resolve();
    return new Promise((resolve) => {
        const t0 = performance.now(), ms = 650;
        const step = () => {
            const t = Math.min(1, (performance.now() - t0) / ms);
            big.textContent = share(from + (to - from) * d3.easeCubicOut(t));
            if (t < 1) requestAnimationFrame(step); else resolve();
        };
        step();
    });
}

// The legend keeps the same size in every view (the map is framed around it: setInset): both colourings of the columns
// are laid in the same place, the one not in use hidden
function renderLegend() {
    const sizes = [1e4, 1e5, 1e6], km = D.summary.reachKm, flat = S.mode === 'flat';
    const ramp = (colors, ticks) => `<div class="tp-ramp" style="--n:${colors.length}">${colors.map(c => `<i style="background:${c}"></i>`).join('')}</div>
        <div class="tp-ticks">${ticks.map((t, i) => `<span style="left:${((i + 1) / colors.length) * 100}%">${t}</span>`).join('')}</div>`;
    const seg = [['density', 'People per km²'], ['reach', `Plant within ${km} km`]]
        .map(([k, label]) => `<button type="button" data-colour="${k}" class="${S.colour === k ? 'on' : ''}" aria-pressed="${S.colour === k}">${label}</button>`).join('');
    $('tp-legend').innerHTML = `
        <div class="tp-lg"><div class="tp-lg-seg" role="group" aria-label="Colour of the columns">${seg}</div>
            <div class="tp-lg-alt">
                <div data-key="density" class="${S.colour === 'density' ? '' : 'off'}">${ramp(DENSITY.colors, ['10', '50', '250', '1,000', '5,000'])}
                    <div class="tp-lg-note">${flat ? 'Colour' : 'Height and colour'}: people per km²</div></div>
                <div data-key="reach" class="${S.colour === 'reach' ? '' : 'off'}">${ramp(REACH.colors, REACH.domain.map(v => `${Math.round(v * 100)}%`))}
                    <div class="tp-lg-note">Share of people with no plant on record within ${km} km${flat ? '' : '; height: people per km²'}</div></div>
            </div></div>
        <div class="tp-lg"><div class="tp-lg-h">Treatment plants <small>level of treatment</small></div>
            <div class="tp-lvls">${[2, 1, 0].map(lv => `<span><i style="background:${LEVEL_COLORS[lv]}"></i>${LEVEL_NAMES[lv]}</span>`).join('')}</div>
            <div class="tp-sizes">${sizes.map(p => {
                const d = plantOuter(p, S.kind, map?.plantF);
                return `<span><b><i style="width:${d}px;height:${d}px"></i></b>${people(p)}</span>`;
            }).join('')}</div>
            <div class="tp-lg-note">Dot size: people served</div></div>`;
}

// the colouring switched: the legend's buttons and keys follow (the keys cross-fade: CSS)
function syncLegend() {
    document.querySelectorAll('#tp-legend [data-colour]').forEach(b => {
        b.classList.toggle('on', b.dataset.colour === S.colour);
        b.setAttribute('aria-pressed', b.dataset.colour === S.colour);
    });
    document.querySelectorAll('#tp-legend [data-key]').forEach(k => k.classList.toggle('off', k.dataset.key !== S.colour));
}

function syncTools() {
    document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
}

// ── Tooltip ──────────────────────────────────────────────────────────────────
function tip(html, e) {
    const el = $('tp-tip');
    if (!html) { el.classList.add('hidden'); return; }
    el.innerHTML = html;
    el.classList.remove('hidden');
    const r = $('tp-stage').getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
    if (x + w > r.width - 8) x = e.clientX - r.left - w - 14;
    if (y + h > r.height - 8) y = e.clientY - r.top - h - 14;
    el.style.transform = `translate(${x}px,${y}px)`;
}

// The economy a click on the map opens: its land; on the world's map, also its columns and plants
function openable(hit) {
    if (!hit) return null;
    const iso = hit.type === 'land' ? hit.iso : S.kind === 'economy' ? null
        : hit.type === 'cell' ? hit.iso : hit.type === 'plant' ? D.plants.isos[D.plants.e[hit.i]] : null;
    return iso && iso !== S.iso && ecoOf(iso) ? iso : null;
}

function describe(hit) {
    if (!hit) return null;
    const P = D.plants, open = openable(hit), where = open ? `<small>${esc(nameOf(open))} · click to open</small>` : '';
    if (hit.type === 'plant') {
        const i = hit.i, iso = P.isos[P.e[i]];
        return `<b>Wastewater treatment plant</b><span>Serves ${people(P.pop[i])} people (${QUALITY[P.q[i] - 1] || QUALITY[2]})</span>
            <span>${LEVEL_NAMES[P.lvl[i]]} treatment</span>${where || (iso ? `<small>${esc(nameOf(iso))}</small>` : '')}`;
    }
    if (hit.type === 'cell') {
        const km = D.summary.reachKm, small = hit.km < 2;
        const far = hit.far == null ? '' : small ? (hit.far >= 0.5 ? `No plant on record within ${km} km` : `A plant on record within ${km} km`)
            : `${share(hit.far * 100)} with no plant on record within ${km} km`;
        return `<b>About ${people(hit.pop)} people</b><span>${d3.format(',.0f')(hit.dens)} per km² · cells of ${small ? '1' : Math.round(hit.km)} km</span>
            ${far ? `<span>${far}</span>` : ''}${where}`;
    }
    if (hit.type === 'land') {
        const e = ecoOf(hit.iso);
        if (!e) return `<b>${esc(nameOf(hit.iso))}</b>`;
        const n = d3.sum(e.plants);
        return `<b>${esc(nameOf(hit.iso))}</b><span>${n ? `${share(e.share)} of people served by a recorded plant` : 'No plant on record'}</span>
            <span>${count(n)} plants · ${people(e.pop)} people</span>${open ? '<small>Click to open</small>' : ''}`;
    }
    return null;
}

function cityTip(i) {
    const C = D.cities;
    return `<b>${esc(C.name[i])}</b><span>${people(C.pop[i])} people (urban centre, 2025)</span>
        <span>${C.n[i] ? `${C.n[i]} plant${C.n[i] > 1 ? 's' : ''} on record within ${Math.round(C.reach[i])} km, serving ${people(C.s[i])}` : `No plant on record within ${Math.round(C.reach[i])} km`}</span>`;
}

// The economy pointed at (map, strip, a region's list), tinted on the map; not while the camera flies to or from a place,
// which it marks itself
const mark = (iso) => { if (!document.body.classList.contains('tp-moving')) map.setHover(iso); };

// ── Start ────────────────────────────────────────────────────────────────────
async function start() {
    try {
        await load();
    } catch (err) {
        $('tp-loading').textContent = 'The data could not be loaded.';
        throw err;
    }
    map = new TreatmentMap($('tp-map'), {
        onHover: (hit, e) => {
            const iso = openable(hit);
            tip(describe(hit), e);
            mark(iso);
            $('tp-map').style.cursor = iso ? 'pointer' : '';
        },
        onClick: (hit) => { const iso = openable(hit); if (iso) go({ c: iso }); },
        onCity: (i, e) => tip(i == null ? null : cityTip(i), e),
        onCityClick: (i) => {
            const iso = D.plants.isos[D.cities.e[i]];
            if (inView(i)) openCity(i);
            else if (iso && ecoOf(iso)) go({ c: iso });
        },
        onNear: nearCity,
    });
    map.setStatic({ topo: D.topo, plants: D.plants, cities: D.cities, isoOfFeature });
    window.__tpMap = map;      // for qa/treatment.mjs
    renderLegend();
    // the map's free area: right of the panel, left of the tools, above the strip; the legend's corner (bottom right)
    const setInset = () => {
        const stage = $('tp-stage').getBoundingClientRect(), panel = $('tp-panel').getBoundingClientRect(), lg = $('tp-legend');
        const wide = stage.width >= 768;
        map.inset = {
            left: wide ? panel.right - stage.left : 0, bottom: wide ? $('tp-strip').offsetHeight + 8 : 0, right: wide ? 70 : 0, top: 0,
            legend: wide && lg.offsetWidth ? { w: lg.offsetWidth + 14 + 12, h: lg.offsetHeight + 12 } : null,
        };
    };
    setInset();
    window.addEventListener('resize', setInset);

    strip = new Strip($('tp-strip-svg'), {
        onPick: (iso) => go({ c: iso }),
        onHover: (d, e) => (mark(d && S.kind !== 'economy' ? d.iso : null), tip(d && `<b>${esc(d.name)}</b><span>${d.share == null ? 'No plant on record' : `${share(d.share)} of people served by a recorded plant`}</span>
            <span>MFN tariff on treatment equipment: ${D.tariff[d.iso] == null ? 'no data' : fmtPct(D.tariff[d.iso])}</span>`, e)),
    });
    // tariff: above the median economy (the Monitor's red) or not (grey), so the strip's colours never repeat the map's
    strip.setData(Object.entries(D.summary.economies).map(([iso, e]) => ({
        iso, name: nameOf(iso), pop: e.pop, region: e.region,
        share: d3.sum(e.plants) ? e.share : null,
        tone: D.tariff[iso] == null ? 'na' : D.tariff[iso] > D.median ? 'hi' : 'lo',
    })));

    // panel: crumbs, regions, economies, cities, level filters, the colouring by distance to a plant
    $('tp-panel').addEventListener('click', (e) => {
        const a = e.target.closest('[data-go], [data-go-region], [data-go-eco], [data-city], [data-colour]');
        if (!a) return;
        e.preventDefault();
        if (a.dataset.colour) setColour(a.dataset.colour);
        else if (a.dataset.go === 'world') go();
        else if (a.dataset.goRegion) go({ r: a.dataset.goRegion });
        else if (a.dataset.goEco) go({ c: a.dataset.goEco });
        else if (a.dataset.city) openCity(+a.dataset.city);
    });
    // an economy's row in a region's list: tinted on the map while pointed at
    $('tp-panel').addEventListener('pointerover', (e) => mark(e.target.closest('[data-go-eco]')?.dataset.goEco || null));
    $('tp-panel').addEventListener('pointerleave', () => mark(null));
    $('tp-panel').addEventListener('change', (e) => {
        const lv = e.target.dataset?.lvl;
        if (lv == null) return;
        S.levels[+lv] = e.target.checked;
        map.setLevels(S.levels);
    });
    document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
        S.mode = b.dataset.mode;
        map.setMode(S.mode);
        syncTools();
        renderLegend();
        writeView();
    }));
    $('tp-legend').addEventListener('click', (e) => {
        const b = e.target.closest('[data-colour]');
        if (b) setColour(b.dataset.colour);
    });
    document.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => {
        if (b.dataset.zoom === 'fit') map.fit(true); else map.zoomBy(b.dataset.zoom === 'in' ? 1.6 : 1 / 1.6);
    }));
    initSearch('tp-search-input', 'tp-search-list', (iso) => go({ c: iso }));
    const about = $('tp-about');
    document.querySelectorAll('[data-about]').forEach(b => b.addEventListener('click', () => about.showModal()));
    $('tp-about-close').addEventListener('click', () => about.close());
    about.addEventListener('click', (e) => { if (e.target === about) about.close(); });

    window.addEventListener('hashchange', () => route());
    await route(false);
}

start();
