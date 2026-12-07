// WHEN: the time line at the bottom. An area of the trade in scope per year (data/trend.json: per-economy totals, all partners)
// with the chosen year marked. Click or drag to choose a year; the year select next to it is the same control for the keyboard.
import * as d3 from 'd3';
import { CONFIG, STATE, fmtUSD } from './config.js';
import { Data } from './data.js';

const $ = (id) => document.getElementById(id);
const M = { top: 16, right: 150, bottom: 16, left: 46 };

export const Timeline = {
    init({ onYear }) {
        this.onYear = onYear;
        this.el = $('tl');
        this.svg = d3.select(this.el).append('svg').attr('role', 'img');
        new ResizeObserver(() => this.render()).observe(this.el);
        const yearAt = (e) => {
            if (!this.x) return null;
            const [px] = d3.pointer(e, this.svg.node());
            const years = CONFIG.years;
            return years.reduce((a, b) => (Math.abs(this.x(b) - px) < Math.abs(this.x(a) - px) ? b : a));
        };
        let dragging = false;
        this.svg.on('pointerdown', (e) => {
            const y = yearAt(e);
            if (y == null) return;
            dragging = true;
            this.svg.node().setPointerCapture(e.pointerId);
            this.onYear(y);
        });
        this.svg.on('pointermove', (e) => {
            const y = yearAt(e);
            if (dragging && y != null && y !== STATE.year) this.onYear(y);
            this._hover(y);
        });
        const end = (e) => { dragging = false; if (this.svg.node().hasPointerCapture(e.pointerId)) this.svg.node().releasePointerCapture(e.pointerId); };
        this.svg.on('pointerup', end).on('pointercancel', end);
        this.svg.on('pointerleave', () => this._hover(null));
    },

    // What the area shows follows the scope of the dashboard, said in words in the caption (trend.json has no partner split,
    // so a region is "imports of its economies from all partners", not the trade within it that the map draws).
    series() {
        if (!STATE.trend) return null;
        const idx = Data.productIndices();
        const n = STATE.products.hs.length;
        const picked = STATE.selectedExporters.size || STATE.selectedImporters.size;
        let isos, side = 0, label;
        if (STATE.focusedIso && !picked) {
            isos = [STATE.focusedIso];
            label = `${Data.name(STATE.focusedIso)} imports`;
        } else if (STATE.selectedImporters.size) {
            isos = [...STATE.selectedImporters];
            label = isos.length === 1 ? `${Data.name(isos[0])} imports` : `Imports of ${isos.length} selected economies`;
        } else if (STATE.selectedExporters.size) {
            isos = [...STATE.selectedExporters];
            side = 1;
            label = isos.length === 1 ? `${Data.name(isos[0])} exports` : `Exports of ${isos.length} selected economies`;
        } else {
            const q3 = STATE.importerNeed === 'high' ? Data.highNeedThreshold() : null;
            isos = Object.keys(STATE.trend).filter(iso => Data.inScope(iso) && (q3 == null || (Data.needOf(iso) ?? -1) >= q3));
            const who = STATE.region === 'Global' ? 'World' : `${STATE.region}`;
            label = `${who}${q3 != null ? ', highest-need economies' : ''}: imports`;
        }
        const values = CONFIG.years.map((y, yi) => {
            let v = 0;
            for (const iso of isos) {
                const rec = STATE.trend[iso];
                if (!rec) continue;
                const arr = rec[side];
                for (const k of idx) v += arr[yi * n + k];
            }
            return { y, v };
        });
        const goods = STATE.product === 'all' ? 'all 16 goods' : Data.productLabel().replace(/ \(\d+ HS codes\)$/, '');
        return { label: `${label} · ${goods} · from all partners · US$`, values };
    },

    render() {
        if (!this.svg) return;
        const W = this.el.clientWidth, H = this.el.clientHeight;
        if (!W || !H) return;
        const years = CONFIG.years;
        const s = this.series();
        this.svg.attr('width', W).attr('height', H).attr('viewBox', `0 0 ${W} ${H}`);
        const right = W < 560 ? 12 : M.right;
        const x = this.x = d3.scalePoint().domain(years).range([M.left, W - right]);
        const max = s ? d3.max(s.values, d => d.v) || 1 : 1;
        const y = d3.scaleLinear().domain([0, max]).nice(2).range([H - M.bottom, M.top]);
        const cur = s?.values.find(d => d.y === STATE.year);
        const fmtAxis = (v) => (v === 0 ? '0' : fmtUSD(v).replace(/\.00(?=[BMK])/, '').replace(/(\.\d)0(?=[BMK])/, '$1'));
        this.svg.attr('aria-label', s ? `${s.label}, ${years[0]}–${years[years.length - 1]}. ${STATE.year}: ${fmtUSD(cur?.v || 0)}` : 'Loading the time line');

        const area = d3.area().x(d => x(d.y)).y0(y(0)).y1(d => y(d.v)).curve(d3.curveMonotoneX);
        const line = d3.line().x(d => x(d.y)).y(d => y(d.v)).curve(d3.curveMonotoneX);
        const yTicks = y.ticks(2);
        const step = W < 700 ? 4 : W < 1000 ? 2 : 1;
        this.svg.html(`
            <g class="ax">${yTicks.map(t => `<line x1="${M.left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}" class="${t ? 'grid' : 'base'}"/>
                <text x="${M.left - 6}" y="${y(t) + 3.5}" text-anchor="end">${fmtAxis(t)}</text>`).join('')}
                ${years.filter((yr, i) => (years.length - 1 - i) % step === 0).map(yr => `<text x="${x(yr)}" y="${H - 3}" text-anchor="middle">${yr}</text>`).join('')}
            </g>
            ${s ? `<path class="tl-area" d="${area(s.values)}"/><path class="tl-line" d="${line(s.values)}"/>` : ''}
            <text class="tl-cap" x="${M.left}" y="10">${s ? s.label : 'Loading the trade of every year…'}</text>
            <g class="tl-cur">
                <line x1="${x(STATE.year)}" x2="${x(STATE.year)}" y1="${M.top - 4}" y2="${H - M.bottom}"/>
                ${cur ? `<circle cx="${x(STATE.year)}" cy="${y(cur.v)}" r="4"/>` : ''}
            </g>
            <g class="tl-hov" style="display:none"><line y1="${M.top - 4}" y2="${H - M.bottom}"/><circle r="3"/></g>
            ${s && right > 12 ? `<g class="tl-now" transform="translate(${W - right + 14},${H / 2})">
                <text class="tl-now-v" y="-2">${fmtUSD(cur?.v || 0)}</text>
                <text class="tl-now-l" y="14">${this._change(s.values, cur)}</text>
            </g>` : ''}`);
        this._s = s; this._y = y;
    },

    // Change against the previous year, in words
    _change(values, cur) {
        const i = values.indexOf(cur);
        if (i <= 0) return 'First year shown';
        const previous = values[i - 1];
        if (!previous.v) return '';
        const pct = Math.round((cur.v / previous.v - 1) * 1000) / 10;
        const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
        const direction = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
        return `(<tspan class="tl-change ${direction}">${sign}${Math.abs(pct).toFixed(1)}%</tspan> from ${previous.y})`;
    },

    _hover(year) {
        const g = this.svg.select('.tl-hov');
        if (year == null || !this._s || year === STATE.year) { g.style('display', 'none'); this._peek(null); return; }
        const d = this._s.values.find(v => v.y === year);
        g.style('display', null);
        g.select('line').attr('x1', this.x(year)).attr('x2', this.x(year));
        g.select('circle').attr('cx', this.x(year)).attr('cy', this._y(d.v));
        this._peek(d);
    },

    // While the pointer is over another year, the figure on the right shows that year
    _peek(d) {
        const now = this.svg.select('.tl-now');
        if (now.empty() || !this._s) return;
        const cur = d || this._s.values.find(v => v.y === STATE.year);
        now.select('.tl-now-v').text(fmtUSD(cur.v));
        const caption = now.select('.tl-now-l');
        if (d) caption.text(`${d.y} · click to select`);
        else caption.html(this._change(this._s.values, cur));
    },
};
