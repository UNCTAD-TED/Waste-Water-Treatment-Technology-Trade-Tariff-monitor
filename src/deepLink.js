// Shareable URL state: #y=2024&p=all&r=Global&l=flows&t=race&c=KEN
// Only what differs from the default view is written (lens Tariffs, 2D, the Map view).
import { CONFIG, STATE, flowMapsShown } from './config.js';

const LENSES = ['tariffs', 'flows', 'water'];
const TABS = ['map', 'race', 'compare'];      // old t=products / t=table links open on the map

export const DeepLink = {
    read() {
        const h = new URLSearchParams(location.hash.slice(1));
        const g = (k) => h.get(k);
        return {
            year: +g('y') || null, product: g('p'), region: g('r'), focus: g('c'),
            lens: g('l'), tab: g('t'), group: g('g'), flowMap: g('fm'), tariffMap: g('tm'), routes: +g('n') || null, route: g('rt'), into: g('fi'), dir: g('fd'), raceWho: g('rw'), raceOf: g('ro'), bubble: g('b'), colorBy: g('cb'),
            flowView: g('f'),      // links from before the lenses (Importers / Top 15 / Regions / All flows)
        };
    },

    applyPreLoad(l) {
        if (l.year && CONFIG.years.includes(l.year)) STATE.year = l.year;
        if (l.product) STATE.product = l.product;
        // MFN only for now: applied (AHS) rates are not shown until they are validated; old links with d=AHS open in MFN
        if (['Global', 'Africa', 'Americas', 'Asia', 'Europe', 'Oceania'].includes(l.region)) STATE.region = l.region;
        if (l.group && /^[\w: ,()-]{1,60}$/.test(l.group)) STATE.group = l.group;     // checked against Groups once the data is in
        // old 'Map shows' choices land on the Trade flows lens. The routes into the highest-need economies (f=top, and fi=high from
        // the withdrawn Highest-need / All importers switch) are now the highest-need group's; fi=all is the default view
        if (['top', 'region', 'all'].includes(l.flowView)) STATE.lens = 'flows';
        if ((l.flowView === 'top' || l.into === 'high') && !l.group && !l.focus) STATE.group = 'need';
        if (l.lens === 'duties') STATE.lens = 'tariffs'; // old duty views keep their economy and open the country profile
        else if (LENSES.includes(l.lens)) STATE.lens = l.lens;
        if (TABS.includes(l.tab)) STATE.tab = l.tab;
        if (l.tariffMap && CONFIG.tariffMaps[l.tariffMap]) STATE.tariffMap = l.tariffMap;
        if (CONFIG.routeCounts.includes(l.routes)) STATE.routeCount = l.routes;
        // a route's history (rt=EXP-IMP): opens on Trade flows; checked against the economies once the data is in (main.js)
        const rt = /^([A-Z]{3})-([A-Z]{3})$/.exec(l.route || '');
        if (rt && rt[1] !== rt[2]) { STATE.lens = 'flows'; STATE.pair = { exp: rt[1], imp: rt[2] }; }
        // the Trade flows land's measure; a hidden one (fm=intensity|special, CONFIG.showExperimental off) opens the default
        if (l.flowMap && flowMapsShown().some(([k]) => k === l.flowMap)) STATE.flowMap = l.flowMap;
        if (l.dir === 'exp' || l.dir === 'imp') STATE.focusDir = l.dir;
        if (l.raceWho === 'buyers' || l.raceWho === 'suppliers') STATE.raceWho = l.raceWho;
        if (l.raceOf === 'all' || l.raceOf === 'high') STATE.raceOf = l.raceOf;
        if (l.bubble === 'imports' || l.bubble === 'duty') STATE.bubble = l.bubble;
        if (['tariff', 'region', 'dev'].includes(l.colorBy)) STATE.colorBy = l.colorBy;
    },

    write() {
        const p = new URLSearchParams({ y: STATE.year, p: STATE.product, r: STATE.region });
        if (STATE.group) p.set('g', STATE.group);
        if (STATE.focusedIso) p.set('c', STATE.focusedIso);
        if (STATE.lens !== 'tariffs' && LENSES.includes(STATE.lens)) p.set('l', STATE.lens);
        if (STATE.tab !== 'map') p.set('t', STATE.tab);
        if (STATE.lens === 'flows' && STATE.routeCount !== CONFIG.routeCounts[0]) p.set('n', STATE.routeCount);
        if (STATE.lens === 'tariffs' && STATE.tariffMap !== 'mfn') p.set('tm', STATE.tariffMap);
        if (STATE.lens === 'flows' && STATE.flowMap !== 'hhi') p.set('fm', STATE.flowMap);
        if (STATE.lens === 'flows' && STATE.pair) p.set('rt', `${STATE.pair.exp}-${STATE.pair.imp}`);
        if (STATE.focusedIso && STATE.focusDir !== 'imp') p.set('fd', STATE.focusDir);
        if (STATE.tab === 'race') {
            if (STATE.raceWho !== 'suppliers') p.set('rw', STATE.raceWho);
            if (STATE.raceOf !== 'all') p.set('ro', STATE.raceOf);
        }
        const bubbles = STATE.tab === 'compare';
        if (bubbles && STATE.bubble !== 'duty') p.set('b', STATE.bubble);
        if (bubbles && STATE.colorBy !== 'tariff') p.set('cb', STATE.colorBy);
        history.replaceState(null, '', `#${p.toString()}`);
    },
};
