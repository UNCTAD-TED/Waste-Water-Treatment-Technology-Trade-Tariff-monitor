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

    // UNCTAD flow-category colours (same semantics as the SHC monitor).
    flowColors: {
        'north-south': '#009EDB',  // UNCTAD Blue
        'south-north': '#72BF44',  // UNCTAD Green
        'south-south': '#FBAF17',  // UNCTAD Yellow
        'north-north': '#AEA29A',  // UNCTAD Grey
    },
    flowLabels: {
        'north-south': 'North → South',
        'south-north': 'South → North',
        'south-south': 'South → South',
        'north-north': 'North → North',
    },

    // One variable = one hue, in every view:  need = UN purple · tariff = UN red (blue where below the median) · duties/trade = UN yellow.
    // Ground choropleth: % of population WITHOUT safely managed drinking water (sequential UN purple: no "water" or good/bad connotation, unlike blue).
    need: {
        domain: [0, 20, 40, 60, 80, 100],
        colors: ['#f4f0f6', '#e2d3e7', '#c7a9d0', '#a978b6', '#8a4f9e', '#5e2b75'],
        noData: '#f7f5f3',   // base of the 'no data' hatch (see noDataHatch) — must never look like a low value
        noDataLine: '#cbc3bd',
        neutral: '#dcd6d0',  // areas whose final status has not been agreed (no colour-code in the UN map data): no economy's colour
        plain: '#e9e5e1',    // land when the lens draws its data as circles or arcs
        border: '#ffffff',   // UN cartographic standard: white borders
    },

    // Duties (circles and arcs) in UN yellow, so they never share a hue with the purple need ground or the red tariff walls.
    // Colour = effective duty rate (duty ÷ trade value, %), anchored on the WORLD AVERAGE effective rate for the selected
    // goods / measure (computed at run time, e.g. 2.45 % for all goods, MFN, 2024). Stops sit at 0, ½ average, average,
    // between average and cap, cap: grey (0 %, shipment before duty) → pale yellow → UN yellow (= average) → orange → brown.
    arcRate: {
        cap: 15,
        colors: ['#8c8279', '#e8d28f', '#fbaf17', '#e07b00', '#8a4300'],
    },

    // Compare bubbles coloured by group instead of by tariff. Regions: five hues that stay apart for colour-blind readers
    // in a scatter (any two can touch); development is ordered, so one hue from light to dark (least developed = darkest).
    // `id` matches countries.json (region; dev 'north' / 'south'; ldc).
    groups: {
        region: {
            label: 'Region',
            items: [{ id: 'Africa', label: 'Africa', color: '#a35f2a' }, { id: 'Americas', label: 'Americas', color: '#89ae37' },
                { id: 'Asia', label: 'Asia', color: '#8b2868' }, { id: 'Europe', label: 'Europe', color: '#235bc8' },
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

    // Tariffs: wall height (3D) is the absolute simple-average tariff (%), capped. Colour (walls, 2D circles, scatter dots) is
    // diverging around the MEDIAN economy for the selected goods / measure (see TARIFF_SCALE below): UN blue = below the
    // median, neutral grey = at it, UN red = above, dark red = the cap.
    tariff: {
        cap: 20,                                   // % at which the wall stops growing
        guides: [5, 10, 20],                       // reference levels drawn on the ruler / focus rings
        colors: ['#2f86c4', '#e9e5e2', '#eb1f48', '#9b1830'],   // below median · median · above · cap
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
    arcMaxWidth: 7,           // px
    arcMinWidth: 1.2,
    arcLift: 0.32,            // apex height as share of chord length
    textureWidth: 4096,
    maxArcs: 40,
    topArcs: 15,              // 'Top' view: largest duty corridors into highest-need importers
    regionArcs: 14,           // 'By region' view: exporter → importing-region corridors
    hoverArcs: 8,             // supplier arcs drawn when hovering an economy
    circleMaxRadius: 9,       // scene units (world ≈ 550 wide) for the largest duty payer
    circleMinRadius2d: 1.6,   // 2D view: smallest circle, so small heavily taxed economies stay visible
    circleUniformRadius: 2.2, // 'Tariffs' lens dots: one size (the colour is the data)
    perPersonMaxRadius: 6,    // the story's imports-per-person circles (one per economy: smaller, so Europe stays readable)
    perPersonCap: 300,        // USD per person at which those circles stop growing (re-export hubs reach $1,000+)
    perPersonMinPop: 1e6,     // no circle for economies of fewer people (tiny populations make per-person figures jumpy)
    arcStepAt: 0.5,           // share of the arc where the duty is added (same place on every arc)
    arcStepExaggeration: 4,   // extra width after the step = width × rate × this (tariffs of 1–12 % are invisible at 1×)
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
export const fmtPct = (v, digits = 1) => (v == null || isNaN(v)) ? '—' : d3.format(`.${digits}f`)(v) + '%';

export const STATE = {
    year: CONFIG.defaultYear,
    product: 'all',          // 'all' | group id | HS6 code
    duty: 'MFN',             // 'MFN' | 'AHS'
    region: 'Global',
    selectedExporters: new Set(),
    selectedImporters: new Set(),
    flowFilters: new Set(['north-south', 'south-north', 'south-south', 'north-north']),
    thresholdMode: 'auto',
    importerNeed: 'all',     // 'all' | 'high' (highest-need importers) | 'ldc' (least developed countries, story only)
    flowMetric: 'duty',      // arcs: 'duty' (estimated duties paid) | 'value' (trade value)
    arcColor: 'rate',        // arc colour: 'rate' (effective duty rate) | 'ns' (North/South category)
    flowView: 'importers',   // arcs shown: 'importers' (none; importer circles) | 'top' | 'region' | 'all'
    view: '2d',              // '2d' (flat, top-down; importer circles coloured by tariff; the default) | '3d' (tariff walls, tilted)
    focusedIso: null,
    // explorer: the view (tab), the map lens and their options
    tab: 'map',              // 'map' | 'race' | 'compare' | 'products' | 'table'
    lens: 'tariffs',         // 'tariffs' | 'duties' | 'flows' | 'water' ('story' while the story draws the map)
    storyNodes: 'duty',      // the story's circles: 'duty' (duties paid, coloured by tariff) | 'perPerson' (imports per person)
    flowInto: 'high',        // Trade flows: into the highest-need economies or all
    flowShow: 'corridors',   // Trade flows: the largest corridors or by importing region
    focusDir: 'imp',         // the focused economy's suppliers ('imp') or markets ('exp')
    raceWho: 'suppliers',    // Over time: 'suppliers' | 'buyers'
    raceOf: 'high',          // Over time: of the highest-need economies or all
    bubble: 'duty',          // Compare: bubble size = 'duty' | 'imports'
    colorBy: 'tariff',       // Compare: bubble colour = 'tariff' | 'region' | 'dev'

    // loaded data
    countries: {}, products: null, tariffs: {}, water: {}, walls: {}, flowsByYear: {}, trend: null,
    // derived
    tariffView: {},          // iso -> {value, year, n}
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
