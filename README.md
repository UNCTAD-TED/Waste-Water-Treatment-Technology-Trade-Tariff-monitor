# SMEP Wastewater Treatment Technology: Trade & Tariff Monitor

A 2.5D dashboard showing that economies with the least access to safely managed drinking water apply the highest tariffs on water and
wastewater treatment (WWT) equipment, together with bilateral trade in that equipment.

![Default view](docs/screenshots/default.png)

- **Ground**: share of the population without safely managed drinking water (WHO/UNICEF JMP 2024)
- **Walls**: simple-average MFN tariff on the selected goods (WITS/TRAINS), capped at 20%
- **Arcs**: bilateral trade (UN Comtrade 2010–2024, importer-reported with exporter mirror fallback)

The UI, styling and interaction model are reused from the SHC monitor (`SHC-trade-visualization - UNCTADstyled`).
This repository is self-contained: the app, the data pipeline and its raw inputs all live here.

## Run

```bash
npm install
npm run dev       # http://localhost:5174
npm run build     # -> dist/ (static, base './', can be hosted in any folder)
npm run preview   # serve dist/ on http://localhost:8080
npm run lint      # ESLint
npm test          # build + real-browser interaction checks (see QA)
```

`main` is deployed to GitHub Pages by `.github/workflows/deploy.yml` (`npm ci`, lint, build). `.github/workflows/ci.yml`
runs lint and `npm test` on every push and pull request. Needs Node 20.19+.

## Data pipeline

`public/data/*.json` is generated; do not edit it by hand. To rebuild it from the raw inputs in `data/raw/`
(sources and provenance: [`data/raw/README.md`](data/raw/README.md)):

```bash
pip install -r requirements.txt
npm run data      # python scripts/process_wwt.py -> public/data/*.json, flows/, pairs/ + scripts/validation.json
```

Re-running on the committed inputs reproduces the committed outputs byte for byte. To refresh the trade data, export a new
UN Comtrade country report and run `python scripts/extract_comtrade.py <Country_Report.csv>` first.

The second page, "Where wastewater is treated" (`treatment.html`), has its own step (after `npm run data`, whose
`countries.json` it reads):

```bash
npm run data:treatment   # python scripts/process_treatment.py -> public/data/treatment/ + scripts/validation_treatment.json
```

The experimental trade economics (two Trade flows map measures and their rows in a profile's Trade Access; hidden unless
`CONFIG.showExperimental` is on) have their own step too, after `npm run data` (see [`docs/EXPERIMENTAL_ECONOMICS.md`](docs/EXPERIMENTAL_ECONOMICS.md)):

```bash
python scripts/fetch_wdi_gdp.py                         # World Bank GDP -> data/raw/wdi_gdp.csv (only to refresh it)
COMTRADE_KEY=... python scripts/fetch_comtrade_total.py # UN Comtrade total imports -> data/raw/comtrade_total_imports.csv (idem)
npm run data:economics   # python scripts/process_economics.py -> public/data/economics.json + scripts/validation_economics.json
```

## Layout

