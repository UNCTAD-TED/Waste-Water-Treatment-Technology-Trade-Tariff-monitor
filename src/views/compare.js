// Compare: need against tariff, one bubble per economy with both figures, the EU as one bubble (one common tariff; its need
// population-weighted, its duties and imports added up). Across: share of the population without safely managed drinking
// water; up: MFN tariff; area: duties paid (or imports) this year; colour (STATE.colorBy): the map's tariff scale, the region
// or the level of development. The high need · high tariff corner is shaded and counted in the headline. Need and tariff are
// single-year figures, so the years only change the sizes.
import * as d3 from 'd3';
import { CONFIG, STATE, TARIFF_SCALE, tariffMapColor, fmtUSD, fmtPct } from '../config.js';
import { Data } from '../data.js';
import { prefersReducedMotion } from '../motion.js';
import { Groups } from '../groups.js';

// A bubble stays bright when it is in the region in scope and, with an economic group selected, one of its members
const inView = (isos) => {
    const members = STATE.group ? Groups.members(STATE.group) : null;
    return isos.some(iso => Data.inScope(iso) && (!members || members.has(iso)));
};

const $ = (id) => document.getElementById(id);
const NAME = (iso) => iso === 'EU' ? 'European Union' : Data.name(iso);
const short = (v) => `$${d3.format('.2~s')(v).replace('G', 'B')}`;      // the size key: $500M, $20M
const YMAX = 25;
const fmtPeople = (v) => (v >= 1e9 ? `${Number((v / 1e9).toFixed(1))} billion` : `${Math.round(v / 1e6)} million`);

// An economy's group when the bubbles are coloured by region or development level (the EU: its members'); `none` when the
// data name none
const groupOf = (p, by) => {
    const c = STATE.countries[p.rep || p.iso], g = CONFIG.groups[by];
    const id = by === 'region' ? c?.region : c?.ldc ? 'ldc' : c?.dev;
    return g.items.find(x => x.id === id) || g.none;
};
const colorOf = (p) => (STATE.colorBy === 'tariff' ? tariffMapColor(p.tariff) : groupOf(p, STATE.colorBy).color);

// The key to the bubbles' colour (only the groups that have a bubble)
const colorKey = (pts) => {
    if (STATE.colorBy === 'tariff') {
        const ts = TARIFF_SCALE, cap = CONFIG.tariff.cap;
        const grad = CONFIG.tariff.colors.map((c, i) => `${c} ${ts.domain[i] / cap * 100}%`).join(', ');
        return `<strong>Colour: MFN tariff</strong><span><i class="cmp-sw" style="background:${tariffMapColor(0)}"></i>0%</span><span>Above 0%<i class="cmp-ramp" style="background:linear-gradient(90deg, ${grad})"></i>${cap}%+</span>`;
    }
    const g = CONFIG.groups[STATE.colorBy];
    const present = new Set(pts.map(p => groupOf(p, STATE.colorBy)));
    return `<strong>Colour: ${g.label}</strong>` + [...g.items, g.none].filter(x => present.has(x)).map(x => `<span><i class="cmp-sw" style="background:${x.color}"></i>${x.label}</span>`).join('');
};

// The key to the bubbles' area: three circles side by side, drawn with the chart's own scale (a fixed height, so the
// legend's height, and with it the chart's, does not change with the scale)
const sizeKey = (r, maxS, title = null, fmt = short) => {
    if (!r || !maxS) return '';
    const vals = [...new Set([maxS, maxS / 4, maxS / 25].map(v => +v.toPrecision(1)))].filter(v => v > 0 && v <= maxS * 1.05);
    const H = 70;      // 2 × the largest radius the chart allows (34) + 2
    let x = 0;
    const items = vals.map(v => {
        const rr = r(v), cx = x + rr;
        x += 2 * rr + 6;
        const lx = x;
        x += fmt(v).length * 6.6 + 12;
        return `<circle cx="${cx.toFixed(1)}" cy="${(H - 1 - rr).toFixed(1)}" r="${rr.toFixed(1)}"/><text x="${lx.toFixed(1)}" y="${H - 3}">${fmt(v)}</text>`;
    }).join('');
    return `<span class="cmp-size"><strong>${title || `Area: ${STATE.bubble === 'imports' ? 'imports' : 'duties paid'}, ${STATE.year}`}</strong>
        <svg width="${Math.ceil(x)}" height="${H}" aria-hidden="true">${items}</svg></span>`;
};

