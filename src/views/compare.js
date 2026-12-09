// Compare: need against tariff, one bubble per economy with both figures, the EU as one bubble (one common tariff; its need
// population-weighted, its duties and imports added up). Across: share of the population without safely managed drinking
// water; up: MFN tariff; area: duties paid (or imports) this year; colour (STATE.colorBy): the map's tariff scale, the region
// or the level of development. The high need · high tariff corner is shaded and counted in the headline. Need and tariff are
// single-year figures, so the years only change the sizes.
import * as d3 from 'd3';
import { CONFIG, STATE, TARIFF_SCALE, tariffMapColor, fmtUSD, fmtDuty, fmtPct } from '../config.js';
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
const sizeKey = (r, maxS) => {
    if (!r || !maxS) return '';
    const vals = [...new Set([maxS, maxS / 4, maxS / 25].map(v => +v.toPrecision(1)))].filter(v => v > 0 && v <= maxS * 1.05);
    const H = 70;      // 2 × the largest radius the chart allows (34) + 2
    let x = 0;
    const items = vals.map(v => {
        const rr = r(v), cx = x + rr;
        x += 2 * rr + 6;
        const lx = x;
        x += short(v).length * 6.6 + 12;
        return `<circle cx="${cx.toFixed(1)}" cy="${(H - 1 - rr).toFixed(1)}" r="${rr.toFixed(1)}"/><text x="${lx.toFixed(1)}" y="${H - 3}">${short(v)}</text>`;
    }).join('');
    return `<span class="cmp-size"><strong>Area: ${STATE.bubble === 'imports' ? 'imports' : 'duties at MFN rates'}, ${STATE.year}</strong>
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
            <span>Duties at MFN rates: up to ${fmtDuty(p.duty)}${p.imp ? ` · $${(p.duty / p.imp * 100).toFixed(2)} per $100` : ''}</span>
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
            const sizeWord = STATE.bubble === 'imports' ? 'imports' : 'duties at MFN rates, up to';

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
                .attr('aria-label', p => `${NAME(p.iso)}: ${fmtPct(p.need, 0)} without safely managed drinking water, MFN tariff ${fmtPct(p.tariff)}, ${sizeWord} ${STATE.bubble === 'imports' ? fmtUSD(p.s) : fmtDuty(p.s)}${STATE.colorBy === 'tariff' ? '' : `, ${groupOf(p, STATE.colorBy).label}`}`);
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

export const Compare = {
    init({ onSelect, onGroup }) {
        this.el = $('view-compare');
        this.el.innerHTML = `<div class="v-head" id="cmp-head"></div>
            <div class="cmp-wrap"><svg id="cmp-svg" class="cmp-svg" role="img"></svg><div id="cmp-tip" class="sc-tip" hidden></div></div>
            <div class="cmp-colors" id="cmp-colors" aria-label="Chart legend"></div>
            <p class="v-note" id="cmp-note"></p>`;
        const parts = { wrap: this.el.querySelector('.cmp-wrap'), svg: $('cmp-svg'), tip: $('cmp-tip') };
        this.chart = bubbleChart(parts, { onSelect, onGroup });
        new ResizeObserver(() => { if (!this.el.classList.contains('hidden')) this.render(false); }).observe(this.el.querySelector('.cmp-wrap'));
    },

    render(animate = true) {
        // the words first (a headline that says what the chart shows): they set the room left for the chart
        const b = Data.burden();
        const nHH = b.units.filter(p => p.need >= b.needHigh && p.tariff > b.tariffHigh).length;
        const corner = b.units.filter(p => p.need >= b.needHigh && p.tariff > b.tariffHigh);
        const people = d3.sum(corner, p => Data.peopleWithout(p.iso) || 0);
        const g = Groups.get(STATE.group), inG = g ? corner.filter(p => (p.members || [p.iso]).some(iso => g.members.has(iso))).length : 0;
        $('cmp-head').innerHTML = `<h2><b>${nHH}</b> economies combine the least access to safe drinking water with above-median tariffs</h2>
            <p>${people ? `They are home to <b>${fmtPeople(people)}</b> people without safely managed drinking water. ` : ''}${g ? `<b>${inG}</b> of them are ${g.who} (highlighted). ` : ''}Each bubble is an economy (the EU as one):
                across, the share of its people without safe water; up, its MFN tariff on ${Data.productLabel().replace(/ \(\d+ HS codes\)$/, '').toLowerCase()}; area, ${STATE.bubble === 'imports' ? 'its imports' : 'the duties it collects at MFN rates (an upper bound)'} in ${STATE.year}.</p>`;
        $('cmp-note').textContent = `Omitted: ${b.missing.length} economies with a tariff but no water-access estimate. Tariffs above ${YMAX}% are plotted at ${YMAX}%. Sources: UN Comtrade, WITS/TRAINS, WHO/UNICEF JMP.`;
        const drawn = this.chart.render(animate);
        $('cmp-colors').innerHTML = colorKey(drawn.pts) + sizeKey(drawn.r, drawn.maxS);
    },
};
