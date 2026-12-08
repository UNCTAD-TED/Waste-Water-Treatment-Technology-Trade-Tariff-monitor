import * as d3 from 'd3';

export const CONFIG = {
    geoJsonUrl: 'assets/worldmap-economies-4326.topo.json',
    // The UN TopoJSON stores longitudes relative to a central meridian of ~11.31°E
    // (decoded lon = real lon − 11.31; verified on Cap-Vert, Cape Agulhas, Ras Hafun).
    // Real-world coordinates (meta.json, region centres, graticule) are rotated by this
    // amount so they line up with the map geometry. See qa/measure-geo-offset.mjs.
    geoLonOffset: 11.31,
    years: d3.range(2010, 2025),
    defaultYear: 2024,
    // The release shown in the footer and the methodology; must match RELEASE in scripts/process_wwt.py (data package)
    release: '1.0 (November 2026)',
    download: 'data/download/wwt-dashboard-data.zip',

    // Safe Water uses a cream-to-brick scale for the share without safely managed drinking water.
    need: {
        domain: [0, 20, 40, 60, 80, 100],
        colors: ['#fff2d3', '#fbd47e', '#f5ab48', '#e77a32', '#c94b29', '#932e23'],
        noData: '#f0eeeb',   // separate neutral hatch for missing estimates
        noDataLine: '#a9a4a0',
        neutral: '#dcd6d0',  // areas whose final status has not been agreed (no colour-code in the UN map data): no economy's colour
        plain: '#ccc6bf',    // neutral land, matching the SHC trade basemap
        border: '#ffffff',   // UN cartographic standard: white borders
    },

    // Accents for duty readouts and trade measures in the Story and profiles.
    arcRate: {
        colors: ['#8c8279', '#e8d28f', '#fbaf17', '#e07b00', '#8a4300'],
    },
    routeColor: '#67a1c9',
    routeAccent: '#205980',
    // Trade routes take the colour of their direction between developed (North) and developing (South) economies,
    // the SHC monitor's UNCTAD blue / green / yellow / purple; `dev` in countries.json decides the side.
    flowColors: { 'north-south': '#009edb', 'south-north': '#72bf44', 'south-south': '#fbaf17', 'north-north': '#a066aa' },
    flowLabels: {
        'north-south': 'Developed → developing', 'south-north': 'Developing → developed',
        'south-south': 'Developing → developing', 'north-north': 'Developed → developed',
    },

    // Trade flows map: supplier concentration, the Herfindahl–Hirschman index (HHI, 0–1) of each importer's suppliers' shares.
    // Bands as in competition practice (US DOJ/FTC 2010: 0.15 and 0.25), plus 0.5: above it one supplier holds over half (HHI ≤ the
    // largest share). 1/HHI = the equivalent number of equal suppliers. Slate-indigo, apart from the tariff reds, the need browns
    // and the route colours. Must match HHI_MIN_IMPORTS in scripts/process_wwt.py.
    hhi: {
        minImports: 1e6,
        bands: [0.15, 0.25, 0.5],
        colors: ['#e2e5ef', '#b0b8d4', '#7a85b3', '#414b80'],
        labels: ['Diversified', 'Moderately concentrated', 'Highly concentrated', 'One supplier holds over half'],
        equal: ['more than 6.7', '4 to 6.7', '2 to 4', 'fewer than 2'],
    },

    // Trade flows: what the land shows (STATE.flowMap). Supplier concentration (above), then three experimental measures from
    // public/data/economics.json (scripts/process_economics.py): bands, colours (sequential teal; diverging brown-teal around
    // the world's level) and the words of their key. `basis` says what the measure rests on.
    flowMaps: {
        hhi: { label: 'Supplier concentration', short: 'concentration' },
        faced: { label: 'Duties its exports face', short: 'per $100 exported', bands: [1.5, 3, 5],
            colors: ['#f6e3dc', '#f2b4a2', '#e0644e', '#9b1f2e'], labels: ['Under $1.50 per $100', '$1.50 to $3', '$3 to $5', '$5 or more'],
            basis: 'estimated MFN duties in its markets' },
        intensity: { label: 'Imports per $1,000 of GDP', short: 'per $1,000 of GDP', exp: true, bands: [1.5, 3, 6],
            colors: ['#e5f0ed', '#b0d5cb', '#69ab9a', '#2a7968'], labels: ['Under $1.50', '$1.50 to $3', '$3 to $6', '$6 or more'],
            basis: 'World Bank GDP (current US$)' },
        special: { label: 'Share of all imports, against the world', short: 'against the world share', exp: true, bands: [0.5, 0.8, 1.25, 2],
            colors: ['#a8743f', '#ddc49c', '#ecebe5', '#92c5ba', '#2e8577'], labels: ['Under half the world share', '0.5 to 0.8×', 'About the world share', '1.25 to 2×', 'Twice or more'],
            basis: 'UN Comtrade total merchandise imports' },
        potential: { label: 'Imports against a gravity model', short: 'actual ÷ predicted', exp: true, bands: [0.5, 0.8, 1.25, 2],
            colors: ['#a8743f', '#ddc49c', '#ecebe5', '#92c5ba', '#2e8577'], labels: ['Under half the prediction', '0.5 to 0.8×', 'About as predicted', '1.25 to 2×', 'Twice or more'],
            basis: 'PPML gravity model, 2024, all 16 goods' },
    },

    // Compare bubbles coloured by group instead of by tariff. Regions: five hues that stay apart for colour-blind readers
    // in a scatter (any two can touch); development is ordered, so one hue from light to dark (least developed = darkest).
    // `id` matches countries.json (region; dev 'north' / 'south'; ldc).
    groups: {
        region: {
            label: 'Region',
            items: [{ id: 'Africa', label: 'Africa', color: '#a35f2a' }, { id: 'Americas', label: 'Americas', color: '#89ae37' },
                { id: 'Asia', label: 'Asia', color: '#c43235' }, { id: 'Europe', label: 'Europe', color: '#235bc8' },
                { id: 'Oceania', label: 'Oceania', color: '#10b1ca' }],
            none: { id: null, label: 'No region recorded', color: '#aea29a' },
        },
        dev: {
            label: 'Development level',
            items: [{ id: 'north', label: 'Developed', color: '#4fb3a9' }, { id: 'south', label: 'Developing', color: '#1f8a80' },
                { id: 'ldc', label: 'Least developed', color: '#0b4f49' }],
            none: { id: null, label: 'Not classified', color: '#aea29a' },
        },
    },

    // MFN tariffs: light peach to crimson, with the median economy as the second stop.
    // In 3D, wall height still shows the capped simple-average tariff (%).
    tariff: {
        cap: 20,                                   // % at which the wall stops growing
        guides: [5, 10, 20],                       // reference levels drawn on the ruler / focus rings
        colors: ['#f6d1c7', '#f69d87', '#e84130', '#8e1326'],   // zero · median · above median · cap
    },

};