// The chart in `wrap` (its svg and tooltip given)
const bubbleChart = ({ wrap, svg: node, tip }, { onSelect, onGroup }) => {
    const svg = d3.select(node);
    let at = null;            // the last drawing: its points and scales (for hover)
    const open = (p) => (p.iso === 'EU' ? onGroup?.('eu') : onSelect(p.iso));

    const ring = (p) => {
        svg.selectAll('circle.cmp-b').classed('hover', q => !!p && q.iso === p.iso);
        svg.selectAll('circle.cmp-ring').style('display', p ? null : 'none')
            .attr('cx', p ? at.x(p.need) : 0).attr('cy', p ? at.y(p) : 0).attr('r', p ? at.r(p.s) + 5 : 0);
    };

    const hover = (p) => {
        ring(p);
        if (!p) { tip.hidden = true; return; }
        const group = STATE.colorBy === 'tariff' ? '' : `<span class="cmp-tip-group" style="--group-color:${colorOf(p)}">${groupOf(p, STATE.colorBy).label}</span>`;
        tip.innerHTML = `<b>${p.iso === 'EU' ? Data.unitName(p) : NAME(p.iso)}</b>${group}
            <span>${fmtPct(p.need)} without safely managed drinking water${p.iso === 'EU' ? ' (population-weighted)' : ''}</span>
            <span>MFN tariff <b>${fmtPct(p.tariff)}</b></span>
            <span>Imports ${STATE.year}: ${fmtUSD(p.imp)}</span>
            <span>Duties paid: ${fmtUSD(p.duty)}${p.imp ? ` · $${(p.duty / p.imp * 100).toFixed(2)} per $100` : ''}</span>
            ${p.hh ? '<em>High need · high tariff</em>' : ''}`;
        tip.hidden = false;
        const k = node.getBoundingClientRect().width / at.W;
        const cx = at.x(p.need) * k, cy = at.y(p) * k, rr = at.r(p.s) * k;
        const w = tip.offsetWidth, h = tip.offsetHeight;
        let left = cx + rr + 10;
        if (left + w > at.W * k) left = cx - rr - 10 - w;
        tip.style.left = `${Math.max(0, left)}px`;
        tip.style.top = `${Math.max(0, cy - h / 2)}px`;
    };

    return {
        // returns the area scale, for the legend's size key
        render(animate = true) {
            const b = Data.burden(), tot = Data.importerTotals();
            const sum = (isos, k) => d3.sum(isos, iso => tot[iso]?.[k] || 0);
            const pts = b.units.map(u => {
                const isos = u.members || [u.iso];
                const p = { ...u, imp: sum(isos, 'value'), duty: sum(isos, 'duty') };
                p.s = STATE.bubble === 'imports' ? p.imp : p.duty;
                p.hh = p.need >= b.needHigh && p.tariff > b.tariffHigh;
                p.inScope = inView(isos);
                return p;
            });
            const nHH = pts.filter(p => p.hh).length;
            const sizeWord = STATE.bubble === 'imports' ? 'imports' : 'estimated duties paid';

            const W = Math.max(320, wrap.clientWidth), H = Math.max(260, wrap.clientHeight);
            const narrow = W < 620;
            const rMax = Math.max(12, Math.min(34, Math.min(W, H) / 14));
            const m = { t: 30, r: narrow ? 12 : 22, b: 42, l: 44 };
            // the axes start a little below zero, so the bubbles of economies at 0% stay inside the frame
            const x = d3.scaleLinear().domain([-3, 100]).range([m.l, W - m.r]);
            const y = d3.scaleLinear().domain([-1.6, YMAX]).range([H - m.b, m.t]);
            const r = d3.scaleSqrt().domain([0, d3.max(pts, p => p.s) || 1]).range([2.2, rMax]);
            const yOf = (p) => y(Math.min(p.tariff, YMAX));
            const ms = !animate || prefersReducedMotion() ? 0 : 700;
            at = { x, y: yOf, r, W };
            svg.attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H)
                .attr('aria-label', `Bubble chart of ${pts.length} economies (the EU as one): need against MFN tariff, sized by ${sizeWord}${STATE.colorBy === 'tariff' ? '' : `, coloured by ${CONFIG.groups[STATE.colorBy].label.toLowerCase()}`}. ${nHH} in the high need and high tariff corner.`);

            // frame: the shaded corner, grid, axes, the medians
            const qx = x(b.needHigh), qy = y(b.tariffHigh);
            const grid = svg.selectAll('g.cmp-grid').data([0]).join('g').attr('class', 'cmp-grid');
            grid.html(`<rect class="cmp-q" x="${qx}" y="${y(YMAX)}" width="${x(100) - qx}" height="${qy - y(YMAX)}"/>
                ${[0, 5, 10, 15, 20, 25].map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"${v ? '' : ' class="cmp-base"'}/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join('')}
                ${[0, 25, 50, 75, 100].map(v => `<text x="${x(v)}" y="${H - m.b + 18}" text-anchor="middle">${v}%</text>`).join('')}
                <text class="ax-t" x="${W - m.r}" y="${H - 4}" text-anchor="end">Population without safely managed drinking water →</text>
                <text class="ax-t" x="${m.l - 38}" y="${m.t - 14}">↑ MFN tariff</text>
                <line class="cmp-med" x1="${m.l}" x2="${W - m.r}" y1="${qy}" y2="${qy}"/>
                <text class="cmp-med-l" x="${W - m.r - 4}" y="${qy + 14}" text-anchor="end">median tariff ${fmtPct(b.tariffHigh)}</text>
                <line class="cmp-med" x1="${qx}" x2="${qx}" y1="${m.t}" y2="${H - m.b}"/>
                <text class="cmp-q-l" x="${W - m.r - 6}" y="${y(YMAX) + 16}" text-anchor="end">High need · high tariff: ${nHH}</text>
                <text class="cmp-med-l" x="${qx + 6}" y="${y(YMAX) + 16}">${narrow ? '' : `Highest-need quarter (${b.needHigh.toFixed(0)}%+ without) →`}</text>`);

            // bubbles, largest first so small ones stay on top
            const order = pts.slice().sort((a, c) => c.s - a.s);
            const dots = svg.selectAll('g.cmp-dots').data([0]).join('g').attr('class', 'cmp-dots')
                .selectAll('circle').data(order, p => p.iso).join(
                    enter => enter.append('circle').attr('cx', p => x(p.need)).attr('cy', yOf).attr('r', 0).attr('fill', colorOf),
                )
                .attr('class', p => `cmp-b${p.hh ? ' hh' : ''}${p.inScope ? '' : ' out'}${p.iso === STATE.focusedIso || (p.iso === 'EU' && STATE.group === 'eu') ? ' focus' : ''}`)
                .attr('data-iso', p => p.iso)
                .attr('tabindex', p => (p.inScope ? 0 : null))
                .attr('role', 'button')
                .attr('aria-label', p => `${NAME(p.iso)}: ${fmtPct(p.need, 0)} without safely managed drinking water, MFN tariff ${fmtPct(p.tariff)}, ${sizeWord} ${fmtUSD(p.s)}${STATE.colorBy === 'tariff' ? '' : `, ${groupOf(p, STATE.colorBy).label}`}`);
            dots.order();
            dots.transition().duration(ms).attr('cx', p => x(p.need)).attr('cy', yOf).attr('r', p => r(p.s)).attr('fill', colorOf);
            dots.on('mouseenter focus', (e, p) => hover(p))
                .on('mouseleave blur', () => hover(null))
                .on('click', (e, p) => open(p))
                .on('keydown', (e, p) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(p); } });

            // names: the focused economy, the corner's largest, then the largest bubbles, where they fit (official names, no
            // short forms); a label keeps clear of other labels and of the corner's count
            const taken = [{ x: W - m.r - 190, y: y(YMAX) + 3, w: 190, h: 16 }], labels = [];
            const place = (p, force) => {
                if (labels.some(l => l.p === p)) return;
                const t = NAME(p.iso), w = t.length * 6.3 + 4, rr = r(p.s);
                if (!force && narrow && t.length > 20) return;          // a phone: long names only for the economy selected
                let lx = x(p.need) + rr + 4;
                if (lx + w > W - m.r) lx = x(p.need) - rr - 4 - w;
                lx = Math.max(m.l, lx);
                const box = { x: lx, y: yOf(p) - 9, w, h: 15 };
                if (!force && taken.some(q => box.x < q.x + q.w && q.x < box.x + box.w && box.y < q.y + q.h && q.y < box.y + box.h)) return;
                taken.push(box);
                labels.push({ p, x: lx, y: yOf(p) + 4, t });
            };
            const focus = pts.find(p => p.iso === STATE.focusedIso);
            if (focus) place(focus, true);
            const live = order.filter(p => p.inScope);
            live.filter(p => p.hh).slice(0, narrow ? 3 : 6).forEach(p => place(p, false));
            live.slice(0, narrow ? 6 : 14).forEach(p => place(p, false));
            svg.selectAll('g.cmp-labels').data([0]).join('g').attr('class', 'cmp-labels')
                .selectAll('text').data(labels, l => l.p.iso).join('text')
                .attr('class', l => (l.p.iso === STATE.focusedIso ? 'focus' : ''))
                .attr('x', l => l.x).attr('y', l => l.y).text(l => l.t);

            // the ring round the economy pointed at
            svg.selectAll('circle.cmp-ring').data([0]).join('circle').attr('class', 'cmp-ring').style('display', 'none').raise();
            svg.selectAll('g.cmp-key').remove();
            return { r, maxS: d3.max(pts, p => p.s) || 0, pts, nHH, people: d3.sum(pts.filter(p => p.hh), p => Data.peopleWithout(p.iso) || 0) };
        },
    };
};