| Path | Purpose |
|---|---|
| `scripts/process_wwt.py` | Data pipeline: country codes, mirror trade, tariffs, water, wall geometry, validation; the data corrections are named rules at its top (`WITS_REPORTER_FIX`, `FORMER_SUDAN`, `EXCLUDED_TARIFF_RECORDS`, `TARIFF_MIN_YEAR`, `EXCLUDED_ROWS`, `NO_EXPORTS_FROM`, `SHIP_REGISTRY`, …; docs/METHODOLOGY.md section 2b) |
| `scripts/extract_comtrade.py` | Reduces the full Comtrade export (~190 MB) to `data/raw/comtrade_wwt.csv.gz` |
| `scripts/extract_wpp.py` | Reduces the UN WPP 2024 population file (~17 MB) to `data/raw/wpp2024_population.csv` |
| `scripts/extract_m49.py` | Official UN names (UNSD M49 overview page) to `data/raw/un_m49_names.csv`, used for every name and map label |
| `scripts/fetch_wdi_mfn.py` | Each economy's MFN average on all goods (World Bank WDI, no key) to `data/raw/wdi_mfn_all_goods.csv`, set against the 16 goods' in the profile (only to refresh it) |
| `scripts/validation.json` | Figures checked after each run (coverage, spot checks, need-quartile medians, groups, MFN against all goods, supplier concentration, imports per person, need and imports, `data_corrections`: what each correction touched) |
| `scripts/process_economics.py` | Experimental: GDP and total imports per economy -> `public/data/economics.json`, `scripts/validation_economics.json` |
| `scripts/fetch_wdi_gdp.py`, `scripts/fetch_comtrade_total.py` | Fetch the economics inputs (World Bank API; Comtrade API with `COMTRADE_KEY` from the environment, never stored) |
| `data/raw/` | Raw pipeline inputs (trade, tariffs, water, country metadata) |
| `src/config.js` | Colours, `VIEW3D` tunables (camera angle, wall height, arc widths…), state |
| `src/data.js` | Loading, product aggregation, flow filtering (SHC auto threshold), need/tariff quartiles |
| `src/map3d.js` | Three.js scene: ground texture, tariff walls (shader), arcs, nodes, labels, picking |
| `src/main.js` | UI wiring: lenses and views, map legend, explorer controls, tooltip, animation, phone tab bar |
| `src/panel.js` | Profile (right): the world / region in scope (with breakdowns), an economic group, or the selected economy (Trade Access) |
| `src/groups.js` | Economic groups for the location menu and group profiles: development status, LDCs, LLDCs, SIDS, the EU, the highest-need economies, UNCTAD subregions |
| `src/views/` | Over time (`race.js`), Compare (`compare.js`: need × tariff) |
| `src/search.js` | The location menu: world, regions with their subregions, economic groups, economies |
| `src/timeline.js` | Time line (bottom): trade in scope per year from `data/trend.json`; click or drag to choose the year |
| `src/story.js` | The story (first screen): chapters, their figures and map scenes (`Map3D.frameLonLat`, `setEmphasis`, `setNodesVisible`) |
| `src/styles/` | `controls.less` (tabs, fields, search), `header`, `kpi`, `map` (overlays, legend, tools, tooltip), `timeline`, `story`, `panels`/`panel` (profile), `wwt` (stage bar and views), `mobile`, `modals` |
| `src/csv.js`, `src/deepLink.js`, `src/methodology.js`, `src/snapshot.js` | CSV export, shareable URL hash, methodology modal, PNG export (the explorer's map, or a story chapter's map with its headline) |
| `public/data/pairs/IMP.json` | One importer's suppliers year by year, 2010-2024 (16 values a year, and the share of each year's value known only from the supplier's report): a route's history in one small fetch (click a route on Trade flows, `rt=EXP-IMP`); written by the pipeline, which checks that the suppliers add up to `trend.json` |
| `public/data/download/wwt-dashboard-data.zip` | Data package (Export → Data package): every economy and MFN rate by HS code, with a data dictionary; written by the pipeline |
| `public/og-image.png`, `qa/og-image.mjs` | Link-preview image (the story cover at 1200×630) and the script that makes it |
| `treatment.html`, `src/treatment/` | Second page, "Where wastewater is treated": `main.js` (data, address, profile, tooltip), `scene.js` (Three.js: population columns, plants, city labels, camera), `strip.js` (every economy on one line); styles in `src/styles/treatment.less` |
| `scripts/process_treatment.py` | Its data: plants and cities placed on the UN map, people served by economy / region / world, the population grids (`public/data/treatment/`) |
| `scripts/extract_hydrowaste.py`, `extract_ucdb.py`, `extract_ghspop.py`, `extract_citycells.py` | Reduce HydroWASTE, the GHS Urban Centre Database and GHS-POP (per economy; 1 km around cities; with the people of each cell with no plant on record within 10 km) to `data/raw/` (see its README) |
| `qa/` | Playwright checks against a running preview server (see below) |
| `docs/` | [`METHODOLOGY.md`](docs/METHODOLOGY.md), screenshots, and `archive/` (the original plan, build log and hand-off report) |

