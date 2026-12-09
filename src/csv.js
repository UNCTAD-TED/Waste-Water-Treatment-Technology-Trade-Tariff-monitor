// CSV exports. Display thresholds are never applied: exports cover the whole scope.
import { CONFIG, STATE } from './config.js';
import { Data } from './data.js';
import { Groups } from './groups.js';

const esc = (v) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function download(name, header, rows, notes = []) {
    const lines = [...notes.map(n => `# ${n}`), header.join(','), ...rows.map(r => r.map(esc).join(','))];
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

// An MFN schedule from before CONFIG.tariffMinYear: in columns of its own, the MFN columns blank on purpose (as in the data package)
const OLD_NOTE = `mfn_old_schedule_pct / _year: an MFN schedule from before ${CONFIG.tariffMinYear}, shown in the profile only; mfn_tariff_pct is blank for it on purpose, as it is kept out of the duties and every comparison`;
const slug = () => `${STATE.product}_${STATE.year}_${STATE.region}`.toLowerCase().replace(/[^a-z0-9_]+/g, '-');
const notes = () => [
    `UNCTAD Wastewater Treatment Technology: Trade & Tariff Monitor`,
    `Goods: ${Data.productLabel()} | Year: ${STATE.year} | Scope: ${STATE.region}`,
    `Trade: UN Comtrade, importer-reported values (exporter mirror where missing), current USD`,
];

export const Csv = {
    // Routes carry trade value only: one MFN rate per importer says nothing about the duty on a given route (preferences)
    flows() {
        const rows = (STATE.scopeFlows || []).slice().sort((a, b) => b.value - a.value).map(d => [
            STATE.year, d.exporter, Data.name(d.exporter), d.importer, Data.name(d.importer),
            d.flowCategory, Math.round(d.value),
            STATE.tariffView[d.importer]?.value?.toFixed(2), Data.needOf(d.importer),
        ]);
        download(`wwt_flows_${slug()}.csv`,
            ['year', 'exporter_iso3', 'exporter', 'importer_iso3', 'importer', 'flow_category', 'value_usd',
                `importer_${STATE.duty.toLowerCase()}_tariff_pct`, 'importer_pct_without_safe_water'],
            rows, notes());
    },

    // One row per economy in scope (the region, or the members of the group selected): water, tariff, trade, supplier
    // concentration, and the experimental trade-economics measures (economics.json)
    async countries() {
        const exp = CONFIG.showExperimental;      // the experimental columns only with the experimental measures
        if (exp) await Data.loadEconomics().catch(() => null);
        const idx = Data.productIndices();
        const members = STATE.group ? Groups.members(STATE.group) : null;
        const isos = Object.keys(STATE.countries).filter(iso => (members ? members.has(iso) : Data.inScope(iso))
            && (STATE.tariffs[iso] || STATE.water[iso]));
        const hhi = Data.hhi(), int = STATE.econ ? Data.intensity() : {}, sp = STATE.econ ? Data.specialisation() : {};
        const r = (v, d) => (v == null ? '' : +v.toFixed(d));
        const rows = isos.sort().map(iso => {
            const c = STATE.countries[iso];
            const m = Data.tariffFor(iso, 'MFN', idx), old = Data.tariffFor(iso, 'MFN_old', idx);
            const t = Data.countryTotals(iso);
            const h = hhi[iso], g = Data.econAt('gdp', iso), ti = Data.econAt('imports', iso);
            return [iso, c.name, c.region, c.sub || '', c.dev === 'north' ? 'Developed' : 'Developing', c.ldc ? 1 : 0, c.lldc ? 1 : 0, c.sids ? 1 : 0,
                STATE.water[iso]?.without, m?.value?.toFixed(2), m?.year, old?.value?.toFixed(2), old?.year,
                t ? Math.round(t.imp) : '', t?.duty == null ? '' : Math.round(t.duty), t ? Math.round(t.exp) : '',
                r(h?.hhi, 4), r(h?.eq, 1), h ? Data.name(h.top) : '', r(h?.topShare, 3),
                ...(exp ? [g ? Math.round(g.v) : '', g?.year ?? '', r(int[iso]?.v, 3), ti ? Math.round(ti.v) : '', ti?.year ?? '', r(sp[iso]?.v, 3)] : [])];
        });
        const where = STATE.group ? `group: ${Groups.label(STATE.group)}` : `scope: ${STATE.region}`;
        download(`wwt_countries_${STATE.group ? `${STATE.group.replace(/[^a-z0-9]+/gi, '-')}_` : ''}${slug()}.csv`.toLowerCase(),
            ['iso3', 'economy', 'region', 'subregion', 'development_status', 'ldc', 'lldc', 'sids', 'pct_without_safe_water',
                'mfn_tariff_pct', 'mfn_year', 'mfn_old_schedule_pct', 'mfn_old_schedule_year', `imports_${STATE.year}_usd`, `est_duty_mfn_${STATE.year}_usd`, `exports_${STATE.year}_usd`,
                'supplier_hhi', 'equivalent_equal_suppliers', 'largest_supplier', 'largest_supplier_share',
                ...(exp ? ['gdp_usd', 'gdp_year', 'imports_per_1000_gdp_usd', 'total_merchandise_imports_usd', 'total_imports_year', 'share_vs_world'] : [])],
            rows, [...notes(), where, OLD_NOTE,
                'Supplier concentration: Herfindahl-Hirschman index of suppliers\' shares of imports (economies importing under $1M left out; the EU as one supplier and one importer buying from outside the EU, its members carry its value)',
                ...(exp ? ['Experimental: GDP (World Bank WDI), total merchandise imports (UN Comtrade): see docs/EXPERIMENTAL_ECONOMICS.md'] : [])]);
    },

    async country(iso) {
        await Data.prefetchAll();   // the file covers every year, but years are only fetched on demand
        const { hs, desc } = STATE.products;
        const m = STATE.tariffs[iso]?.MFN, old = STATE.tariffs[iso]?.MFN_old;
        const rows = [];
        for (const [y, raw] of Object.entries(STATE.flowsByYear)) {
            for (const [e, i, vals] of raw) {
                if (e !== iso && i !== iso) continue;
                vals.forEach((v, k) => {
                    if (!v) return;
                    rows.push([y, e === iso ? 'export' : 'import', e === iso ? i : e, Data.name(e === iso ? i : e),
                        hs[k], desc[k], Math.round(v), m?.r[k], m?.year, old?.r[k], old?.year]);
                });
            }
        }
        rows.sort((p, q) => q[0] - p[0] || q[6] - p[6]);
        download(`wwt_${iso.toLowerCase()}.csv`,
            ['year', 'direction', 'partner_iso3', 'partner', 'hs6', 'description', 'value_usd', 'mfn_tariff_pct', 'mfn_tariff_year',
                'mfn_old_schedule_pct', 'mfn_old_schedule_year'],
            rows, [...notes().slice(0, 1), `Economy: ${Data.name(iso)} | years loaded: ${Object.keys(STATE.flowsByYear).sort().join(' ')}`,
                OLD_NOTE,
                `% without safely managed water: ${STATE.water[iso]?.without ?? 'n/a'}`]);
    },
};