// Tunable 2.5D view parameters (edit here, no other code changes needed)
export const VIEW3D = {
    worldScale: 100,          // Equal Earth unit -> scene units
    elevationDeg: 52,         // camera angle above the horizon (45–60 per spec)
    // 3D framing: the stretch of the map that fills the stage, as real [west, south, east, north]. The world leaves out
    // the empty ocean and the far north, so the walls stand larger; `narrow` replaces it on a portrait screen.
    frames: {
        Global: [-120, -50, 156, 64], narrow: [-20, -36, 92, 40],
        Africa: [-19, -35, 52, 38], Americas: [-125, -54, -34, 60], Asia: [34, -10, 146, 52],
        Europe: [-26, 33, 56, 71], Oceania: [112, -47, 180, 0],
    },
    topViewElevationDeg: 80,  // 'Top' view keeps a slight tilt so walls stay readable
    azimuthRangeDeg: 30,      // user may rotate ±this around the vertical axis
    polarRangeDeg: [22, 62],  // allowed camera polar angle (from vertical)
    wallMaxHeight: 19,        // scene units at tariff >= cap
    wallMinHeight: 0.35,      // a 0 % tariff still shows as a low outline
    wallOpacityBottom: 0.92,
    wallOpacityTop: 0.62,
    arcMaxWidth: 4.2,         // px
    arcMinWidth: 0.9,
    flowArcWidth: [1, 10],    // px, Trade flows lens: square-root of trade value, the 98th percentile of the routes drawn at the top
    arcLift: 0.32,            // apex height as share of chord length
    textureWidth: 4096,
    maxArcs: 40,
    topArcs: 15,              // 'Top' view: largest duty corridors into highest-need importers
    flowMapLimit: 25,         // routes drawn in the Trade flows lens (the largest)
    circleMaxRadius: 9,       // scene units (world ≈ 550 wide) for the largest duty payer
    circleMinRadius2d: 1.6,   // 2D view: smallest circle, so small heavily taxed economies stay visible
    perPersonMaxRadius: 6,    // the story's imports-per-person circles (one per economy: smaller, so Europe stays readable)
    perPersonCap: 300,        // USD per person at which those circles stop growing (re-export hubs reach $1,000+)
    perPersonMinPop: 1e6,     // no circle for economies of fewer people (tiny populations make per-person figures jumpy)
    labelTopTariff: 6,        // number of highest walls labelled by default
    transitionMs: 650,
    defaultZoom: 1,           // full-world explorer view and zoom floor
    nodeScaleZoom: 1.1,       // zoom above which map nodes begin to shrink
};

// Short product names for tooltips (HS 2022 descriptions are too long to scan)
export const HS_SHORT = {
    '841350': 'Reciprocating pumps', '841370': 'Centrifugal pumps', '841391': 'Pump parts',
    '841440': 'Towed air compressors', '841480': 'Air/vacuum pumps & compressors', '841490': 'Compressor & fan parts',
    '842121': 'Water filtering & purifying machinery', '842199': 'Filter & purifier parts',
    '841989': 'Thermal treatment plant', '847982': 'Mixing & stirring machines',
    '853710': 'Control panels (≤1 000 V)', '902610': 'Flow & level meters', '902620': 'Pressure gauges',
    '902730': 'Spectrometers', '902789': 'Analysis instruments n.e.c.', '902790': 'Instrument parts',
};

