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
        // no data: a neutral grey hatch, cooler and stronger than any pale class of the maps (the palest, Need and imports'
        // #efe8d6, was hard to tell from the earlier warm #f0eeeb / #a9a4a0 hatch at a glance)
        noData: '#e9e9e9',
        noDataLine: '#9e9994',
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
    // How many of the largest routes Trade flows draws (STATE.routeCount, `n=` in the link when not the first). No "all": some
    // 15,000 routes a year; the 100 largest carry about half of the value.
    routeCounts: [20, 50, 100],
    // A route's history (click a route on Trade flows): below this value in every year (USD) the series is too small to chart
    // (a few shipments make it jump); the view then states the latest value instead
    pairMinValue: 1e6,
    // Safe Water lens: one circle per economy, area = the number of people without safely managed drinking water (Data.peopleWithout),
    // an outline in UN dark blue over a faint fill so the land's share stays readable under it (blue against the cream-to-brick ramp:
    // apart in hue and lightness for colour-blind readers). No circle under `min` people (a dust of dots otherwise); the key's sizes.
    peopleCircles: { color: '#004990', min: 1e6, keys: [1e8, 1e7] },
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

    // The two experimental trade-economics measures (`exp` below: imports per $1,000 of GDP, share of all imports against the
    // world): off = not in the Trade flows menu, the profile's Trade Access or the economies CSV, and an old link to one opens the
    // default measure. Their code and public/data/economics.json stay (docs/EXPERIMENTAL_ECONOMICS.md).
    showExperimental: false,

    // Tariffs: what the land shows (STATE.tariffMap, tm= in the link when not 'mfn'): the MFN rate, or the MFN average on the goods
    // minus the economy's MFN mean on all goods (Data.mfnVsAll, World Bank WDI), in points. Diverging around zero: purple below
    // (taxed less than its imports on average), orange above (PuOr: apart for colour-blind readers, and from the tariff reds),
    // a neutral band within half a point (three quarters of the WDI all-goods means move by less than that in a year or two).
    // Bands on the difference rounded to one decimal (vsAllBand). Must match VSALL_EDGES in scripts/process_wwt.py.
    tariffMaps: {
        mfn: { label: 'MFN rate' },
        vsall: { label: 'Against its average for all goods', edges: [-10, -5, -0.5, 0.5, 5],
            colors: ['#542788', '#8073ac', '#c9c1e0', '#ebe7e1', '#f6b26b', '#b35806'],
            labels: ['10 points or more below', '5 to 10 points below', '0.5 to 5 points below', 'Within half a point', '0.5 to 5 points above', '5 points or more above'] },
    },

    // Trade flows: what the land shows (STATE.flowMap). Supplier concentration (above), the duties its exports face, imports per person,
    // need and imports, then two experimental measures from
    // public/data/economics.json (scripts/process_economics.py): bands, colours (sequential teal; diverging brown-teal around
    // the world's level) and the words of their key. `basis` says what the measure rests on.
    flowMaps: {
        hhi: { label: 'Supplier concentration', short: 'concentration' },
        faced: { label: 'Duties its exports face', short: 'per $100 exported', bands: [1.5, 3, 5],
            colors: ['#f6e3dc', '#f2b4a2', '#e0644e', '#9b1f2e'], labels: ['Under $1.50 per $100', '$1.50 to $3', '$3 to $5', '$5 or more'],
            basis: 'estimated MFN duties in its markets' },
        // Two measures on validated data (the story's equipment chapter, the Water lens), not experimental. `fixedYear`: always
        // CONFIG.ppYears (2022-2024 average ÷ the population of 2024, UN WPP 2024), whatever the year chosen; they follow the goods.
        // `profile`: the profile section a click opens. Imports per person: petrol blue, apart from the need browns and the tariff reds;
        // bands from $5 to $150, so re-export hubs ($1,000+) share the top band. Must match PP_BANDS in scripts/process_wwt.py.
        perperson: { label: 'Imports per person', short: 'per person', fixedYear: true, profile: 'water', bands: [5, 20, 50, 150],
            colors: ['#e6eff3', '#b7d2de', '#7aaec4', '#3c7f9e', '#17506b'],
            labels: ['Under $5 per person', '$5 to $20', '$20 to $50', '$50 to $150', '$150 or more'],
            basis: 'UN World Population Prospects 2024' },
        // Need and imports: the share of people without safely managed drinking water against imports per person, each against its
        // median (Data.needAndImports). Four classes, not an ordered measure: `classes` instead of bands (v = the class's index); each
        // class says where the two measures stand against their medians (`water`, `imports`), never what an economy needs (domestic
        // production is unknown). Purple = share without safe water above the median (darker where imports are below it: the most
        // emphatic colour), sand = below the median (recedes). Lightness alone keeps the four apart for colour-blind readers.
        // Ids = the class names in scripts/validation.json (need_and_imports_2024).
        needimp: { label: 'Need and imports', short: 'need and imports', fixedYear: true, profile: 'water',
            classes: [
                { id: 'water_above_imports_below', water: 'above', imports: 'below', color: '#6b2c7f' },
                { id: 'water_above_imports_above', water: 'above', imports: 'above', color: '#c4a3d1' },
                { id: 'water_below_imports_below', water: 'below', imports: 'below', color: '#d9c9a0' },
                { id: 'water_below_imports_above', water: 'below', imports: 'above', color: '#efe8d6' },
            ],
            basis: 'WHO/UNICEF JMP and UN World Population Prospects 2024' },
        intensity: { label: 'Imports per $1,000 of GDP', short: 'per $1,000 of GDP', exp: true, bands: [1.5, 3, 6],
            colors: ['#e5f0ed', '#b0d5cb', '#69ab9a', '#2a7968'], labels: ['Under $1.50', '$1.50 to $3', '$3 to $6', '$6 or more'],
            basis: 'World Bank GDP (current US$)' },
        special: { label: 'Share of all imports, against the world', short: 'against the world share', exp: true, bands: [0.5, 0.8, 1.25, 2],
            colors: ['#a8743f', '#ddc49c', '#ecebe5', '#92c5ba', '#2e8577'], labels: ['Under half the world share', '0.5 to 0.8×', 'About the world share', '1.25 to 2×', 'Twice or more'],
            basis: 'UN Comtrade total merchandise imports' },
    },
    // Imports per person and need and imports: an economy whose exports of the goods (in the year, the goods selected) are more than
    // this share of its imports of them gets a sentence in its profile rows: it also exports this equipment, so its imports may
    // understate what it uses. A working threshold, not an estimate. Must match EXPORTER_NOTE_SHARE in scripts/process_wwt.py.
    exporterNoteShare: 0.25,
    // Imports per person (and need and imports, the exporter note): the yearly average of these years' imports ÷ the population of
    // the last (UN WPP 2024), so one year's large order does not set an economy's figure. The growth the story states compares this
    // average with the average of the first three years (CONFIG.years). Must match PP_YEARS in scripts/process_wwt.py.
    ppYears: [2022, 2023, 2024],
    // Data corrections the browser must know (scripts/process_wwt.py, docs/METHODOLOGY.md "Data corrections"). Open ship registries:
    // their recorded imports include equipment delivered to ships registered there, so they are left out of imports per person and
    // need and imports (no data there); trade totals and routes stay. Must match SHIP_REGISTRY in the pipeline.
    shipRegistry: ['MHL', 'LBR'],
    // Economies whose trade UN Comtrade records with another economy's: they have no code of their own in data/raw/comtrade_wwt.csv.gz,
    // neither as reporter nor as partner (Comtrade 251 France includes Monaco and the French overseas departments, Mayotte since it
    // joined them in 2014 (it is a partner up to 2013); 757 Switzerland includes Liechtenstein; 842 the United States of America
    // includes Puerto Rico and the United States Virgin Islands; 826 the United Kingdom, the Isle of Man). The profile and the
    // per-person maps say so instead of showing $0 or "no data" without a reason (Data.recordedWith, Data.ppNoData).
    recordedWith: { GLP: { with: 'FRA' }, GUF: { with: 'FRA' }, MTQ: { with: 'FRA' }, REU: { with: 'FRA' }, MCO: { with: 'FRA' },
        MYT: { with: 'FRA', since: 2014 }, LIE: { with: 'CHE' }, PRI: { with: 'USA' }, VIR: { with: 'USA' }, IMN: { with: 'GBR' } },
    // MFN schedules older than this year are shown in the profile only (tariffs.json MFN_old): not in comparisons or estimates.
    // Must match TARIFF_MIN_YEAR in the pipeline.
    tariffMinYear: 2015,
    // The Tariffs map reads the annual WITS file (tariffs-annual.json) only for years before an economy's latest schedule in
    // tariffs.json (Data.computeMapTariffView). Economies with no schedule there are not drawn, except up to the year named here:
    // Mayotte's rates before it entered the EU customs territory in 2014 (its own record is withheld: EXCLUDED_TARIFF_RECORDS).
    annualOnlyTariffs: { MYT: 2013 },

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
    circleMaxRadius: 9,       // scene units (world ≈ 550 wide) for the largest duty payer
    circleMinRadius2d: 1.6,   // 2D view: smallest circle, so small heavily taxed economies stay visible
    perPersonMaxRadius: 6,    // the story's imports-per-person circles (one per economy: smaller, so Europe stays readable)
    perPersonCap: 300,        // USD per person at which those circles stop growing (re-export hubs reach $1,000+)
    perPersonMinPop: 1e6,     // no circle for economies of fewer people (tiny populations make per-person figures jumpy)
    peopleMaxRadius: 8,       // Safe Water lens: the circle of the economy with the most people without safely managed water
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

