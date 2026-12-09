// Trends: a bar chart of the economies that supply or buy the equipment in the selected year.
import * as d3 from 'd3';
import { CONFIG, STATE, fmtUSD } from '../config.js';
import { Data } from '../data.js';
import { countryFlagUrl } from '../search.js';
import { prefersReducedMotion } from '../motion.js';
import { Groups } from '../groups.js';

const $ = (id) => document.getElementById(id);
const NAME = (iso) => Data.name(iso);          // official UN names, no short forms; long ones wrap (below)
// a long name on up to three lines of about `max` characters (word by word); the label is then made smaller if a line is still
// wider than the room beside the bar (Race._draw), so no name is cut
const nameLines = (t, max) => {
    if (t.length <= max) return [t];
    const lines = [];
    for (const w of t.split(' ')) {
        if (lines.length && (lines[lines.length - 1] + ' ' + w).length <= max) lines[lines.length - 1] += ' ' + w;
        else lines.push(w);
    }
    return lines.length > 3 ? nameLines(t, Math.ceil(max * 1.25)) : lines;
};
const BAR = '#74b9a9', LEAD = '#256550';

export const Race = {
    init({ onSelect }) {
        this.el = $('view-race');
        this.el.innerHTML = `<div class="v-head" id="race-head"></div><div class="race-wrap"><svg id="race-svg" role="img"></svg></div>
            <p class="v-note">Trade value, current US$ (UN Comtrade). Select a year on the timeline to see its suppliers or buyers.</p>`;
        this.svg = d3.select('#race-svg');
        this.el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-iso]');
            if (b) onSelect(b.dataset.iso);
        });
        new ResizeObserver(() => { if (!this.el.classList.contains('hidden')) this._draw(false); }).observe(this.el.querySelector('.race-wrap'));
    },

    async render() {
        if (!this._loaded) {
            $('race-head').innerHTML = '<h2>Trends</h2><p>Loading the trade of every year…</p>';
            if (!this._loading) this._loading = Data.prefetchAll().then(() => { this._loaded = true; if (STATE.tab === 'race') this.render(); });
            return;
        }
        this._draw(true);
    },

    // Per year: everyone ranked, the total of the importers in view, and the trade of all importers in scope
    _series() {
        const key = [STATE.product, STATE.raceWho, STATE.raceOf, STATE.region, STATE.group].join('|');
        const members = STATE.group ? Groups.members(STATE.group) : null;     // a group: the trade into (or out of) its members
        if (this._key === key) return this._cache;
        const idx = Data.productIndices(), q3 = Data.highNeedThreshold();
        const high = STATE.raceOf === 'high';
        const s = CONFIG.years.map((y) => {
            const raw = STATE.flowsByYear[y] || [];
            const agg = new Map();
            let total = 0, world = 0;
            for (const [e, i, vals] of raw) {
                if (!Data.inScope(i)) continue;
                let v = 0;
                for (const k of idx) v += vals[k];
                if (!v) continue;
                world += v;
                if (members ? !members.has(STATE.raceWho === 'suppliers' ? i : e) : high && !((Data.needOf(i) ?? -1) >= q3)) continue;
                total += v;
                const who = STATE.raceWho === 'suppliers' ? e : i;
                agg.set(who, (agg.get(who) || 0) + v);
            }
            const ranked = [...agg].sort((a, b) => b[1] - a[1]).map(([iso, v]) => ({ iso, v, share: v / total * 100 }));
            return { y, total, world, ranked };
        });
        this._key = key; this._cache = s;
        return this._cache;
    },

    _head(d, series) {
        const high = STATE.raceOf === 'high' || !!STATE.group;
        const word = STATE.raceWho === 'suppliers' ? 'supplier' : 'buyer';
        const g = Groups.get(STATE.group);
        const leader = d.ranked[0];
        const share = high && d.world ? ` | ${(d.total / d.world * 100).toFixed(1)}% of imports in scope` : '';
        let fact = '';
        if (leader) {
            let start = series.indexOf(d);
            while (start > 0 && series[start - 1].ranked[0]?.iso === leader.iso) start--;
            const previous = series[start - 1];
            const since = series[start].y;
            const former = previous?.ranked[0];
            let formerStart = start - 1;
            while (former && formerStart > 0 && series[formerStart - 1].ranked[0]?.iso === former.iso) formerStart--;
            const formerYears = former && (formerStart === start - 1 ? previous.y : `${series[formerStart].y}–${previous.y}`);
            const history = former
                ? `${NAME(former.iso)} #1 (${formerYears}) · ${NAME(leader.iso)} #1 since ${since}`
                : `#1 since ${since}`;
            if (former || since < d.y) {
                fact = `<span class="race-fact"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h10v5a5 5 0 0 1-10 0V3ZM7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4m-5 2v5m-4 3h8m-7 0a3 3 0 0 1 6 0"/></svg>${history}</span>`;
            }
        }
        return `<h2>${d.y} ${g ? (STATE.raceWho === 'suppliers' ? `imports of ${g.who}` : `exports of ${g.who}`) : 'imports'} · ${fmtUSD(d.total)}${share}</h2>
            <p>${leader ? `Largest ${word}: <b>${NAME(leader.iso)}</b> · ${fmtUSD(leader.v)}` : 'No trade recorded in this selection.'}${fact}</p>`;
    },

    _draw(animate) {
        if (!this._loaded) return;
        const s = this._series();
        const d = s.find(x => x.y === STATE.year) || s[s.length - 1];
        $('race-head').innerHTML = this._head(d, s);
        const wrap = this.el.querySelector('.race-wrap');
        const phone = window.matchMedia('(max-width: 767px)').matches;
        const W = Math.max(320, wrap.clientWidth), H = Math.max(240, wrap.clientHeight);
        const N = phone ? 8 : 10;
        const m = { t: 6, r: phone ? 92 : 150, b: 6, l: phone ? 128 : 207 };
        const rows = d.ranked.slice(0, N);
        const step = (H - m.t - m.b) / N, bh = Math.min(34, step * 0.72);
        const x = d3.scaleLinear().domain([0, rows[0]?.v || 1]).range([0, W - m.l - m.r]);
        const yOf = (i) => m.t + i * step + (step - bh) / 2;
        const ms = !animate || prefersReducedMotion() ? 0 : this._lastYear !== d.y && STATE.year !== this._lastYear ? 1100 : 500;
        this._lastYear = d.y;
        const sup = STATE.raceWho === 'suppliers';
        const color = (_, i) => i === 0 ? LEAD : BAR;
        const svg = this.svg.attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H)
            .attr('aria-label', `${sup ? 'Largest suppliers' : 'Largest buyers'} in ${d.y}: ${rows.slice(0, 5).map(r => `${Data.name(r.iso)} ${fmtUSD(r.v)}`).join(', ')}`);

        // the year, large and faint, behind the bars
        svg.selectAll('text.race-year').data([d.y]).join('text').attr('class', 'race-year')
            .attr('x', W - 12).attr('y', H - 14).attr('text-anchor', 'end').text(d.y);

        const t = svg.transition().duration(ms).ease(d3.easeCubicInOut);
        const g = svg.selectAll('g.rb').data(rows, r => r.iso).join(
            enter => {
                const e = enter.append('g').attr('class', 'rb').attr('data-iso', r => r.iso).attr('transform', `translate(0,${yOf(N)})`).style('opacity', 0);
                e.append('rect').attr('rx', 4).attr('x', m.l).attr('height', bh).attr('width', 0);
                e.append('text').attr('class', 'rb-n').attr('text-anchor', 'end');
                e.append('image').attr('class', 'rb-flag').attr('width', 18).attr('height', 13).attr('aria-hidden', 'true');
                e.append('text').attr('class', 'rb-v');
                e.append('title');
                return e;
            },
            update => update,
            exit => exit.call(ex => ex.transition(t).attr('transform', `translate(0,${yOf(N)})`).style('opacity', 0).remove()),
        );
        g.classed('focus', r => r.iso === STATE.focusedIso);
        g.transition(t).attr('transform', (r, i) => `translate(0,${yOf(i)})`).style('opacity', 1);
        g.select('rect').attr('x', m.l).attr('height', bh).transition(t).attr('width', r => Math.max(1, x(r.v))).attr('fill', color);
        g.select('.rb-flag').attr('href', r => countryFlagUrl(r.iso)).attr('x', m.l - 25).attr('y', (bh - 13) / 2);
        g.select('.rb-n').attr('x', m.l - 31).attr('y', bh / 2 + 4.5).each(function (r) {
            const lines = nameLines(NAME(r.iso), phone ? 18 : 26), el = d3.select(this).style('font-size', null);
            el.selectAll('tspan').data(lines).join('tspan').attr('x', m.l - 31)
                .attr('dy', (_, i) => (i ? '1.1em' : `${-(lines.length - 1) * 0.55}em`)).text(t => t);
            const room = m.l - 31 - 4, wide = d3.max(el.selectAll('tspan').nodes(), n => n.getComputedTextLength());
            if (wide > room) el.style('font-size', `${Math.max(8, parseFloat(getComputedStyle(this).fontSize) * room / wide).toFixed(1)}px`);
        });
        g.select('.rb-v').attr('y', bh / 2 + 4.5).transition(t).attr('x', r => m.l + Math.max(1, x(r.v)) + 8)
            .tween('text', function (r) {
                const el = d3.select(this), prev = +this.dataset.v || 0, k = d3.interpolateNumber(prev, r.v);
                this.dataset.v = r.v;
                return (tt) => el.text(`${fmtUSD(k(tt))} · ${r.share.toFixed(0)}%`);
            });
        g.select('title').text(r => `${Data.name(r.iso)}: ${fmtUSD(r.v)} in ${d.y}, ${r.share.toFixed(1)}% · click for its profile`);
    },
};
