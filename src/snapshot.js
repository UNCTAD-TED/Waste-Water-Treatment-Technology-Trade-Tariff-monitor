// PNG export of the map: WebGL canvas + labels, a title, the legend and the sources.
// The explorer exports its whole map with the view's figures; a story chapter exports the part of the map beside its
// text (cropLeft / cropBottom) with its headline and its "why it matters" line.
import { CONFIG, STATE, VIEW3D, TARIFF_SCALE, tariffMapColor } from './config.js';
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
    // the arcs' key only when arcs are drawn, the per-person circles' key only when they are; either takes a second
    // legend line when the first is full
    const arcs = Map3D.arcObjects.length > 0;
    const perPerson = STATE.lens === 'story' && Map3D.nodeGroup?.visible && STATE.storyNodes === 'perPerson';
    const line2 = (arcs || perPerson) && (cw < 1180 || Map3D.groundMode === 'hhi');     // the Trade flows key is long
    const FOOT = 40 + foot.length * 13 + (line2 ? 16 : 0);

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

    // Legend + sources
    y = HEAD + ch + 18;
    let x = 20;
    const label = (t) => { ctx.font = `700 9px ${FONT}`; ctx.fillStyle = '#6e6259'; ctx.fillText(t.toUpperCase(), x, y); x += ctx.measureText(t.toUpperCase()).width + 8; };
    const sw = (col, w = 16) => { ctx.fillStyle = col; ctx.fillRect(x, y - 8, w, 9); x += w + 1; };
    const txt = (t) => { ctx.font = `400 10px ${FONT}`; ctx.fillStyle = '#6e6259'; ctx.fillText(t, x, y); x += ctx.measureText(t).width + 6; };
    // The key says what is drawn: the ground (need, tariff or plain), the walls, the circles' colour
    const tariffKey = (t) => {
        label(t);
        if (STATE.lens === 'tariffs') { sw(tariffMapColor(0), 9); x += 3; }
        txt('0%');
        const g = ctx.createLinearGradient(x, 0, x + 70, 0);
        CONFIG.tariff.colors.forEach((col, i) => g.addColorStop(TARIFF_SCALE.domain[i] / CONFIG.tariff.cap, col));
        sw(g, 70); x += 4;
        txt(STATE.lens === 'tariffs' ? `${CONFIG.tariff.cap}%+` : `${CONFIG.tariff.cap}%+ (median ${TARIFF_SCALE.median.toFixed(1)}%)`);
        if (STATE.lens === 'tariffs') {
            x += 8; sw(Map3D.noDataPattern(ctx, 0.8), 12); x += 3; txt('No data');
        }
        x += 14;
    };
    if (Map3D.groundMode === 'need') {
        label('Population without safely managed water'); txt('0%');
        [10, 30, 50, 70, 90].forEach(v => sw(Map3D.needColor(v))); x += 4; txt('100%'); sw(Map3D.noDataPattern(ctx, 0.8), 12); x += 3; txt('no data'); x += 14;
    }
    if (Map3D.groundMode === 'hhi') {           // Trade flows: supplier concentration or an experimental measure, its bands
        const m = STATE.flowMap, fm = m === 'hhi' ? { ...CONFIG.hhi, ...CONFIG.flowMaps.hhi } : CONFIG.flowMaps[m];
        label(m === 'hhi' ? 'Supplier concentration (HHI)' : fm.exp ? `${fm.label} (experimental)` : `${fm.label}, per $100 exported`);
        fm.colors.forEach((col, i) => { sw(col, 12); x += 2; txt(fm.labels[i]); });
        sw(Map3D.noDataPattern(ctx, 0.8), 12); x += 3; txt(m === 'hhi' ? 'imports under $1M' : 'no data'); x += 14;
    }
    if (STATE.view === '3d') tariffKey('MFN tariff · wall height');
    else if (Map3D.groundMode === 'tariff') tariffKey(STATE.lens === 'tariffs'
        ? (STATE.mapTariffUsesSnapshot ? 'Latest available MFN tariff' : `MFN tariff · ${STATE.year}`)
        : 'MFN tariff');
    else if (perPerson) {
        if (line2) { y += 16; x = 20; }
        label('Circles: imports per person'); sw(CONFIG.arcRate.colors[2], 9); x += 4;
        txt(`size, capped at $${VIEW3D.perPersonCap}; economies of ${VIEW3D.perPersonMinPop / 1e6} million people or more`);
    } else if (STATE.lens === 'story' && Map3D.nodeGroup?.visible) tariffKey('Circles: size = duties, colour = MFN tariff');
    if (arcs) {
        if (line2) { y += 16; x = 20; }
        label('Arcs: width = trade value');
        // only the directions of trade drawn, in the screen legend's colours
        const drawn = new Set(Map3D.arcObjects.map(a => a.flow.flowCategory));
        for (const [cat, name] of Object.entries(CONFIG.flowLabels)) {
            if (!drawn.has(cat)) continue;
            ctx.fillStyle = CONFIG.flowColors[cat]; ctx.fillRect(x, y - 5, 14, 3); x += 17;
            txt(name);
        }
    }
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
