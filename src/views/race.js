// Over time: a bar-chart race of the economies that supply (or buy) the equipment, 2010–latest, run by the time line (▶ or
// a year). Trade values only: tariffs exist for the latest year alone, so duties over time would be a counterfactual.
// Suppliers are drawn in the trade colour (the leader darker); buyers in the colour of their own tariff.
import * as d3 from 'd3';
import { CONFIG, STATE, tariffColor, fmtUSD } from '../config.js';
import { Data } from '../data.js';
import { prefersReducedMotion } from '../motion.js';

const $ = (id) => document.getElementById(id);
const NAME = (iso) => STATE.countries[iso]?.short || Data.name(iso);
const BAR = '#d6ad73', LEAD = '#a7671c';

export const Race = {
    init({ onSelect }) {
        this.el = $('view-race');
        this.el.innerHTML = `<div class="v-head" id="race-head"></div><div class="race-wrap"><svg id="race-svg" role="img"></svg></div>
            <p class="v-note">Trade value, current US$ (UN Comtrade; importer-reported, exporter mirror where missing). Tariffs are not shown over time:
                the data hold the latest year only. Press ▶ below to run the years.</p>`;
        this.svg = d3.select('#race-svg');
        this.el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-iso]');
            if (b) onSelect(b.dataset.iso);
        });
        new ResizeObserver(() => { if (!this.el.classList.contains('hidden')) this._draw(false); }).observe(this.el.querySelector('.race-wrap'));
    },

    async render() {
        if (!this._loaded) {
            $('race-head').innerHTML = '<h2>Over time</h2><p>Loading the trade of every year…</p>';
            if (!this._loading) this._loading = Data.prefetchAll().then(() => { this._loaded = true; if (STATE.tab === 'race') this.render(); });
            return;
        }
        this._draw(true);
    },

    // Per year: everyone ranked, the total of the importers in view, and the trade of all importers in scope
    _series() {
        const key = [STATE.product, STATE.raceWho, STATE.raceOf, STATE.region].join('|');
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
                if (high && !((Data.needOf(i) ?? -1) >= q3)) continue;
                total += v;
                const who = STATE.raceWho === 'suppliers' ? e : i;
                agg.set(who, (agg.get(who) || 0) + v);
            }
            const ranked = [...agg].sort((a, b) => b[1] - a[1]).map(([iso, v]) => ({ iso, v, share: v / total * 100 }));
            return { y, total, world, ranked };
        });
        // when the leader changes
        const runs = [];
        for (const d of s) {
            const lead = d.ranked[0]?.iso;
            if (!lead) continue;
            if (runs.length && runs[runs.length - 1].iso === lead) runs[runs.length - 1].to = d.y;
            else runs.push({ iso: lead, from: d.y, to: d.y });
        }
        this._key = key; this._cache = { s, runs };
        return this._cache;
    },

    _head(s, runs, d) {
        const sup = STATE.raceWho === 'suppliers', high = STATE.raceOf === 'high';
        const where = STATE.region === 'Global' ? '' : STATE.region;
        const group = high ? `the highest-need economies${where ? ` of ${where}` : ''}` : where || 'the world';
        const title = sup ? `Who supplies ${group}` : high ? `The largest buyers among ${group}` : `The largest buyers${where ? ` in ${where}` : ''}`;
        const last = runs.length > 1 ? runs.slice(-3) : runs;
        const word = sup ? 'supplier' : 'buyer';
        const leaders = last.map((r, i) => (i === last.length - 1 && r.to === CONFIG.years[CONFIG.years.length - 1] && r.from !== r.to
            ? `${NAME(r.iso)} since ${r.from}` : r.from === r.to ? `${NAME(r.iso)} in ${r.from}` : `${NAME(r.iso)} ${r.from}–${r.to}`)).join(' · ');
        const a = s[0], z = s[s.length - 1];
        return `<h2>${title}</h2>
            <p>${high ? `The highest-need economies (at least ${Data.highNeedThreshold().toFixed(0)}% without safely managed drinking water) imported` : 'Imports of'}
                <b>${fmtUSD(d.total)}</b> of ${Data.productLabel().replace(/^All 16/, 'all 16').replace(/ \(\d+ HS codes\)$/, '')} in ${d.y}${high ? `, ${(d.total / d.world * 100).toFixed(1)}% of all imports in scope` : ''}
                ${a.total ? ` (${(z.total / a.total).toFixed(1)}× ${a.y}).` : '.'}</p>
            <p class="race-lead">Largest ${word}: <b>${leaders}</b></p>`;
    },

    _draw(animate) {
        if (!this._loaded) return;
        const { s, runs } = this._series();
        const d = s.find(x => x.y === STATE.year) || s[s.length - 1];
        $('race-head').innerHTML = this._head(s, runs, d);
        const wrap = this.el.querySelector('.race-wrap');
        const phone = window.matchMedia('(max-width: 767px)').matches;
        const W = Math.max(320, wrap.clientWidth), H = Math.max(240, wrap.clientHeight);
        const N = phone ? 8 : 10;
        const m = { t: 6, r: phone ? 92 : 150, b: 6, l: phone ? 104 : 190 };
        const rows = d.ranked.slice(0, N);
        const step = (H - m.t - m.b) / N, bh = Math.min(34, step * 0.72);
        const x = d3.scaleLinear().domain([0, rows[0]?.v || 1]).range([0, W - m.l - m.r]);
        const yOf = (i) => m.t + i * step + (step - bh) / 2;
        const ms = !animate || prefersReducedMotion() ? 0 : this._lastYear !== d.y && STATE.year !== this._lastYear ? 1100 : 500;
        this._lastYear = d.y;
        const sup = STATE.raceWho === 'suppliers';
        const color = (r, i) => (sup ? (i === 0 ? LEAD : BAR) : STATE.tariffView[r.iso] ? tariffColor(STATE.tariffView[r.iso].value) : '#c8c2bb');
        const svg = this.svg.attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H)
            .attr('aria-label', `${sup ? 'Largest suppliers' : 'Largest buyers'} in ${d.y}: ${rows.slice(0, 5).map(r => `${Data.name(r.iso)} ${fmtUSD(r.v)}`).join(', ')}`);

        // the year, large and faint, behind the bars
        svg.selectAll('text.race-year').data([d.y]).join('text').attr('class', 'race-year')
            .attr('x', W - 12).attr('y', H - 14).attr('text-anchor', 'end').text(d.y);

        const t = svg.transition().duration(ms).ease(d3.easeCubicInOut);
        const g = svg.selectAll('g.rb').data(rows, r => r.iso).join(
            enter => {
                const e = enter.append('g').attr('class', 'rb').attr('data-iso', r => r.iso).attr('transform', `translate(0,${yOf(N)})`).style('opacity', 0);
                e.append('rect').attr('x', m.l).attr('height', bh).attr('width', 0);
                e.append('text').attr('class', 'rb-n').attr('x', m.l - 10).attr('text-anchor', 'end');
                e.append('text').attr('class', 'rb-v');
                e.append('title');
                return e;
            },
            update => update,
            exit => exit.call(ex => ex.transition(t).attr('transform', `translate(0,${yOf(N)})`).style('opacity', 0).remove()),
        );
        g.classed('focus', r => r.iso === STATE.focusedIso);
        g.transition(t).attr('transform', (r, i) => `translate(0,${yOf(i)})`).style('opacity', 1);
        g.select('rect').attr('height', bh).transition(t).attr('width', r => Math.max(1, x(r.v))).attr('fill', (r, i) => color(r, i));
        g.select('.rb-n').attr('y', bh / 2 + 4.5).text(r => NAME(r.iso));
        g.select('.rb-v').attr('y', bh / 2 + 4.5).transition(t).attr('x', r => m.l + Math.max(1, x(r.v)) + 8)
            .tween('text', function (r) {
                const el = d3.select(this), prev = +this.dataset.v || 0, k = d3.interpolateNumber(prev, r.v);
                this.dataset.v = r.v;
                return (tt) => el.text(`${fmtUSD(k(tt))} · ${r.share.toFixed(0)}%`);
            });
        g.select('title').text(r => `${Data.name(r.iso)}: ${fmtUSD(r.v)} in ${d.y}, ${r.share.toFixed(1)}% · click for its profile`);
    },
};
