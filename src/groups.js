// Economic groups for the location picker and the group profile, as in the SHC monitor's picker: the regions broken
// down into UNCTAD's subregions, development status, and the UN lists of LDCs, LLDCs and SIDS (countries.json, written by
// the pipeline), the EU and this Monitor's highest-need economies. A group is a set of economies with trade, tariff or water
// data; the five regions stay STATE.region (they also frame the map). Group ids go into the link as g=<id>.
import { STATE } from './config.js';
import { Data } from './data.js';

const STATUS = [
    { id: 'developed', label: 'Developed economies', who: 'developed economies', test: (c) => c.dev === 'north' },
    { id: 'developing', label: 'Developing economies', who: 'developing economies', test: (c) => c.dev !== 'north' },
    { id: 'ldc', label: 'Least developed countries (LDCs)', short: 'LDCs', who: 'the least developed countries', test: (c) => c.ldc },
    { id: 'lldc', label: 'Landlocked developing countries (LLDCs)', short: 'LLDCs', who: 'landlocked developing countries', test: (c) => c.lldc },
    { id: 'sids', label: 'Small island developing States (SIDS)', short: 'SIDS', who: 'small island developing States', test: (c) => c.sids },
    { id: 'eu', label: 'European Union (27)', short: 'the EU', who: 'EU members', test: (c) => c.eu },
    { id: 'need', label: 'Highest-need economies', who: 'the highest-need economies', note: 'The quarter of economies with a JMP estimate where the most people lack safely managed drinking water',
        test: (c, iso) => (Data.needOf(iso) ?? -1) >= Data.highNeedThreshold() },
];

let cache = null;

const known = (iso) => STATE.walls[iso] || STATE.tariffs[iso] || STATE.water[iso];

function build() {
    const economies = Object.entries(STATE.countries).filter(([iso]) => known(iso));
    const out = new Map();
    for (const g of STATUS) {
        out.set(g.id, { ...g, head: g.label.replace(/ \(.*\)$/, ''), kind: 'status', members: new Set(economies.filter(([iso, c]) => g.test(c, iso)).map(([iso]) => iso)) });
    }
    // subregions, in the order of the regions (and of their first member's name within a region)
    const subs = new Map();
    for (const [iso, c] of economies.sort((a, b) => a[1].name.localeCompare(b[1].name))) {
        if (!c.sub || !c.region) continue;
        const id = `sub:${c.sub}`;
        if (!subs.has(id)) subs.set(id, { id, label: c.sub, head: c.sub, who: `economies of ${c.sub}`, kind: 'sub', region: c.region, members: new Set() });
        subs.get(id).members.add(iso);
    }
    for (const [id, g] of [...subs].sort((a, b) => a[1].label.localeCompare(b[1].label))) out.set(id, g);
    return out;
}

export const Groups = {
    all() { return [...(cache ||= build()).values()]; },
    get(id) { return id ? (cache ||= build()).get(id) || null : null; },
    status() { return this.all().filter(g => g.kind === 'status'); },
    subregions(region) { return this.all().filter(g => g.kind === 'sub' && (!region || g.region === region)); },
    members(id) { return this.get(id)?.members || null; },
    label(id) { return this.get(id)?.label || id; },
    // the economies of one of the five regions (same data rule as the groups)
    region(r) {
        this._regions ||= {};
        return (this._regions[r] ||= new Set(Object.keys(STATE.countries).filter(iso => known(iso) && STATE.countries[iso].region === r)));
    },
    reset() { cache = null; this._regions = null; },
};
