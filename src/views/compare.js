// Compare: need against tariff, one bubble per economy (economies with both figures). Across: share of the population without
// safely managed drinking water; up: MFN tariff; area: duties paid (or imports) this year; colour (STATE.colorBy): the map's
// tariff scale, the region or the level of development. The high need · high tariff corner is outlined. Need and tariff are
// single-year figures, so the years only change the sizes.
import * as d3 from 'd3';
import { CONFIG, STATE, TARIFF_SCALE, tariffColor, fmtUSD, fmtPct } from '../config.js';
import { Data } from '../data.js';
import { prefersReducedMotion } from '../motion.js';

const $ = (id) => document.getElementById(id);
const NAME = (iso) => STATE.countries[iso]?.short || Data.name(iso);
const short = (v) => `$${d3.format('.2~s')(v).replace('G', 'B')}`;      // the size key: $500M, $20M
const YMAX = 25;

// An economy's group when the bubbles are coloured by region or development level; `none` when the data name none
const groupOf = (iso, by) => {
    const c = STATE.countries[iso], g = CONFIG.groups[by];
    const id = by === 'region' ? c?.region : c?.ldc ? 'ldc' : c?.dev;
    return g.items.find(x => x.id === id) || g.none;
};
const colorOf = (p) => (STATE.colorBy === 'tariff' ? tariffColor(p.tariff) : groupOf(p.iso, STATE.colorBy).color);

// The key to the bubbles' colour (only the groups that have a bubble)
const colorKey = (pts) => {
    if (STATE.colorBy === 'tariff') {
        const ts = TARIFF_SCALE, cap = CONFIG.tariff.cap;
        const grad = CONFIG.tariff.colors.map((c, i) => `${c} ${ts.domain[i] / cap * 100}%`).join(', ');
        return `<span>Colour: MFN tariff</span><span>0%<i class="cmp-ramp" style="background:linear-gradient(90deg, ${grad})"></i>${cap}%+</span><span>median ${fmtPct(ts.median)}</span>`;
    }
    const g = CONFIG.groups[STATE.colorBy];
    const present = new Set(pts.map(p => groupOf(p.iso, STATE.colorBy)));
    return [...g.items, g.none].filter(x => present.has(x)).map(x => `<span><i class="cmp-sw" style="background:${x.color}"></i>${x.label}</span>`).join('');
};

