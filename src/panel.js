// The profile (right): the world or the region in scope when no economy is selected, else the selected economy.
// Always on screen on a desktop; a sheet on a phone.
import * as d3 from 'd3';
import { CONFIG, STATE, TARIFF_SCALE, tariffColor, tariffMapColor, fmtUSD, fmtPct, tradeYoY } from './config.js';
import { Data } from './data.js';
import { countryFlagUrl } from './search.js';
import { Groups } from './groups.js';

const $ = (id) => document.getElementById(id);
// People, rounded as the UN reports them: 1.2 billion, 163 million, 0.8 million
const fmtPeople = (v) => (v >= 1e9 ? `${Number((v / 1e9).toFixed(1))} billion` : v >= 1e6 ? `${Number((v / 1e6).toFixed(v >= 1e7 ? 0 : 1))} million` : `${Math.round(v / 1e3)} thousand`);
const tariffBar = (value, max) => value == null ? '<span class="gb-na">n/a</span>'
    : `<span class="gb-bar" style="width:${(value / max * 100).toFixed(1)}%;background:${tariffColor(value)}"></span><span class="gb-val">${fmtPct(value)}</span>`;

const profileSections = [
    { id: 'trend', label: 'Annual Trade', icon: 'M3 17l5-5 4 3 7-8m-5 0h5v5' },
    { id: 'comparison', label: 'Tariff Comparison', icon: 'M5 19V9m7 10V5m7 14V12' },
    { id: 'technology', label: 'MFN by Technology', icon: 'M4 6h16M4 12h11M4 18h7' },
    { id: 'water', label: 'Safe Water Access', icon: 'M12 3c-2 3-6 7-6 11a6 6 0 0 0 12 0c0-4-4-8-6-11Z' },
    { id: 'hs', label: 'Product Level Data (HS)', icon: 'M7 4h10l3 3v13H4V4h3Zm0 5h10m-10 4h10m-10 4h6' },
    { id: 'duties', label: 'Import Duties', icon: 'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2V3Zm4 7h6m-6 4h6' },
    { id: 'access', label: 'Trade Access (experimental)', icon: 'M4 18l5-6 4 3 7-9M4 6h4M4 10h2' },
];

