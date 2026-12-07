import '@fontsource/inter/latin-300.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './styles/styles.less';
import './styles/wwt.less';
import * as d3 from 'd3';
import { CONFIG, STATE, VIEW3D, HS_SHORT, TARIFF_SCALE, tariffColor, fmtUSD, fmtPct } from './config.js';
import { Data } from './data.js';
import { Map3D } from './map3d.js';
import { RegionConfig } from './regions.js';
import { Panel } from './panel.js';
import { Csv } from './csv.js';
import { DeepLink } from './deepLink.js';
import { METHODOLOGY_HTML } from './methodology.js';
import { downloadMapPNG } from './snapshot.js';
import { Timeline } from './timeline.js';
import { Story } from './story.js';
import { initSearch } from './search.js';
import { Race } from './views/race.js';
import { Compare } from './views/compare.js';

const $ = (id) => document.getElementById(id);
const VIEWS = { race: Race, compare: Compare };

// What each lens of the map draws: one question, one encoding (see README "Screen layout")
//   tariffs  ground = MFN tariff (3D: walls on the need ground) · dots only for economies too small to see
//   duties   plain ground · circles = duties paid, colour = duties on every $100 imported
//   flows    plain ground · arcs from supplier to importer, as wide as the trade
//   water    ground = share without safely managed drinking water · dots for small economies
const LENSES = ['tariffs', 'duties', 'flows', 'water'];