// The chart in `wrap` (its svg and tooltip given)
const bubbleChart = ({ wrap, svg: node, tip }, { onSelect }) => {
    const svg = d3.select(node);
    let at = null;            // the last drawing: its points and scales (for hover)

    const ring = (p) => {
        svg.selectAll('circle.cmp-b').classed('hover', q => !!p && q.iso === p.iso);
        svg.selectAll('circle.cmp-ring').style('display', p ? null : 'none')
            .attr('cx', p ? at.x(p.need) : 0).attr('cy', p ? at.y(p) : 0).attr('r', p ? at.r(p.s) + 5 : 0);
    };

    const hover = (p) => {
        ring(p);
        if (!p) { tip.hidden = true; return; }
        const tot = Data.importerTotals()[p.iso];
        const group = STATE.colorBy === 'tariff' ? '' : `<span>${groupOf(p.iso, STATE.colorBy).label}</span>`;
        tip.innerHTML = `<b>${Data.name(p.iso)}</b>${group}
            <span>${fmtPct(p.need)} without safely managed drinking water</span>
            <span>MFN tariff <b>${fmtPct(p.tariff)}</b></span>
            <span>Imports ${STATE.year}: ${fmtUSD(tot?.value || 0)}</span>
            <span>Duties paid: ${fmtUSD(tot?.duty || 0)}${tot?.value ? ` · $${(tot.duty / tot.value * 100).toFixed(2)} per $100` : ''}</span>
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
        render(animate = true) {
            const b = Data.burden(), tot = Data.importerTotals();
            const size = (iso) => (STATE.bubble === 'imports' ? tot[iso]?.value : tot[iso]?.duty) || 0;
            const pts = b.pts.map(p => ({ ...p, s: size(p.iso), hh: p.need >= b.needHigh && p.tariff > b.tariffHigh, inScope: Data.inScope(p.iso) }));
            const nHH = pts.filter(p => p.hh).length;
            const sizeWord = STATE.bubble === 'imports' ? 'imports' : 'estimated duties paid';

            const W = Math.max(320, wrap.clientWidth), H = Math.max(260, wrap.clientHeight);
            const rMax = Math.max(14, Math.min(44, Math.min(W, H) / 11));
            const keyW = W < 620 ? 0 : Math.round(2 * rMax + 96);         // the size key has its own margin on the right
            const m = { t: 34, r: 24 + keyW, b: 40, l: 46 };
            const x = d3.scaleLinear().domain([0, 100]).range([m.l, W - m.r]);
            const y = d3.scaleLinear().domain([-1, YMAX]).range([H - m.b, m.t]);
            const r = d3.scaleSqrt().domain([0, d3.max(pts, p => p.s) || 1]).range([2.5, rMax]);
            const yOf = (p) => y(Math.min(p.tariff, YMAX));
            const ms = !animate || prefersReducedMotion() ? 0 : 700;
            at = { x, y: yOf, r, W };
            svg.attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H)
                .attr('aria-label', `Bubble chart of ${pts.length} economies: need against MFN tariff, sized by ${sizeWord}${STATE.colorBy === 'tariff' ? '' : `, coloured by ${CONFIG.groups[STATE.colorBy].label.toLowerCase()}`}. ${nHH} in the high need and high tariff corner.`);

            // frame: grid, axes, the corner, the medians
            const grid = svg.selectAll('g.cmp-grid').data([0]).join('g').attr('class', 'cmp-grid');
            grid.html(`${[0, 5, 10, 15, 20, 25].map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join('')}
                ${[0, 25, 50, 75, 100].map(v => `<text x="${x(v)}" y="${H - m.b + 18}" text-anchor="middle">${v}%</text>`).join('')}
                <text class="ax-t" x="${W - m.r}" y="${H - 4}" text-anchor="end">Population without safely managed drinking water →</text>
                <text class="ax-t" x="${m.l - 40}" y="${m.t - 18}">↑ MFN tariff</text>
                <line class="cmp-med" x1="${m.l}" x2="${W - m.r}" y1="${y(b.tariffHigh)}" y2="${y(b.tariffHigh)}"/>
                <text class="cmp-med-l" x="${W - m.r - 4}" y="${y(b.tariffHigh) + 14}" text-anchor="end">median tariff ${fmtPct(b.tariffHigh)}</text>
                <text class="cmp-med-l" x="${x(b.needHigh) + 5}" y="${H - m.b - 6}">${b.needHigh.toFixed(0)}% without</text>
                <line class="cmp-med" x1="${x(b.needHigh)}" x2="${x(b.needHigh)}" y1="${m.t}" y2="${H - m.b}"/>
                <rect class="cmp-q" x="${x(b.needHigh)}" y="${y(YMAX)}" width="${x(100) - x(b.needHigh)}" height="${y(b.tariffHigh) - y(YMAX)}"/>
                <text class="cmp-q-l" x="${W - m.r - 6}" y="${y(YMAX) + 15}" text-anchor="end">High need · high tariff: ${nHH}</text>`);

            // bubbles, largest first so small ones stay on top
            const order = pts.slice().sort((a, c) => c.s - a.s);
            const dots = svg.selectAll('g.cmp-dots').data([0]).join('g').attr('class', 'cmp-dots')
                .selectAll('circle').data(order, p => p.iso).join(
                    enter => enter.append('circle').attr('cx', p => x(p.need)).attr('cy', yOf).attr('r', 0).attr('fill', colorOf),
                )
                .attr('class', p => `cmp-b${p.hh ? ' hh' : ''}${p.inScope ? '' : ' out'}${p.iso === STATE.focusedIso ? ' focus' : ''}`)
                .attr('data-iso', p => p.iso)
                .attr('tabindex', p => (p.inScope ? 0 : null))
                .attr('role', 'button')
                .attr('aria-label', p => `${Data.name(p.iso)}: ${fmtPct(p.need, 0)} without safely managed drinking water, MFN tariff ${fmtPct(p.tariff)}, ${sizeWord} ${fmtUSD(p.s)}${STATE.colorBy === 'tariff' ? '' : `, ${groupOf(p.iso, STATE.colorBy).label}`}`);
            dots.order();
            dots.transition().duration(ms).attr('cx', p => x(p.need)).attr('cy', yOf).attr('r', p => r(p.s)).attr('fill', colorOf);
            dots.on('mouseenter focus', (e, p) => hover(p))
                .on('mouseleave blur', () => hover(null))
                .on('click', (e, p) => onSelect(p.iso))
                .on('keydown', (e, p) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(p.iso); } });

            // names: the focused economy, then the biggest bubbles where they fit
            const taken = [], labels = [];
            const place = (p, force) => {
                const t = NAME(p.iso), w = t.length * 6.2 + 4, rr = r(p.s);
                let lx = x(p.need) + rr + 4;
                if (lx + w > W - m.r) lx = x(p.need) - rr - 4 - w;
                lx = Math.max(m.l, lx);
                const box = { x: lx, y: yOf(p) - 8, w, h: 14 };
                if (!force && taken.some(q => box.x < q.x + q.w && q.x < box.x + box.w && box.y < q.y + q.h && q.y < box.y + box.h)) return;
                taken.push(box);
                labels.push({ p, x: lx, y: yOf(p) + 4, t });
            };
            const focus = pts.find(p => p.iso === STATE.focusedIso);
            if (focus) place(focus, true);
            order.filter(p => p.inScope).slice(0, 14).forEach(p => { if (p !== focus) place(p, false); });
            svg.selectAll('g.cmp-labels').data([0]).join('g').attr('class', 'cmp-labels')
                .selectAll('text').data(labels, l => l.p.iso).join('text')
                .attr('class', l => (l.p.iso === STATE.focusedIso ? 'focus' : ''))
                .attr('x', l => l.x).attr('y', l => l.y).text(l => l.t);

            // the ring round the economy pointed at
            svg.selectAll('circle.cmp-ring').data([0]).join('circle').attr('class', 'cmp-ring').style('display', 'none').raise();

            // size key (bottom right)
            const maxS = d3.max(pts, p => p.s) || 1;
            const keyVals = [...new Set([maxS, maxS / 4, maxS / 25].map(v => +v.toPrecision(1)))].filter(v => v > 0);
            const kx = W - keyW + 12 + rMax, ky = m.t + 2 * rMax + 34;
            svg.selectAll('g.cmp-key').data([0]).join('g').attr('class', 'cmp-key').style('display', keyW ? null : 'none')
                .html(`${keyVals.map(v => `<circle cx="${kx}" cy="${ky - r(v)}" r="${r(v)}"/><text x="${kx + rMax + 6}" y="${ky - 2 * r(v) + 4}">${short(v)}</text>
                    <line x1="${kx}" x2="${kx + rMax + 3}" y1="${ky - 2 * r(v)}" y2="${ky - 2 * r(v)}"/>`).join('')}
                    <text class="cmp-key-t" x="${kx - rMax}" y="${ky - 2 * rMax - 10}">${STATE.bubble === 'imports' ? 'Imports' : 'Duties paid'}, ${STATE.year}</text>`);
        },
    };
};

export const Compare = {
    init({ onSelect }) {
        this.el = $('view-compare');
        this.el.innerHTML = `<div class="v-head"><div id="cmp-head"></div><div class="cmp-colors" id="cmp-colors"></div></div>
            <div class="cmp-wrap"><svg id="cmp-svg" class="cmp-svg" role="img"></svg><div id="cmp-tip" class="sc-tip" hidden></div></div>
            <p class="v-note" id="cmp-note"></p>`;
        this.chart = bubbleChart({ wrap: this.el.querySelector('.cmp-wrap'), svg: $('cmp-svg'), tip: $('cmp-tip') }, { onSelect });
        new ResizeObserver(() => { if (!this.el.classList.contains('hidden')) this.render(false); }).observe(this.el.querySelector('.cmp-wrap'));
    },

    render(animate = true) {
        // the words first: they set the room left for the chart
        const b = Data.burden(), tot = Data.importerTotals();
        const nHH = b.pts.filter(p => p.need >= b.needHigh && p.tariff > b.tariffHigh).length;
        $('cmp-head').innerHTML = `<h2>Need against tariff</h2>
            <p>Each bubble is an economy: across, the share of its population without safely managed drinking water; up, its MFN tariff;
                its size, ${STATE.bubble === 'imports' ? 'imports' : 'estimated duties paid'} in ${STATE.year}. Top right, the <b>${nHH}</b> economies with high need (at least ${b.needHigh.toFixed(0)}%) and a tariff above the ${fmtPct(b.tariffHigh)} median.</p>`;
        $('cmp-colors').innerHTML = colorKey(b.pts);
        const big = b.missing.filter(iso => tot[iso]?.value).sort((a, c) => tot[c].value - tot[a].value).slice(0, 3).map(NAME);
        $('cmp-note').textContent = `Not shown: ${b.missing.length} economies with a tariff but no WHO/UNICEF estimate${big.length ? ` (the largest importers among them: ${big.join(', ')})` : ''}. Tariffs above ${YMAX}% are drawn at the top.`;
        this.chart.render(animate);
    },
};