export const Panel = {
    init({ onClose, onSelect, onGroup, onRegion }) {
        this.onSelect = onSelect;
        this.onGroup = onGroup;
        this.onRegion = onRegion;
        $('panel-close-btn').addEventListener('click', onClose);
        $('panel-body').addEventListener('error', (e) => {
            if (e.target.matches?.('.rank-flag')) e.target.remove();
        }, true);
        $('panel-body').addEventListener('click', (e) => {
            const shortcut = e.target.closest('[data-profile-section]');
            if (shortcut) {
                const next = shortcut.dataset.profileSection;
                this.section = this.section === next ? null : next;
                this.renderDetail();
                const detail = $('profile-detail');
                if (!detail.hidden && detail.getBoundingClientRect().top > $('panel-body').getBoundingClientRect().bottom - 40) {
                    shortcut.closest('.profile-shortcuts').scrollIntoView({ block: 'start' });
                }
                return;
            }
            if (e.target.closest('[data-copy-facts]')) {
                const btn = e.target.closest('[data-copy-facts]'), box = btn.closest('.facts-box');
                const lines = [...box.querySelectorAll('li')].map(li => `• ${li.textContent.replace(/\s+/g, ' ').trim()}`);
                const text = [...lines, `Source: UNCTAD Wastewater Treatment Technology: Trade & Tariff Monitor, based on UN Comtrade (${STATE.year}). ${location.href}`].join('\n');
                navigator.clipboard?.writeText(text).then(() => { btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1800); })
                    .catch(() => { btn.textContent = 'Copy failed'; });
                return;
            }
            if (e.target.closest('[data-load-years]')) {
                const iso = this.iso;
                e.target.closest('[data-load-years]').textContent = 'Loading the years…';
                Data.prefetchAll().then(() => { if (this.section === 'access' && this.iso === iso) this.renderDetail(); });
                return;
            }
            if (this._go(e.target)) return;
            if (e.target.closest('.gb-more')) { this.allMembers = !this.allMembers; this.render(null); }
        });
        // the Trade access simulator: the outputs follow the slider
        $('panel-body').addEventListener('input', (e) => {
            if (e.target.id === 'sim-cut') {
                $('sim-c').textContent = `${e.target.value}%`;
                $('sim-gout').innerHTML = this._groupSimOut(+e.target.value);
                return;
            }
            if (e.target.id !== 'sim-tariff') return;
            const box = e.target.closest('.acc-sim'), d = box.dataset, t1 = +e.target.value;
            $('sim-t').textContent = fmtPct(t1);
            $('sim-out').innerHTML = this._simOut(+d.t0, t1, +d.imp, +d.duty, +d.hit, +d.el, +d.el2);
        });
        $('panel-body').addEventListener('keydown', (e) => {
            if (!e.target.closest('[role="button"]') || (e.key !== 'Enter' && e.key !== ' ')) return;
            if (this._go(e.target)) e.preventDefault();
        });
    },

    // A row that opens an economy, a group or a region
    _go(target) {
        const el = target.closest('[data-iso], [data-group], [data-region]');
        if (!el) return false;
        if (el.dataset.iso) this.onSelect(el.dataset.iso);
        else if (el.dataset.group) this.onGroup?.(el.dataset.group);
        else this.onRegion?.(el.dataset.region);
        return true;
    },

    // The economy's trend needs every year's totals: fetched once (shared with the time line), then drawn
    loadTrend() {
        if (STATE.trend) return;
        Data.loadTrend().then(() => this.render(STATE.focusedIso));
    },

    render(iso) {
        const body = $('panel-body');
        const activeShortcut = document.activeElement?.dataset.profileSection;
        // a new economy opens on its trade trend, or on Trade Access when it was picked from an economics view
        if (this.iso !== iso) {
            const access = iso && (STATE.tab === 'compare' ? STATE.compareChart === 'gravity' : STATE.lens === 'flows' && STATE.flowMap !== 'hhi');
            this.section = iso ? (access ? 'access' : 'trend') : null;
            body.scrollTop = 0;
        }
        this.iso = iso;
        $('insight-panel').classList.toggle('scope', !iso);
        const close = $('panel-close-btn');
        close.classList.toggle('hidden', !iso && STATE.region === 'Global' && !STATE.group);
        const what = iso ? 'Close the economy' : STATE.group ? 'Clear the group' : 'Clear region';
        close.setAttribute('aria-label', what);
        close.title = iso ? 'Close the economy (Esc)' : what;
        if (!iso) {
            if (this.scopeKey !== (STATE.group || STATE.region)) { this.scopeKey = STATE.group || STATE.region; this.allMembers = false; }
            if (STATE.group && Groups.get(STATE.group)) this.renderGroup(Groups.get(STATE.group));
            else this.renderScope();
            return;
        }
        const c = STATE.countries[iso] || { name: iso };
        $('panel-country-name').textContent = c.name;
        $('panel-country-meta').textContent = [c.region, STATE.year].filter(Boolean).join(' | ');

        const w = STATE.water[iso];
        const hasWaterEstimate = Number.isFinite(w?.without);
        const sections = hasWaterEstimate ? profileSections : profileSections.filter(({ id }) => id !== 'water');
        if (!hasWaterEstimate && this.section === 'water') this.section = 'trend';
        const idx = Data.productIndices();
        const mfn = Data.tariffFor(iso, 'MFN', idx);
        const tot = Data.countryTotals(iso);
        const people = Data.peopleWithout(iso);
        const mirror = STATE.year === CONFIG.defaultYear && tot?.imp ? c.mirror : null;
        this.profile = { iso, c, w, idx, mfn, tot, people, mirror };
        const previousTrade = Data.trendOf(iso, idx)?.find(row => row.y === STATE.year - 1);
        body.innerHTML = `${this._tradeCards(tot, mirror, previousTrade)}${this._tariffFigure(iso, mfn)}
            <div class="profile-shortcuts" role="group" aria-label="Country profile sections">
                ${sections.map(({ id, label, icon }) => `<button type="button" class="profile-shortcut" data-profile-section="${id}"
                    id="profile-shortcut-${id}" aria-controls="profile-detail" aria-expanded="false">
                    <svg class="profile-shortcut-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icon}"/></svg>
                    <span class="profile-shortcut-label">${label}</span>
                    <span class="profile-shortcut-chevron" aria-hidden="true"></span>
                </button>`).join('')}
            </div>
            <section id="profile-detail" class="profile-detail" hidden></section>`;
        this.renderDetail();
        if (activeShortcut) $(`profile-shortcut-${activeShortcut}`)?.focus({ preventScroll: true });
    },

    renderDetail() {
        const { iso, idx, tot, mirror, mfn } = this.profile;
        const detail = $('profile-detail');
        for (const button of $('panel-body').querySelectorAll('[data-profile-section]')) {
            button.setAttribute('aria-expanded', String(button.dataset.profileSection === this.section));
        }
        detail.hidden = !this.section;
        if (!this.section) { detail.replaceChildren(); detail.removeAttribute('aria-labelledby'); return; }
        detail.setAttribute('aria-labelledby', `profile-shortcut-${this.section}`);
        const contents = {
            trend: () => this._trend(iso, idx, mirror),
            technology: () => this._groupBars(iso),
            hs: () => this._hsTable(iso),
            duties: () => this._importDuties(iso, tot),
            comparison: () => this._compare(iso, mfn),
            water: () => this._waterAccess(this.profile),
            access: () => this._access(iso, tot, mfn),
        };
        detail.innerHTML = contents[this.section]() || '<p class="si-note">No data available for this selection.</p>';
    },

    // The world or the region: what it imports and pays, and the economies that lead each ranking (each row opens its profile)
    renderScope() {
        const where = STATE.region === 'Global' ? 'World' : STATE.region;
        $('panel-country-name').textContent = where;
        $('panel-country-meta').textContent = STATE.year;
        const flows = STATE.allFlows.filter(d => Data.inScope(d.importer) && (STATE.region === 'Global' || Data.inScope(d.exporter)));
        const imp = d3.sum(flows, d => d.value);
        const tot = STATE.region === 'Global' ? Data.importerTotals() : Data.importerStats(flows);
        const payers = Object.entries(tot).sort((a, b) => b[1].duty - a[1].duty);
        const duty = d3.sum(payers, ([, t]) => t.duty);
        const covered = d3.sum(payers, ([, t]) => t.value);
        const highDuty = Data.dutyHighNeed(flows);
        const showReference = STATE.year === 2024;
        const tariffs = showReference ? Object.entries(STATE.tariffView).filter(([iso]) => Data.inScope(iso)).sort((a, b) => b[1].value - a[1].value) : [];
        const exp = d3.rollups(flows, v => d3.sum(v, d => d.value), d => d.exporter).sort((a, b) => b[1] - a[1]);
        const dutyNote = duty > 0 ? `<p class="profile-need-duty"><strong id="panel-duty-high">${fmtUSD(highDuty)}</strong> (${Math.round(highDuty / duty * 100)}%) of estimated duties in highest-need economies</p>` : '';
        const cards = [
            { cls: 'imports', value: fmtUSD(imp), label: 'Total imports', sub: STATE.region === 'Global' ? 'All trading partners' : `Within ${where}` },
            { cls: 'duty', id: 'panel-duty', value: covered ? fmtUSD(duty) : '—', label: 'Estimated MFN duties',
                sub: covered ? `${(duty / covered * 100).toFixed(2)} per $100 of covered imports` : '' },
        ];
        if (showReference) cards.push({
            cls: 'hi', id: 'panel-median-tariff',
            value: fmtPct(d3.median(Data.units(tariffs.map(([iso, t]) => ({ iso, tariff: t.value }))), u => u.tariff)),
            label: 'Median MFN tariff', sub: 'Latest available rates',
        }, {
            cls: 'need', value: fmtPeople(Data.peopleWithoutSum(Object.keys(STATE.water).filter(iso => Data.inScope(iso)))),
            label: 'Without safe drinking water', title: 'People without safely managed drinking water', sub: '2024 · WHO/UNICEF JMP',
        });
        const isWorld = STATE.region === 'Global';
        const comparison = showReference ? this._needComparison(isWorld, dutyNote) : '';
        const facts = STATE.lens === 'flows' && isWorld ? this._flowFacts(new Set(Object.keys(STATE.water).filter(iso => (Data.needOf(iso) ?? -1) >= Data.highNeedThreshold())), 'the highest-need economies') : '';
        let html = facts + (isWorld ? comparison + this._metricCards(cards)
            : this._metricCards(cards) + (comparison ? `<section class="profile-summary">${comparison}</section>` : ''));
        if (!comparison) html += dutyNote;
        const list = (title, rows, fmt, color, detail) => `<div class="si-section"><div class="si-label">${title}</div><div class="si-partners">
            ${rows.slice(0, 6).map(([iso, v], i) => {
                const flag = countryFlagUrl(iso);
                const width = rows[0][1] > 0 ? v / rows[0][1] * 100 : 0;
                return `<div class="si-partner-row row rank" data-iso="${iso}" role="button" tabindex="0" style="--c:${color(v)}" title="Open ${Data.name(iso)}">
                    <span class="bar"><i style="width:${width.toFixed(1)}%"></i></span>
                    <span class="rk">${i + 1}</span>
                    <span class="nm">${flag ? `<img class="rank-flag" src="${flag}" alt="" loading="lazy">` : ''}<span>${Data.name(iso)}</span></span>
                    <span class="vl"><strong>${fmt(v)}</strong>${detail ? `<small>(${detail(v, iso)})</small>` : ''} </span></div>`;
            }).join('')}
            </div></div>`;
        if (showReference) html += list('Highest MFN tariffs', tariffs.map(([iso, t]) => [iso, t.value]), (v) => fmtPct(v), tariffMapColor);
        html += list('Largest duty payers', payers.map(([iso, t]) => [iso, t.duty]), fmtUSD, () => '#b36d1f', (v, iso) => tot[iso].value ? `${(v / tot[iso].value * 100).toFixed(2)} per $100` : '—');
        html += list('Largest suppliers', exp, fmtUSD, () => '#398570', v => `${(v / imp * 100).toFixed(0)}%`);
        html += this._scopeBreakdown();
        html += `<div class="si-foot">Select an economy on the map, in a chart, in a list or in the location dropdown to open its profile.</div>`;
        $('panel-body').innerHTML = html;
    },

    // Trade flows: what the data say about a set of importers (the highest-need economies for the world, else a group's members)
    _flowFacts(members, who) {
        const f = Data.flowFacts(members);
        if (!f) return '';
        const eq = (h) => (1 / h).toFixed(1);
        return `<section class="facts-box"><h3>What the data say <span>${STATE.year} · ${Data.productLabel().replace(/ \(\d+ HS codes\)$/, '').toLowerCase()}</span>
            <button type="button" class="btn-line facts-copy" data-copy-facts title="Copy these sentences with their source">Copy</button></h3><ul>
            <li>Developing economies supply <b>${Math.round(f.southShare * 100)}%</b> of ${who}${who.endsWith('s') ? '’' : '’s'} imports; ${Data.name(f.top)} alone <b>${Math.round(f.topShare * 100)}%</b>.</li>
            <li><b>${f.over50}</b> of the ${f.n} with enough trade to measure buy over half from a single supplier.</li>
            <li>Their median supplier concentration is <b>${f.medianHHI.toFixed(2)}</b> (like buying from ${eq(f.medianHHI)} equal suppliers), against ${f.medianAll.toFixed(2)} for all importers.</li>
        </ul></section>`;
    },

    // The world broken down by region and by economic group; a region by its subregions. Each row opens what it names.
    _scopeBreakdown() {
        const stats = (members) => Data.groupStats(members);
        if (STATE.region === 'Global') {
            const regions = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania']
                .map(r => ({ region: r, name: r, n: Groups.region(r).size, s: stats(Groups.region(r)) }));
            const groups = Groups.status().map(g => ({ group: g.id, name: g.label, n: g.members.size, s: stats(g.members) }));
            return this._breakdown('Breakdown by region', regions, 'Region') + this._breakdown('Breakdown by economic group', groups, 'Group');
        }
        const subs = Groups.subregions(STATE.region).map(g => ({ group: g.id, name: g.label, n: g.members.size, s: stats(g.members) }));
        return subs.length > 1 ? this._breakdown(`${STATE.region} by subregion`, subs, 'Subregion') : '';
    },

    // An economic group (src/groups.js): its members' trade, duties, tariffs and people without safe water, broken down by
    // region (a status group) and member by member; the members stand out on the map and Trade flows draws routes into them
    renderGroup(g) {
        const s = Data.groupStats(g.members);
        const world = d3.sum(STATE.allFlows, d => d.value);
        $('panel-country-name').textContent = g.label;
        $('panel-country-meta').textContent = `${g.members.size} economies${g.region ? ` · ${g.region}` : ''} | ${STATE.year}`;
        const showReference = STATE.year === CONFIG.defaultYear;
        const eu = [...g.members].filter(iso => STATE.countries[iso]?.eu).length > 1;
        const cards = [
            { cls: 'imports', label: 'Imports', value: fmtUSD(s.imp), id: 'panel-group-imp',
                sub: s.imp && world ? `${(s.imp / world * 100).toFixed(1)}% of world imports · ${Math.round((s.imp - s.inside) / s.imp * 100)}% from outside the group` : '' },
            { cls: 'exports', label: 'Exports', value: fmtUSD(s.exp) },
            { cls: 'duty', label: 'Estimated MFN duties', value: s.covered ? fmtUSD(s.duty) : '—',
                sub: s.covered ? `${(s.duty / s.covered * 100).toFixed(2)} per $100 of covered imports` : '' },
        ];
        if (showReference) cards.push({ cls: 'hi', label: 'Median MFN tariff', id: 'panel-group-tariff', value: fmtPct(s.medianTariff),
            sub: eu ? 'Latest available rates · the EU counted once' : 'Latest available rates' },
        { cls: 'need', label: 'Without safe drinking water', value: s.people ? fmtPeople(s.people) : '—',
            title: 'People without safely managed drinking water', sub: '2024 · WHO/UNICEF JMP' });
        let html = (g.note ? `<p class="profile-group-note">${g.note}.</p>` : '') + (STATE.lens === 'flows' ? this._flowFacts(g.members, g.who) : '') + this._metricCards(cards);
        if (g.kind === 'status') {
            const regions = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'].map(r => {
                const m = new Set([...g.members].filter(iso => STATE.countries[iso]?.region === r));
                return { name: r, n: m.size, s: Data.groupStats(m) };
            }).filter(r => r.n);
            if (regions.length > 1) html += this._breakdown(`${g.head} by region`, regions, 'Region');
        }
        const members = [...g.members].map(iso => ({ iso, name: Data.name(iso), flag: countryFlagUrl(iso),
            s: { imp: s.byMember[iso]?.imp || 0, medianTariff: STATE.tariffView[iso]?.value, people: Data.peopleWithout(iso) } }))
            .sort((a, b) => b.s.imp - a.s.imp || a.name.localeCompare(b.name));
        const shown = this.allMembers ? members : members.slice(0, 10);
        html += this._breakdown('Members by imports', shown, 'Economy', 'MFN tariff');
        if (members.length > 10) html += `<button type="button" class="gb-more">${this.allMembers ? 'Show the 10 largest importers' : `Show all ${members.length} members`}</button>`;
        const sup = Object.entries(s.suppliers).sort((a, b) => b[1] - a[1]).slice(0, 6);
        if (sup.length) {
            html += `<div class="si-section"><div class="si-label">Largest suppliers to ${g.short || 'the group'}</div><div class="si-partners">
                ${sup.map(([iso, v], i) => `<div class="si-partner-row row rank" data-iso="${iso}" role="button" tabindex="0" style="--c:#398570" title="Open ${Data.name(iso)}">
                    <span class="bar"><i style="width:${(v / sup[0][1] * 100).toFixed(1)}%"></i></span><span class="rk">${i + 1}</span>
                    <span class="nm">${countryFlagUrl(iso) ? `<img class="rank-flag" src="${countryFlagUrl(iso)}" alt="" loading="lazy">` : ''}<span>${Data.name(iso)}</span></span>
                    <span class="vl"><strong>${fmtUSD(v)}</strong><small>(${(v / s.imp * 100).toFixed(0)}%${g.members.has(iso) ? ', member' : ''})</small></span></div>`).join('')}
            </div></div>`;
        }
        html += this._groupSim(g, s);
        html += `<div class="si-foot">Totals add up the members' trade with all partners, trade between members included. Duties: MFN rates on actual trade, an upper bound.</div>`;
        $('panel-body').innerHTML = html;
    },

    // A group's tariff simulator (experimental): every member cuts its MFN tariff on the goods by the same share; imports from
    // suppliers that pay the MFN rate respond with the gravity model's elasticity, member by member, and add up
    _groupSim(g, s) {
        if (!STATE.econ) {
            Data.loadEconomics().then(() => { if (STATE.group === g.id && !STATE.focusedIso) this.render(null); });
            return '';
        }
        const el = STATE.econ.gravity.elasticity.panel ?? STATE.econ.gravity.elasticity.used;
        this.groupSimEl2 = STATE.econ.gravity.elasticity.used;
        const eu = new Set(Object.keys(STATE.countries).filter(iso => STATE.countries[iso].eu));
        const hit = {};
        for (const f of STATE.allFlows) {
            if (!g.members.has(f.importer)) continue;
            const r = (hit[f.importer] ||= { all: 0, mfn: 0 });
            r.all += f.value;
            if (!(eu.has(f.importer) && eu.has(f.exporter))) r.mfn += f.value;
        }
        this.groupSim = [...g.members].map(iso => ({ iso, t: STATE.tariffView[iso]?.value, imp: hit[iso]?.mfn || 0, duty: s.byMember[iso]?.duty || 0 }))
            .filter(m => m.t > 0 && m.imp > 0);
        if (!this.groupSim.length) return '';
        this.groupSimEl = el;
        return `<div class="acc-sim grp-sim"><h4>If every member cut its MFN tariff on these goods <span class="lg-exp">Experimental</span></h4>
            <label for="sim-cut">Cut: <strong id="sim-c">0%</strong> of each member's tariff</label>
            <input id="sim-cut" type="range" min="0" max="100" step="5" value="0" aria-describedby="sim-gout">
            <div id="sim-gout" class="acc-out" aria-live="polite">${this._groupSimOut(0)}</div>
            <p class="acc-note">${this.groupSim.length} members with a tariff and imports paying it. Partial equilibrium, the tariff elasticity estimated within economies over 2012–2024 (${el.toFixed(2).replace('-', '−')}; the range uses the 2024 cross-section estimate, ${this.groupSimEl2.toFixed(2).replace('-', '−')}); prices abroad and preferences held fixed. An illustration, not a forecast.</p></div>`;
    },

    _groupSimOut(cut) {
        const el = this.groupSimEl, c = cut / 100;
        let dImp = 0, duty0 = 0, duty1 = 0, dImp2 = 0;
        const gains = [];
        for (const m of this.groupSim) {
            const f = ((1 + m.t * (1 - c) / 100) / (1 + m.t / 100)) ** el;
            const d = m.imp * (f - 1);
            dImp += d; duty0 += m.duty; duty1 += m.duty * (1 - c) * f;
            dImp2 += m.imp * (((1 + m.t * (1 - c) / 100) / (1 + m.t / 100)) ** this.groupSimEl2 - 1);
            gains.push([m.iso, d]);
        }
        const top = gains.sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, d]) => d > 0);
        const sign = (v) => (v >= 0 ? '+' : '−');
        return `<div><span>Imports</span><strong>${sign(dImp)}${fmtUSD(Math.abs(dImp))}</strong><small>${top.length ? `most in ${top.map(([iso]) => Data.name(iso)).join(', ')}` : 'no change'}</small></div>
            <div><span>Estimated duty revenue</span><strong>${fmtUSD(duty1)}</strong><small>${sign(duty1 - duty0)}${fmtUSD(Math.abs(duty1 - duty0))} from ${fmtUSD(duty0)}</small></div>
            ${c > 0 ? `<p class="acc-range">With the cross-section estimate: imports ${sign(dImp2)}${fmtUSD(Math.abs(dImp2))}.</p>` : ''}`;
    },

    // A breakdown table: [{ name, n?, flag?, iso | group | region (what a click opens), s: { imp, medianTariff, people } }]
    _breakdown(title, rows, first, tariffHead = 'Median MFN tariff') {
        if (!rows.length) return '';
        const showRef = STATE.year === CONFIG.defaultYear;
        const max = d3.max(rows, r => r.s.imp) || 1;
        const attr = (r) => r.iso ? `data-iso="${r.iso}"` : r.group ? `data-group="${r.group}"` : r.region ? `data-region="${r.region}"` : '';
        const body = rows.map(r => {
            const a = attr(r);
            const t = r.s.medianTariff;
            return `<tr${a ? ` ${a} role="button" tabindex="0" title="Open ${r.name}"` : ''}>
                <th scope="row"><span class="bd-name">${r.flag ? `<img class="rank-flag" src="${r.flag}" alt="" loading="lazy">` : ''}<span>${r.name}</span>${r.n ? `<small>${r.n}</small>` : ''}</span></th>
                <td class="bd-imp"><i style="width:${(r.s.imp / max * 100).toFixed(1)}%"></i><span>${fmtUSD(r.s.imp)}</span></td>
                ${showRef ? `<td class="bd-t"${t != null ? ` style="--t:${tariffMapColor(t)}"` : ''}>${fmtPct(t)}</td><td>${r.s.people ? fmtPeople(r.s.people) : '—'}</td>` : ''}</tr>`;
        }).join('');
        return `<div class="si-section bd"><div class="si-label">${title}</div>
            <table class="bd-table"><thead><tr><th scope="col">${first}</th><th scope="col">Imports ${STATE.year}</th>
            ${showRef ? `<th scope="col">${tariffHead}</th><th scope="col" title="People without safely managed drinking water">No safe water</th>` : ''}</tr></thead>
            <tbody>${body}</tbody></table></div>`;
    },

    _summary(title, items, detail = '') {
        return `<section class="profile-summary"><h3>${title}</h3>${this._facts(items)}${detail}</section>`;
    },

    _needComparison(featured, dutyNote) {
        const q = Data.needTariffQuartiles();
        if (!q) return '';
        if (featured) {
            const max = Math.max(q.highMedian, q.lowMedian, 1);
            const row = (id, caption, value, tone) => `<div class="profile-compare-row ${tone}">
                <span>${caption}</span>
                <div class="profile-compare-meter"><span aria-hidden="true" style="--bar-share:${value / max}"></span>
                    <strong id="${id}">${fmtPct(value)}</strong></div>
            </div>`;
            return `<section class="profile-comparison profile-comparison-featured">
                ${q.lowMedian > 0.05 && q.highMedian > q.lowMedian ? `<div class="profile-compare-ratio">
                    <strong id="panel-tariff-gap">${(q.highMedian / q.lowMedian).toFixed(1)}×</strong><span>as high</span></div>` : ''}
                <div class="profile-compare-detail">
                    <h3 class="profile-comparison-label">Median MFN tariffs</h3>
                    <div class="profile-comparison-note">By access to safely managed drinking water</div>
                    ${row('panel-need-high', 'Lowest-access quarter', q.highMedian, 'low-access')}
                    ${row('panel-need-low', 'Highest-access quarter', q.lowMedian, 'high-access')}
                </div>
                ${dutyNote}
            </section>`;
        }
        const ratio = q.lowMedian > 0.05 && q.highMedian > q.lowMedian
            ? ` · <span id="panel-tariff-gap">${(q.highMedian / q.lowMedian).toFixed(1)}×</span> as high` : '';
        return `<div class="profile-comparison">
            <span class="profile-comparison-label">Median tariff by safe-water access</span>
            <div class="profile-comparison-values">
                <span><strong id="panel-need-high">${fmtPct(q.highMedian)}</strong> Scarcest</span>
                <span><strong id="panel-need-low">${fmtPct(q.lowMedian)}</strong> Most available</span>
            </div>
            <span class="profile-comparison-note">Comparing the highest- and lowest-need quarters${ratio}</span>
            ${dutyNote}
        </div>`;
    },

    // Key figures: a ledger of two columns ruled by hairlines; the figure is the emphasis, its words under it
    _facts(items) {
        return `<div class="facts">${items.map(i => `<div class="fact ${i.cls || ''}">
            <div class="v"${i.id ? ` id="${i.id}"` : ''}>${i.value}</div><div class="l">${i.label}</div>${i.sub ? `<div class="s">${i.sub}</div>` : ''}</div>`).join('')}</div>`;
    },

    _tariffFigure(iso, mfn) {
        const units = Data.units(Object.entries(STATE.tariffView).map(([key, tariff]) => ({ iso: key, tariff: tariff.value })));
        const unit = units.find(u => u.iso === iso || u.members?.includes(iso));
        const rank = rankOf(units.map(u => u.tariff), unit?.tariff);
        return `<section class="profile-summary profile-tariff-figure">
            <div class="profile-tariff-heading"><h3>MFN tariff</h3>${mfn ? `<span>Latest · ${mfn.year}</span>` : ''}</div>
            <div class="profile-figure-value">${mfn ? fmtPct(mfn.value) : '—'}</div>
            ${rank ? `<p class="profile-figure-rank" title="EU counted once"><strong>${rank.tied ? 'Tied ' : ''}${ordinal(rank.position)} highest</strong> of ${rank.total} worldwide</p>` : ''}
            ${!mfn ? '<p class="profile-figure-rank">No tariff data for the selected goods</p>' : ''}
        </section>`;
    },

    _waterAccess({ c, w, mfn, people }) {
        const rank = rankOf(Object.values(STATE.water).map(v => v.without), w?.without);
        const rankLabel = rank ? `${rank.tied ? 'Tied ' : ''}${ordinal(rank.position)} largest gap of ${rank.total} economies worldwide` : '';
        const q = Data.needTariffQuartiles();
        let tag = '';
        if (q && w && w.without >= q.q3) {
            tag = mfn?.value >= q.highMedian ? '<span class="si-flag">High need · high tariff</span>'
                : '<span class="si-flag si-flag-soft">High need</span>';
        }
        const groups = [c.dev ? (c.dev === 'north' ? 'Developed' : 'Developing') : '', c.ldc ? 'Least developed country' : '',
            c.sids ? 'Small island developing state' : ''].filter(Boolean);
        return this._summary('Safe Water Access', [
            { cls: 'need fact-wide', value: w ? fmtPct(w.without) : '—', label: 'Without safely managed drinking water',
                sub: w ? `${people != null ? `${fmtPeople(people)} people · ` : ''}WHO/UNICEF JMP ${w.year || 2024}` : 'WHO/UNICEF JMP has no estimate' },
        ], `${rankLabel || tag ? `<div class="profile-need-rank">${rankLabel}${tag}</div>` : ''}`) +
            (groups.length ? `<p class="si-note">${groups.join(' · ')}</p>` : '');
    },

    _groupBars(iso) {
        const groups = [{ id: 'all', label: `All ${STATE.products.hs.length} goods`, codes: STATE.products.hs }, ...STATE.products.groups];
        const rows = groups.map(g => {
            const idx = g.codes.map(c => STATE.products.hs.indexOf(c));
            const m = Data.tariffFor(iso, 'MFN', idx);
            return { g, m: m?.value };
        });
        const max = Math.max(CONFIG.tariff.guides[1], d3.max(rows, r => r.m ?? 0) || 0);
        const active = STATE.product;
        return `<div class="si-section">
            <div class="si-label">MFN tariffs by technology</div>
            ${rows.map(r => `<div class="gb-row${(active === r.g.id || (active === 'all' && r.g.id === 'all')) ? ' active' : ''}">
                <div class="gb-name">${r.g.label}</div>
                <div class="gb-bars"><div class="gb-line">${tariffBar(r.m, max)}</div></div>
            </div>`).join('')}
        </div>`;
    },

    // Is this tariff high? The economy against the medians of the groups a delegate would compare it with
    // (each median counts the EU once, as everywhere across economies)
    _compare(iso, t) {
        if (!t) return '';
        const view = STATE.tariffView;
        const med = (isos) => {
            const u = Data.units(isos.filter(i => view[i]).map(i => ({ iso: i, tariff: view[i].value })));
            return u.length >= 3 ? d3.median(u, x => x.tariff) : null;
        };
        const all = Object.keys(view);
        const q3 = Data.highNeedThreshold(), region = Data.region(iso);
        const rows = [
            [Data.name(iso), t.value, true],
            [`${region} (median)`, region !== 'Other' ? med(all.filter(i => Data.region(i) === region)) : null],
            ['Highest-need economies (median)', med(all.filter(i => (Data.needOf(i) ?? -1) >= q3))],
            ['Least developed countries (median)', med(all.filter(i => STATE.countries[i]?.ldc))],
            ['World (median)', TARIFF_SCALE.median],
        ].filter(r => r[1] != null);
        const max = Math.max(CONFIG.tariff.guides[1], d3.max(rows, r => r[1]));
        return `<div class="si-section">
            <div class="si-label">MFN tariff compared</div>
            ${rows.map(([name, v, own]) => `<div class="gb-row${own ? ' active' : ''}">
                <div class="gb-name">${name}</div>
                <div class="gb-bars"><div class="gb-line">${tariffBar(v, max)}</div></div>
            </div>`).join('')}
            <div class="si-note">${Data.productLabel()}, simple averages; each median counts the EU once.</div>
        </div>`;
    },

    _tradeCards(tot, mirror, previousTrade) {
        return this._metricCards([
            { cls: 'imports', label: 'Imports', value: tot ? fmtUSD(tot.imp) : '—',
                change: tradeYoY(tot?.imp, previousTrade?.imp), sub: mirror >= 0.1 ? 'Includes mirror data' : '' },
            { cls: 'exports', label: 'Exports', value: tot ? fmtUSD(tot.exp) : '—', change: tradeYoY(tot?.exp, previousTrade?.exp) },
        ]);
    },

    _metricCards(items) {
        return `<div class="profile-trade-cards">${items.map(({ cls, label, value, id, sub, change, title }) => `
            <section class="profile-summary profile-trade-card ${cls}">
                <h3${title ? ` title="${title}"` : ''}>${label}</h3>
                <div class="profile-metric-line">
                    <div class="profile-figure-value"${id ? ` id="${id}"` : ''}>${value}</div>
                    ${change ? `<span class="profile-trade-note" title="Year over year">(<strong class="profile-yoy ${change.direction}">${change.label}</strong>) YoY</span>` : ''}
                </div>
                ${sub ? `<span class="profile-trade-note">${sub}</span>` : ''}
            </section>`).join('')}</div>`;
    },

    _trend(iso, idx, mirror) {
        const years = CONFIG.years;
        const series = Data.trendOf(iso, idx);
        if (!series) {
            return `<div class="si-section"><div class="si-label">Imports &amp; exports ${years[0]}–${years[years.length - 1]}</div><div class="si-loading">Loading trend…</div></div>`;
        }
        const W = 320, H = 132, left = 47, right = W - 17, bottom = H - 24, top = 10;
        const max = d3.max(series, s => Math.max(s.imp, s.exp)) || 0;
        const x = d3.scalePoint().domain(years).range([left, right]);
        const y = d3.scaleLinear().domain([0, max || 1]).range([bottom, top]).nice(2);
        const line = (key) => d3.line().curve(d3.curveMonotoneX).x(s => x(s.y)).y(s => y(s[key]))(series);
        const area = (key) => d3.area().curve(d3.curveMonotoneX).x(s => x(s.y)).y0(bottom).y1(s => y(s[key]))(series);
        const cur = series.find(s => s.y === STATE.year);
        const labels = years.filter((_, i) => i % 5 === 0 || i === years.length - 1);
        const note = mirror >= 0.1
            ? `<div class="si-caveat">${mirror >= 0.995 ? 'All' : `${Math.round(mirror * 100)}%`} of these imports are known only from the exporters' reports
                (mirror data, valued FOB): ${Data.name(iso)} has not reported ${mirror >= 0.995 ? 'them' : 'all of them'} to UN Comtrade for ${STATE.year}.</div>` : '';
        return `<div class="si-section si-trend-section">
            <div class="si-label">Imports &amp; exports ${years[0]}–${years[years.length - 1]}</div>
            <div class="si-trend-legend">
                <div class="trend-imports"><span>Imports</span>${cur ? `<strong>${fmtUSD(cur.imp)}</strong>` : ''}</div>
                <div class="trend-exports"><span>Exports</span>${cur ? `<strong>${fmtUSD(cur.exp)}</strong>` : ''}</div>
                ${cur ? `<span class="si-trend-year">${cur.y}</span>` : ''}
            </div>
            <svg class="si-trend" viewBox="0 0 ${W} ${H}" width="100%" role="img"
                aria-label="Annual imports and exports in US dollars from ${years[0]} to ${years[years.length - 1]}">
                <defs>
                    <linearGradient id="profile-trend-import-fill" class="trend-imports" x2="0" y2="1">
                        <stop offset="0" stop-opacity=".20"/><stop offset="1" stop-opacity=".025"/>
                    </linearGradient>
                    <linearGradient id="profile-trend-export-fill" class="trend-exports" x2="0" y2="1">
                        <stop offset="0" stop-opacity=".16"/><stop offset="1" stop-opacity=".025"/>
                    </linearGradient>
                </defs>
                ${(max ? y.ticks(2) : [0]).map(value => `<line class="trend-axis" x1="${left}" x2="${right}" y1="${y(value)}" y2="${y(value)}"/>
                    <text x="${left - 7}" y="${y(value)}" text-anchor="end" dominant-baseline="central">${fmtUSD(value)}</text>`).join('')}
                <path d="${area('imp')}" fill="url(#profile-trend-import-fill)"/>
                <path d="${area('exp')}" fill="url(#profile-trend-export-fill)"/>
                ${cur ? `<line class="trend-year-guide" x1="${x(cur.y)}" x2="${x(cur.y)}" y1="${top}" y2="${bottom}"/>` : ''}
                <path class="trend-line trend-imports" d="${line('imp')}"/>
                <path class="trend-line trend-exports" d="${line('exp')}"/>
                ${cur ? `<circle class="trend-marker trend-imports" cx="${x(cur.y)}" cy="${y(cur.imp)}" r="4.5"/>
                <path class="trend-marker trend-exports" transform="translate(${x(cur.y)} ${y(cur.exp)})" d="M0,-3.5 3.5,0 0,3.5 -3.5,0Z"/>` : ''}
                ${labels.map(year => `<text x="${x(year)}" y="${H - 7}" text-anchor="middle"${year === cur?.y ? ' class="trend-current-year"' : ''}>${year}</text>`).join('')}
            </svg>
            ${note}
        </div>`;
    },

    // Trade access (experimental): four measures of how readily the economy buys the goods, each against the world and its
    // region, and what a lower MFN tariff might do to its imports and duty revenue (partial equilibrium, the gravity model's
    // tariff elasticity). Needs economics.json, fetched the first time.
    _access(iso, tot, mfn) {
        if (!STATE.econ) {
            Data.loadEconomics().then(() => { if (this.section === 'access' && this.iso === iso) this.renderDetail(); });
            return '<p class="si-note">Loading…</p>';
        }
        const c = STATE.countries[iso] || {};
        const peers = (vals) => {
            const all = Object.entries(vals).filter(([k]) => k[0] !== '_');
            const region = all.filter(([k]) => STATE.countries[k]?.region === c.region).map(([, x]) => x.v);
            const mine = vals[iso]?.v;
            const rank = mine == null ? null : 1 + all.filter(([, x]) => x.v > mine).length;
            return { mine, rank, n: all.length, median: d3.median(all, ([, x]) => x.v), region: region.length > 2 ? d3.median(region) : null };
        };
        const row = (label, x, fmt, note, extra = '') => `<div class="acc-row">
            <div class="acc-head"><span>${label}</span><strong>${x.mine == null ? '—' : fmt(x.mine)}</strong></div>
            ${x.mine == null ? '<p class="si-note">No data for this economy.</p>' : `<div class="acc-ref">${x.rank} of ${x.n} (highest first) · median economy ${fmt(x.median)}${x.region != null ? ` · ${c.region} median ${fmt(x.region)}` : ''}</div>`}
            <p class="acc-note">${note}</p>${extra}</div>`;
        const int = Data.intensity(), sp = Data.specialisation(), hhi = Data.hhi(), pot = Data.potential();
        const h = hhi[iso];
        const top3 = tot ? Object.entries(tot.suppliers).sort((a, b) => b[1] - a[1]).slice(0, 3) : [];
        const g = STATE.econ.gravity, el = g.elasticity.panel ?? g.elasticity.used, el2 = g.elasticity.used;
        let html = `<p class="acc-lead">How readily ${Data.name(iso)} buys the equipment, set against its size, its trade and a model.
            <span class="lg-exp">Experimental</span></p>`;
        html += row('Imports per $1,000 of GDP', peers(int), v => `$${v.toFixed(2)}`,
            int[iso] ? `${fmtUSD(int[iso].imp)} of imports in ${STATE.year} against a GDP of ${fmtUSD(int[iso].gdp)} (${int[iso].gdpYear}, World Bank).` : 'GDP or imports missing.');
        html += row('Share of all imports, against the world', peers(sp), v => `${v.toFixed(2)}×`,
            sp[iso] ? `These goods are ${(sp[iso].share * 100).toFixed(2)}% of its merchandise imports (${sp[iso].totYear}, UN Comtrade); ${(sp._world * 100).toFixed(2)}% for the world. Many of them also serve industry and mining.` : 'Total imports missing.');
        html += row('Supplier concentration (HHI)', peers(Object.fromEntries(Object.entries(hhi).map(([k, x]) => [k, { v: x.hhi }]))), v => v.toFixed(2),
            h ? `${CONFIG.hhi.labels[Data.hhiBand(h.hhi)]}: like buying from ${h.eq < 10 ? h.eq.toFixed(1) : Math.round(h.eq)} equal suppliers. Largest: ${top3.map(([s, v]) => `${Data.name(s)} ${Math.round(v / tot.imp * 100)}%`).join(', ')}.` : 'Too little trade to measure.');
        html += this._hhiTrendBlock(iso);
        html += row('Imports against a gravity model', peers(pot), v => `${v.toFixed(2)}×`,
            pot[iso] ? `${fmtUSD(pot[iso].actual)} bought in 2024 from the model's ${g.exporters} supplying economies, against ${fmtUSD(pot[iso].predicted)} predicted from its GDP, its distance to them and its tariff (PPML, all 16 goods; below 1 = less than predicted).` : 'Not in the model (no GDP, tariff or imports).');
        // the simulator: the MFN tariff on the goods, down to zero
        const t0 = mfn?.value;
        if (t0 > 0 && tot?.imp) {
            const step = t0 > 5 ? 0.5 : 0.1;
            html += `<div class="acc-sim" data-t0="${t0}" data-imp="${tot.imp}" data-duty="${tot.duty ?? 0}" data-hit="${this._mfnShare(iso, tot)}" data-el="${el}" data-el2="${el2}">
                <h4>If the MFN tariff on these goods were lower</h4>
                <label for="sim-tariff">MFN tariff: <strong id="sim-t">${fmtPct(t0)}</strong> <span class="acc-ref">(now ${fmtPct(t0)})</span></label>
                <input id="sim-tariff" type="range" min="0" max="${t0}" step="${step}" value="${t0}" aria-describedby="sim-out">
                <div id="sim-out" class="acc-out" aria-live="polite">${this._simOut(t0, t0, tot.imp, tot.duty ?? 0, this._mfnShare(iso, tot), el, el2)}</div>
                <p class="acc-note">Partial equilibrium: imports from suppliers that pay the MFN rate respond with the tariff elasticity estimated within economies over 2012–2024 (${el.toFixed(2).replace('-', '−')}, standard error ${(g.elasticity.panel_se ?? g.elasticity.se).toFixed(2)}; the literature finds about −4 to −5); the range uses the 2024 cross-section estimate (${el2.toFixed(2).replace('-', '−')}). Prices abroad, preferences and other policies are held fixed. An illustration, not a forecast.</p>
            </div>`;
        }
        return html;
    },

    // Supplier concentration over time: the HHI and the largest supplier's share, 2010-2024, with who that supplier was
    // at the start and at the end (every year's flows are fetched the first time)
    _hhiTrendBlock(iso) {
        // every year's flows are only fetched on request (the map views load one year at a time)
        if (CONFIG.years.some(y => !STATE.flowsByYear[y])) {
            return `<button type="button" class="btn-line acc-load" data-load-years>Show supplier concentration ${CONFIG.years[0]}–${CONFIG.years.at(-1)}</button>`;
        }
        const rows = Data.hhiTrend(iso);
        if (rows.length < 3) return '';
        const W = 300, H = 110, m = { l: 26, r: 8, t: 8, b: 16 };
        const x = d3.scaleLinear().domain([CONFIG.years[0], CONFIG.years.at(-1)]).range([m.l, W - m.r]);
        const y = d3.scaleLinear().domain([0, 1]).range([H - m.b, m.t]);
        const line = (k) => d3.line().x(r => x(r.y)).y(r => y(r[k]))(rows);
        const first = rows[0], last = rows.at(-1);
        const who = first.top === last.top ? `${Data.name(last.top)} throughout`
            : `${Data.name(first.top)} in ${first.y} (${Math.round(first.topShare * 100)}%), ${Data.name(last.top)} in ${last.y} (${Math.round(last.topShare * 100)}%)`;
        const bands = CONFIG.hhi.bands.map((b, i) => `<rect x="${m.l}" width="${W - m.l - m.r}" y="${y(CONFIG.hhi.bands[i + 1] ?? 1)}" height="${y(b) - y(CONFIG.hhi.bands[i + 1] ?? 1)}" fill="${CONFIG.hhi.colors[i + 1]}" opacity="0.28"/>`).join('');
        return `<div class="acc-trend" role="img" aria-label="Supplier concentration ${first.y}–${last.y}: HHI from ${first.hhi.toFixed(2)} to ${last.hhi.toFixed(2)}, the largest supplier's share from ${Math.round(first.topShare * 100)}% to ${Math.round(last.topShare * 100)}%">
            <svg viewBox="0 0 ${W} ${H}" width="100%" aria-hidden="true">${bands}
                ${[0, 0.5, 1].map(v => `<text x="${m.l - 4}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join('')}
                <text x="${x(first.y)}" y="${H - 3}" text-anchor="start">${first.y}</text><text x="${x(last.y)}" y="${H - 3}" text-anchor="end">${last.y}</text>
                <path d="${line('topShare')}" class="acc-top"/><path d="${line('hhi')}" class="acc-hhi"/></svg>
            <div class="acc-legend"><span><i class="acc-top"></i>Largest supplier's share</span><span><i class="acc-hhi"></i>HHI (shading: its bands)</span></div>
            <p class="acc-note">Largest supplier: ${who}.</p></div>`;
    },

    // Share of the economy's imports that pays its MFN rate (all but intra-EU trade for an EU member)
    _mfnShare(iso, tot) {
        if (!STATE.countries[iso]?.eu || !tot?.imp) return 1;
        const intra = d3.sum(Object.entries(tot.suppliers).filter(([s]) => STATE.countries[s]?.eu), ([, v]) => v);
        return 1 - intra / tot.imp;
    },

    // The simulator's result for tariff t1 (from t0): imports and duty revenue, before and after
    _simOut(t0, t1, imp, duty, hit, el, el2 = el) {
        const run = (e) => {
            const f = ((1 + t1 / 100) / (1 + t0 / 100)) ** e;      // demand shifter of the trade paying the MFN rate
            return { imp1: imp * (1 - hit) + imp * hit * f, duty1: t0 > 0 ? duty * (t1 / t0) * f : 0 };   // HS rates cut in proportion
        };
        const { imp1, duty1 } = run(el), low = run(el2);
        const dImp = imp1 - imp, dDuty = duty1 - duty;
        const sign = (v) => (v >= 0 ? '+' : '−');
        const range = t1 < t0 && el2 !== el ? `<p class="acc-range">Range with the cross-section estimate: imports ${sign(low.imp1 - imp)}${fmtUSD(Math.abs(low.imp1 - imp))}, duty revenue ${fmtUSD(low.duty1)}.</p>` : '';
        return `<div><span>Imports</span><strong>${fmtUSD(imp1)}</strong><small>${sign(dImp)}${fmtUSD(Math.abs(dImp))} (${sign(dImp)}${Math.abs(dImp / imp * 100).toFixed(1)}%)</small></div>
            <div><span>Estimated duty revenue</span><strong>${fmtUSD(duty1)}</strong><small>${sign(dDuty)}${fmtUSD(Math.abs(dDuty))}</small></div>${range}`;
    },

    _importDuties(iso, tot) {
        if (!tot) return '';
        const per = Data.dutyPer100([iso]);
        const worldwide = Data.importerTotals();
        const rank = rankOf(Object.values(worldwide).map(t => t.duty), worldwide[iso]?.duty, 0);
        const suppliers = Object.entries(tot.suppliers).sort((a, b) => b[1] - a[1]);
        const rows = suppliers.map(([supplier, value]) => {
            const duty = tot.duty == null ? null : tot.supplierDuty[supplier];
            return `<tr><th scope="row"><button class="btn-line" type="button" data-iso="${supplier}">${Data.name(supplier)}</button></th>
                <td>${fmtUSD(value)}</td><td>${duty != null ? fmtUSD(duty) : '—'}</td>
                <td>${duty != null ? `$${(duty / value * 100).toFixed(2)}` : '—'}</td></tr>`;
        }).join('');
        const detail = suppliers.length ? `<div class="si-duty-suppliers" tabindex="0" role="region" aria-label="Import duties by supplier">
            <table aria-label="Import duties by supplier">
                <thead><tr><th scope="col">Supplier</th><th scope="col">Imports</th><th scope="col">Est. duty</th><th scope="col">Per $100</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
        <p class="si-note">${suppliers.length} ${suppliers.length === 1 ? 'supplier' : 'suppliers'} ranked by import value.${tot.duty == null ? ' No tariff data available.' : ''}</p>` : '';
        return this._summary(`Import duties in ${STATE.year}`, [
            { cls: 'duty', id: 'panel-duty', value: tot.duty != null ? fmtUSD(tot.duty) : '—', label: 'Estimated import duties at MFN rates',
                sub: rank ? `${rank.tied ? 'Tied ' : ''}${ordinal(rank.position)} highest of ${rank.total} importers with tariff data` : '' },
            { cls: 'duty', value: per ? `$${per.per100.toFixed(2)}` : '—', label: 'Estimated duty per $100 imported' },
        ], detail);
    },

    _hsTable(iso) {
        const { hs, desc } = STATE.products;
        const m = STATE.tariffs[iso]?.MFN?.r || [];
        const raw = STATE.flowsByYear[STATE.year] || [];
        const imp = new Array(hs.length).fill(0), duty = new Array(hs.length).fill(0);
        const rates = Data.rateVector(iso);
        for (const [e, i, vals] of raw) {
            if (i !== iso) continue;
            const free = STATE.countries[e]?.eu && STATE.countries[i]?.eu;
            vals.forEach((v, k) => { imp[k] += v; if (rates && !free) duty[k] += v * rates[k] / 100; });
        }
        const active = new Set(Data.productIndices());
        const rows = hs.map((code, k) => `<tr class="${active.has(k) ? '' : 'muted-row'}">
            <td title="${desc[k]}"><b>${code}</b> <span class="hs-desc">${desc[k]}</span></td>
            <td class="ar">${m[k] != null ? fmtPct(m[k]) : '—'}</td>
            <td class="ar">${imp[k] ? fmtUSD(imp[k]) : '—'}</td>
            <td class="ar">${rates && imp[k] ? fmtUSD(duty[k]) : '—'}</td></tr>`).join('');
        return `<div class="si-section"><div class="si-label">Detail by HS code</div>
            <div class="hs-table-wrap" tabindex="0" role="region" aria-label="HS trade details">
                <table class="hs-table" aria-label="Product tariffs, imports and duties">
                <thead><tr><th scope="col">HS 6</th><th scope="col" class="ar">MFN</th><th scope="col" class="ar" title="Imports ${STATE.year}">Imports</th><th scope="col" class="ar" title="Estimated duty paid ${STATE.year}">Duty</th></tr></thead>
                <tbody>${rows}</tbody>
            </table></div>
            <p class="si-note">${hs.length} goods · ${STATE.year} imports and estimated duties · latest available MFN tariffs</p>
        </div>`;
    },
};

function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// Rank against comparable observations, with equal displayed rates sharing a rank.
function rankOf(values, measure, digits = 1) {
    if (!Number.isFinite(measure)) return null;
    const scale = 10 ** digits;
    const rounded = Math.round(measure * scale);
    let higher = 0, equal = 0;
    for (const value of values) {
        const candidate = Math.round(value * scale);
        if (candidate > rounded) higher++;
        else if (candidate === rounded) equal++;
    }
    return { position: higher + 1, total: values.length, tied: equal > 1 };
}