const App = {
    async init() {
        if (!this._webglOK()) {
            $('loader').classList.add('hidden');
            $('webgl-error').classList.remove('hidden');
            return;
        }
        // No hash = the story; #story=N = the story on chapter N (a chapter's shared link). Read before the first update writes the hash.
        const storyAt = /^#story=(\d+)$/.exec(location.hash);
        const firstVisit = !location.hash || !!storyAt;
        DeepLink.applyPreLoad(DeepLink.read());
        try {
            await Data.loadAll();
        } catch (err) {
            console.error(err);
            $('loader').querySelector('p').textContent = 'Could not load data.';
            return;
        }
        this._populateSelects();
        Map3D.init($('map-container'), {
            onHover: (hit, e) => this.showTooltip(hit, e),
            onClick: (hit) => this.onMapClick(hit),
        });

        this._bindControls();
        $('methodology-body').innerHTML = METHODOLOGY_HTML;
        Panel.init({ onClose: () => this.focusCountry(null), onSelect: (iso) => this.focusCountry(iso) });
        Timeline.init({ onYear: (y) => this.setYear(y) });
        Story.init({
            onExplore: () => this.exploreFromStory(),
            onSelect: async (iso) => { await this.exploreFromStory(); this.focusCountry(iso); },      // the last chapter's "Find an economy"
            onMethodology: () => this._showMethodology(),
        });
        const select = (iso) => this.focusCountry(iso);
        Race.init({ onSelect: select });
        Compare.init({ onSelect: select });
        initSearch('search-input', 'search-list', (iso) => this.focusCountry(iso));
        initSearch('m-search-input', 'm-search-list', (iso) => { this._pane('stage'); this.focusCountry(iso); });

        const link = DeepLink.read();
        Map3D.setMode(STATE.view, false);
        this._syncControls();
        await this.update({ animate: false });
        if (STATE.region !== 'Global') this._flyToRegion(STATE.region, false);
        if (link.focus && STATE.countries[link.focus]) this.focusCountry(link.focus);
        // First visit: the story. A link with a view in its hash goes straight to the explorer.
        if (firstVisit) await Story.open(storyAt ? +storyAt[1] : 0);
        $('release').textContent = `Version ${CONFIG.release.split(' (')[0]}`;
        $('loader').classList.add('hidden');
        window.__wwtReady = true;
        // The time line needs every year's totals: fetched once, after the first view is up
        Data.loadTrend().then(() => { Timeline.render(); this._renderView(); }).catch(err => console.warn('trend.json:', err));
    },

    _webglOK() {
        try {
            const c = document.createElement('canvas');
            return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
        } catch { return false; }
    },

    // ── Controls ───────────────────────────────────────────────────────
    _populateSelects() {
        const years = CONFIG.years.slice().reverse();
        for (const id of ['year-select', 'm-year-select']) {
            $(id).innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
        }
        const { hs, desc, groups } = STATE.products;
        const short = (s) => s.length > 58 ? s.slice(0, 56) + '…' : s;
        let html = `<option value="all">All 16 water treatment goods</option>`;
        html += `<optgroup label="Technology groups">${groups.map(g => `<option value="${g.id}">${g.label}</option>`).join('')}</optgroup>`;
        for (const g of groups) {
            html += `<optgroup label="${g.label} · HS codes">${g.codes.map(c => `<option value="${c}">${c} – ${short(desc[hs.indexOf(c)])}</option>`).join('')}</optgroup>`;
        }
        $('product-select').innerHTML = html;
        $('m-product-select').innerHTML = html;
    },

    _syncControls() {
        for (const id of ['year-select', 'm-year-select']) $(id).value = STATE.year;
        for (const id of ['product-select', 'm-product-select']) $(id).value = STATE.product;
        document.querySelectorAll('.region-btn').forEach(b => b.classList.toggle('active', b.dataset.region === STATE.region));
        $('region-select').value = STATE.region;
        const on = (sel, key, val) => document.querySelectorAll(sel).forEach(b => {
            const a = b.dataset[key] === val;
            b.classList.toggle('active', a);
            b.setAttribute(b.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-pressed', String(a));
        });
        on('.tab-btn', 'tab', STATE.tab);
        on('.lens-btn', 'lens', STATE.lens);
        on('.into-btn', 'into', STATE.flowInto);
        on('.show-btn', 'show', STATE.flowShow);
        on('.dir-btn', 'dir', STATE.focusDir);
        on('.race-btn', 'race', STATE.raceWho);
        on('.raceof-btn', 'raceof', STATE.raceOf);
        on('.bubble-btn', 'bubble', STATE.bubble);
        on('.color-btn', 'color', STATE.colorBy);
        const b = document.body.classList;
        for (const t of ['map', ...Object.keys(VIEWS)]) b.toggle(`tab-${t}`, STATE.tab === t);
        for (const l of LENSES) b.toggle(`lens-${l}`, STATE.lens === l);
        b.toggle('view-2d', STATE.view === '2d');
        b.toggle('has-focus', !!STATE.focusedIso);
        $('mobile-filter-badge').textContent = (STATE.region !== 'Global') + (STATE.product !== 'all') || '';
    },

    _bindControls() {
        const onYear = (e) => this.setYear(+e.target.value);
        $('year-select').addEventListener('change', onYear);
        $('m-year-select').addEventListener('change', onYear);
        const onProduct = (e) => this.setProduct(e.target.value);
        $('product-select').addEventListener('change', onProduct);
        $('m-product-select').addEventListener('change', onProduct);
        document.querySelectorAll('.region-btn').forEach(b => b.addEventListener('click', () => this.setRegion(b.dataset.region)));
        $('region-select').addEventListener('change', (e) => this.setRegion(e.target.value));

        const bind = (sel, fn) => document.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b)));
        bind('.tab-btn', (b) => this.setTab(b.dataset.tab));
        bind('.lens-btn', (b) => this.setLens(b.dataset.lens));
        bind('.into-btn', (b) => { STATE.flowInto = b.dataset.into; this.update({ walls: false }); });
        bind('.show-btn', (b) => { STATE.flowShow = b.dataset.show; this.update({ walls: false }); });
        bind('.dir-btn', (b) => { STATE.focusDir = b.dataset.dir; this.update({ walls: false }); });
        bind('.race-btn', (b) => { STATE.raceWho = b.dataset.race; this.update({ walls: false, flows: false }); });
        bind('.raceof-btn', (b) => { STATE.raceOf = b.dataset.raceof; this.update({ walls: false, flows: false }); });
        bind('.bubble-btn', (b) => { STATE.bubble = b.dataset.bubble; this.update({ walls: false, flows: false }); });
        bind('.color-btn', (b) => { STATE.colorBy = b.dataset.color; this.update({ walls: false, flows: false }); });

        // Map tools
        $('view-zoom-in').addEventListener('click', () => Map3D.zoomBy(1.35));
        $('view-zoom-out').addEventListener('click', () => Map3D.zoomBy(1 / 1.35));
        $('view-reset').addEventListener('click', () => this._flyToRegion(STATE.region, true));
        $('view-png').addEventListener('click', () => downloadMapPNG());

        // Legend: collapses to its title (remembered per viewer); phones start folded
        const lg = $('legend-panel'), lgBtn = $('legend-toggle'), LG_KEY = 'wwt.legendMin';
        const setLegend = (min) => {
            lg.classList.toggle('min', min);
            lgBtn.setAttribute('aria-expanded', String(!min));
            lgBtn.title = min ? 'Show the legend' : 'Hide the legend';
            lgBtn.firstElementChild.innerHTML = min ? '+' : '&minus;';
            try { localStorage.setItem(LG_KEY, min ? '1' : '0'); } catch { /* storage unavailable */ }
        };
        let lgPref = null;
        try { lgPref = localStorage.getItem(LG_KEY); } catch { /* storage unavailable */ }
        if (lgPref === '1' || (lgPref == null && this._phone())) { setLegend(true); try { localStorage.removeItem(LG_KEY); } catch { /* storage unavailable */ } }
        lgBtn.addEventListener('click', (e) => { e.stopPropagation(); setLegend(!lg.classList.contains('min')); });
        lg.addEventListener('click', () => { if (lg.classList.contains('min')) setLegend(false); });

        // Export menu (CSV, PNG, link)
        const menu = $('export-menu'), btn = $('export-btn');
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            menu.classList.toggle('hidden');
            btn.setAttribute('aria-expanded', String(!menu.classList.contains('hidden')));
            $('export-scope').textContent = this._scopeLabel();
        });
        document.addEventListener('click', (e) => {
            if (!menu.contains(e.target) && e.target !== btn) { menu.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); }
        });
        document.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', () => {
            const kind = b.dataset.export;
            if (kind === 'link') { this._copyLink(); return; }     // the menu stays open to say it worked
            menu.classList.add('hidden');
            btn.setAttribute('aria-expanded', 'false');
            if (kind === 'all') return;                            // a plain link to the data package (index.html)
            if (kind === 'flows') Csv.flows();
            else if (kind === 'png') downloadMapPNG();
            else Csv.countries();
        }));
        $('panel-export-btn').addEventListener('click', () => STATE.focusedIso && Csv.country(STATE.focusedIso));

        // Methodology, story
        const mm = $('methodology-modal');
        const openStory = () => { this.stopAnimation(); Story.open(); };
        const closeMethodology = () => {
            mm.classList.add('hidden');
            this._methodologyTrigger?.focus({ preventScroll: true });
            this._methodologyTrigger = null;
        };
        bind('#methodology-btn, #footer-method', () => this._showMethodology());
        $('footer-sources').addEventListener('click', () => this._showMethodology($('methodology-sources')));
        bind('#story-btn, #footer-story', openStory);
        $('methodology-modal-close').addEventListener('click', closeMethodology);
        $('methodology-modal-backdrop').addEventListener('click', closeMethodology);
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (!mm.classList.contains('hidden')) closeMethodology();
            else if (!Story.isOpen() && STATE.focusedIso) this.focusCountry(null);
        });

        $('anim-btn').addEventListener('click', () => (this._anim ? this.stopAnimation() : this.startAnimation()));

        // Phone: the tab bar (Explore · Profile · Filters) and the filter sheet
        $('mobile-filter-close').addEventListener('click', () => this._pane('stage'));
        $('mobile-filter-backdrop').addEventListener('click', () => this._pane('stage'));
        document.querySelectorAll('#tabbar [data-pane]').forEach(b => b.addEventListener('click', () => this._pane(b.dataset.pane)));
        $('m-methodology-btn').addEventListener('click', () => {
            this._pane('stage');
            $('mobile-filter-btn').focus({ preventScroll: true });
            this._showMethodology();
        });
        $('m-link-btn').addEventListener('click', async () => {
            DeepLink.write();
            const b = $('m-link-btn');
            try { await navigator.clipboard.writeText(location.href); b.textContent = 'Link copied'; } catch { b.textContent = 'Copy failed: use the address bar'; }
            setTimeout(() => { b.textContent = 'Copy link to this view'; }, 2200);
        });
    },

    _showMethodology(section) {
        this._methodologyTrigger = document.activeElement;
        $('methodology-modal').classList.remove('hidden');
        if (section) {
            section.scrollIntoView({ block: 'start' });
            section.focus({ preventScroll: true });
        } else {
            $('methodology-body').scrollTop = 0;
            $('methodology-modal-close').focus({ preventScroll: true });
        }
    },

    _phone() { return window.matchMedia('(max-width: 767px)').matches; },

    // Phone panes: the stage (map or chart), the profile sheet, the filter sheet
    _pane(p) {
        $('mobile-filter-panel').classList.toggle('open', p === 'filters');
        $('mobile-filter-backdrop').classList.toggle('hidden', p !== 'filters');
        $('insight-panel').classList.toggle('open', p === 'profile');
        document.querySelectorAll('#tabbar [data-pane]').forEach(b => {
            b.classList.toggle('on', b.dataset.pane === p);
            b.setAttribute('aria-pressed', String(b.dataset.pane === p));
        });
    },

    async setYear(year) {
        this.stopAnimation();
        if (year === STATE.year) return;
        STATE.year = year;
        await this.update({ walls: false });
    },

    setProduct(product) {
        STATE.product = product;
        this.update();
    },

    setRegion(region) {
        STATE.region = region;
        Map3D.drawGround();
        this._flyToRegion(STATE.region, true);
        this.update({ walls: false });
    },

    setTab(tab) {
        if (tab === STATE.tab) return;
        STATE.tab = tab;
        this.update({ walls: false, flows: tab === 'map' });
    },

    setLens(lens) {
        if (lens === STATE.lens && STATE.tab === 'map') return;
        STATE.lens = lens;
        STATE.tab = 'map';
        this.update({ walls: false });
    },

    async _copyLink() {
        const title = $('export-link-title');
        DeepLink.write();
        try {
            await navigator.clipboard.writeText(location.href);
            title.textContent = 'Link copied';
        } catch {
            title.textContent = 'Copy failed: use the address bar';
        }
        clearTimeout(this._linkTimer);
        this._linkTimer = setTimeout(() => { title.textContent = 'Copy link'; }, 2200);
    },

    // The camera for what is in scope: a region, or the world ('Global')
    _flyToRegion(region, animate) {
        const r = RegionConfig.regions[region] || RegionConfig.regions.Global;
        if (region === 'Global') Map3D.resetView(animate);
        else Map3D.focusLonLat(r.center[0], r.center[1], r.scale * Map3D.mobileZoomFactor(), animate);
    },

    _scopeLabel() {
        const parts = [STATE.region === 'Global' ? 'World' : STATE.region];
        return `${parts.join(' · ')} · ${STATE.year}`;
    },

    // The lens decides which corridors, which circles and which ground; the story sets its own (lens 'story')
    _applyLens() {
        const L = STATE.lens;
        if (L === 'story') return;
        const flows = L === 'flows';
        STATE.flowMetric = flows ? 'value' : 'duty';
        STATE.arcColor = 'rate';
        STATE.thresholdMode = 'auto';
        STATE.importerNeed = flows && STATE.flowInto === 'high' && STATE.flowShow === 'regions' ? 'high' : 'all';
        STATE.flowView = !flows ? 'importers' : STATE.flowShow === 'regions' ? 'region' : STATE.flowInto === 'high' ? 'top' : 'all';
    },

    _groundMode() {
        if (STATE.lens === 'story') return Map3D.groundMode;
        return { tariffs: 'tariff', duties: 'plain', flows: 'plain', water: 'need' }[STATE.lens];
    },

    // Circles for the active lens: [{ iso, size, color }]
    _nodes() {
        const L = STATE.lens, stats = STATE.importerStats || {};
        const small = (iso) => STATE.countries[iso]?.sids || Map3D._isCage(iso);
        if (L === 'story' && STATE.storyNodes === 'perPerson') {    // the story's equipment chapter: imports per person, one colour
            return Object.keys(STATE.countries).filter(iso => STATE.countries[iso].pop >= VIEW3D.perPersonMinPop)
                .map(iso => ({ iso, v: Data.perPerson(iso) })).filter(n => n.v > 0)
                .map(n => ({ iso: n.iso, size: Math.min(n.v, VIEW3D.perPersonCap), color: CONFIG.arcRate.colors[2] }));
        }
        if (L === 'story') {        // the story: duties paid, coloured by tariff
            return Object.entries(stats).filter(([, s]) => s.duty > 0).map(([iso, s]) => {
                const t = STATE.tariffView[iso]?.value;
                return { iso, size: s.duty, color: t == null ? '#aea29a' : tariffColor(t) };
            });
        }
        if (L === 'duties') {
            return Object.entries(stats).filter(([, s]) => s.duty > 0).map(([iso, s]) => ({ iso, size: s.duty, color: Map3D.arcRateColor(s.duty / s.value * 100) }));
        }
        if (L === 'tariffs') {
            return Object.entries(STATE.tariffView).filter(([iso]) => small(iso) && Data.inScope(iso)).map(([iso, t]) => ({ iso, size: 1, color: tariffColor(t.value) }));
        }
        if (L === 'water') {
            return Object.entries(STATE.water).filter(([iso]) => small(iso) && Data.inScope(iso)).map(([iso, w]) => ({ iso, size: 1, color: Map3D.needColor(w.without) }));
        }
        return [];
    },

    // ── Main update ────────────────────────────────────────────────────
    async update({ walls = true, flows = true, animate = true } = {}) {
        this._applyLens();
        this._syncControls();
        if (walls) {
            Data.computeTariffView();
            const vals = {};
            for (const [iso, t] of Object.entries(STATE.tariffView)) vals[iso] = t.value;
            Map3D.setTariffScale();
            Map3D.setWallValues(vals, animate);
        }
        Map3D.setGroundMode(this._groundMode(), walls && this._groundMode() === 'tariff');
        if (flows || STATE.tab === 'map') {
            await Data.loadYear(STATE.year);
            Data.buildFlows();
            Map3D.setArcMidpoint(Data.worldEffectiveRate());
            Data.filterFlows();
            const lens = STATE.lens;
            Map3D.setFlows(STATE.filteredFlows, this._nodes(), this._nodeLabelIsos(), {
                uniform: lens === 'tariffs' || lens === 'water',
                maxR: lens === 'story' && STATE.storyNodes === 'perPerson' ? VIEW3D.perPersonMaxRadius : VIEW3D.circleMaxRadius,
            });
        }
        Map3D.refreshStates();
        this.renderLegend();
        this.renderKPIs();
        Timeline.render();
        Panel.render(STATE.focusedIso);
        this._renderView();
        if (!Story.isOpen()) DeepLink.write();     // the story keeps the address bare, so a reload comes back to it
    },

    _renderView() {
        for (const [tab, v] of Object.entries(VIEWS)) {
            $(`view-${tab}`).classList.toggle('hidden', STATE.tab !== tab);
            if (STATE.tab === tab) v.render();
        }
        $('mapwrap').classList.toggle('off', STATE.tab !== 'map');
    },

    // From the story into the explorer: the state the reader had (or the reference view), the map framed as usual
    async exploreFromStory() {
        Story.close();
        if (!LENSES.includes(STATE.lens)) STATE.lens = 'tariffs';
        STATE.view = '2d';
        Map3D.setMode(STATE.view, false);
        await this.update({ animate: true });
        this._flyToRegion(STATE.region, true);
        if (STATE.focusedIso) this.focusCountry(STATE.focusedIso);
        DeepLink.write();
        $('story-btn').focus({ preventScroll: true });
    },

    _nodeLabelIsos() {
        const L = STATE.lens;
        if (L === 'tariffs' || L === 'water' || L === 'story') return [];     // the story speaks of groups: no names on its map
        if (L === 'flows') {
            // the two ends of the drawn arcs: suppliers first, then the largest importers
            const ends = STATE.filteredFlows.flatMap(d => [d.exporter, d.importer]).filter(Boolean);
            return [...new Set(ends)].slice(0, 14);
        }
        const payers = Object.entries(STATE.importerStats || {}).sort((a, b) => b[1].duty - a[1].duty).slice(0, 8).map(([iso]) => iso);
        const sources = [...new Set(STATE.filteredFlows.map(d => d.exporter))].slice(0, 6);
        return [...new Set([...payers, ...sources])];
    },

    // ── Legend (laid on the map, bottom left): the active lens only ─────
    renderLegend() {
        const t = CONFIG.tariff, ts = TARIFF_SCALE;
        const lbl = (txt, title = '') => `<span class="lg-scale-lbl"${title ? ` title="${title}"` : ''}>${txt}</span>`;
        const needStops = CONFIG.need.domain.slice(0, -1).map((v, i) => {
            const mid = (v + CONFIG.need.domain[i + 1]) / 2;
            return `<span class="lg-swatch" style="background:${Map3D.needColor(mid)}" title="${v}–${CONFIG.need.domain[i + 1]}%"></span>`;
        }).join('');
        const noData = `<span class="lg-grp"><span class="lg-swatch lg-nodata" title="No data"></span>${lbl('no data')}</span>`;
        const need = (head = 'Population without safely managed drinking water') => `<div class="legend-section" title="Share of the population not using safely managed drinking-water services (WHO/UNICEF JMP 2024, SDG 6.1.1): an improved source on premises, available when needed and free from contamination.">
                <div class="lg-h">${head}</div>
                <div class="lg-row">${lbl('0%')}<span class="lg-ramp">${needStops}</span>${lbl('100%')}${noData}</div>
            </div>`;
        const wallGrad = `linear-gradient(90deg, ${t.colors.map((c, i) => `${c} ${ts.domain[i] / t.cap * 100}%`).join(', ')})`;
        const tariffRow = `${lbl('0%')}<span class="lg-tariff-wrap"><span class="lg-wall" style="background:${wallGrad}"></span><span class="lg-arcmid-tick" style="left:${ts.mid / t.cap * 100}%"></span></span>${lbl(`${t.cap}%+`)}
                ${lbl(`median ${fmtPct(ts.median)}`, `The tick marks the median economy (${fmtPct(ts.median, 2)}) for the selected goods. Blue = below the median, red = above.`)}`;
        const rate = this._arcRateLegendHTML();
        const goods = Data.productLabel().replace(/ \(\d+ HS codes\)$/, '');
        const L = STATE.lens;
        let html;
        if (L === 'tariffs') {
            html = `<div class="legend-section" title="Simple-average MFN tariff of each economy on ${goods}, capped at ${t.cap}% in the colour. Dots mark economies too small to see.">
                <div class="lg-h">MFN tariff on ${goods.charAt(0).toLowerCase() + goods.slice(1)}</div><div class="lg-row">${tariffRow}${noData}</div></div>`;
        } else if (L === 'duties') {
            html = `<div class="legend-section" title="Estimated duties paid by each importer in ${STATE.year} (trade value × its MFN tariff on each product; intra-EU trade duty-free)">
                <div class="lg-h">Circles: duties paid, ${STATE.year}</div>
                <div class="lg-row"><span class="lg-grp" style="margin-left:0"><span class="legend-node lg-circle-key"></span>${lbl('size = estimated duties paid')}</span></div>
                <div class="lg-row">${lbl('colour = duties on every $100 imported:')}</div><div class="lg-row">${rate}</div></div>`;
        } else if (L === 'flows') {
            const n = STATE.filteredFlows.length;
            const what = STATE.focusedIso ? `${STATE.focusDir === 'exp' ? 'markets' : 'suppliers'} of ${Data.name(STATE.focusedIso)}`
                : STATE.flowShow === 'regions' ? 'suppliers to each importing region' : `largest corridors into ${STATE.flowInto === 'high' ? 'the highest-need economies' : 'all economies'}`;
            const shown = d3.sum(STATE.filteredFlows, d => d.value);
            html = `<div class="legend-section">
                <div class="lg-h">Arcs: ${n} ${what}</div>
                <div class="lg-row"><span class="lg-grp" style="margin-left:0"><svg class="lg-taper" width="34" height="10" aria-hidden="true"><path d="M1 5 H17" stroke="${CONFIG.arcRate.colors[0]}" stroke-width="2.5"/><path d="M17 5 H33" stroke="${CONFIG.arcRate.colors[3]}" stroke-width="5.5"/></svg>${lbl('supplier → importer, as wide as the trade')}</span></div>
                <div class="lg-row">${lbl('colour where the tariff is added: duty rate')}</div><div class="lg-row">${rate}</div>
                <div class="lg-row lg-stat">${lbl(`${fmtUSD(shown)} shown of ${fmtUSD(STATE.scopeValue || 0)} traded in scope`)}</div></div>`;
        } else {
            html = need();
        }
        $('legend-content').innerHTML = html;
    },

    // Colour key for duty rates (duties ÷ trade value)
    _arcRateLegendHTML() {
        const r = CONFIG.arcRate, dom = Map3D.arcDomain, mid = Map3D.arcMid;
        const max = dom[dom.length - 1];
        const grad = `linear-gradient(90deg, ${r.colors.map((c, i) => `${c} ${dom[i] / max * 100}%`).join(', ')})`;
        return `<span class="lg-scale-lbl">$0</span>
            <span class="lg-arcrate-wrap"><span class="lg-arcrate" style="background:${grad}"></span><span class="lg-arcmid-tick" style="left:${mid / max * 100}%"></span></span><span class="lg-scale-lbl">$${+max.toFixed(0)}+</span>
            <span class="lg-scale-lbl" title="The tick marks the world average (trade-weighted, all corridors with tariff data)">world $${mid.toFixed(2)}</span>`;
    },

    // ── KPIs ───────────────────────────────────────────────────────────
    renderKPIs() {
        $('kpi-scope').textContent = STATE.focusedIso ? `${Data.name(STATE.focusedIso)} (all partners)`
            : STATE.region === 'Global' ? 'World' : STATE.region;
        $('kpi-year').textContent = STATE.year;
        $('kpi-duty').textContent = fmtUSD(STATE.scopeDuty || 0);
        const nPayers = Object.values(STATE.importerStats || {}).filter(s => s.duty > 0).length;
        // an estimate at MFN rates: an upper bound (preferences and duty exemptions are not counted)
        $('kpi-duty-label').textContent = STATE.focusedIso ? 'est. duties on its imports (MFN)' : `est. duties (MFN) · ${nPayers} importer${nPayers === 1 ? '' : 's'}`;
        const high = Data.dutyHighNeed();
        $('kpi-duty-high').textContent = fmtUSD(high);
        $('kpi-duty-high-label').textContent = STATE.scopeDuty && !STATE.focusedIso ? `${Math.round(high / STATE.scopeDuty * 100)}% of it by the highest-need economies` : 'by the highest-need economies';

        const q = Data.needTariffQuartiles();
        const hi = $('kpi-need-high'), lo = $('kpi-need-low'), gapEl = $('kpi-need-gap');
        if (q) {
            hi.textContent = fmtPct(q.highMedian);
            lo.textContent = fmtPct(q.lowMedian);
            hi.className = q.highMedian >= TARIFF_SCALE.median ? 'c-hi' : 'c-lo';
            lo.className = q.lowMedian >= TARIFF_SCALE.median ? 'c-hi' : 'c-lo';
            if (q.lowMedian > 0.05 && q.highMedian >= q.lowMedian) gapEl.textContent = `${(q.highMedian / q.lowMedian).toFixed(1)}×`;
            else if (q.highMedian < q.lowMedian) gapEl.textContent = 'reversed';   // e.g. the Americas: honest, not hidden
            else gapEl.textContent = q.highMedian > 0.05 ? 'higher' : '—';
            gapEl.title = `Highest-need quarter median ${fmtPct(q.highMedian)} vs lowest-need quarter ${fmtPct(q.lowMedian)} (${q.n} economies${q.nEU ? `; the ${q.nEU} EU members count once` : ''})`;
        } else {
            [hi, lo, gapEl].forEach(el => { el.textContent = '—'; });
        }
    },

    // ── Tooltip ────────────────────────────────────────────────────────
    showTooltip(hit, e) {
        const tip = $('tooltip');
        if (hit?.type !== 'arc') this._scheduleHoverArcs(hit?.type === 'country' ? hit.iso : null);
        if (!hit || !e) { tip.style.display = 'none'; return; }
        let html = '';
        const prod = Data.productLabel();
        if (hit.type === 'country') {
            const iso = hit.iso;
            const c = STATE.countries[iso];
            const w = STATE.water[iso];
            const t = STATE.tariffView[iso];
            const tot = Data.countryTotals(iso);
            const per = Data.dutyPer100([iso]);
            html = `<div class="tt-title">${c?.name || iso}</div>
                <div class="tt-sub">${[c?.region, c?.dev === 'north' ? 'Developed' : 'Developing', c?.ldc ? 'LDC' : null, c?.sids ? 'SIDS' : null].filter(Boolean).join(' · ')}</div>
                <div class="tt-row"><span>Without safely managed water</span><b class="tt-need">${w ? fmtPct(w.without) : 'no data'}</b></div>
                <div class="tt-row"><span>MFN tariff${t ? ` (${t.year})` : ''}</span><b class="tt-tariff">${t ? fmtPct(t.value) : 'no data'}</b></div>
                <div class="tt-row"><span>Imports ${STATE.year}</span><b>${tot ? fmtUSD(tot.imp) : '—'}</b></div>
                <div class="tt-row"><span>Est. duties paid</span><b class="tt-duty">${tot?.duty != null ? fmtUSD(tot.duty) : 'no data'}</b></div>
                <div class="tt-row"><span>…on every $100 imported</span><b class="tt-duty">${per ? `$${per.per100.toFixed(2)}` : '—'}</b></div>
                <div class="tt-foot">${prod} · click for its profile</div>`;
        } else if (hit.type === 'arc' && hit.flow.importerRegion) {
            const d = hit.flow;
            html = `<div class="tt-title">${Data.name(d.exporter)} → ${d.importerRegion}</div>
                <div class="tt-sub">${d.n} importing economies</div>
                <div class="tt-row"><span>Trade ${STATE.year}</span><b>${fmtUSD(d.value)}</b></div>
                <div class="tt-row"><span>Est. duties paid</span><b class="tt-duty">${fmtUSD(d.duty)}</b></div>
                <div class="tt-row"><span>…on every $100</span><b class="tt-duty">${d.valueKnown ? `$${(d.duty / d.valueKnown * 100).toFixed(2)}` : '—'}</b></div>
                <div class="tt-foot">${prod} · click to zoom to ${d.importerRegion}</div>`;
        } else if (hit.type === 'arc') {
            const d = hit.flow;
            const t = STATE.tariffView[d.importer];
            const w = STATE.water[d.importer];
            html = `<div class="tt-title">${Data.name(d.exporter)} → ${Data.name(d.importer)}</div>
                <div class="tt-sub">${CONFIG.flowLabels[d.flowCategory]}</div>
                <div class="tt-row"><span>Trade ${STATE.year}</span><b>${fmtUSD(d.value)}</b></div>
                <div class="tt-row"><span>Est. duties paid</span><b class="tt-duty">${d.duty != null ? fmtUSD(d.duty) : 'no tariff data'}</b></div>
                <div class="tt-row"><span>…on every $100</span><b class="tt-duty">${d.duty != null && d.value ? `$${(d.duty / d.value * 100).toFixed(2)}` : '—'}</b></div>
                ${STATE.countries[d.exporter]?.eu && STATE.countries[d.importer]?.eu ? '<div class="tt-row"><span>Intra-EU trade</span><b>duty-free</b></div>' : ''}
                <div class="tt-row"><span>Importer's MFN tariff (simple avg.)</span><b class="tt-tariff">${t ? fmtPct(t.value) : 'no data'}</b></div>
                <div class="tt-row"><span>Importer: without safely managed water</span><b class="tt-need">${w ? fmtPct(w.without) : 'no data'}</b></div>
                ${this._mixHTML(d)}
                <div class="tt-foot">${prod} · click to open ${Data.name(d.importer)}</div>`;
        }
        tip.innerHTML = html;
        tip.style.display = 'block';
        const area = $('map-container').getBoundingClientRect();
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        let x = e.clientX - area.left + 16, y = e.clientY - area.top + 16;
        if (x + tw > area.width - 8) x = e.clientX - area.left - tw - 16;
        if (y + th > area.height - 8) y = e.clientY - area.top - th - 16;
        tip.style.left = `${Math.max(8, x)}px`;
        tip.style.top = `${Math.max(8, y)}px`;
    },

    // Pointing at an economy previews its largest suppliers (Duties paid and Trade flows lenses)
    _scheduleHoverArcs(iso) {
        clearTimeout(this._hoverTimer);
        if (iso === this._hoverArcIso) return;
        this._hoverTimer = setTimeout(() => {
            this._hoverArcIso = iso;
            const show = iso && iso !== STATE.focusedIso && (STATE.lens === 'duties' || STATE.lens === 'flows') && !STATE.focusedIso;
            Map3D.setHoverArcs(show ? Data.supplierFlows(iso) : []);
        }, iso ? 140 : 250);
    },

    // "What is shipped" block in the arc tooltip: explains the corridor's effective rate
    _mixHTML(d) {
        const mix = Data.corridorMix(d);
        if (!mix || mix.count < 2) return '';     // single product: the rate is simply the importer's rate
        const rows = mix.top.map(r => `<tr>
                <td><span class="mix-name">${HS_SHORT[r.hs] || r.hs}</span> <span class="mix-hs">${r.hs}</span></td>
                <td class="ar"><span class="mix-bar" style="width:${Math.max(2, r.share * 0.4).toFixed(0)}px"></span>${r.share.toFixed(0)}%</td>
                <td class="ar mix-rate" style="color:${r.rate == null ? '#aea29a' : Map3D.arcRateColor(r.rate)}">${r.rate == null ? '—' : fmtPct(r.rate, r.rate % 1 ? 1 : 0)}${r.imputed ? '*' : ''}</td>
            </tr>`).join('');
        return `<div class="tt-mix">
                <div class="tt-mix-head">What is shipped <span>share · ${Data.name(d.importer)}'s MFN rate</span></div>
                <table>${rows}</table>
                ${mix.rest > 0 ? `<div class="tt-mix-note">+ ${mix.rest} more HS line${mix.rest > 1 ? 's' : ''}</div>` : ''}
                ${mix.top.some(r => r.imputed) ? `<div class="tt-mix-note">* no rate reported; ${Data.name(d.importer)}'s average used</div>` : ''}
            </div>`;
    },

    onMapClick(hit) {
        if (!hit) { if (STATE.focusedIso) this.focusCountry(null); return; }
        if (hit.type === 'country') this.focusCountry(hit.iso === STATE.focusedIso ? null : hit.iso);
        if (hit.type === 'arc' && hit.flow.importerRegion) {
            STATE.region = hit.flow.importerRegion;
            Map3D.drawGround();
            this._flyToRegion(STATE.region, true);
            this.update({ walls: false });
        } else if (hit.type === 'arc') this.focusCountry(hit.flow.importer, { move: false });
    },

    // Select an economy: its profile on the right, its outline (and in Trade flows its corridors) on the map
    focusCountry(iso, { move = true } = {}) {
        const prev = STATE.focusedIso;
        STATE.focusedIso = iso;
        Map3D.setFocus(iso || null, null);
        if (iso) {
            Panel.loadTrend();
            if (this._phone()) this._pane('profile');
            const sheet = this._phone() ? Math.min($('insight-panel').getBoundingClientRect().height, $('map-container').clientHeight * 0.7) : 0;
            if (move && STATE.tab === 'map') requestAnimationFrame(() => Map3D.focusIsoView(iso, 0, 1.6, sheet));
        } else if (this._phone()) this._pane('stage');
        if (prev !== iso) this.update({ walls: false });
        else DeepLink.write();
    },

    // ── Animation over years (tariffs are a single snapshot) ───────────
    async startAnimation() {
        this._setPlayButton(true);
        await Data.prefetchAll();
        const years = CONFIG.years;
        let i = STATE.year >= years[years.length - 1] ? 0 : Math.max(0, years.indexOf(STATE.year) + 1);
        const step = async () => {
            STATE.year = years[i];
            await this.update({ walls: false });
            i++;
            if (i >= years.length) { this.stopAnimation(); return; }
            this._anim = setTimeout(step, 1300);
        };
        this._anim = setTimeout(step, 50);
    },

    stopAnimation() {
        clearTimeout(this._anim);
        this._anim = null;
        this._setPlayButton(false);
    },

    _setPlayButton(playing) {
        const b = $('anim-btn');
        b.innerHTML = playing ? '&#9632;' : '&#9654;';
        b.classList.toggle('playing', playing);
        const label = playing ? 'Stop playing the years' : `Play the years ${CONFIG.years[0]}–${CONFIG.years[CONFIG.years.length - 1]}`;
        b.setAttribute('aria-label', label);
        b.title = label;
    },
};

// A shared link pasted into the same tab only changes the hash; reload so it is applied
// (DeepLink.write uses history.replaceState, which does not fire 'hashchange').
window.addEventListener('hashchange', () => location.reload());

window.App = App;
window.Map3D = Map3D;   // exposed for QA scripts
window.__Data = Data; window.__STATE = STATE; window.__Timeline = Timeline; window.__Story = Story; window.__TARIFF_SCALE = TARIFF_SCALE;
window.__Views = VIEWS;
App.init();
