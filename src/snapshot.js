// PNG export of the map: WebGL canvas + labels, a title, the legend and the sources.
// The explorer exports its whole map with the view's figures; a story chapter exports the part of the map beside its
// text (cropLeft / cropBottom) with its headline and its "why it matters" line.
import { CONFIG, STATE, VIEW3D, TARIFF_SCALE, tariffMapColor, flowMapSpec, fmtPct, fmtPeople, fmtPerPerson, ppSpan } from './config.js';
import { Data } from './data.js';
import { Map3D } from './map3d.js';
import { MAP_SEA } from './flat-basemap.js';

const FONT = 'Inter, "Helvetica Neue", Arial, sans-serif';
const SOURCES = 'Sources: UNCTAD calculations based on UN Comtrade (importer-reported, exporter mirror fallback), WITS/TRAINS (MFN simple-average tariffs, '
    + 'latest year), WHO/UNICEF JMP 2024 and UN World Population Prospects 2024. Duties = trade value × the importer\'s MFN tariff per HS code '
    + '(intra-EU trade duty-free): an upper bound, as tariff preferences and duty exemptions are not counted.';
const DISCLAIMER = 'The boundaries and names shown and the designations used on this map do not imply official endorsement or acceptance by the United Nations.';
// Load the SMEP logo from the same origin so the canvas stays exportable.
const LOGO = new Image();
LOGO.src = 'assets/smep-logo.png';
const LOGO_H = 46;