## QA

The QA scripts drive a real browser (Chromium with software GL). `npm test` builds, serves `dist/` on a free port, runs
`qa/interact.mjs` (~40 checks, including "JS totals = pipeline totals"; fails on any console error), then `qa/treatment.mjs`
(the treatment page: its figures against `scripts/validation_treatment.json`, the strip, the flat map, a click on a column,
no console errors; it waits for `body.tp-moving` to clear after each move; `--shots` saves screenshots) and stops the server.

To run the scripts individually against a preview server:

```bash
npm run build && npm run preview          # terminal 1 (http://localhost:8080)
node qa/interact.mjs                      # terminal 2: interaction checks
node qa/shots.mjs                         # screenshots of key states -> qa/shots/ (git-ignored)
node qa/perf.mjs                          # update/year-switch timing and fps
```

Pass another base URL as the first argument if 8080 is taken (e.g. `node qa/interact.mjs http://localhost:8081/`).
The browser is found automatically (`PW_CHROME` overrides it); otherwise run `npx playwright install chromium`.

## Screen layout

**Story (first screen, no hash in the address).** A cover for the UN 2026 Water Conference (three figures: the share of people without
safely managed drinking water who live where these tariffs are above the median, the median tariff where access is least against best,
the duties the highest-need economies pay; each figure opens the chapter that backs it), then seven chapters over the full-screen map:
the people without safely managed drinking water (the 40 highest-need economies; economies without a WHO/UNICEF estimate hatched),
the equipment (imports per person by group, the median economy; on the map, one circle per economy over the need ground, no tariff colour
yet), the tariff walls (3D, Africa) with the median tariff where access is best against least, the 26 high need · high tariff economies
(the scatter), spare parts against the machines they keep running (walls of the parts), who pays (their share of the duties against their
share of imports, and the duties on every $100 by group, with the least developed countries), and the question UNCTAD brings to the
conference (quoted from its input to the concept papers; the map shows the 26 economies). The story draws no arcs: each map shows what
its headline says. **In every comparison across economies the EU counts once** (one common tariff; `Data.units`); people =
UN population 2024 × the JMP share. Each chapter: a headline that says what the finding means, one line on
why it matters (`.st-why`), then the evidence. **The story points at groups and names no economy** (no names in the words or on its
map; `qa/interact.mjs` checks it): an economy's own figures are in the explorer, which the last chapter opens through "Find an economy".
Scrolling moves from chapter to chapter (`src/story.js`); every figure is computed from the loaded data for the reference view.
On a phone each chapter starts with the map in the top half and the words on a sheet below. `node qa/story-shots.mjs [baseUrl]`
screenshots every chapter (desktop and phone) to `qa/shots/`.
Each chapter can be passed on: "Copy link to this chapter" (`#story=N` opens the story there) and "Save the map as an image"
(the chapter's map with its headline, why it matters and the sources). MFN and HS are explained where they first appear (dotted underline).
"Explore the data" opens the explorer; the explorer's **Story** button opens the story again.

**Explorer.** Header with the title, Story and Export, followed by Equipment and the shared region and economy selector.
The desktop layout gives 70% to the stage and 30% to the profile. A selected economy’s overview shows trade for the selected year
and its global MFN tariff rank. Shortcuts open the trade trend, tariffs by technology, HS-level trade, estimated import duties (a total for the economy; suppliers with their trade value only),
or tariffs and water access.
The timeline controls the trade year. The footer opens Source & Methodology.

The stage bar holds the **views** (right: Map · Over time · Compare) and, on the map, the **lens** (left):

| Lens | Question | Encoding | Options |
|---|---|---|---|
| Tariffs (default) | Where are tariffs high? | Ground = MFN tariff, or (Colour field) the MFN average on the goods against the economy's MFN average on all goods, in points (`CONFIG.tariffMaps`, diverging, neutral within half a point; EU members the EU's value) | Colour: MFN rate / Against its average for all goods (`tm=vsall`, written when not the default) |
| Trade Flow | Where does the equipment come from, and how concentrated are the suppliers? | Ground = supplier concentration (HHI; the EU one supplier and one importer), the duties an economy's exports face, imports per person, need and imports (the share without safely managed drinking water and imports per person, each against its median; imports a year, 2022–2024 average), or, with `CONFIG.showExperimental` only, imports per $1,000 of GDP, share of all imports against the world (`fm`); the 20 / 50 / 100 largest routes (with a region selected, the largest routes within it: exporter and importer both in the region; a region with fewer routes shows them all), colour = direction of trade (developed/developing, as in the SHC monitor), width = √ trade | Routes 20 / 50 / 100 (`n=`, written when not 20); the legend switches directions off and on; the highest-need importers' routes = the highest-need group (old `fi=high` links open it) |
| Safe Water | Where is safe water lacking? | darker brick = a larger share without safely managed drinking water; blue circles = the number of people without it (area-proportional, per economy, none under 1 million: `CONFIG.peopleCircles`, `VIEW3D.peopleMaxRadius`) | – |

