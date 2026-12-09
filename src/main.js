import '@fontsource/inter/latin-300.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './styles/styles.less';
import './styles/wwt.less';
import * as d3 from 'd3';
import { CONFIG, STATE, VIEW3D, TARIFF_SCALE, tariffColor, tariffMapColor, fmtUSD, fmtDuty, fmtPct, fmtPeople, fmtPerPerson, fmtSigned, flowMapSpec, needImpWords, ppSpan, flowMapsShown } from './config.js';
import { Data, exporterSentence, EU_HHI_NOTE, vsAllWords } from './data.js';
import { Map3D } from './map3d.js';
import { RegionConfig } from './regions.js';
import { Panel } from './panel.js';
import { Csv } from './csv.js';
import { DeepLink } from './deepLink.js';
import { METHODOLOGY_HTML } from './methodology.js';
import { downloadMapPNG } from './snapshot.js';
import { Timeline } from './timeline.js';
import { Story } from './story.js';
import { countryFlagUrl, initSearch } from './search.js';
import { Groups } from './groups.js';
import { Race } from './views/race.js';
import { Compare } from './views/compare.js';

const $ = (id) => document.getElementById(id);
const VIEWS = { race: Race, compare: Compare };

// What each lens of the map draws: one question, one encoding (see README "Screen layout")
//   tariffs  ground = MFN tariff (3D: walls on the need ground) · dots only for economies too small to see
//   flows    plain ground · arcs from supplier to importer, as wide as the trade
//   water    ground = share without safely managed drinking water · dots for small economies
const LENSES = ['tariffs', 'flows', 'water'];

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
            onNodeScale: () => { if (STATE.lens === 'water' && !Story.isOpen()) this.renderLegend(); },     // the size key follows the zoom
        });

        this._bindControls();
        $('methodology-body').innerHTML = METHODOLOGY_HTML;
        Panel.init({
            onClose: () => STATE.pair ? this.openPair(null) : STATE.focusedIso ? this.focusCountry(null) : STATE.group ? this.setGroup(null) : this.setRegion('Global'),
            onPair: (exp, imp) => this.openPair(exp ? { exp, imp } : null),
            onSelect: (iso) => this.focusCountry(iso), onGroup: (id) => this.setGroup(id), onRegion: (r) => this.setRegion(r),
        });
        Timeline.init({ onYear: (y) => this.setYear(y) });
        Story.init({
            onExplore: () => this.exploreFromStory(),
            onSelect: async (iso) => { await this.exploreFromStory(); this.focusCountry(iso); },      // the last chapter's "Find an economy"
            onMethodology: () => this._showMethodology(),
        });
        const select = (iso) => {
            this._setChartProfile(true);
            this.focusCountry(iso);
        };
        Race.init({ onSelect: select });
        Compare.init({ onSelect: select, onGroup: (id) => { this._setChartProfile(true); this.setGroup(id); } });
        initSearch('search-input', 'search-list', (iso) => this.focusCountry(iso, { globalScope: true }), {
            regions: Object.keys(RegionConfig.regions),
            groups: () => Groups.all(),
            onRegion: (region) => region.startsWith('g:') ? this.setGroup(region.slice(2)) : this.setRegion(region),
            toggle: $('scope-toggle'),
            popover: $('scope-popover'),
            selected: () => STATE.focusedIso || (STATE.group ? `g:${STATE.group}` : STATE.region),
        });
        const mobileControls = $('explorer-controls');
        const equipment = mobileControls.querySelector('.equipment-control');
        const locationControl = mobileControls.querySelector('.scope-control');
        const phone = window.matchMedia('(max-width: 767px)');
        const placeControls = () => {
            if (phone.matches) mobileControls.append(equipment, locationControl);
            else {
                $('desktop-equipment').append(equipment);
                $('desktop-location').append(locationControl);
            }
        };
        placeControls();
        phone.addEventListener('change', placeControls);

        const link = DeepLink.read();
        if (STATE.group && !Groups.get(STATE.group)) STATE.group = null;      // a link's group that no longer exists
        if (STATE.group) STATE.region = 'Global';                                // a group is not a region: it opens on the world
        const pair = STATE.pair && STATE.countries[STATE.pair.exp] && STATE.countries[STATE.pair.imp] ? STATE.pair : null;   // rt=
        STATE.pair = null;
        Map3D.setMode(STATE.view, false);
        this._syncControls();
        await this.update({ animate: false });
        if (STATE.region !== 'Global') this._flyToRegion(STATE.region, false);
        else if (STATE.group) this._flyToRegion(Groups.get(STATE.group).region || 'Global', false);
        if (link.focus && STATE.countries[link.focus]) this.focusCountry(link.focus);
        if (pair && !firstVisit) this.openPair(pair);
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
        const { hs, groups } = STATE.products;
        const equipmentOption = (label, value) => {
            const option = new Option(label, value);
            const suffix = label.match(/ \(HS \d{6}\)$/)?.[0];
            if (suffix) {
                const bracket = document.createElement('strong');
                bracket.className = 'equipment-option-detail';
                bracket.textContent = suffix;
                option.replaceChildren(label.slice(0, -suffix.length), bracket);
            }
            return option;
        };
        const groupOptions = (label, options) => {
            const group = document.createElement('optgroup');
            group.label = label;
            const legend = document.createElement('legend');
            legend.textContent = label;
            group.append(legend, ...options);
            return group;
        };
        const equipment = [
            equipmentOption(`All equipment (${hs.length} goods)`, 'all'),
            groupOptions('Select a Group', groups.map(group => equipmentOption(`${group.label} (${group.codes.length} goods)`, group.id))),
            ...groups.map(group => groupOptions(group.label,
                group.codes.map(code => equipmentOption(Data.productLabel(code), code)))),
        ];
        const trigger = document.createElement('button');
        trigger.append(document.createElement('selectedcontent'));
        $('product-select').replaceChildren(trigger, ...equipment);
        $('m-product-select').replaceChildren(...equipment.map(option => option.cloneNode(true)));
    },

    _syncControls() {
        $('scope-value').textContent = STATE.focusedIso ? Data.name(STATE.focusedIso) : STATE.group ? (Groups.get(STATE.group)?.head || Groups.label(STATE.group))
            : STATE.region === 'Global' ? 'World' : STATE.region;
        $('scope-toggle').toggleAttribute('data-world', !STATE.focusedIso && STATE.region === 'Global');
        const flag = $('scope-flag');
        const flagUrl = countryFlagUrl(STATE.focusedIso);
        if (flag.getAttribute('src') !== flagUrl) {
            const showFlag = (show) => {
                flag.classList.toggle('hidden', !show);
                $('scope-globe').classList.toggle('hidden', show);
            };
            showFlag(false);
            flag.onload = () => showFlag(true);
            if (flagUrl) flag.src = flagUrl;
            else flag.removeAttribute('src');
        }
        for (const id of ['year-select', 'm-year-select']) $(id).value = STATE.year;
        for (const id of ['product-select', 'm-product-select']) $(id).value = STATE.product;
        const on = (sel, key, val) => document.querySelectorAll(sel).forEach(b => {
            const a = b.dataset[key] === val;
            b.classList.toggle('active', a);
            b.setAttribute(b.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-pressed', String(a));
        });
        on('.tab-btn', 'tab', STATE.tab);
        on('.lens-btn', 'lens', STATE.lens);
        on('.count-btn', 'count', String(STATE.routeCount));
        on('.dir-btn', 'dir', STATE.focusDir);
        on('.race-btn', 'race', STATE.raceWho);
        on('.raceof-btn', 'raceof', STATE.raceOf);
        document.querySelector('.raceof-btn[data-raceof="all"]').textContent = STATE.region === 'Global' ? 'Worldwide' : 'All in region';
        on('.bubble-btn', 'bubble', STATE.bubble);
        on('.color-btn', 'color', STATE.colorBy);
        const b = document.body.classList;
        for (const t of ['map', ...Object.keys(VIEWS)]) b.toggle(`tab-${t}`, STATE.tab === t);
        for (const l of LENSES) b.toggle(`lens-${l}`, STATE.lens === l);
        b.toggle('view-2d', STATE.view === '2d');
        b.toggle('has-focus', !!STATE.focusedIso);
        b.toggle('has-group', !STATE.focusedIso && !!STATE.group);
        $('mobile-filter-badge').textContent = Number(STATE.product !== 'all') + Number(STATE.year !== CONFIG.defaultYear) || '';
    },

    _bindControls() {
        const hint = $('view-hint');
        const setHintOpen = (open) => {
            hint.setAttribute('aria-expanded', String(open));
            hint.setAttribute('aria-label', open ? 'Hide map navigation hint' : 'Show map navigation hint');
            $('view-hint-text').hidden = !open;
        };
        let hintTimer;
        const hintObserver = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            hintObserver.disconnect();
            hintTimer = setTimeout(() => setHintOpen(false), 10000);
        });
        hintObserver.observe(hint);
        hint.addEventListener('click', () => {
            hintObserver.disconnect();
            clearTimeout(hintTimer);
            setHintOpen(hint.getAttribute('aria-expanded') !== 'true');
        });

        const onYear = (e) => this.setYear(+e.target.value);
        $('year-select').addEventListener('change', onYear);
        $('m-year-select').addEventListener('change', onYear);
        const onProduct = (e) => this.setProduct(e.target.value);
        $('product-select').addEventListener('change', onProduct);
        $('m-product-select').addEventListener('change', onProduct);

        const bind = (sel, fn) => document.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b)));
        bind('.tab-btn', (b) => this.setTab(b.dataset.tab));
        $('chart-profile-toggle').addEventListener('click', () => this._setChartProfile(!document.body.classList.contains('chart-profile-open')));
        bind('.lens-btn', (b) => this.setLens(b.dataset.lens));
        bind('.count-btn', (b) => { STATE.routeCount = +b.dataset.count; this.update({ walls: false }); });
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

        // Trade flows: the land's measure, chosen beside the routes' options (experimental ones say so in the menu)
        $('flow-map').innerHTML = flowMapsShown().map(([k, f]) =>
            `<option value="${k}">${f.label}${f.exp ? ' (experimental)' : ''}</option>`).join('');
        // Tariffs: the same field for the land's colour (the MFN rate, or against the economy's average for all goods)
        $('tariff-map').innerHTML = Object.entries(CONFIG.tariffMaps).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('');
        $('tariff-map').addEventListener('change', (e) => {
            STATE.tariffMap = e.target.value;
            this.update({ walls: false });
        });
        $('flow-map').addEventListener('change', (e) => {
            STATE.flowMap = e.target.value;
            this.update({ walls: false });
        });
        // Legend: collapses to its title (remembered per viewer); phones start folded.
        // An (i) opens the words behind a key; the routes' chips double as a filter: one direction of trade on or off (one stays on)
        $('legend-content').addEventListener('click', (e) => {
            const i = e.target.closest('.lg-i');
            if (i) {
                const open = i.getAttribute('aria-expanded') !== 'true';
                $('legend-content').querySelectorAll('.lg-i').forEach(x => x.setAttribute('aria-expanded', 'false'));
                i.setAttribute('aria-expanded', String(open));
                return;
            }
            const b = e.target.closest('.lg-flow');
            if (!b || b.disabled) return;
            const f = STATE.flowFilters, cat = b.dataset.cat;
            if (!f.has(cat)) f.add(cat);
            else if (f.size > 1) f.delete(cat);
            this.update({ walls: false });
        });
        const lg = $('legend-panel'), lgBtn = $('legend-toggle'), LG_KEY = 'wwt.legendMin';
        // the map is drawn above the key, never under it: its height is the map's lower margin (0 while hidden, as in the story)
        new ResizeObserver(() => $('mapwrap').style.setProperty('--key-h', `${lg.offsetHeight}px`)).observe(lg);
        const setLegend = (min) => {
            lg.classList.toggle('min', min);
            lgBtn.setAttribute('aria-expanded', String(!min));
            lgBtn.title = min ? 'Show the legend' : 'Hide the legend';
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
            else Csv.countries();       // async: it may fetch economics.json first
        }));
        $('panel-export-btn').addEventListener('click', () => STATE.focusedIso && Csv.country(STATE.focusedIso));

        // Methodology, story
        const mm = $('methodology-modal');
        const openStory = () => Story.open();
        const closeMethodology = () => {
            mm.classList.add('hidden');
            this._methodologyTrigger?.focus({ preventScroll: true });
            this._methodologyTrigger = null;
        };
        $('footer-method').addEventListener('click', () => this._showMethodology());
        $('story-btn').addEventListener('click', openStory);
        $('methodology-modal-close').addEventListener('click', closeMethodology);
        $('methodology-modal-backdrop').addEventListener('click', closeMethodology);
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (!mm.classList.contains('hidden')) closeMethodology();
            else if (!Story.isOpen() && STATE.pair) this.openPair(null);
            else if (!Story.isOpen() && STATE.focusedIso) this.focusCountry(null);
        });


        // Phone: the tab bar (Explore · Profile · Filters) and the filter sheet
        $('mobile-filter-close').addEventListener('click', () => this._pane('stage'));
        $('mobile-filter-backdrop').addEventListener('click', () => this._pane('stage'));
        document.querySelectorAll('#tabbar [data-pane]').forEach(b => b.addEventListener('click', () => this._pane(b.dataset.pane)));
    },

    _showMethodology() {
        this._methodologyTrigger = document.activeElement;
        $('methodology-modal').classList.remove('hidden');
        $('methodology-body').scrollTop = 0;
        $('methodology-modal-close').focus({ preventScroll: true });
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
        if (year === STATE.year) return;
        STATE.year = year;
        await this.update({ walls: false });
    },

    setProduct(product) {
        STATE.product = product;
        this.update();
    },

    // An economic group (src/groups.js): its members stand out on the map, the profile adds them up and breaks them down,
    // Trade flows draws the routes into them. null goes back to the world. Regions stay setRegion.
    setGroup(id) {
        STATE.pair = null;
        const g = Groups.get(id);
        if (STATE.focusedIso) {
            STATE.focusedIso = null;
            Map3D.setFocus(null, null);
        }
        STATE.group = g ? g.id : null;
        if (STATE.region !== 'Global') { STATE.region = 'Global'; Map3D.drawGround(); }
        this._flyToRegion(g?.region || 'Global', true);
        if (this._phone()) this._pane(g ? 'profile' : 'stage');
        this.update({ walls: false });
    },

    setRegion(region) {
        STATE.pair = null;
        STATE.group = null;
        if (STATE.focusedIso) {
            STATE.focusedIso = null;
            Map3D.setFocus(null, null);
            if (this._phone()) this._pane('stage');
        }
        STATE.region = region;
        Map3D.drawGround();
        this._flyToRegion(STATE.region, true);
        this.update({ walls: false });
    },

    setTab(tab) {
        if (tab === STATE.tab) return;
        STATE.tab = tab;
        this._setChartProfile(false);
        this.update({ walls: false, flows: tab === 'map' });
    },

    _setChartProfile(open) {
        document.body.classList.toggle('chart-profile-open', open);
        const button = $('chart-profile-toggle');
        const label = open ? 'Collapse profile panel' : 'Open profile panel';
        button.setAttribute('aria-expanded', String(open));
        button.setAttribute('aria-label', label);
        button.title = label;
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
        const scope = STATE.focusedIso ? Data.name(STATE.focusedIso) : STATE.group ? Groups.label(STATE.group) : STATE.region === 'Global' ? 'World' : STATE.region;
        return `${scope} · ${STATE.year}`;
    },

    // The lens decides which corridors, which circles and which ground; the story sets its own (lens 'story')
    _applyLens() {
        const L = STATE.lens;
        if (L === 'story') return;
        const flows = L === 'flows';
        if (!flows) STATE.pair = null;          // a route's history belongs to Trade flows
        STATE.flowMetric = 'value';
        STATE.thresholdMode = 'auto';
        STATE.importerNeed = 'all';
        STATE.flowView = !flows ? 'importers' : 'all';
    },

    _groundMode() {
        if (STATE.lens === 'story') return Map3D.groundMode;
        if (STATE.lens === 'tariffs' && STATE.tariffMap === 'vsall') return 'vsall';
        return { tariffs: 'tariff', flows: 'hhi', water: 'need' }[STATE.lens];
    },

    // Circles for the active lens: [{ iso, size, color }]
    _nodes() {
        const L = STATE.lens, stats = STATE.importerStats || {};
        if (L === 'story' && STATE.storyNodes === 'perPerson') {    // the story's equipment chapter: imports per person, one colour
            return Object.keys(STATE.countries).filter(iso => STATE.countries[iso].pop >= VIEW3D.perPersonMinPop)
                .map(iso => ({ iso, v: Data.perPerson(iso) })).filter(n => n.v > 0)
                .map(n => ({ iso: n.iso, size: Math.min(n.v, VIEW3D.perPersonCap), color: CONFIG.arcRate.colors[2] }));
        }
        if (L === 'water') {        // Safe Water: the number of people without safely managed drinking water, per economy (EU members each)
            const P = CONFIG.peopleCircles;
            return Object.keys(STATE.countries).map(iso => ({ iso, v: Data.peopleWithout(iso) })).filter(n => n.v >= P.min)
                .map(n => ({ iso: n.iso, size: n.v, color: P.color, ring: true }));
        }
        if (L === 'story') {        // the story: duties paid, coloured by tariff
            return Object.entries(stats).filter(([, s]) => s.duty > 0).map(([iso, s]) => {
                const t = STATE.tariffView[iso]?.value;
                return { iso, size: s.duty, color: t == null ? '#aea29a' : tariffColor(t) };
            });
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
        const annualMap = STATE.lens === 'tariffs';
        if (annualMap) Data.computeMapTariffView();
        // Tariffs, against all goods: each economy's difference in points for the selected goods (EU members carry the EU's)
        if (annualMap && STATE.tariffMap === 'vsall') STATE.vsAllValues = Object.fromEntries(Object.keys(STATE.tariffs).map(iso => [iso, Data.mfnVsAll(iso)?.diff ?? null]));
        // Trade flows colours the land by supplier concentration, which needs the year's flows: drawn once they are in
        const flowGround = STATE.lens === 'flows';
        if (!flowGround) Map3D.setGroundMode(this._groundMode(), annualMap || (walls && this._groundMode() === 'tariff'));
        if (flows || STATE.tab === 'map') {
            await Data.loadYear(STATE.year);
            Data.buildFlows();
            Data.filterFlows();
            const lens = STATE.lens;
            // No routes on the Tariffs map, focused or not: one MFN rate per importer says nothing about a route's duty
            const drawRoutes = lens === 'flows' || lens === 'story';
            Map3D.setFlows(drawRoutes ? STATE.filteredFlows : [], this._nodes(), drawRoutes ? this._nodeLabelIsos() : [], {
                maxR: lens === 'story' && STATE.storyNodes === 'perPerson' ? VIEW3D.perPersonMaxRadius : lens === 'water' ? VIEW3D.peopleMaxRadius : VIEW3D.circleMaxRadius,
                minR: lens === 'water' ? 0 : null,          // people: strictly area-proportional (the floor leaves the smallest out)
            });
        }
        if (flowGround) {
            if (!flows && STATE.tab !== 'map') { await Data.loadYear(STATE.year); Data.buildFlows(); }
            if (CONFIG.flowMaps[STATE.flowMap]?.exp) await Data.loadEconomics();
            if (CONFIG.flowMaps[STATE.flowMap]?.fixedYear) await Data.loadTrend();     // imports per person, need and imports
            STATE.hhi = Data.hhi();
            STATE.flowMapValues = Data.flowMapValues();
            Map3D.setGroundMode('hhi', true);
        }
        if (STATE.lens !== 'story') Map3D.setEmphasis(STATE.group ? Groups.members(STATE.group) : null);
        Map3D.refreshStates();
        this.renderLegend();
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
            return [...new Set(ends)].slice(0, this._phone() ? 6 : 10);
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
        const need = (head = 'Population without safely managed drinking water') => `<div class="legend-section">
                <div class="lg-h">${head}${this._lgInfo('Share of the population without safely managed drinking water (WHO/UNICEF JMP 2024, SDG 6.1.1). Darker brick means a larger share lacks access.')}</div>
                <div class="lg-row">${lbl('0%')}<span class="lg-ramp">${needStops}</span>${lbl('100%')}${noData}</div>
            </div>`;
        const wallGrad = `linear-gradient(90deg, ${t.colors.map((c, i) => `${c} ${ts.domain[i] / t.cap * 100}%`).join(', ')})`;
        const tariffScaleNote = 'Green marks exactly 0%. Positive rates go from pale peach to deep red.';
        const tariffRow = `${lbl('0%', 'Exactly zero tariff')}<span class="lg-tariff-wrap" role="img" aria-label="${tariffScaleNote}" title="${tariffScaleNote}"><span class="lg-tariff-zero" style="background:${tariffMapColor(0)}"></span><span class="lg-wall" style="background:${wallGrad}"></span></span>${lbl(`${t.cap}%+`)}`;
        const goods = Data.productLabel().replace(/ \(\d+ HS codes\)$/, '');
        const L = STATE.lens;
        let html;
        if (L === 'tariffs' && STATE.tariffMap === 'vsall') {
            html = this._vsAllKey(goods);
        } else if (L === 'tariffs') {
            const latest = STATE.mapTariffUsesSnapshot;
            const basis = latest ? 'using the latest available rate for each economy'
                : `averaged over comparable rates reported in ${STATE.year}; where ${STATE.year} is the year of an economy's latest rates, the rate in its profile`;
            html = `<div class="legend-section">
                <div class="lg-h">${latest ? 'Latest MFN tariff' : `MFN tariff, ${STATE.year}`}${this._lgInfo(`MFN tariff for ${goods.replace(/^All /, 'all ')}, ${basis}. ${tariffScaleNote} The colour caps at ${t.cap}%. Dots mark small economies.`)}</div>
                <div class="lg-row lg-tariff-row">${tariffRow}${noData}</div></div>`;
        } else if (L === 'flows') {
            const n = STATE.routesLargest ?? STATE.filteredFlows.length;    // the largest routes drawn (not an open route added to them)
            const focus = STATE.focusedIso;
            const direction = STATE.focusDir === 'exp' ? 'Exports from' : 'Imports to';
            const g = !focus && Groups.get(STATE.group);
            const region = !focus && !g && STATE.region !== 'Global' ? Data.regionIn(STATE.region) : null;
            const routes = (k) => `${k} ${k === 1 ? 'route' : 'routes'}`;
            // a region: the trade inside it (both ends in the region); fewer routes than the count chosen: all of them are drawn
            const fewer = n < STATE.routeCount, allDirs = STATE.flowFilters.size === Object.keys(CONFIG.flowLabels).length;
            const title = focus ? `${direction} ${Data.name(focus)} · ${routes(n)}`
                : g ? `${n} largest routes ${STATE.focusDir === 'exp' ? 'out of' : 'into'} ${g.short || g.label}`
                : region ? (fewer ? `${allDirs ? 'All ' : ''}${routes(n)} within ${region}` : `${n} largest routes within ${region}`)
                : `${n} largest routes`;
            const shown = d3.sum(STATE.filteredFlows, d => d.value);
            const into = region ? `traded within ${region} (exporter and importer both in it)` : 'traded in scope';
            const few = region && fewer ? ` Fewer than ${STATE.routeCount} routes${allDirs ? '' : ' of the directions shown'} within ${region}: all ${n} are drawn.` : '';
            const note = `These routes carry ${fmtUSD(shown)} of the ${fmtUSD(STATE.scopeValue || 0)} ${into}.${few} Width shows trade value (square root); dashes run from exporter to importer. Developed and developing economies as classified by UNCTAD. Click a direction to hide or show its routes.`;
            const hint = focus ? '' : '<div class="lg-hint">Select an economy to see its suppliers, or a route to see its trade year by year.</div>';
            html = `${this._flowMapKey(goods)}
                <div class="legend-section lg-routes">
                <div class="lg-h">${title}${this._lgInfo(note)}${this._widthKey()}</div>
                ${this._flowKey()}${hint}</div>`;
        } else {
            html = need() + this._peopleKey();
        }
        $('legend-content').innerHTML = html;
        $('flow-map').value = STATE.flowMap;
        $('tariff-map').value = STATE.tariffMap;
    },

    // Tariffs, against all goods: a diverging stepped bar (below its average for all goods, within half a point, above), what is
    // compared in the (i), the counts per band in each step's title (the EU counted once)
    _vsAllKey(label) {
        const t = CONFIG.tariffMaps.vsall, goods = label.startsWith('All ') ? label[0].toLowerCase() + label.slice(1) : label;
        const counts = Data.vsAllBands();
        const titles = t.labels.map((l, i) => `${l}: ${counts[i]} economies (the EU counted once)`);
        const ticks = t.edges.map(e => (e > 0 ? `+${e}` : `${e}`.replace('-', '−')));
        const note = `The simple-average MFN tariff on ${goods} (latest rates, mostly ${CONFIG.defaultYear - 1}) minus the economy's simple-average MFN tariff on all goods (World Bank, the same year or the nearest within two years, mostly ${CONFIG.defaultYear - 2}), in percentage points. A positive number means these goods are taxed more than the economy's imports on average; it says nothing about why. Within half a point: about as much as the all-goods average moves in a year or two. EU members show the EU's value. The year chosen does not change this map.`;
        return `<div class="legend-section">
            <div class="lg-h">MFN tariff against its average for all goods, points${this._lgInfo(note)}</div>
            <div class="lg-row">${this._steps(t.colors, titles, ticks, ['Lower', 'Higher'])}<span class="lg-grp" title="No MFN rate, or no all-goods average within two years"><span class="lg-swatch lg-nodata"></span><span class="lg-scale-lbl">No data</span></span></div></div>`;
    },

    // Safe Water: the circles' size key, two reference sizes as drawn at the current zoom, and the floor
    _peopleKey() {
        const P = CONFIG.peopleCircles;
        const circ = P.keys.map(v => {
            const r = Math.max(1, Map3D.nodeRadiusPx(v)), d = Math.ceil(2 * r + 3);
            return `<span class="lg-pc"><svg width="${d}" height="${d}" aria-hidden="true"><circle cx="${d / 2}" cy="${d / 2}" r="${r.toFixed(1)}" fill="${P.color}" fill-opacity="0.1" stroke="${P.color}" stroke-width="1.4"/></svg>${fmtPeople(v)}</span>`;
        }).join('');
        const note = `Circle area = the number of people without safely managed drinking water in each economy (UN population ${CONFIG.defaultYear} × the WHO/UNICEF share; EU members each on their own). No circle under ${fmtPeople(P.min)} people.`;
        return `<div class="legend-section lg-people">
            <div class="lg-h">People without safely managed drinking water${this._lgInfo(note)}</div>
            <div class="lg-row">${circ}<span class="lg-scale-lbl">none under ${fmtPeople(P.min)}</span></div></div>`;
    },

    // An (i) beside a key's title: its words float above the legend on hover, focus or click
    _lgInfo(text) {
        return `<button type="button" class="lg-i" aria-expanded="false" aria-label="About this key"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="M8 7.2v4M8 4.8v.1"/></svg></button><span class="lg-note" role="note">${text}</span>`;
    },

    // The land's key in Trade flows: the measure chosen above the map (supplier concentration, duties faced, imports per person, need
    // and imports; experimental: size, share): an ordered measure as a stepped bar; need and imports (`classes`) as a 2 × 2 key
    _flowMapKey(label) {
        const goods = label.startsWith('All ') ? label[0].toLowerCase() + label.slice(1) : label;
        const m = STATE.flowMap, H = CONFIG.hhi, fm = flowMapSpec(m), vals = STATE.flowMapValues || {};
        const span = ppSpan();
        const year = fm.fixedYear ? `a year, ${span} average` : STATE.year;
        // imports per person, need and imports: what they are not, and why the years stay
        const imports = `These are imports, not equipment installed or in use: equipment made at home is not counted, so the map shows where economies stand against the median, not how much any of them needs. Shown for ${span}, divided by the population of ${CONFIG.defaultYear}, whatever the year chosen`;
        const split = vals._split;
        const what = {
            hhi: `Herfindahl–Hirschman index of each economy's suppliers of ${goods}, ${STATE.year}. The EU counts as one supplier and as one importer buying from outside the EU; its members show its value`,
            faced: `Estimated MFN duties on its exports of ${goods} in its markets, per $100 exported, ${STATE.year}; an upper bound (regional agreements not counted)`,
            intensity: `Imports of ${goods} per $1,000 of GDP, ${STATE.year}`,
            special: `Their share of all merchandise imports ÷ the world's share, ${STATE.year}`,
            perperson: `Imports of ${goods}, ${year} ÷ population (UN World Population Prospects 2024)${vals._median != null ? `; the median economy ${fmtPerPerson(vals._median)}, the EU counted once` : ''}. ${imports}`,
            needimp: `The share of people without safely managed drinking water (WHO/UNICEF JMP) against imports of ${goods} per person (${year}), each against its median${split ? ` across the ${split.n} economies with both (${fmtPct(split.need)} and ${fmtPerPerson(split.pp)})` : ''}; the EU counts once and its members take its class. ${imports}`,
        }[m];
        const ref = m === 'special' && vals._world ? ` World share ${(vals._world * 100).toFixed(2)}%.` : '';
        const few = m === 'hhi' || m === 'faced';
        const none = m === 'hhi' ? `Imports under $${H.minImports / 1e6}M or none` : m === 'faced' ? `Exports under $${H.minImports / 1e6}M or none`
            : m === 'needimp' || m === 'perperson' ? 'No figure (hover an economy for the reason)' : 'No data';
        let key;
        if (fm.classes) key = this._quad(fm.classes, split);
        else {
            const money = (v) => `$${v % 1 ? v.toFixed(2) : v}`;
            const ticks = m === 'hhi' ? H.bands.map(v => v.toFixed(2)) : m === 'special' ? fm.bands.map(v => `${v}×`) : fm.bands.map(money);
            const titles = m === 'hhi' ? fm.labels.map((l, i) => `${l}: HHI ${i ? H.bands[i - 1].toFixed(2) : '0'}${i < H.bands.length ? `–${H.bands[i].toFixed(2)}` : '+'}, like buying from ${H.equal[i]} equal suppliers`) : fm.labels;
            key = this._steps(fm.colors, titles, ticks, m === 'hhi' ? ['Diversified', 'Concentrated'] : null);
        }
        const head = m === 'hhi' ? 'Supplier concentration (HHI)' : fm.label;
        return `<div class="legend-section lg-land">
            <div class="lg-h">${head}, ${m === 'needimp' ? `imports ${span}` : year}${fm.exp ? '<span class="lg-exp" title="An experimental measure for discussion: see Source & Methodology">Experimental</span>' : ''}${this._lgInfo(`${what}.${ref}`)}</div>
            <div class="lg-row">${key}<span class="lg-grp" title="${none}"><span class="lg-swatch lg-nodata"></span><span class="lg-scale-lbl">${few ? `Under $${H.minImports / 1e6}M or none` : 'No data'}</span></span></div></div>`;
    },

    // Need and imports as a 2 × 2 key: imports per person across (below, above its median), the share without safely managed
    // drinking water down (above, below its median), the two medians stated; each cell's words and economies on hover
    _quad(classes, split) {
        const at = (r, c) => `style="grid-area:${r} / ${c}"`;
        const cell = (water, imports, r, col) => {
            const i = classes.findIndex(c => c.water === water && c.imports === imports), c = classes[i];
            const title = `${needImpWords(c)}${split ? `: ${split.counts[i]} economies (the EU counted once)` : ''}`;
            return `<span class="lq-cell" role="cell" style="grid-area:${r} / ${col};background:${c.color}" title="${title}" aria-label="${title}"></span>`;
        };
        const med = (v, fmt) => (split ? `, median ${fmt(v)}` : '');
        return `<span class="lg-quad" role="table" aria-label="Need and imports: each measure above or below its median">
            <span class="lq-axis lq-cols" role="columnheader" style="grid-area:1 / 1 / 2 / 3">Imports per person${med(split?.pp, fmtPerPerson)}</span>
            <span class="lq-side" role="columnheader" ${at(1, 3)}>below</span><span class="lq-side" role="columnheader" ${at(1, 4)}>above</span>
            <span class="lq-axis lq-rows" role="rowheader" style="grid-area:2 / 1 / 4 / 2">Without safely managed drinking water${med(split?.need, fmtPct)}</span>
            <span class="lq-side lq-r" role="rowheader" ${at(2, 2)}>above</span>${cell('above', 'below', 2, 3)}${cell('above', 'above', 2, 4)}
            <span class="lq-side lq-r" role="rowheader" ${at(3, 2)}>below</span>${cell('below', 'below', 3, 3)}${cell('below', 'above', 3, 4)}</span>`;
    },

    // An ordered measure as one stepped bar: a step per band (its words on hover), the thresholds under the joins
    _steps(colors, titles, ticks, ends = null) {
        const steps = colors.map((c, i) => `<span class="lg-step" style="background:${c}" title="${titles[i]}"></span>`).join('');
        const tk = ticks.map((t, i) => `<span class="lg-tick" style="grid-column:${i + 1}">${t}</span>`).join('');
        const bar = `<span class="lg-bar" style="--n:${colors.length}" role="img" aria-label="${titles.join('; ')}">${steps}${tk}</span>`;
        return ends ? `<span class="lg-end">${ends[0]}</span>${bar}<span class="lg-end">${ends[1]}</span>` : bar;
    },

    // The routes' key: one chip per direction of trade (its colour; on or off; routes and value in its title)
    _flowKey() {
        const flows = STATE.filteredFlows, all = STATE.scopeFlows || [];
        const rows = Object.entries(CONFIG.flowLabels).map(([cat, label]) => {
            const on = STATE.flowFilters.has(cat);
            const mine = flows.filter(d => d.flowCategory === cat);
            const any = all.some(d => d.flowCategory === cat);
            if (!any) return '';                    // a direction with no route in scope: no chip
            const stat = !on ? 'hidden' : mine.length ? `${mine.length} ${mine.length === 1 ? 'route' : 'routes'}, ${fmtUSD(d3.sum(mine, d => d.value))}` : 'no route among the largest';
            return `<button type="button" class="lg-flow" data-cat="${cat}" aria-pressed="${on}" style="--c:${CONFIG.flowColors[cat]}" title="${label}: ${stat}. Click to ${on ? 'hide' : 'show'} these routes.">
                <i></i><span>${label}</span></button>`;
        }).join('');
        return `<div class="lg-flows" role="group" aria-label="Directions of trade shown">${rows}</div>`;
    },

    // Line widths: three nice values from the largest route down
    _widthKey() {
        const w = Map3D.arcWidth, top = d3.max(STATE.filteredFlows, d => d.value);
        if (!w || !top) return '';
        const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return Math.max(1, Math.floor(v / p)) * p; };
        const short = (v) => '$' + d3.format('~s')(v).replace('G', 'B');
        const vals = [...new Set([nice(top), nice(top / 5), nice(top / 25)])].filter(v => v > 0);
        return `<span class="lg-widths" aria-label="Line width shows trade value">${vals.map(v => `<span><svg width="24" height="12" aria-hidden="true"><path d="M2 6H22" stroke="#8a9aa8" stroke-width="${Math.min(11, w(v)).toFixed(1)}" stroke-linecap="round"/></svg>${short(v)}</span>`).join('')}</span>`;
    },

    // ── Tooltip ────────────────────────────────────────────────────────
    showTooltip(hit, e) {
        const tip = $('tooltip');
        if (hit?.type === 'arc' && e) { this._routeTip(tip, hit.flow, e); return; }
        if (hit?.type !== 'country' || !e) { tip.style.display = 'none'; return; }
        const prod = Data.productLabel();
        const iso = hit.iso;
        const c = STATE.countries[iso];
        const w = STATE.water[iso];
        const t = (STATE.lens === 'tariffs' ? STATE.mapTariffView : STATE.tariffView)[iso];
        const tot = Data.countryTotals(iso);
        tip.innerHTML = `<div class="tt-title">${c?.name || iso}</div>
                <div class="tt-sub">${[c?.region, c?.dev === 'north' ? 'Developed' : 'Developing', c?.ldc ? 'LDC' : null, c?.sids ? 'SIDS' : null].filter(Boolean).join(' · ')}</div>
                <div class="tt-row"><span>Without safely managed water</span><b class="tt-need">${w ? fmtPct(w.without) : 'no data'}</b></div>
                ${STATE.lens === 'water' && Data.peopleWithout(iso) != null ? `<div class="tt-row"><span>People without it</span><b>${fmtPeople(Data.peopleWithout(iso))}</b></div>` : ''}
                <div class="tt-row"><span>MFN tariff${t || STATE.lens === 'tariffs' ? ` (${t?.year ?? STATE.year})` : ''}</span><b class="tt-tariff">${t ? fmtPct(t.value) : 'no data'}</b></div>
                ${STATE.lens === 'tariffs' && STATE.tariffMap === 'vsall' ? `<div class="tt-row"><span>Against its average for all goods</span><b id="tt-vsall">${vsAllWords(iso) ? `${fmtSigned(Data.mfnVsAll(iso).diff)} points` : 'no data'}</b></div>${vsAllWords(iso) ? `<div class="tt-sub">${vsAllWords(iso)}</div>` : ''}` : ''}
                ${t && STATE.lens === 'tariffs' && !STATE.mapTariffUsesSnapshot ? `<div class="tt-sub">${t.latest ? `Its latest rates, as in its profile (${t.n} of ${Data.productIndices().length} goods)` : `${t.n} of ${STATE.mapTariffProductCount} comparable goods reported`}</div>` : ''}
                <div class="tt-row"><span>Imports ${STATE.year}</span><b>${tot ? fmtUSD(tot.imp) : '—'}</b></div>
                ${STATE.lens === 'flows' ? (STATE.flowMap === 'hhi' ? this._hhiRows(iso) : this._flowMapRows(iso)) : ''}
                <div class="tt-foot">${prod} · click for its profile</div>`;
        tip.style.display = 'block';
        const area = $('map-container').getBoundingClientRect();
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        let x = e.clientX - area.left + 16, y = e.clientY - area.top + 16;
        if (x + tw > area.width - 8) x = e.clientX - area.left - tw - 16;
        if (y + th > area.height - 8) y = e.clientY - area.top - th - 16;
        tip.style.left = `${Math.max(8, x)}px`;
        tip.style.top = `${Math.max(8, y)}px`;
    },

    // A route under the pointer: who sells to whom, how much, the direction of trade. Trade value only: no duty per route
    _routeTip(tip, f, e) {
        const share = Data.importsBy()[f.importer];
        tip.innerHTML = `<div class="tt-title">${Data.name(f.exporter)} → ${Data.name(f.importer)}</div>
            <div class="tt-sub"><i class="tt-route" style="background:${CONFIG.flowColors[f.flowCategory]}"></i>${CONFIG.flowLabels[f.flowCategory]} · ${Data.productLabel()} · ${STATE.year}</div>
            <div class="tt-row"><span>Trade value</span><b>${fmtUSD(f.value)}</b></div>
            ${share ? `<div class="tt-row"><span>Share of the imports of ${Data.nameIn(f.importer)}</span><b>${Math.round(f.value / share * 100)}%</b></div>` : ''}
            <div class="tt-foot">${STATE.lens === 'flows' ? 'Click to see its trade year by year' : `Click for the profile of ${Data.nameIn(f.importer)}`}</div>`;
        tip.style.display = 'block';
        const area = $('map-container').getBoundingClientRect();
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        let x = e.clientX - area.left + 16, y = e.clientY - area.top + 16;
        if (x + tw > area.width - 8) x = e.clientX - area.left - tw - 16;
        if (y + th > area.height - 8) y = e.clientY - area.top - th - 16;
        tip.style.left = `${Math.max(8, x)}px`;
        tip.style.top = `${Math.max(8, y)}px`;
    },

    // Supplier concentration in the tooltip (Trade flows): the index, its equivalent number of equal suppliers, the largest
    _hhiRows(iso) {
        const h = STATE.hhi?.[iso];
        if (!h) return `<div class="tt-row"><span>Supplier concentration</span><b>${STATE.hhi ? 'too little trade' : '—'}</b></div>`;
        return `<div class="tt-row"><span>Supplier concentration (HHI)</span><b class="tt-hhi">${h.hhi.toFixed(2)}</b></div>
            <div class="tt-sub">${CONFIG.hhi.labels[Data.hhiBand(h.hhi)]}: like buying from ${h.eq < 10 ? h.eq.toFixed(1) : Math.round(h.eq)} equal suppliers;
                largest supplier ${Data.nameIn(h.top)} (${Math.round(h.topShare * 100)}%), ${h.n} suppliers in all</div>
            ${h.unit === 'EU' ? `<div class="tt-sub">${EU_HHI_NOTE}</div>` : ''}`;
    },

    // The land's measure in the tooltip (other than supplier concentration), with what it rests on
    _flowMapRows(iso) {
        const x = STATE.flowMapValues?.[iso], m = STATE.flowMap, f = CONFIG.flowMaps[m];
        if (m === 'perperson' || m === 'needimp') return this._perPersonRows(iso, m === 'needimp');
        if (!x) return `<div class="tt-row"><span>${f.label}</span><b>no data</b></div>`;
        const val = m === 'intensity' || m === 'faced' ? `$${x.v.toFixed(2)}` : `${x.v.toFixed(2)}×`;
        const sub = m === 'faced' ? `Up to ${fmtDuty(x.duty)} of duties at MFN rates on ${fmtUSD(x.exp)} of exports; largest market ${Data.nameIn(x.top)}`
            : m === 'intensity' ? `${fmtUSD(x.imp)} of imports, GDP ${fmtUSD(x.gdp)} (${x.gdpYear})`
            : `${(x.share * 100).toFixed(2)}% of its ${fmtUSD(x.tot)} of merchandise imports (${x.totYear})`;
        return `<div class="tt-row"><span>${f.label}${m === 'faced' ? ' (per $100)' : ''}</span><b>${val}</b></div><div class="tt-sub">${sub}${f.exp ? ' · experimental' : ''}</div>`;
    },

    // Imports per person against the median economy and, on the need and imports map, where the economy stands against both medians
    // (an EU member takes the EU's class); an economy that also exports the goods says so (CONFIG.exporterNoteShare)
    _perPersonRows(iso, needimp) {
        const pp = Data.perPersonMap(), x = pp[iso], ex = Data.exporterNote(iso);
        const exNote = ex ? `<div class="tt-sub">${exporterSentence(ex)}</div>` : '';
        let html = `<div class="tt-row"><span>Imports per person, a year, ${ppSpan()} average</span><b>${x ? fmtPerPerson(x.v) : 'no data'}</b></div>`;
        if (!needimp) return html + `<div class="tt-sub" id="tt-pp-sub">${x ? `${fmtUSD(x.imp)} of imports a year; ` : `${Data.ppNoData(iso) || 'No figure'}; `}median economy ${fmtPerPerson(pp._median)}</div>${exNote}`;
        const g = STATE.flowMapValues?.[iso], s = STATE.flowMapValues?._split, cls = g && CONFIG.flowMaps.needimp.classes[g.v];
        if (!g) return html + `<div class="tt-row"><span>Need and imports</span><b>no data</b></div><div class="tt-sub" id="tt-pp-sub">${Data.ppNoData(iso, true) || 'Needs both a WHO/UNICEF estimate and imports per person'}</div>`;
        return html + `<div class="tt-row"><span>Need and imports</span><b><i class="tt-cls" style="background:${cls.color}"></i></b></div>
            <div class="tt-sub">${needImpWords(cls)} (${fmtPct(s.need)} and ${fmtPerPerson(s.pp)})${g.unit ? `; the EU's class (the EU counted once: ${fmtPct(g.unit.need)}, ${fmtPerPerson(g.unit.pp)})` : ''}</div>${exNote}`;
    },

    onMapClick(hit) {
        if (!hit) { if (STATE.focusedIso) this.focusCountry(null); return; }
        if (hit.type === 'country') this.focusCountry(hit.iso === STATE.focusedIso ? null : hit.iso);
        // a route on Trade flows opens its history in the profile panel (the pair's trade, 2010-2024); elsewhere its importer
        if (hit.type === 'arc' && STATE.lens === 'flows') this.openPair({ exp: hit.flow.exporter, imp: hit.flow.importer });
        else if (hit.type === 'arc') this.focusCountry(hit.flow.importer, { move: false });
    },

    // A route's history: { exp, imp } opens the pair's trade year by year in the profile panel (the route stays highlighted, rt= in
    // the link); null goes back to what the panel showed (the world, a region, a group or an economy: none of them changes)
    openPair(pair) {
        STATE.pair = pair;
        if (pair) {
            Data.loadPairs(pair.imp).then(() => { if (STATE.pair === pair) Panel.render(STATE.focusedIso); });
            if (this._phone()) this._pane('profile');
        }
        this.update({ walls: false });
        if (!pair) requestAnimationFrame(() => $('panel-close-btn')?.focus({ preventScroll: true }));
    },

    // Select an economy: its profile on the right, its outline and corridors on the map.
    focusCountry(iso, { move = true, globalScope = false } = {}) {
        STATE.pair = null;
        const prev = STATE.focusedIso;
        if (iso && STATE.group && !Groups.members(STATE.group)?.has(iso)) STATE.group = null;     // an economy outside the group leaves it
        const resetRegion = globalScope && STATE.region !== 'Global';
        if (resetRegion) {
            STATE.region = 'Global';
            Map3D.drawGround();
        }
        STATE.focusedIso = iso;
        Map3D.setFocus(iso || null, null);
        if (iso) {
            Panel.loadTrend();
            if (this._phone()) this._pane('profile');
            const sheet = this._phone() ? Math.min($('insight-panel').getBoundingClientRect().height, $('map-container').clientHeight * 0.7) : 0;
            if (move && STATE.tab === 'map') requestAnimationFrame(() => Map3D.focusIsoView(iso, 0, 1.6, sheet));
        } else if (this._phone()) this._pane('stage');
        if (prev !== iso || resetRegion) this.update({ walls: false });
        else DeepLink.write();
    },

};

// A shared link pasted into the same tab only changes the hash; reload so it is applied
// (DeepLink.write uses history.replaceState, which does not fire 'hashchange').
window.addEventListener('hashchange', () => location.reload());

window.App = App;
window.Map3D = Map3D;   // exposed for QA scripts
window.__Data = Data; window.__STATE = STATE; window.__CONFIG = CONFIG; window.__Groups = Groups; window.__Timeline = Timeline; window.__Story = Story; window.__TARIFF_SCALE = TARIFF_SCALE;
window.__Views = VIEWS;
App.init();
