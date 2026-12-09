// The profile (right): the world or the region in scope when no economy is selected, else the selected economy.
// Always on screen on a desktop; a sheet on a phone.
import * as d3 from 'd3';
import { CONFIG, STATE, TARIFF_SCALE, tariffColor, tariffMapColor, fmtUSD, fmtDuty, fmtPct, fmtPeople, fmtPerPerson, needImpWords, tradeYoY, ppSpan } from './config.js';
import { Data, exporterSentence, EU_HHI_NOTE, vsAllWords } from './data.js';
import { countryFlagUrl } from './search.js';
import { Groups } from './groups.js';

const $ = (id) => document.getElementById(id);
// People, rounded as the UN reports them: 1.2 billion, 163 million, 0.8 million
const tariffBar = (value, max) => value == null ? '<span class="gb-na">n/a</span>'
    : `<span class="gb-bar" style="width:${(value / max * 100).toFixed(1)}%;background:${tariffColor(value)}"></span><span class="gb-val">${fmtPct(value)}</span>`;

const profileSections = [
    { id: 'trend', label: 'Annual Trade', icon: 'M3 17l5-5 4 3 7-8m-5 0h5v5' },
    { id: 'comparison', label: 'Tariff Comparison', icon: 'M5 19V9m7 10V5m7 14V12' },
    { id: 'technology', label: 'MFN by Technology', icon: 'M4 6h16M4 12h11M4 18h7' },
    { id: 'water', label: 'Safe Water Access', icon: 'M12 3c-2 3-6 7-6 11a6 6 0 0 0 12 0c0-4-4-8-6-11Z' },
    { id: 'hs', label: 'Product Level Data (HS)', icon: 'M7 4h10l3 3v13H4V4h3Zm0 5h10m-10 4h10m-10 4h6' },
    { id: 'duties', label: 'Import Duties', icon: 'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2V3Zm4 7h6m-6 4h6' },
    // experimental only while it carries the experimental measures (CONFIG.showExperimental)
    { id: 'access', label: CONFIG.showExperimental ? 'Trade Access (experimental)' : 'Trade Access', icon: 'M4 18l5-6 4 3 7-9M4 6h4M4 10h2' },
];