// Imports against the gravity model (experimental): one bubble per importer in the model (the EU as one, its members' actual
// and predicted imports added up). Across: predicted imports of the 16 goods in 2024; up: actual; both on log scales, with the
// 45° line (as predicted) and the lines at half and twice. Area: people without safely managed drinking water; the highest-need
// economies are outlined. Colour as in the other chart.
const gravityChart = ({ wrap, svg: node, tip }, { onSelect, onGroup }) => {
    const svg = d3.select(node);
    let at = null;
    const open = (p) => (p.iso === 'EU' ? onGroup?.('eu') : onSelect(p.iso));
    const hover = (p) => {
        svg.selectAll('circle.cmp-b').classed('hover', q => !!p && q.iso === p.iso);
        if (!p) { tip.hidden = true; return; }
        tip.innerHTML = `<b>${NAME(p.iso)}</b>
            <span>Imports 2024: <b>${fmtUSD(p.actual)}</b></span>
            <span>Predicted by the model: ${fmtUSD(p.predicted)} (<b>${p.ratio.toFixed(2)}×</b>)</span>
            <span>MFN tariff ${fmtPct(p.tariff)}</span>
            ${p.people ? `<span>${fmtPeople(p.people)} without safely managed drinking water</span>` : ''}
            ${p.high ? '<em>Highest-need economy</em>' : ''}`;
        tip.hidden = false;
        const k = node.getBoundingClientRect().width / at.W;
        const cx = at.x(p.predicted) * k, cy = at.y(p.actual) * k, rr = at.r(p.people || 0) * k;
        const w = tip.offsetWidth, h = tip.offsetHeight;
        let left = cx + rr + 10;
        if (left + w > at.W * k) left = cx - rr - 10 - w;
        tip.style.left = `${Math.max(0, left)}px`;
        tip.style.top = `${Math.max(0, cy - h / 2)}px`;
    };
    return {
        render(pts) {
            const W = Math.max(320, wrap.clientWidth), H = Math.max(260, wrap.clientHeight);
            const narrow = W < 620;
            const m = { t: 30, r: narrow ? 12 : 22, b: 42, l: 54 };
            const ext = d3.extent(pts.flatMap(p => [p.actual, p.predicted]).filter(v => v > 0));
            const lo = 10 ** Math.floor(Math.log10(Math.max(ext[0], 1e6))), hi = 10 ** Math.ceil(Math.log10(ext[1]));   // under $1M: on the edge
            const x = d3.scaleLog().domain([lo, hi]).range([m.l, W - m.r]).clamp(true);
            const y = d3.scaleLog().domain([lo, hi]).range([H - m.b, m.t]).clamp(true);
            const rMax = Math.max(10, Math.min(30, Math.min(W, H) / 16));
            const r = d3.scaleSqrt().domain([0, d3.max(pts, p => p.people || 0) || 1]).range([2.2, rMax]);
            at = { x, y, r, W };
            const ticks = d3.range(Math.log10(lo), Math.log10(hi) + 1).map(e => 10 ** e);
            const lab = (v) => `$${d3.format('~s')(v).replace('G', 'B')}`;
            const diag = (k) => {      // the line actual = k × predicted, inside the frame
                const x0 = Math.max(lo, lo / k), x1 = Math.min(hi, hi / k);
                return { x1: x(x0), y1: y(x0 * k), x2: x(x1), y2: y(x1 * k) };
            };
            const d1 = diag(1), d2 = diag(2), dh = diag(0.5);
            svg.attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H)
                .attr('aria-label', `Bubble chart of ${pts.length} importers: actual imports in 2024 against a gravity model's prediction, sized by people without safely managed drinking water`);
            svg.selectAll('g.cmp-grid').data([0]).join('g').attr('class', 'cmp-grid').html(`
                ${ticks.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${lab(v)}</text>
                    <text x="${x(v)}" y="${H - m.b + 18}" text-anchor="middle">${lab(v)}</text>`).join('')}
                <polygon class="cmp-under" points="${x(lo)},${y(lo)} ${d1.x2},${d1.y2} ${x(hi)},${y(hi)} ${x(hi)},${y(lo)}"/>
                <line class="cmp-diag" x1="${d1.x1}" y1="${d1.y1}" x2="${d1.x2}" y2="${d1.y2}"/>
                <line class="cmp-med" x1="${d2.x1}" y1="${d2.y1}" x2="${d2.x2}" y2="${d2.y2}"/>
                <line class="cmp-med" x1="${dh.x1}" y1="${dh.y1}" x2="${dh.x2}" y2="${dh.y2}"/>
                <text class="cmp-q-l" x="${W - m.r - 6}" y="${H - m.b - 10}" text-anchor="end">${narrow ? 'Below the line: less than predicted' : 'Below the line: buys less than predicted'}</text>
                <text class="ax-t" x="${W - m.r}" y="${H - 4}" text-anchor="end">Imports the model predicts from size, distance and tariff (2024, log scale) →</text>
                <text class="ax-t" x="${m.l - 50}" y="${m.t - 14}">↑ Actual imports (2024)</text>`);
            const order = pts.slice().sort((a, c) => (c.people || 0) - (a.people || 0));
            const dots = svg.selectAll('g.cmp-dots').data([0]).join('g').attr('class', 'cmp-dots')
                .selectAll('circle').data(order, p => p.iso).join('circle')
                .attr('class', p => `cmp-b${p.high ? ' hh' : ''}${p.inScope ? '' : ' out'}${p.iso === STATE.focusedIso || (p.iso === 'EU' && STATE.group === 'eu') ? ' focus' : ''}`)
                .attr('data-iso', p => p.iso).attr('tabindex', 0).attr('role', 'button')
                .attr('aria-label', p => `${NAME(p.iso)}: imports ${fmtUSD(p.actual)}, predicted ${fmtUSD(p.predicted)}, ${p.ratio.toFixed(2)} times`)
                .attr('cx', p => x(p.predicted)).attr('cy', p => y(Math.max(lo, p.actual))).attr('r', p => r(p.people || 0)).attr('fill', colorOf);
            dots.order();
            dots.on('mouseenter focus', (e, p) => hover(p)).on('mouseleave blur', () => hover(null))
                .on('click', (e, p) => open(p))
                .on('keydown', (e, p) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(p); } });
            // names: the focused economy, the highest-need economies furthest below the line, the largest bubbles
            const taken = [{ x: W - m.r - 250, y: H - m.b - 24, w: 250, h: 18 }], labels = [];
            const place = (p, force) => {
                if (labels.some(l => l.p === p)) return;
                const t = NAME(p.iso), w = t.length * 6.3 + 4, rr = r(p.people || 0);
                if (!force && narrow && t.length > 20) return;
                let lx = x(p.predicted) + rr + 4;
                if (lx + w > W - m.r) lx = x(p.predicted) - rr - 4 - w;
                const box = { x: Math.max(m.l, lx), y: y(Math.max(lo, p.actual)) - 9, w, h: 15 };
                if (!force && taken.some(q => box.x < q.x + q.w && q.x < box.x + box.w && box.y < q.y + q.h && q.y < box.y + box.h)) return;
                taken.push(box);
                labels.push({ p, x: box.x, y: box.y + 13, t });
            };
            const focus = pts.find(p => p.iso === STATE.focusedIso);
            if (focus) place(focus, true);
            pts.filter(p => p.high && p.inScope).sort((a, c) => a.ratio - c.ratio).slice(0, narrow ? 3 : 6).forEach(p => place(p, false));
            order.filter(p => p.inScope).slice(0, narrow ? 5 : 12).forEach(p => place(p, false));
            svg.selectAll('g.cmp-labels').data([0]).join('g').attr('class', 'cmp-labels')
                .selectAll('text').data(labels, l => l.p.iso).join('text')
                .attr('class', l => (l.p.iso === STATE.focusedIso ? 'focus' : '')).attr('x', l => l.x).attr('y', l => l.y).text(l => l.t);
            // the reference lines' names above the bubbles, near the frame's ends where the cloud is thin
            svg.selectAll('g.cmp-lines-l').data([0]).join('g').attr('class', 'cmp-lines-l').raise().html(narrow ? '' : `
                <text class="cmp-med-l" x="${d2.x1 + (d2.x2 - d2.x1) * 0.08}" y="${d2.y1 + (d2.y2 - d2.y1) * 0.08 - 6}">twice the prediction</text>
                <text class="cmp-med-l" x="${d1.x1 + (d1.x2 - d1.x1) * 0.93}" y="${d1.y1 + (d1.y2 - d1.y1) * 0.93 + 14}" text-anchor="end">as predicted</text>
                <text class="cmp-med-l" x="${dh.x1 + (dh.x2 - dh.x1) * 0.9}" y="${dh.y1 + (dh.y2 - dh.y1) * 0.9 + 14}" text-anchor="end">half the prediction</text>`);
            svg.selectAll('circle.cmp-ring').remove();
            return { r, maxS: d3.max(pts, p => p.people || 0) || 0 };
        },
    };
};

export const Compare = {
    init({ onSelect, onGroup }) {
        this.el = $('view-compare');
        this.el.innerHTML = `<div class="v-head" id="cmp-head"></div>
            <div class="cmp-wrap"><svg id="cmp-svg" class="cmp-svg" role="img"></svg><div id="cmp-tip" class="sc-tip" hidden></div></div>
            <div class="cmp-colors" id="cmp-colors" aria-label="Chart legend"></div>
            <p class="v-note" id="cmp-note"></p>`;
        const parts = { wrap: this.el.querySelector('.cmp-wrap'), svg: $('cmp-svg'), tip: $('cmp-tip') };
        this.chart = bubbleChart(parts, { onSelect, onGroup });
        this.gravity = gravityChart(parts, { onSelect, onGroup });
        new ResizeObserver(() => { if (!this.el.classList.contains('hidden')) this.render(false); }).observe(this.el.querySelector('.cmp-wrap'));
    },

    render(animate = true) {
        // the two charts share the svg: a switch starts from a clean one
        if (this.drawn !== STATE.compareChart) { d3.select('#cmp-svg').selectAll('*').remove(); this.drawn = STATE.compareChart; }
        if (STATE.compareChart === 'gravity') { this._renderGravity(); return; }
        // the words first (a headline that says what the chart shows): they set the room left for the chart
        const b = Data.burden();
        const nHH = b.units.filter(p => p.need >= b.needHigh && p.tariff > b.tariffHigh).length;
        const corner = b.units.filter(p => p.need >= b.needHigh && p.tariff > b.tariffHigh);
        const people = d3.sum(corner, p => Data.peopleWithout(p.iso) || 0);
        const g = Groups.get(STATE.group), inG = g ? corner.filter(p => (p.members || [p.iso]).some(iso => g.members.has(iso))).length : 0;
        $('cmp-head').innerHTML = `<h2><b>${nHH}</b> economies combine the least access to safe drinking water with above-median tariffs</h2>
            <p>${people ? `They are home to <b>${fmtPeople(people)}</b> people without safely managed drinking water. ` : ''}${g ? `<b>${inG}</b> of them are ${g.who} (highlighted). ` : ''}Each bubble is an economy (the EU as one):
                across, the share of its people without safe water; up, its MFN tariff on ${Data.productLabel().replace(/ \(\d+ HS codes\)$/, '').toLowerCase()}; area, ${STATE.bubble === 'imports' ? 'its imports' : 'the duties it collects'} in ${STATE.year}.</p>`;
        $('cmp-note').textContent = `Omitted: ${b.missing.length} economies with a tariff but no water-access estimate. Tariffs above ${YMAX}% are plotted at ${YMAX}%. Sources: UN Comtrade, WITS/TRAINS, WHO/UNICEF JMP.`;
        const drawn = this.chart.render(animate);
        $('cmp-colors').innerHTML = colorKey(drawn.pts) + sizeKey(drawn.r, drawn.maxS);
    },

    // Imports against the gravity model (experimental; 2024, all 16 goods, whatever the year and goods chosen)
    _renderGravity() {
        if (!STATE.econ) {
            $('cmp-head').innerHTML = '<h2>Loading the model…</h2>';
            Data.loadEconomics().then(() => { if (STATE.tab === 'compare') this.render(false); });
            return;
        }
        const fit = STATE.econ.gravity.importers_fit, q3 = Data.highNeedThreshold(), el = STATE.econ.gravity.elasticity.used;
        const allIdx = Data.productIndices('all');
        const tariffOf = (iso) => Data.tariffFor(iso, 'MFN', allIdx)?.value;      // the model's tariff: all 16 goods, latest rates
        const rows = Object.entries(fit).map(([iso, [actual, predicted]]) => ({ iso, actual, predicted }));
        const eu = rows.filter(p => STATE.countries[p.iso]?.eu);
        const pts = rows.filter(p => !STATE.countries[p.iso]?.eu);
        if (eu.length) pts.push({ iso: 'EU', rep: eu[0].iso, members: eu.map(p => p.iso), actual: d3.sum(eu, p => p.actual), predicted: d3.sum(eu, p => p.predicted) });
        for (const p of pts) {
            p.ratio = p.actual / p.predicted;
            p.tariff = p.iso === 'EU' ? d3.mean(p.members, tariffOf) : tariffOf(p.iso);
            p.people = p.iso === 'EU' ? d3.sum(p.members, i => Data.peopleWithout(i) || 0) : Data.peopleWithout(p.iso);
            p.high = p.iso !== 'EU' && (Data.needOf(p.iso) ?? -1) >= q3;
            p.inScope = inView(p.members || [p.iso]);
        }
        const high = pts.filter(p => p.high), under = high.filter(p => p.ratio < 1);
        const gainAt = (e) => d3.sum(high, p => (p.tariff > 0 ? p.actual * ((1 / (1 + p.tariff / 100)) ** e - 1) : 0));
        const gain = gainAt(el), elP = STATE.econ.gravity.elasticity.panel, gainP = elP != null ? gainAt(elP) : null;
        const uA = d3.sum(under, p => p.actual), uP = d3.sum(under, p => p.predicted);
        const num = (v) => v.toFixed(2).replace('-', '−');
        $('cmp-head').innerHTML = `<h2><b>${under.length}</b> of the ${high.length} highest-need economies in the model buy less water and wastewater equipment than predicted <span class="lg-exp">Experimental</span></h2>
            <p>They bought ${fmtUSD(uA)} in 2024 where their size, distance to suppliers and tariffs predict ${fmtUSD(uP)}: ${Math.round((1 - uA / uP) * 100)}% less.
                Without MFN tariffs on these goods, the imports of all ${high.length} would grow by ${gainP != null ? `<b>${fmtUSD(gain)}</b> to <b>${fmtUSD(gainP)}</b> a year (tariff elasticity ${num(el)} across economies, ${num(elP)} within them over time` : `about <b>${fmtUSD(gain)}</b> a year (tariff elasticity ${num(el)}`}; all else equal).</p>`;
        $('cmp-note').textContent = `A gravity model (PPML with exporter fixed effects, ${STATE.econ.gravity.pairs.toLocaleString('en')} pairs, 2024, all 16 goods): it does not follow the year or the goods chosen. An illustration for discussion; see Source & Methodology.`;
        const drawn = this.gravity.render(pts);
        $('cmp-colors').innerHTML = colorKey(pts) + sizeKey(drawn.r, drawn.maxS, 'Area: people without safe drinking water', fmtPeople);
    },
};