// Estimated duties (at MFN rates, an upper bound) in two significant figures, so they do not look more exact than they are:
// $6.7B, $870M, $38M, $4.6K. `words`: "$870 million" (the story). Trade values keep fmtUSD.
export const fmtDuty = (v, words = false) => {
    if (v == null || !Number.isFinite(v)) return '—';
    const r = Number(Math.abs(v).toPrecision(2)), s = v < 0 ? '-' : '';
    const two = (x) => (x >= 9.95 ? Math.round(x).toString() : x.toFixed(1));
    const [d, unit, word] = r >= 1e9 ? [1e9, 'B', ' billion'] : r >= 1e6 ? [1e6, 'M', ' million'] : r >= 1e3 && !words ? [1e3, 'K', ''] : [1, '', ''];
    return d === 1 ? `${s}$${d3.format(',.0f')(r)}` : `${s}$${two(r / d)}${words ? word : unit}`;
};

// A signed number with a true minus sign (U+2212), as in the keys and the YoY figures: +4.0, −4.0, 0.0
export const fmtSigned = (v, digits = 1) => {
    const r = Number(v.toFixed(digits));
    return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(digits)}`;
};
export function tradeYoY(current, previous) {
    if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
    const pct = Math.round((current / previous - 1) * 1000) / 10;
    const direction = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
    const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
    return { label: `${sign}${Math.abs(pct).toFixed(1)}%`, direction };
}
// Dollars per person in three significant figures: $5.57, $21.7, $133, $1,240
export const fmtPerPerson = (v) => '$' + (v >= 99.95 ? d3.format(',.0f')(v) : v >= 9.995 ? v.toFixed(1) : v.toFixed(2));
// The Trade flows measures on offer: the experimental ones only with CONFIG.showExperimental
export const flowMapsShown = () => Object.entries(CONFIG.flowMaps).filter(([, m]) => !m.exp || CONFIG.showExperimental);

// A span of years in words: "2022–2024" (CONFIG.ppYears by default)
export const ppSpan = (years = CONFIG.ppYears) => `${years[0]}–${years[years.length - 1]}`;

// People in UN style: 1.2 billion, 163 million, 4.5 million, 820 thousand
export const fmtPeople = (v) => (v >= 1e9 ? `${Number((v / 1e9).toFixed(1))} billion` : v >= 1e6 ? `${Number((v / 1e6).toFixed(v >= 1e7 ? 0 : 1))} million` : `${Math.round(v / 1e3)} thousand`);

export const fmtPct =(v, digits = 1) => (v == null || isNaN(v)) ? '—' : d3.format(`.${digits}f`)(v) + '%';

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
    routeCount: 20,          // Trade flows: how many of the largest routes are drawn (CONFIG.routeCounts)
    pair: null,              // Trade flows: the route whose history the panel shows, { exp, imp } (rt=EXP-IMP in the link)
    focusDir: 'imp',         // the focused economy's suppliers ('imp') or markets ('exp')
    tariffMap: 'mfn',        // Tariffs: the land shows 'mfn' (the MFN rate) | 'vsall' (against its average for all goods; CONFIG.tariffMaps)
    flowMap: 'hhi',          // Trade flows: the land shows 'hhi' | 'faced' | 'intensity' | 'special' | 'perperson' | 'needimp' (CONFIG.flowMaps)
    raceWho: 'suppliers',    // Over time: 'suppliers' | 'buyers'
    raceOf: 'all',           // Trends: 'all' | 'high'
    bubble: 'duty',          // Compare: bubble size = 'duty' | 'imports'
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

// The Trade flows land (STATE.flowMap): its key (supplier concentration takes its bands from CONFIG.hhi), and the colour of a value:
// the band of an ordered measure, or the class of a typology (`classes`, v = the class's index); null = no data
// A class of need and imports in words: where each measure stands against its median (never what the economy needs)
export const needImpWords = (c) => `Share without safely managed drinking water ${c.water} the median; imports per person ${c.imports} the median`;
export const flowMapSpec = (m = STATE.flowMap) => (m === 'hhi' ? { ...CONFIG.hhi, ...CONFIG.flowMaps.hhi } : CONFIG.flowMaps[m]);
// Tariffs, against all goods: the band of a difference in points (CONFIG.tariffMaps.vsall), on its value rounded to one decimal;
// index 3 = within half a point either way; null = no data
export const vsAllBand = (d) => {
    if (d == null || !Number.isFinite(d)) return null;
    const r = Math.round(d * 10) / 10, [e0, e1, , e3, e4] = CONFIG.tariffMaps.vsall.edges;
    return Math.abs(r) <= e3 ? 3 : r < e0 ? 0 : r < e1 ? 1 : r < 0 ? 2 : r < e4 ? 4 : 5;
};
export const flowMapColor = (v, m = STATE.flowMap) => {
    if (v == null) return null;
    const fm = flowMapSpec(m);
    return fm.classes ? fm.classes[v]?.color ?? null : fm.colors[d3.bisectRight(fm.bands, v)];
};
export const tariffMapColor = (v) => v === 0 ? '#c3ddcf' : tariffColor(v);