// Words broken into lines that fit `w` pixels in the current font
function wrap(ctx, text, w) {
    const lines = [];
    let line = '';
    for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
        const t = line ? `${line} ${word}` : word;
        if (ctx.measureText(t).width > w && line) { lines.push(line); line = word; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
}

// The key says what is drawn: the ground (need, tariff or plain), the walls, the circles' colour, the arcs. It is laid out
// before the canvas is made, so the image is as tall as the key: items (a word, a swatch, a circle) in chains that stay on
// one line (a swatch and its first word; the steps of a scale), and sections (one measure's key) that start a new line when
// they do not fit the rest of the line. Every item ends inside the image at any width (checked by qa/interact.mjs).
function legendLayout(m, cw) {
    const items = [];
    let glueNext = false, sectionNext = false;
    const push = (w, draw, text = '') => {
        items.push({ w, adv: w, glue: glueNext, section: sectionNext, draw, text });
        glueNext = false; sectionNext = false;
    };
    const gap = (n) => { if (items.length) items[items.length - 1].adv += n; };
    // `keep`: a short text (a key's label) stays whole beside its swatch; a long one may wrap between its words
    const words = (t, font, color, after, keep = false) => {
        m.font = font;
        const space = m.measureText(' ').width, whole = keep && m.measureText(t).width <= 200;
        String(t).split(/\s+/).filter(Boolean).forEach((word, i) => {
            if (i && whole) glueNext = true;
            push(m.measureText(word).width, (ctx, x, y) => { ctx.font = font; ctx.fillStyle = color; ctx.fillText(word, x, y); }, word);
            gap(space);
        });
        const last = items[items.length - 1];
        last.adv = last.w + after;
    };
    const label = (t) => { sectionNext = true; words(t.toUpperCase(), `700 9px ${FONT}`, '#6e6259', 8); };
    const txt = (t) => { glueNext = true; words(t, `400 10px ${FONT}`, '#6e6259', 6, true); };
    // a swatch: a colour, or a function (ctx, x) => fill for a gradient or a pattern; `glue` keeps it beside the item before
    const sw = (col, w = 16, glue = false) => {
        glueNext = glue;
        push(w, (ctx, x, y) => { ctx.fillStyle = typeof col === 'function' ? col(ctx, x) : col; ctx.fillRect(x, y - 8, w, 9); });
        gap(1);
    };
    const noData = (words) => { sw((ctx) => Map3D.noDataPattern(ctx, 0.8), 12); gap(3); txt(words); gap(14); };
    const tariffKey = (t) => {
        label(t);
        if (STATE.lens === 'tariffs') { sw(tariffMapColor(0), 9); gap(3); }
        txt('0%');
        sw((ctx, x) => {
            const g = ctx.createLinearGradient(x, 0, x + 70, 0);
            CONFIG.tariff.colors.forEach((col, i) => g.addColorStop(TARIFF_SCALE.domain[i] / CONFIG.tariff.cap, col));
            return g;
        }, 70, true); gap(4);
        txt(STATE.lens === 'tariffs' ? `${CONFIG.tariff.cap}%+` : `${CONFIG.tariff.cap}%+ (median ${TARIFF_SCALE.median.toFixed(1)}%)`);
        if (STATE.lens === 'tariffs') { gap(8); noData('No data'); } else gap(14);
    };
    // the arcs' key only when arcs are drawn, the per-person circles' key only when they are
    const arcs = Map3D.arcObjects.length > 0;
    const perPerson = STATE.lens === 'story' && Map3D.nodeGroup?.visible && STATE.storyNodes === 'perPerson';
    if (Map3D.groundMode === 'need') {
        label('Population without safely managed water'); txt('0%');
        [10, 30, 50, 70, 90].forEach(v => sw(Map3D.needColor(v), 16, true)); gap(4); txt('100%');
        noData('no data');
        if (STATE.lens === 'water' && Map3D.nodeGroup?.children.length) {      // Safe Water: the circles' size key (as drawn on the map)
            const P = CONFIG.peopleCircles;
            label('Circles: people without it');
            for (const v of P.keys) {
                const r = Math.max(1, Map3D.nodeRadiusPx(v));
                push(2 * r, (ctx, x, y) => {
                    ctx.beginPath(); ctx.arc(x + r, y - 4, r, 0, 2 * Math.PI);
                    ctx.fillStyle = 'rgba(0, 73, 144, 0.1)'; ctx.fill(); ctx.strokeStyle = P.color; ctx.lineWidth = 1.4; ctx.stroke();
                }); gap(4);
                txt(fmtPeople(v));
            }
            txt(`none under ${fmtPeople(P.min)}`); gap(8);
        }
    }
    if (Map3D.groundMode === 'vsall') {         // Tariffs: against the economy's average for all goods, points (diverging bands)
        const t = CONFIG.tariffMaps.vsall;
        label('MFN tariff against its average for all goods, points');
        t.colors.forEach((col, i) => { sw(col, 12); gap(2); txt(t.labels[i]); });
        noData('no data');
    }
    if (Map3D.groundMode === 'hhi') {           // Trade flows: the land's measure, its bands or its classes
        const k = STATE.flowMap, fm = flowMapSpec(k);
        label(k === 'hhi' ? 'Supplier concentration (HHI)' : fm.exp ? `${fm.label} (experimental)`
            : fm.fixedYear ? `${fm.label}, imports ${ppSpan()} average` : `${fm.label}, ${fm.short}`);
        // need and imports: each class as "share without safe water / imports per person" against the two medians
        const s = STATE.flowMapValues?._split;
        if (fm.classes && s) txt(`Without safe water / imports per person, against the medians (${fmtPct(s.need)} / ${fmtPerPerson(s.pp)}):`);
        const keys = fm.classes ? fm.classes.map(c => [c.color, `${c.water} / ${c.imports}`]) : fm.colors.map((col, i) => [col, fm.labels[i]]);
        keys.forEach(([col, w]) => { sw(col, 12); gap(2); txt(w); });
        noData(k === 'hhi' ? 'imports under $1M' : 'no data');
    }
    if (STATE.view === '3d') tariffKey('MFN tariff · wall height');
    else if (Map3D.groundMode === 'tariff') tariffKey(STATE.lens === 'tariffs'
        ? (STATE.mapTariffUsesSnapshot ? 'Latest available MFN tariff' : `MFN tariff · ${STATE.year}`)
        : 'MFN tariff');
    else if (perPerson) {
        label('Circles: imports per person'); sw(CONFIG.arcRate.colors[2], 9); gap(4);
        txt(`size, capped at $${VIEW3D.perPersonCap}; economies of ${VIEW3D.perPersonMinPop / 1e6} million people or more`);
    } else if (STATE.lens === 'story' && Map3D.nodeGroup?.visible) tariffKey('Circles: size = duties, colour = MFN tariff');
    if (arcs) {
        label('Arcs: width = trade value');
        // only the directions of trade drawn, in the screen legend's colours
        const drawn = new Set(Map3D.arcObjects.map(a => a.flow.flowCategory));
        for (const [cat, name] of Object.entries(CONFIG.flowLabels)) {
            if (!drawn.has(cat)) continue;
            push(14, (ctx, x, y) => { ctx.fillStyle = CONFIG.flowColors[cat]; ctx.fillRect(x, y - 5, 14, 3); }); gap(3);
            txt(name);
        }
    }

    // lay out: a chain (glued items) moves to a new line when it does not fit; a section does when it would fit a line of its own
    const left = 20, right = cw - 20, width = (i, j) => {          // items i..j-1 on one line
        let s = 0;
        for (let k = i; k < j; k++) s += k < j - 1 ? items[k].adv : items[k].w;
        return s;
    };
    let x = left, line = 0;
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (x > left && !it.glue) {
            let e = i + 1;
            while (e < items.length && items[e].glue) e++;
            let s = i + 1;
            while (s < items.length && !items[s].section) s++;
            const sectionW = width(i, s);
            if ((it.section && sectionW <= right - left && x + sectionW > right) || x + width(i, e) > right) { x = left; line++; }
        }
        it.x = x; it.line = line;
        x += it.adv;
    }
    return { items, lines: items.length ? line + 1 : 1 };
}