export const Panel = {
    init({ onClose, onSelect, onGroup, onRegion, onPair }) {
        this.onSelect = onSelect;
        this.onPair = onPair;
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
                const note = box.querySelector('.facts-note')?.textContent.trim();
                const text = [...lines, ...(note ? [note] : []), `Source: UNCTAD Wastewater Treatment Technology: Trade & Tariff Monitor, based on UN Comtrade (${STATE.year}). ${location.href}`].join('\n');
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
            const pairBtn = e.target.closest('[data-pair-exp]');
            if (pairBtn) { this.onPair?.(pairBtn.dataset.pairExp, pairBtn.dataset.pairImp); return; }
            if (e.target.closest('[data-pair-back]')) { this.onPair?.(null); return; }
            if (this._go(e.target)) return;
            if (e.target.closest('.gb-more')) { this.allMembers = !this.allMembers; this.render(null); }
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
        if (STATE.pair) { this.renderPair(STATE.pair, iso); return; }
        const activeShortcut = document.activeElement?.dataset.profileSection;
        // a new economy opens on its trade trend, or on what the Trade flows land shows: Trade Access for the economics measures,
        // Safe Water Access for imports per person and need and imports (CONFIG.flowMaps[…].profile)
        if (this.iso !== iso) {
            const land = iso && STATE.lens === 'flows' && STATE.flowMap !== 'hhi' ? CONFIG.flowMaps[STATE.flowMap].profile || 'access' : null;
            this.section = iso ? land || 'trend' : null;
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
        const dutyNote = duty > 0 ? `<p class="profile-need-duty"><strong id="panel-duty-high">${fmtDuty(highDuty)}</strong> (${Math.round(highDuty / duty * 100)}%) of these duties in highest-need economies</p>` : '';
        // a region: its figures are the trade within it (both partners in the region), the subregions' table its economies' imports
        // from all partners; the imports card shows the two side by side (the share within = Data.withinRegion)
        const inR = STATE.region === 'Global' ? '' : Data.regionIn(STATE.region);
        const all = inR ? Data.groupStats(Groups.region(STATE.region)).imp : 0;
        const cards = [
            inR ? { cls: 'imports', id: 'panel-imp-within', value: fmtUSD(imp), label: `Imports within ${inR}`,
                sub: all ? `<b id="panel-within-share">${Math.round(imp / all * 100)}%</b> of the ${fmtUSD(all)} its economies import from all partners` : '' }
                : { cls: 'imports', value: fmtUSD(imp), label: 'Total imports', sub: 'All trading partners' },
            { cls: 'duty', id: 'panel-duty', value: covered ? fmtDuty(duty) : '—', label: 'Duties at MFN rates, an upper bound',
                sub: covered ? `${(duty / covered * 100).toFixed(2)} per $100 of covered imports${inR ? ` within ${inR}` : ''}` : '' },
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
        const facts = STATE.lens !== 'flows' ? '' : isWorld
            ? this._flowFacts(new Set(Object.keys(STATE.water).filter(iso => (Data.needOf(iso) ?? -1) >= Data.highNeedThreshold())), 'the highest-need economies', this._withinFact())
            : this._factsBox(this._withinFact());
        // the world's tariff facts: how many economies tax this equipment above their own MFN average for all goods
        const va = isWorld && showReference ? Data.mfnVsAllCount() : null;
        const vsAll = va?.n ? `<p class="profile-need-duty profile-vsall"><strong id="panel-vs-all">${va.above}</strong> of the ${va.n} economies with both rates tax this equipment above their own MFN average for all goods (the EU counted once)</p>` : '';
        let html = facts + (isWorld ? comparison + this._metricCards(cards) + vsAll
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
        html += list(inR ? `Largest duty payers, at MFN rates, on imports within ${inR}` : 'Largest duty payers, at MFN rates', payers.map(([iso, t]) => [iso, t.duty]), fmtDuty, () => '#b36d1f', (v, iso) => tot[iso].value ? `${(v / tot[iso].value * 100).toFixed(2)} per $100` : '—');
        html += list(inR ? `Largest suppliers within ${inR} (share of the imports within)` : 'Largest suppliers', exp, fmtUSD, () => '#398570', v => `${(v / imp * 100).toFixed(0)}%`);
        html += this._scopeBreakdown();
        html += `<div class="si-foot">Select an economy on the map, in a chart, in a list or in the location dropdown to open its profile.</div>`;
        $('panel-body').innerHTML = html;
    },

    // Trade flows: what the data say about a set of importers (the highest-need economies for the world, else a group's members)
    _flowFacts(members, who, extra = '') {
        const f = Data.flowFacts(members);
        if (!f) return extra ? this._factsBox(extra) : '';
        const eq = (h) => (1 / h).toFixed(1), pc = (x) => `${Math.round(x * 100)}%`;
        const enough = `imports of $${CONFIG.hhi.minImports / 1e6} million or more`;
        // supplier concentration: over the importers with enough trade to measure (the EU once), in sentences that hold for
        // none, one (the EU group is one importer) and several
        let conc;
        if (!f.n) conc = `<li>None of them imports enough to measure supplier concentration (${enough}).</li>`;
        else if (f.n === 1) {
            const u = f.units[0];
            conc = `<li>${u.id === 'EU' ? 'Counted as one importer, the EU' : `Only ${Data.nameIn(u.id)} imports enough to measure (${enough}); it`} buys
                <b>${pc(u.topShare)}</b> from its largest supplier, ${Data.nameIn(u.top)}: a supplier concentration of <b>${u.hhi.toFixed(2)}</b>
                (like buying from ${eq(u.hhi)} equal suppliers), against a median of ${f.medianAll.toFixed(2)} for all importers.</li>`;
        } else conc = `<li><b>${f.over50 || 'None'}</b> of the ${f.n} with enough trade to measure (${enough}) ${f.over50 === 1 ? 'buys' : 'buy'} over half from a single supplier.</li>
            <li>Their median supplier concentration is <b>${f.medianHHI.toFixed(2)}</b> (like buying from ${eq(f.medianHHI)} equal suppliers), against ${f.medianAll.toFixed(2)} for all importers.</li>`;
        return this._factsBox(`<li>Developing economies supply <b>${pc(f.southShare)}</b> of the imports of ${who}; ${Data.nameIn(f.top)} alone <b>${pc(f.topShare)}</b>.</li>
            ${conc}${extra}`, 'The EU counts as one supplier and one importer.');
    },

    // "What the data say": a box of sentences (li) with a Copy button and an optional note
    _factsBox(items, note = '') {
        if (!items) return '';
        return `<section class="facts-box"><h3>What the data say <span>${STATE.year} · ${Data.productLabel().replace(/ \(\d+ HS codes\)$/, '').toLowerCase()}</span>
            <button type="button" class="btn-line facts-copy" data-copy-facts title="Copy these sentences with their source">Copy</button></h3><ul>
            ${items}</ul>${note ? `<p class="facts-note">${note}</p>` : ''}</section>`;
    },

    // The share of imports from the importer's own region (the five regions), for the world or the region shown (Data.withinRegion)
    _withinFact() {
        const r = STATE.region, s = Data.withinRegion(r);
        if (s == null) return '';
        const pc = `<b id="panel-within">${Math.round(s * 100)}%</b>`;
        const eu = r === 'Global' || r === 'Europe' ? ' (trade between EU members included)' : '';
        return r === 'Global' ? `<li>${pc} of imports come from an economy in the importer’s own region${eu}.</li>`
            : `<li>${pc} of the imports of ${Data.regionIn(r)} come from an economy in ${Data.regionIn(r)}${eu}.</li>`;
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
        return subs.length > 1 ? this._breakdown(`${STATE.region} by subregion: imports from all partners`, subs, 'Subregion', undefined, 'All imports') : '';
    },

    // An economic group (src/groups.js): its members' trade, duties, tariffs and people without safe water, broken down by
    // region (a status group) and member by member; the members stand out on the map and Trade flows draws routes into them
    renderGroup(g) {
        const s = Data.groupStats(g.members);
        const world = d3.sum(STATE.allFlows, d => d.value);
        $('panel-country-name').textContent = g.label;
        $('panel-country-meta').textContent = `${g.members.size} ${g.members.size === 1 ? 'economy' : 'economies'}${g.region ? ` · ${g.region}` : ''} | ${STATE.year}`;
        const showReference = STATE.year === CONFIG.defaultYear;
        const eu = [...g.members].filter(iso => STATE.countries[iso]?.eu).length > 1;
        const cards = [
            { cls: 'imports', label: 'Imports', value: fmtUSD(s.imp), id: 'panel-group-imp',
                sub: s.imp && world ? `${(s.imp / world * 100).toFixed(1)}% of world imports · ${Math.round((s.imp - s.inside) / s.imp * 100)}% from outside the group` : '' },
            { cls: 'exports', label: 'Exports', value: fmtUSD(s.exp) },
            { cls: 'duty', label: 'Duties at MFN rates, an upper bound', value: s.covered ? fmtDuty(s.duty) : '—',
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
        if (s.covered && s.duty > 0) html += this._noTariffNote(s.duty, 'importers in the member economies');
        html += `<div class="si-foot">Totals add up the members' trade with all partners, trade between members included. Duties: MFN rates on actual trade, an upper bound.</div>`;
        $('panel-body').innerHTML = html;
    },

    // A breakdown table: [{ name, n?, flag?, iso | group | region (what a click opens), s: { imp, medianTariff, people } }]
    _breakdown(title, rows, first, tariffHead = 'Median MFN tariff', impHead = 'Imports') {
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
            <table class="bd-table"><thead><tr><th scope="col">${first}</th><th scope="col">${impHead} ${STATE.year}</th>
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
        // a schedule older than CONFIG.tariffMinYear (tariffs.json MFN_old): shown with its year, used nowhere else
        const old = !mfn && Data.tariffFor(iso, 'MFN_old');
        return `<section class="profile-summary profile-tariff-figure">
            <div class="profile-tariff-heading"><h3>MFN tariff</h3>${mfn || old ? `<span>${mfn ? mfnYearWords(mfn.year) : `MFN rates of ${old.year}`}</span>` : ''}</div>
            <div class="profile-figure-value">${mfn ? fmtPct(mfn.value) : old ? fmtPct(old.value) : '—'}</div>
            ${rank ? `<p class="profile-figure-rank" title="EU counted once"><strong>${rank.tied ? 'Tied ' : ''}${ordinal(rank.position)} highest</strong> of ${rank.total} worldwide</p>` : ''}
            ${old ? `<p class="profile-figure-rank profile-tariff-old" id="panel-tariff-old">Rates of ${old.year}, from before ${CONFIG.tariffMinYear}: not used in comparisons or estimates</p>`
                : !mfn ? '<p class="profile-figure-rank">No tariff data for the selected goods</p>' : ''}
            ${mfn ? this._vsAllGoods(iso) : ''}
        </section>`;
    },

    // The MFN average on these goods against the economy's own MFN average on all goods (World Bank WDI), in one sentence
    _vsAllGoods(iso) {
        const words = vsAllWords(iso);
        return words ? `<p class="profile-figure-vsall">${words}</p>` : '';
    },

    _waterAccess({ iso, c, w, mfn, people }) {
        const rank = rankOf(Object.values(STATE.water).map(v => v.without), w?.without);
        const rankLabel = rank ? `${rank.tied ? 'Tied ' : ''}${ordinal(rank.position)} highest share of ${rank.total} economies` : '';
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
            (groups.length ? `<p class="si-note">${groups.join(' · ')}</p>` : '') + this._needAndImports(iso);
    },

    // Imports per person and need and imports (the Trade flows maps of those names): the economy's imports per person against the
    // median economy, where it stands against both medians in words, and whether it also exports the goods. Needs trend.json (the
    // profile is drawn again when it arrives).
    _needAndImports(iso) {
        if (!STATE.trend) return '';
        const Y = ppSpan(), pp = Data.perPersonMap(), x = pp[iso], ni = Data.needAndImports(), g = ni[iso], s = ni._split;
        const cls = g && CONFIG.flowMaps.needimp.classes[g.v], ex = Data.exporterNote(iso);
        const ship = CONFIG.shipRegistry.includes(iso), yrs = Data.ppYearsOf(iso), left = CONFIG.ppYears.filter(y => !yrs.includes(y));
        const why = Data.ppNoData(iso, true);
        const words = ship ? '' : !g ? `Not placed: ${why ? why.charAt(0).toLowerCase() + why.slice(1) : 'it needs both a WHO/UNICEF estimate and imports per person'}.`
            : `${needImpWords(cls)} (${fmtPct(s.need)} and ${fmtPerPerson(s.pp)}, across the ${s.n} economies with both, the EU counted once).`
            + (g.unit ? ` As an EU member it takes the EU's place (${fmtPct(g.unit.need)} without, ${fmtPerPerson(g.unit.pp)} per person).` : '');
        return `<div class="si-section ni-row">
            <div class="si-label">Need and imports, imports ${Y}</div>
            <div class="acc-head"><span>Imports per person, a year, ${Y} average</span><strong>${x ? fmtPerPerson(x.v) : '—'}</strong></div>
            <div class="acc-ref">${x ? `${fmtUSD(x.imp)} of imports of the selected goods a year · ` : ''}median economy ${fmtPerPerson(pp._median)}</div>
            <div class="acc-head ni-cls"><span>Against the medians</span><strong>${cls ? `<i class="tt-cls" style="background:${cls.color}"></i>` : '—'}</strong></div>
            ${ship ? '<p class="acc-note">Its recorded imports include equipment delivered to ships registered there, so imports per person are not shown.</p>'
                : `<p class="acc-note">${words}${ex ? ` ${exporterSentence(ex)}` : ''}</p>`}
            ${!ship && left.length && yrs.length ? `<p class="acc-note">Averaged over ${listYears(yrs)} only: in ${listYears(left)} neither ${Data.nameIn(iso)} nor its main supplier reported their trade.</p>` : ''}
            <p class="acc-note">These are imports, not equipment installed or in use: equipment made at home is not counted.</p>
        </div>`;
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
            ${STATE.tariffs[iso]?.MFN?.year ? `<p class="si-note">${mfnYearWords(STATE.tariffs[iso].MFN.year)}</p>` : ''}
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
        const note = (mirror >= 0.1
            ? `<div class="si-caveat">${mirror >= 0.995 ? 'All' : `${Math.round(mirror * 100)}%`} of these imports are known only from the exporters' reports
                (mirror data, valued FOB): ${Data.nameIn(iso)} has not reported ${mirror >= 0.995 ? 'them' : 'all of them'} to UN Comtrade for ${STATE.year}.</div>` : '')
            + this._dataNotes(iso);
        // years in which neither the economy nor a main supplier reported (countries.json `incomplete`): hatched, with a key line
        const inc = Object.keys(STATE.countries[iso]?.incomplete || {}).map(Number).filter(yr => years.includes(yr));
        const step = (x(years[1]) - x(years[0])) / 2;
        const none = inc.map(yr => `<rect class="trend-none" data-year="${yr}" x="${(x(yr) - step).toFixed(1)}" y="${top}" width="${(2 * step).toFixed(1)}" height="${bottom - top}"><title>${yr}: neither side reported</title></rect>`).join('');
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
                ${inc.length ? `<pattern id="trend-none-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="4" height="4" fill="#fff"/><line x1="0" y1="0" x2="0" y2="4" class="trend-none-line"/></pattern>` : ''}
                ${none}
                <path d="${area('imp')}" fill="url(#profile-trend-import-fill)"/>
                <path d="${area('exp')}" fill="url(#profile-trend-export-fill)"/>
                ${cur ? `<line class="trend-year-guide" x1="${x(cur.y)}" x2="${x(cur.y)}" y1="${top}" y2="${bottom}"/>` : ''}
                <path class="trend-line trend-imports" d="${line('imp')}"/>
                <path class="trend-line trend-exports" d="${line('exp')}"/>
                ${cur ? `<circle class="trend-marker trend-imports" cx="${x(cur.y)}" cy="${y(cur.imp)}" r="4.5"/>
                <path class="trend-marker trend-exports" transform="translate(${x(cur.y)} ${y(cur.exp)})" d="M0,-3.5 3.5,0 0,3.5 -3.5,0Z"/>` : ''}
                ${labels.map(year => `<text x="${x(year)}" y="${H - 7}" text-anchor="middle"${year === cur?.y ? ' class="trend-current-year"' : ''}>${year}</text>`).join('')}
            </svg>
            ${inc.length ? `<div class="pair-key"><span><i class="pair-key-sw trend-none"></i>Neither side reported: ${listYears(inc)}</span></div>` : ''}
            ${note}
        </div>`;
    },

    // What the data corrections leave to say about an economy's trade (docs/METHODOLOGY.md, Data corrections): years in which
    // neither side reported, an own report far below its partners', an open ship registry, the years Sudan reported under its former code
    _dataNotes(iso) {
        const c = STATE.countries[iso] || {}, out = [];
        const inc = c.incomplete || {};
        if (Object.keys(inc).length) {
            const sup = [...new Set(Object.values(inc).flat())].map(s => Data.nameIn(s));
            out.push(`<p class="si-note" id="panel-incomplete">In ${listYears(Object.keys(inc))} neither ${Data.nameIn(iso)} nor ${sup.join(' or ')}, which supplied at least a fifth of its imports before, reported their trade: the imports of ${Object.keys(inc).length > 1 ? 'those years' : 'that year'} are incomplete, not a real fall.</p>`);
        }
        const und = Object.keys(c.understated || {});
        if (und.length) out.push(`<p class="si-note" id="panel-understated">Its own report for ${listYears(und)} is much lower than its partners' reports of the same trade; its imports may be understated.</p>`);
        // trade recorded with another economy's (CONFIG.recordedWith): why its imports and exports are $0
        const rw = CONFIG.recordedWith[iso];
        if (rw) out.push(`<p class="si-note" id="panel-recorded-with">${rw.since ? `Since ${rw.since} its` : 'Its'} trade is recorded with that of ${Data.nameIn(rw.with)} in UN Comtrade, so it shows no imports or exports of its own${rw.since ? ' from that year' : ''}.</p>`);
        if (CONFIG.shipRegistry.includes(iso)) out.push('<p class="si-note" id="panel-ship-registry">Its recorded imports include equipment delivered to ships registered there, so imports per person are not shown.</p>');
        if (c.former) out.push(`<p class="si-note" id="panel-former">${listYears(c.former.years)} include what is now ${Data.nameIn(c.former.with)} (independent on ${c.former.since}): ${Data.nameIn(iso)} and its partners reported that trade under the code of the former Sudan.</p>`);
        return out.join('');
    },

    // Trade access: who supplies the economy (supplier concentration, now and since 2010) and the duties it would save without its
    // MFN tariff; with CONFIG.showExperimental, two experimental measures before them (economics.json, fetched the first time).
    _access(iso, tot, mfn) {
        const exp = CONFIG.showExperimental;
        if (exp && !STATE.econ) {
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
        const hhi = Data.hhi();
        const h = hhi[iso];
        // ranked with the EU counted once (a member stands in the EU's place)
        const hhiPeers = Object.fromEntries(Object.entries(Data.hhiUnits(hhi)).map(([k, x]) => [k === 'EU' && h?.unit === 'EU' ? iso : k, { v: x.hhi }]));
        let html = exp ? `<p class="acc-lead">How readily ${Data.nameIn(iso)} buys the equipment, set against its size and its trade.
            <span class="lg-exp">Experimental</span></p>` : `<p class="acc-lead">Who supplies ${Data.nameIn(iso)} with the equipment, and from how many suppliers it buys.</p>`;
        if (exp) {
            const int = Data.intensity(), sp = Data.specialisation();
            html += row('Imports per $1,000 of GDP', peers(int), v => `$${v.toFixed(2)}`,
                int[iso] ? `${fmtUSD(int[iso].imp)} of imports in ${STATE.year} against a GDP of ${fmtUSD(int[iso].gdp)} (${int[iso].gdpYear}, World Bank).` : 'GDP or imports missing.');
            html += row('Share of all imports, against the world', peers(sp), v => `${v.toFixed(2)}×`,
                sp[iso] ? `These goods are ${(sp[iso].share * 100).toFixed(2)}% of its merchandise imports (${sp[iso].totYear}, UN Comtrade); ${(sp._world * 100).toFixed(2)}% for the world. Many of them also serve industry and mining.` : 'Total imports missing.');
        }
        html += row('Supplier concentration (HHI)', peers(hhiPeers), v => v.toFixed(2),
            h ? `${CONFIG.hhi.labels[Data.hhiBand(h.hhi)]}: like buying from ${h.eq < 10 ? h.eq.toFixed(1) : Math.round(h.eq)} equal suppliers. Largest: ${h.top3.map(([s, sh]) => `${Data.name(s)} ${Math.round(sh * 100)}%`).join(', ')}.${h.unit === 'EU' ? ` ${EU_HHI_NOTE}` : ''}`
                : `Too little trade to measure (imports under $${CONFIG.hhi.minImports / 1e6} million).`);
        html += this._hhiTrendBlock(iso);
        if (mfn?.value > 0 && tot?.duty > 0) html += this._noTariffNote(tot.duty, `importers in ${Data.nameIn(iso)}`);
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
        const who = first.top === last.top ? `${Data.nameIn(last.top)} throughout`
            : `${Data.nameIn(first.top)} in ${first.y} (${Math.round(first.topShare * 100)}%), ${Data.nameIn(last.top)} in ${last.y} (${Math.round(last.topShare * 100)}%)`;
        const bands = CONFIG.hhi.bands.map((b, i) => `<rect x="${m.l}" width="${W - m.l - m.r}" y="${y(CONFIG.hhi.bands[i + 1] ?? 1)}" height="${y(b) - y(CONFIG.hhi.bands[i + 1] ?? 1)}" fill="${CONFIG.hhi.colors[i + 1]}" opacity="0.28"/>`).join('');
        return `<div class="acc-trend" role="img" aria-label="Supplier concentration ${first.y}–${last.y}: HHI from ${first.hhi.toFixed(2)} to ${last.hhi.toFixed(2)}, the largest supplier's share from ${Math.round(first.topShare * 100)}% to ${Math.round(last.topShare * 100)}%">
            <svg viewBox="0 0 ${W} ${H}" width="100%" aria-hidden="true">${bands}
                ${[0, 0.5, 1].map(v => `<text x="${m.l - 4}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join('')}
                <text x="${x(first.y)}" y="${H - 3}" text-anchor="start">${first.y}</text><text x="${x(last.y)}" y="${H - 3}" text-anchor="end">${last.y}</text>
                <path d="${line('topShare')}" class="acc-top"/><path d="${line('hhi')}" class="acc-hhi"/></svg>
            <div class="acc-legend"><span><i class="acc-top"></i>Largest supplier's share</span><span><i class="acc-hhi"></i>HHI (shading: its bands)</span></div>
            <p class="acc-note">Largest supplier: ${who}.</p></div>`;
    },

    // What removing the MFN tariff on the goods would save: the estimated duties themselves, on this year's trade. No import
    // response: a gravity model could not estimate one reliably from these data (withdrawn, see docs/EXPERIMENTAL_ECONOMICS.md)
    _noTariffNote(duty, who) {
        return `<div class="acc-row acc-save"><div class="acc-head"><span>Without the MFN tariff on these goods</span><strong>${fmtDuty(duty)}</strong></div>
            <p class="acc-note">The duties at MFN rates (an upper bound) that ${who} would no longer pay on the imports of ${STATE.year}, and that budgets would forgo. How much more they would import is not estimated here.</p></div>`;
    },

    // A route's history (Trade flows): the importer's imports of the selected goods from one supplier, 2010-2024, as bars; years known
    // only from the supplier's report (mirror, FOB) hatched; one sentence on the supplier's share; a way back to what the panel showed.
    // Trade value only (no duty per route). Below CONFIG.pairMinValue in every year: the latest value in words, no chart.
    renderPair({ exp, imp }, iso) {
        const body = $('panel-body'), yrs = CONFIG.years, span = `${yrs[0]}–${yrs[yrs.length - 1]}`;
        const E = Data.name(exp), I = Data.name(imp);              // headings and labels: the bare official names
        const En = Data.nameIn(exp), In = Data.nameIn(imp);        // running text: with the article where UN practice gives one
        const back = iso ? Data.name(iso) : STATE.group && Groups.get(STATE.group) ? Groups.label(STATE.group) : STATE.region === 'Global' ? 'the world' : STATE.region;
        $('panel-country-name').textContent = `${E} → ${I}`;
        $('panel-country-meta').textContent = `Trade route · ${span}`;
        $('insight-panel').classList.remove('scope');
        const close = $('panel-close-btn');
        close.classList.remove('hidden');
        close.setAttribute('aria-label', `Back to ${back}`);
        close.title = `Back to ${back} (Esc)`;
        const goods = Data.productLabel().replace(/ \(\d+ HS codes\)$/, '');
        const goodsWords = goods.startsWith('All ') ? `all ${goods.slice(4)}` : goods;
        const series = Data.pairSeries(exp, imp);
        let html = `<button type="button" class="btn-line pair-back" data-pair-back>← Back to ${back}</button>
            <section class="pair-view" aria-label="${E} → ${I}, ${span}"><p class="pair-what">Imports of ${goodsWords} by ${In} from ${En}, by year</p>`;
        if (!series) {
            Data.loadPairs(imp).then(() => { if (STATE.pair?.exp === exp && STATE.pair?.imp === imp) this.render(STATE.focusedIso); });
            body.innerHTML = `${html}<div class="si-loading">Loading the route's history…</div></section>`;
            return;
        }
        const withV = series.filter(s => s.v > 0);
        if (!withV.length) {
            body.innerHTML = `${html}<p class="pair-share">No trade on record between them in these goods, ${span}.</p></section>`;
            return;
        }
        const first = withV[0], last = withV[withV.length - 1], peak = withV.reduce((a, s) => (s.v > a.v ? s : a));
        const pc = (s) => `${Math.round(s.v / s.all * 100) || '<1'}%`;
        const share = first === last
            ? `${Data.nameIn(exp, true)} supplied <b>${pc(last)}</b> of the imports of these goods by ${In} in ${last.y}, the only year with trade on record between them.`
            : `${Data.nameIn(exp, true)} supplied <b>${pc(last)}</b> of the imports of these goods by ${In} in ${last.y}, ${pc(first)} in ${first.y}.`;
        const plain = share.replace(/<[^>]+>/g, '');
        const mirrors = withV.filter(s => s.mirror);
        const inc = STATE.countries[imp]?.incomplete || {};
        const none = yrs.filter(yr => inc[yr]?.includes(exp));
        if (peak.v < CONFIG.pairMinValue) {
            html += `<p class="pair-small">Under ${fmtUSD(CONFIG.pairMinValue)} in every year: too small to chart (a few shipments make it jump).
                Latest: <b>${fmtUSD(last.v)}</b> in ${last.y}${last.mirror ? ', known only from the supplier’s report' : ''}.</p>`;
        } else {
            const W = 320, H = 150, left = 47, right = W - 6, bottom = H - 22, top = 12;
            const x = d3.scaleBand().domain(yrs).range([left, right]).padding(0.22);
            const y = d3.scaleLinear().domain([0, peak.v]).range([bottom, top]).nice(3);
            const alt = `${plain} First year: ${fmtUSD(first.v)} in ${first.y}; latest: ${fmtUSD(last.v)} in ${last.y}; peak: ${fmtUSD(peak.v)} in ${peak.y}.`
                + (mirrors.length ? ` Known only from the supplier's report: ${mirrors.map(s => s.y).join(', ')}.` : '');
            html += `<svg class="pair-chart" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${alt}">
                <defs><pattern id="pair-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="4" height="4" fill="#fff"/><line x1="0" y1="0" x2="0" y2="4" class="pair-hatch-line"/></pattern>
                    <pattern id="trend-none-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="4" height="4" fill="#fff"/><line x1="0" y1="0" x2="0" y2="4" class="trend-none-line"/></pattern></defs>
                ${y.ticks(3).map(v => `<line class="trend-axis" x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}"/>
                    <text x="${left - 7}" y="${y(v)}" text-anchor="end" dominant-baseline="central">${fmtUSD(v)}</text>`).join('')}
                ${series.filter(s => s.v > 0).map((s, i) => `<rect class="pair-bar${s.mirror ? ' pair-mirror' : ''}" data-year="${s.y}" style="--i:${i}"
                    x="${x(s.y).toFixed(1)}" y="${y(s.v).toFixed(1)}" width="${x.bandwidth().toFixed(1)}" height="${Math.max(0.5, bottom - y(s.v)).toFixed(1)}"><title>${s.y}: ${fmtUSD(s.v)}${s.mirror ? ' (known only from the supplier’s report)' : ''}</title></rect>`).join('')}
                ${none.map(yr => `<rect class="pair-none" data-year="${yr}" x="${x(yr).toFixed(1)}" y="${top}" width="${x.bandwidth().toFixed(1)}" height="${bottom - top}"><title>${yr}: neither side reported</title></rect>`).join('')}
                <line class="pair-base" x1="${left}" x2="${right}" y1="${bottom}" y2="${bottom}"/>
                ${yrs.filter((yr, i) => i % 2 === 0).map(yr => `<text x="${(x(yr) + x.bandwidth() / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${yr}</text>`).join('')}
            </svg>
            <div class="pair-key">${withV.some(s => !s.mirror) ? `<span><i class="pair-key-sw"></i>Reported by ${In}</span>` : ''}${mirrors.length ? `<span><i class="pair-key-sw pair-mirror"></i>Known only from the report of ${En} (mirror data, valued FOB): a step to or from these years may not be a real change</span>` : ''}${none.length ? `<span><i class="pair-key-sw trend-none"></i>Neither side reported (${listYears(none)}): the trade of these years is not on record</span>` : ''}</div>`;
        }
        html += `<p class="pair-share" id="pair-share">${share}</p>
            <p class="si-note">Trade value only: one MFN rate per importer cannot say what a given partner pays, so no duty is shown per route. Source: UN Comtrade.</p></section>`;
        body.innerHTML = html;
    },

    _importDuties(iso, tot) {
        if (!tot) return '';
        const per = Data.dutyPer100([iso]);
        const worldwide = Data.importerTotals();
        const rank = rankOf(Object.values(worldwide).map(t => t.duty), worldwide[iso]?.duty, 0);
        // Suppliers with their trade value only: one MFN rate per importer says nothing about the duty on a given route
        // (preferences, agreements), so the duties stay a total for the importer
        const suppliers = Object.entries(tot.suppliers).sort((a, b) => b[1] - a[1]);
        // on Trade flows, each supplier's row also opens the route's history (the same view as a click on the route)
        const hist = STATE.lens === 'flows';
        const rows = suppliers.map(([supplier, value]) => `<tr><th scope="row"><button class="btn-line" type="button" data-iso="${supplier}">${Data.name(supplier)}</button></th>
                <td>${fmtUSD(value)}</td>${hist ? `<td><button class="btn-line pair-open" type="button" data-pair-exp="${supplier}" data-pair-imp="${iso}"
                    aria-label="${Data.name(supplier)} → ${Data.name(iso)}: trade year by year">${CONFIG.years[0]}–${CONFIG.years[CONFIG.years.length - 1]}</button></td>` : ''}</tr>`).join('');
        const detail = suppliers.length ? `<div class="si-duty-suppliers" tabindex="0" role="region" aria-label="Imports by supplier">
            <table aria-label="Imports by supplier">
                <thead><tr><th scope="col">Supplier</th><th scope="col">Imports</th>${hist ? '<th scope="col"><span class="sr-only">Trade year by year</span></th>' : ''}</tr></thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
        <p class="si-note">${suppliers.length} ${suppliers.length === 1 ? 'supplier' : 'suppliers'} ranked by import value.${tot.duty == null ? ' No tariff data available.' : ''}</p>` : '';
        return this._summary(`Import duties in ${STATE.year}`, [
            { cls: 'duty', id: 'panel-duty', value: tot.duty != null ? fmtDuty(tot.duty) : '—', label: 'Import duties at MFN rates, an upper bound',
                sub: rank ? `${rank.tied ? 'Tied ' : ''}${ordinal(rank.position)} highest of ${rank.total} importers with tariff data` : '' },
            { cls: 'duty', value: per ? `$${per.per100.toFixed(2)}` : '—', label: 'Duty per $100 imported, at MFN rates' },
        ], detail);
    },

    _hsTable(iso) {
        const { hs, desc } = STATE.products;
        const m = STATE.tariffs[iso]?.MFN?.r || [], ty = STATE.tariffs[iso]?.MFN?.year;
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
            <td class="ar">${rates && imp[k] ? fmtDuty(duty[k]) : '—'}</td></tr>`).join('');
        return `<div class="si-section"><div class="si-label">Detail by HS code</div>
            <div class="hs-table-wrap" tabindex="0" role="region" aria-label="HS trade details">
                <table class="hs-table" aria-label="Product tariffs, imports and duties">
                <thead><tr><th scope="col">HS 6</th><th scope="col" class="ar"${ty ? ` title="${mfnYearWords(ty)}"` : ''}>MFN${ty ? ` ${ty}` : ''}</th><th scope="col" class="ar" title="Imports ${STATE.year}">Imports</th><th scope="col" class="ar" title="Duties at MFN rates, ${STATE.year}, an upper bound">Duty</th></tr></thead>
                <tbody>${rows}</tbody>
            </table></div>
            <p class="si-note">${hs.length} goods · ${STATE.year} imports and duties at MFN rates (an upper bound)${ty ? ` · ${mfnYearWords(ty)}` : ''}</p>
        </div>`;
    },
};

// The year of an economy's MFN rates in plain words (each economy's latest year differs)
const mfnYearWords = (year) => `MFN rates of ${year}, the latest available`;
// Years in words: "2024", "2022 and 2023", "2022, 2023 and 2024"
const listYears = (ys) => { const a = [...ys].map(String).sort(); return a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`; };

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