The Explorer draws a single world as SVG using the shared UNCTAD/SHC map layers and the Natural Earth projection, with small-economy markers.
The Tariffs layer uses the selected year's reported MFN rates from WITS/TRAINS, with hatching for missing records. When there are no schedules for the entire year, it shows the labelled latest-available snapshot.
`pwsh -File scripts/fetch_wits_mfn_annual.ps1` refreshes `public/data/tariffs-annual.json` from the WITS API (World partner 000, reported simple-average MFN rates; PowerShell 7;
`-Reporters 891` merges one WITS reporter, here Serbia, into the existing file). The map reads it only for the years before each
economy's latest schedule in `tariffs.json`; for that year it shows the profile's rate (`Data.computeMapTariffView`).
Multi-product map averages exclude four products with changes in HS2022 scope (841480, 841490, 842199, 902789); a single affected product uses HS2022 records only.
Story, country profile benchmarks and estimated duties continue to use the latest-available tariff snapshot.
Selecting an economy makes the Imports / Exports switch available on all three layers and animates the visible routes (dashes in a darker shade of each route's colour).
The location menu (top of the profile) also opens an **economic group** (`g=` in the link: `developed`, `developing`, `ldc`, `lldc`, `sids`, `eu`,
`need`, or `sub:<UNCTAD subregion>`): its members stand out on the map, Trade flows draws the routes into them, and the profile adds them up
(the EU counted once in the median tariff), breaks them down by region and member and says what no MFN tariff would save (the members' estimated duties). The world's profile is broken
down by region and group, a region's by subregion; a row opens what it names.

**Bubble colour** (Compare; `cb` in the link): the map's tariff colours, region, or development level
(developed, developing, least developed; `CONFIG.groups`). Every economy has a region: UNCTAD's classification leaves out
64 small states and territories, which take their UN M49 continent (`scripts/m49_regions.py`); an economy without one would be grey.

Views: **Over time** (`src/views/race.js`: a bar race of suppliers or buyers, of the highest-need or all economies, run by the time line;
trade values only), **Compare** (`compare.js`: need × tariff bubbles, the EU as one, size = duties or imports, the shaded high need · high tariff
corner counted in the title). Tariffs are MFN only: applied (AHS) rates stay in `public/data/tariffs.json`
but are not shown until they are validated. The map is coloured from the `economies-color`
layer of UNCTAD's map data (special areas take the colour named by their colour code; Jammu and Kashmir, Abyei and disputed
islands neutral), and the walls are built from the same layer. On a phone the figures and the stage bar scroll sideways,
and a tab bar (Explore · Profile · Filters) opens the profile and the filters as sheets.
UI chrome is navy and greys only, flat (2px corners, hairlines, no boxes or shadows except on what floats: menus, tooltip, dialog).

**Where wastewater is treated (`treatment.html`).** A separate page on the same chrome: the world, a region (`#r=Africa`) or an economy
(`#c=DZA`; `&v=flat` for the flat map). The map shows where people live (GHS-POP 2025: columns as high and as dark as the
people per km²; an economy in a Lambert azimuthal equal-area projection centred on its people, the world and regions in Equal Earth),
the wastewater treatment plants on record (HydroWASTE: dots, size = people served, colour = level of treatment, yellow → red-orange)
and the largest cities (GHS-UCDB; an ochre ring = no plant on record within reach). A click on a city (or zooming in near one) shows
it in 1 km cells (`public/data/treatment/city/`, loaded on demand) over the economy's coarser cells, which fade. The legend's
switch (or the profile's distance row; `&m=reach`) colours the columns instead by the share of their people with no plant on record
within 10 km (grey to purple; height stays the density), computed on the 1 km GHS-POP cells by the extract
scripts. The profile (left)
gives the share of people served by a recorded plant, the levels of treatment as bars whose ticks filter the dots, the share of
people with no plant on record within 10 km (near is not connected; missing records make it larger), then by region /
the economies with most people not served / the largest cities, and for an economy its safe-water share and MFN tariff with a link
to the Monitor. The strip (bottom) puts every economy on one line by that share, red where the MFN tariff is above the median
economy and grey otherwise, and opens an economy on a click. The map
is framed in the space the panel, tools, legend and strip leave free. Pointing at an economy's land, columns or plants (or its dot
in the strip, or its row in a region's list) tints it navy and outlines it; a click opens it. Motion is short and only shows where the
reader goes and what changed: into an economy the camera flies to it on the world's map (the rest pales) and its own map fades in;
out of one the wider map pulls back from it; the colourings blend; the profile's headline counts to the new share and its bars
grow or shrink; the strip's ring glides. None of it with reduced motion. The share is a floor: plants missing from the records are not
counted, and in the least developed countries every figure of people served is HydroWASTE's estimate (said on the page). It names
economies, as the explorer does.

## Tuning the look

The map colours are defined in `src/config.js`. Water need uses cream to deep brick. Tariffs use peach to crimson with a median tick.
Routes take UNCTAD blue / green / yellow / purple by direction of trade (`CONFIG.flowColors`), width = √ trade value (`VIEW3D.flowArcWidth`);
the Trade flows ground uses `CONFIG.hhi` and `CONFIG.flowMaps`.
The explorer uses a flat world map. Scrolling zooms around the pointer and the minimum zoom is 1×. Drag to pan within the world
when zoomed in. The Tariffs lens colours each economy by MFN tariff. The Story retains its 3D walls in the tariff chapters.

- `VIEW3D.elevationDeg` (default 52°), `topViewElevationDeg` (80°), `frames` (3D framing), `wallMaxHeight`, `defaultZoom` (flat map)
- `CONFIG.tariff.colors / domain / cap` (wall colour ramp and height cap)
- `CONFIG.need.colors / domain` (ground colour ramp)
- `CONFIG.routeColor` (trade routes) and `CONFIG.arcRate.colors` (duty figures and Story accents)

## Important: UN map longitude offset

The UN TopoJSON (`worldmap-economies-4326.topo.json`) stores longitudes relative to a central meridian of about
**11.31°E** (decoded longitude = real longitude − 11.31). Real-world coordinates (country label points,
region centres, graticule) are rotated by `CONFIG.geoLonOffset` so that they line up with the map geometry.
`qa/measure-geo-offset.mjs` measures the offset from coastline landmarks.