// Money in three significant figures, as UN publications round estimates: $6.66B, $871M, $38.2M, $467K
export const fmtUSD = (v) => {
    const a = Math.abs(v);
    const s = v < 0 ? '-' : '';
    const sig3 = (x) => x.toFixed(x >= 99.95 ? 0 : x >= 9.995 ? 1 : 2);
    if (a >= 999.5e6) return s + '$' + sig3(a / 1e9) + 'B';
    if (a >= 999.5e3) return s + '$' + sig3(a / 1e6) + 'M';
    if (a >= 1e3) return s + '$' + sig3(a / 1e3) + 'K';
    return s + '$' + d3.format(',.0f')(a);
};

export function tradeYoY(current, previous) {
    if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
    const pct = Math.round((current / previous - 1) * 1000) / 10;
    const direction = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
    const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
    return { label: `${sign}${Math.abs(pct).toFixed(1)}%`, direction };
}
export const fmtPct = (v, digits = 1) => (v == null || isNaN(v)) ? '—' : d3.format(`.${digits}f`)(v) + '%';

export const STATE = {
    year: CONFIG.defaultYear,
    product: 'all',          // 'all' | group id | HS6 code
    duty: 'MFN',             // 'MFN' | 'AHS'
    region: 'Global',
    group: null,             // an economic group (src/groups.js: 'ldc', 'sub:Eastern Africa', …) or null; regions stay `region`
    selectedExporters: new Set(),
    selectedImporters: new Set(),
    flowFilters: new Set(['north-south', 'south-north', 'south-south', 'north-north']),
    thresholdMode: 'auto',
    importerNeed: 'all',     // 'all' | 'high' (highest-need importers) | 'ldc' (least developed countries, story only)
    flowMetric: 'duty',      // arcs: 'duty' (estimated duties paid) | 'value' (trade value)
    flowView: 'importers',   // arcs shown: 'importers' (none; importer circles) | 'top' | 'region' | 'all'
    view: '2d',              // '2d' (flat, top-down; importer circles coloured by tariff; the default) | '3d' (tariff walls, tilted)
    focusedIso: null,
    // explorer: the view (tab), the map lens and their options
    tab: 'map',              // 'map' | 'race' | 'compare' | 'products' | 'table'
    lens: 'tariffs',         // 'tariffs' | 'flows' | 'water' ('story' while the story draws the map)
    storyNodes: 'duty',      // the story's circles: 'duty' (duties paid, coloured by tariff) | 'perPerson' (imports per person)
    flowInto: 'high',        // Trade flows: into the highest-need economies or all
    focusDir: 'imp',
    flowMap: 'hhi',          // Trade flows: the land shows 'hhi' | 'intensity' | 'special' | 'potential' (CONFIG.flowMaps)         // the focused economy's suppliers ('imp') or markets ('exp')
    raceWho: 'suppliers',    // Over time: 'suppliers' | 'buyers'
    raceOf: 'all',           // Trends: 'all' | 'high'
    bubble: 'duty',          // Compare: bubble size = 'duty' | 'imports'
    compareChart: 'need',    // Compare: 'need' (need against tariff) | 'gravity' (imports against a gravity model, experimental)
    colorBy: 'tariff',       // Compare: bubble colour = 'tariff' | 'region' | 'dev'

    // loaded data
    countries: {}, products: null, tariffs: {}, water: {}, walls: {}, flowsByYear: {}, trend: null,
    // derived
    tariffView: {},          // iso -> {value, year, n}
    mapTariffView: {},       // rates reported in the selected year
    filteredFlows: [],
    allFlows: [],
    nodeStats: {},
    effectiveThreshold: 0,
    totalScope: 0,
};

// Tariff colour scale, re-centred on the median economy whenever the goods / measure change (Data.computeTariffView).
// Stops: 0, median, 40 % of the way from the median to the cap, cap. `mid` is the median kept within a range the
// shader can interpolate (> 0, well below the cap); `median` is the true value shown in legends.
export const TARIFF_SCALE = {
    median: 3.5, mid: 3.5, domain: [0, 3.5, 10, 20], _scale: null,
    set(median) {
        const cap = CONFIG.tariff.cap;
        this.median = Number.isFinite(median) ? median : this.median;
        this.mid = Math.min(Math.max(this.median, 0.25), cap * 0.6);
        this.domain = [0, this.mid, this.mid + (cap - this.mid) * 0.4, cap];
        this._scale = d3.scaleLinear().domain(this.domain).range(CONFIG.tariff.colors).clamp(true);
    },
};
TARIFF_SCALE.set(3.5);
export const tariffColor = (v) => TARIFF_SCALE._scale(v);
export const tariffMapColor = (v) => v === 0 ? '#c3ddcf' : tariffColor(v);