async function svgImage(svg, width, height, pixelsWide, pixelsHigh) {
    const copy = svg.cloneNode(true);
    if (!copy.hasAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${width} ${height}`);
    copy.removeAttribute('style');
    copy.setAttribute('width', pixelsWide);
    copy.setAttribute('height', pixelsHigh);
    const xml = new XMLSerializer().serializeToString(copy);
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image;
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function explorerFrame(gl, width, height) {
    Map3D.frameBasemap();
    Map3D._syncArcMotion();
    Map3D._projectArcMotion();
    const frame = document.createElement('canvas');
    frame.width = gl.width; frame.height = gl.height;
    const ctx = frame.getContext('2d');
    ctx.drawImage(gl, 0, 0);
    const rasterize = (svg) => svgImage(svg, width, height, frame.width, frame.height);
    const [land, arcs] = await Promise.all([
        rasterize(Map3D.flatBasemap.svg.node()),
        Map3D.flowMotion.childElementCount ? rasterize(Map3D.flowMotion) : null,
    ]);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.drawImage(land, 0, 0);
    ctx.fillStyle = MAP_SEA; ctx.fillRect(0, 0, frame.width, frame.height);
    ctx.globalCompositeOperation = 'source-over';
    if (arcs) ctx.drawImage(arcs, 0, 0);
    return frame;
}

export async function downloadMapPNG(opts = {}) {
    const gl = Map3D.renderer.domElement;
    Map3D.renderer.render(Map3D.scene, Map3D.camera);        // fresh frame in the drawing buffer
    const fullW = Map3D.container.clientWidth, fullH = Map3D.container.clientHeight;
    const k = gl.width / fullW;                               // device-pixel scale
    const left = Math.max(0, Math.min(fullW - 200, opts.cropLeft || 0));
    const cw = fullW - left;
    let top = 0, ch = Math.max(200, fullH - (opts.cropBottom || 0));
    // A story chapter frames the map for the whole screen: keep only the rows where the map is drawn (the canvas is
    // transparent elsewhere), with a margin
    if (opts.title) {
        const t = document.createElement('canvas');
        t.width = Math.round(cw * k); t.height = Math.round(ch * k);
        const tc = t.getContext('2d', { willReadFrequently: true });
        tc.drawImage(gl, left * k, 0, cw * k, ch * k, 0, 0, t.width, t.height);
        const d = tc.getImageData(0, 0, t.width, t.height).data, row = t.width * 4;
        let y0 = -1, y1 = -1;
        for (let y = 0; y < t.height; y++) {
            for (let i = y * row + 3; i < (y + 1) * row; i += 16) if (d[i] > 10) { if (y0 < 0) y0 = y; y1 = y; break; }
        }
        if (y0 >= 0) { top = Math.max(0, y0 / k - 16); ch = Math.min(ch - top, (y1 - y0) / k + 32); }
    }

    // Measure the header and the footer first (they wrap to the width of the image)
    const m = document.createElement('canvas').getContext('2d');
    const logoW = LOGO.complete && LOGO.naturalWidth ? Math.round(LOGO_H * LOGO.naturalWidth / LOGO.naturalHeight) : 0;
    m.font = `700 22px ${FONT}`;
    const textWidth = cw - 40 - (logoW ? logoW + 24 : 0);
    const title = wrap(m, opts.title || 'Wastewater Treatment Technology: Trade & Tariff Monitor', textWidth);
    m.font = `600 13px ${FONT}`;
    const q = Data.needTariffQuartiles();
    const subtitle = opts.title ? opts.subtitle || ''
        : `${STATE.year} · ${Data.productLabel()} · ${STATE.region === 'Global' ? 'World' : STATE.region}`
            + (q ? ` · Median MFN tariff ${q.highMedian.toFixed(1)}% in the highest-need quarter vs ${q.lowMedian.toFixed(1)}% in the lowest (the EU counted once)` : '');
    const sub = wrap(m, subtitle, textWidth);
    m.font = `400 9.5px ${FONT}`;
    const foot = [...wrap(m, SOURCES, cw - 40), ...wrap(m, DISCLAIMER, cw - 40), `SMEP Programme · smepprogramme.org · version ${CONFIG.release}`];
    const HEAD = 32 + title.length * 27 + sub.length * 17;
    const key = legendLayout(m, cw);
    const FOOT = 40 + foot.length * 13 + (key.lines - 1) * 16;

    const c = document.createElement('canvas');
    c.width = Math.round(cw * k); c.height = Math.round((ch + HEAD + FOOT) * k);
    const ctx = c.getContext('2d');
    ctx.scale(k, k);

    // Background + header
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch + HEAD + FOOT);
    ctx.fillStyle = '#233847'; ctx.fillRect(0, 0, cw, 4); ctx.fillRect(0, ch + HEAD + FOOT - 4, cw, 4);
    if (logoW) ctx.drawImage(LOGO, cw - 20 - logoW, 14, logoW, LOGO_H);
    let y = 34;
    ctx.fillStyle = '#000'; ctx.font = `700 22px ${FONT}`;
    for (const l of title) { ctx.fillText(l, 20, y); y += 27; }
    ctx.fillStyle = opts.title ? '#004990' : 'rgba(0,0,0,0.6)'; ctx.font = `${opts.title ? 600 : 400} 13px ${FONT}`;
    y -= 6;
    for (const l of sub) { ctx.fillText(l, 20, y); y += 17; }

    // Compose the crisp Explorer basemap with the route and selection layers.
    const map = STATE.lens === 'story' ? gl : await explorerFrame(gl, fullW, fullH);
    ctx.drawImage(map, left * k, top * k, cw * k, ch * k, 0, HEAD, cw, ch);

    // Labels (as currently shown on screen, inside the crop)
    const box = Map3D.container.getBoundingClientRect();
    for (const o of Map3D.labels) {
        const el = o.element;
        if (el.style.display === 'none' || el.style.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        const x = r.left - box.left - left, ly = r.top - box.top - top;
        if (x < 0 || x + r.width > cw || ly < 0 || ly + r.height > ch) continue;
        const yy = ly + HEAD;
        if (el.classList.contains('lbl-wall')) {
            ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.strokeStyle = 'rgba(171,29,55,0.35)';
            ctx.fillRect(x, yy, r.width, r.height); ctx.strokeRect(x + 0.5, yy + 0.5, r.width - 1, r.height - 1);
            const name = el.querySelector('.lw-name')?.textContent || '';
            const val = el.querySelector('b')?.textContent || '';
            ctx.font = `600 10.5px ${FONT}`; ctx.fillStyle = '#231f20';
            ctx.fillText(name, x + 5, yy + r.height - 5);
            const w = ctx.measureText(name + ' ').width;
            ctx.font = `700 10.5px ${FONT}`; ctx.fillStyle = '#ab1d37';
            ctx.fillText(val, x + 5 + w, yy + r.height - 5);
        } else {
            ctx.font = `600 ${el.classList.contains('lbl-guide') ? 9.5 : 11}px ${FONT}`;
            ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.lineJoin = 'round';
            ctx.strokeText(el.textContent, x, yy + r.height - 3);
            ctx.fillStyle = el.classList.contains('lbl-guide') ? '#004990' : '#231f20';
            ctx.fillText(el.textContent, x, yy + r.height - 3);
        }
    }

    // Legend (laid out above, to the width of the image) + sources
    y = HEAD + ch + 18;
    for (const it of key.items) it.draw(ctx, it.x, y + it.line * 16);
    y += (key.lines - 1) * 16;
    window.__pngLegend = { width: cw, height: ch + HEAD + FOOT, lines: key.lines, top: HEAD + ch, footTop: y + 20 - 13,
        items: key.items.map(it => ({ text: it.text, x: it.x, w: it.w, y: HEAD + ch + 18 + it.line * 16 })) };     // read by qa/interact.mjs
    y += 20;
    ctx.font = `400 9.5px ${FONT}`; ctx.fillStyle = '#6e6259';
    for (const l of foot) { ctx.fillText(l, 20, y); y += 13; }

    c.toBlob((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (opts.file || `wwt_map_${STATE.product}_${STATE.year}_${STATE.region}.png`).toLowerCase();
        document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }, 'image/png');
}
