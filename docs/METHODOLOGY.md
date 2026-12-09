# Methodology

## 1. Products

The 16 HS 6-digit codes supplied in `data/COMTRADE` are grouped into five technology groups:

| Group | HS codes |
|---|---|
| Pumping | 841350, 841370, 841391 |
| Aeration & air handling | 841440, 841480, 841490 |
| Filtration & purification | 842121, 842199 |
| Process equipment | 841989, 847982 |
| Monitoring & control | 853710, 902610, 902620, 902730, 902789, 902790 |

Most codes are dual-use (general-purpose pumps, compressors, control panels, laboratory instruments), so the
dashboard speaks of *WWT-related goods*. The grouping is a proposal. It is defined in one place
(`GROUPS` in `scripts/process_wwt.py`) and can be changed there.

## 2. Trade flows

- Source: UN Comtrade, 2010–2024, USD. World and non-geographic partners are dropped (Bunkers, Free Zones, "nes" areas, etc.).
- Code harmonisation: Comtrade/WITS codes 842→840 (USA), 251→250 (FRA), 579→578 (NOR), 699→356 (IND), 757→756 (CHE), 490→158 (Taiwan Province of China).
- **Mirror reconciliation**: for each exporter, importer, HS code and year, the importer-reported import value (CIF) is used where it is positive.
  Otherwise the exporter-reported export value (FOB) is used. 97.4% of the value is importer-reported.
  Per importer, `countries.json` keeps `mirror`: the share of its 2024 imports known only from the exporters' reports. Most least developed
  countries had not reported 2024 to Comtrade when the data were extracted (median share 100%), so their 2024 figures rest on mirror data;
  the profile says so when the share is 10% or more.
- Arcs are **gross directed flows**. They are not netted as in the SHC monitor, because tariffs apply to gross imports.
- **High-need importers**: the economic group "Highest-need economies" (`g=need`; old links `f=top` / `fi=high` open it) shows the largest routes into
  the 40 highest-need economies. (The former Importers: High need switch and the SHC adaptive display threshold are gone.)
- Display threshold: the 20, 50 or 100 largest routes (`CONFIG.routeCounts`, `n=`; section 3b). CSV exports ignore it.

## 2b. Data corrections

The raw files in `data/raw/` are never edited. Each correction is a named rule or list at the top of `scripts/process_wwt.py`, checked
against the raw row it names (the pipeline stops if the row has changed); what it touched is in `validation.json`, `data_corrections`, and
`scripts/audit_figures.py` restates the rules that move a headline figure. Found by a read-only audit of the raw files (8-9 December 2026).

| Rule (pipeline name) | What it does | Effect |
|---|---|---|
| A1 `WITS_REPORTER_FIX` | WITS reporter 891 ("Serbia, FR (Serbia/Montenegro)") read as Serbia; Montenegro reports under 499 | Serbia's 2021 MFN schedule (15 codes, 4.25%) is used: it had "no tariff" |
| A2 `FORMER_SUDAN` | Comtrade code 736 ("Sudan, former") read as Sudan for 2010-2011 only; the profile says those years include what is now South Sudan (independent 9 July 2011) | Sudan's own reports $96.2M (2010) and $66.1M (2011), partners' $160.0M and $142.9M; no cell is reported under both 736 and 729 (checked) |
| A3 `EXCLUDED_TARIFF_RECORDS` | Mayotte's 2013 WITS schedule (10% on 15 codes) is not read: Mayotte has been in the EU customs territory since 2014. The other French outermost regions (Réunion, Guadeloupe, Martinique, French Guiana) have no WITS record of their own (France's, the EU's, covers them) and are no data; Mayotte follows them | Mayotte leaves the need-tariff comparison (it was a unit of its own in the best-access quarter) |
| A4 `TARIFF_MIN_YEAR` = 2015 (`CONFIG.tariffMinYear`) | An MFN schedule older than 2015 is kept for the profile only (`MFN_old` in `tariffs.json`, shown with its year and "Rates of 2002, from before 2015: not used in comparisons or estimates", the year from the data and the cut-off from the constant); left out of the medians, need quarters, the map and its colour centre, rankings, the all-goods comparison and the duties | Turkmenistan 2002 (0%), Eritrea 2006, Djibouti 2014: drawn as no data on the Tariffs map |
| A5 `EXCLUDED_ROWS` | Two import cells left out: the Islamic Republic of Iran's 2013 report of $304,506,273 of HS 841391 from Timor-Leste (Timor-Leste's world exports of the code that year: $24,375); the Central African Republic's 2024 report of $1,601,444 of HS 842121 from the Turks and Caicos Islands (27% of its 2024 imports; a partner-code error) | Iran's 2013 imports and Timor-Leste's 2013 exports fall by $304.5M; the Central African Republic's 2024 supplier table no longer shows the Turks and Caicos Islands |
| A6 `NO_EXPORTS_FROM` | No exports from the Democratic People's Republic of Korea from 2018 (other economies' reports, mostly one reporter; UN Security Council resolution 2397 bans its exports of machinery) | 491 rows, $0.38M-$1.75M a year; its imports are kept |
| A7 `SIDS_EXTRA` (`scripts/m49_regions.py`) | Bahrain, the Marshall Islands, Nauru and Tuvalu (UN-OHRLLS list) added to the SIDS flag, which Comtrade sets for reporters only | 42 -> 46 SIDS. Non-UN-member territories keep Comtrade's flag, which is inconsistent (Aruba, Bermuda, Curaçao, the Cayman Islands, Montserrat, New Caledonia, French Polynesia and the Turks and Caicos Islands flagged; Anguilla, the British Virgin Islands, the Cook Islands, Niue, Puerto Rico, Guam, American Samoa, the Northern Mariana Islands, Sint Maarten and the US Virgin Islands not): not changed |
| B1 `SHIP_REGISTRY` (`CONFIG.shipRegistry`) | The Marshall Islands and Liberia: their recorded imports include ballast-water systems delivered to ships registered there; left out of imports per person and need and imports (no data there), with one sentence in their profile. Trade totals and routes stay | The Marshall Islands had $1,842 per person (the highest); the story's LDC median $2.415 -> $2.412 (43 economies); the highest-need median is unchanged |
| B2 `INCOMPLETE_SUPPLIER_SHARE` = 0.2 | An importer with no report of its own for a year, whose supplier of at least a fifth of its imports (in the last earlier year it reported) does not report that year either: the year is hatched in its Over time chart and its routes' histories ("Neither side reported"), left out of its 2022-2024 imports per person (the other years averaged; none left: no figure), and stated in its profile. Values are not changed or imputed | Belarus 2022-2024 (the Russian Federation): no imports per person; the Islamic Republic of Iran 2024 and Dominica 2024 (the United Arab Emirates): averaged over 2022-2023 |
| B3 `UNDERSTATED_RATIO` = 0.5 | Per importer and year (2022-2024): its own report ÷ its partners' reports of the same cells (exporter, HS code, both reported), where the partners report at least $1M; below 0.5, its profile says "Its own report for <year> is much lower than its partners' reports of the same trade; its imports may be understated". No value or source changes | 22 economies (`validation.json`): Albania, Benin, Bermuda, the Comoros, Cyprus, Djibouti, Dominica, Ghana, Guyana, Iraq, Kyrgyzstan, the Lao People's Democratic Republic, Liberia, Malta, Myanmar, Panama, French Polynesia, Togo, Tajikistan, Timor-Leste, Samoa, Yemen |

Kept as reported, but listed as large values not verified: Gabon's report of $170.7M of HS 847982 to the Congo in 2015 (99.7% of its
world exports of the code that year; the Congo reported no such import), and Seychelles' report of $59.3M of HS 842121 from Hong Kong, China
in 2017 (Hong Kong reports none to Seychelles).

## 3. Tariffs

- Source: WITS/TRAINS extract (`data/tariff`), one tariff year per reporter and duty type (mostly 2023; the panel shows the year).
- MFN = most-favoured-nation applied rate. AHS = effectively applied rate, including preferences.
- Wall value = **simple mean of the HS-6 simple-average rates** over the selected codes that have a rate.
  Trade-weighted averages are not used, because high tariffs depress imports and so would be under-weighted.
- EU members are reported individually in the extract (common external tariff). The "European Union" aggregate (918) is dropped.
- **Against the economy's average for all goods** (the profile's tariff card; `Data.mfnVsAll`): the MFN average on the goods minus the
  economy's MFN simple mean on all goods (World Bank WDI `TM.TAX.MRCH.SM.FN.ZS`, `data/raw/wdi_mfn_all_goods.csv` from
  `scripts/fetch_wdi_mfn.py`), in points. The pipeline pairs it with the year of the economy's rates on the 16 goods, else the nearest year
  within two years (the earlier on a tie, `MFN_ALL_MAX_GAP`), else none, and stores it in `tariffs.json` as `MFN.all = [pct, year]`. EU members
  take the EU's value (WDI `EUU`); across economies the EU counts once. The WDI series ends in 2022, so the 2023 rates (most economies) are
  set against 2022: 37 pairs share the year, 147 take the nearest, 9 have none (AIA, COK, DMA, KNA, LCA, MSR, SPM, TWN, WLF).
  All 16 goods: 11 of the 158 economies with both (the EU once) tax this equipment above their own all-goods average, 142 below, 5 the
  same to one decimal; the median difference is −5.1 points (quartiles −6.7 and −1.7; −17.2 to +7.8). Before the data corrections (section 2b):
  12 of 160, 143 below. The EU: −4.0 points. The World profile
  states the count. Checked in `validation.json` (`mfn_vs_all_goods`).
- **The Tariffs map, Colour "Against its average for all goods"** (`STATE.tariffMap = 'vsall'`, `tm=vsall`): that difference for each
  economy, in six bands on the value rounded to one decimal (`CONFIG.tariffMaps.vsall`, `VSALL_EDGES` in the pipeline): 10 points or more
  below, 5 to 10 below, 0.5 to 5 below, within half a point, 0.5 to 5 above, 5 or more above. The neutral band is set from the data: three
  quarters of the WDI all-goods means move by less than 0.39 points in a year and 0.58 in two (2015-2022), and the pairing may be up to two
  years apart. Purple below, orange above (PuOr), pale in between, hatched without data; EU members show the EU's value. All 16 goods,
  the EU once: 8 / 73 / 53 / 18 / 4 / 2 of 158 (`bands` in `mfn_vs_all_goods`; 8 / 74 / 53 / 18 / 5 / 2 of 160 before the data corrections). The explorer has no 3D view any more (an old `v=3d` link
  opens the flat map), so no wall competes with this colour.

## 3b. Estimated duties paid

- Corridor duty = Σ over the selected HS codes of trade value × importer's rate (MFN or AHS, HS-6 simple average, latest year).
  A missing HS rate falls back to the importer's mean rate. Importers without any tariff data have no duty estimate (shown as "no data").
- Intra-EU trade is duty-free (customs union, 27 members flagged in Comtrade). Other preferences are not modelled, so MFN is an upper bound.
  Nor are the duty exemptions often granted to public or aid-financed water projects; at applied rates the estimate is about a third lower.
- **Shown** as duties "at MFN rates", an upper bound ("up to", "at most"), in two significant figures (`fmtDuty`: $6.7B, $870M;
  "$870 million" in the story); trade values keep three (`fmtUSD`). Duties are a total per importer (or group), never per route or
  supplier: routes and the profile's supplier table carry trade value only, and the Tariffs map draws no routes.
- 2024, all 16 goods: **MFN $6.68B** in total, of which **$871M** paid by importers in the global top quarter of need
  (≥ 52.17% without safely managed water). With AHS: $4.58B / $537M. (Before the data corrections of section 2b: $6.66B / $871M.)
  The dashboard reproduces these figures exactly (checked by `qa/interact.mjs` against `scripts/validation.json`); it shows them as
  $6.7B and $870M. The applied-rate (AHS) figures are kept in the pipeline's validation only and are not shown.
- Arcs (Trade flows only; the Tariffs map draws none): the 20, 50 or 100 largest routes (`CONFIG.routeCounts`, `n=`; with a region
  selected, the largest routes within it: exporter and importer both in the region, and all of them when it has fewer), width = trade
  value (rescaled to the largest route drawn), colour = direction of trade between developed and developing economies. 2024, all goods:
  15,309 routes (15,328 before the data corrections); the 20 / 50 / 100 largest carry 25.0% / 39.2% / 52.2% of world value (developed → developing / developing → developed /
  developing → developing / developed → developed: 4 / 6 / 3 / 7, 7 / 8 / 7 / 28, 20 / 20 / 14 / 46). Routes inside each region (of the
  five regions of `countries.json`): Africa 693, the Americas 725, Asia 1,230, Europe 1,546, Oceania 82 (its 100 view draws all 82).
  Imports from the importer's own region: 51.2% worldwide;
  Europe 67.6% (trade between EU members included), Asia 49.1%, the Americas 40.4%, Africa 6.7%, Oceania 3.7%
  (`validation.json`, `within_region_2024`). Earlier versions sized arcs by
  duties and coloured them by the corridor's effective duty rate; no duty per route is shown any more (one MFN rate per importer cannot
  say what a given partner pays).
- A route's history (a click on a route on Trade flows, `rt=EXP-IMP`): the importer's imports of the selected goods from that supplier,
  2010-2024, from `public/data/pairs/IMP.json` (one file per importer: each supplier's 16 values a year and the share of the year's
  value known only from the supplier's report). Years known only from the mirror (FOB) are hatched; the share sentence divides by the
  importer's imports from all suppliers in the same file, which add up to `trend.json` for every importer and year (checked by the
  pipeline, `pairs` in `validation.json`). Under $1 million in every year (`CONFIG.pairMinValue`) the series is not charted. No duty.

## 3c. 2D view

Top-down flat map with the walls hidden. The ground is unchanged (need, UN purple). The tariff is carried by the importer circles instead:
colour = the importer's simple-average tariff for the active goods and measure (`tariffColor`, the same median-centred scale as the wall colour),
size = estimated duties paid (minimum radius `VIEW3D.circleMinRadius2d`). Economies without tariff data get a grey circle.
The "high need · high tariff" group (`Data.burden`: need at or above the cut-off of the *Importers: High need* switch, i.e. the top quarter of the 158 economies with a JMP
estimate (52.2%, about a majority), and a tariff above the median economy `TARIFF_SCALE.median`, i.e. the red side of the colour scale; economies with both) is not a map colour; it drives the shaded corner of the analysis scatter and the list below it.
The thresholds are relative, not policy standards (the WTO/WITS "international tariff peak" of 15 % applies to single tariff lines, and no economy reaches it as a simple average).
With the median economy counted with the EU once (4.06%, section 5), the group holds 26 of the 38 highest-need economies with a tariff (all 16 goods, MFN, 2024),
home to 928 million people without safely managed drinking water.
The scatter uses linear axes, a dashed line at the median tariff (the colour centre), a tooltip per dot, and states which economies lack a
water estimate (and therefore cannot be placed).

## 4. Water-access need

WHO/UNICEF JMP, indicator `WSH_WATER_SAFELY_MANAGED`, national total, latest year (`IsLatestYear`).
Need = 100 − % using safely managed drinking-water services. There are 158 economies with an estimate.
Some large economies (for example China, Kenya and Australia) have no safely-managed estimate. They are shown with a grey diagonal hatch, not a flat colour, so that "no data" can never be read as "low need" (the flat light grey was almost identical to the low-need / low-tariff class).

**The Safe Water lens's circles** (`App._nodes`, lens `water`): one circle per economy, area = the number of people without safely
managed drinking water (below), EU members each on their own; no circle under 1 million people (`CONFIG.peopleCircles.min`), so the
smallest economies do not make a dust of dots; the largest has radius `VIEW3D.peopleMaxRadius`. A UN dark-blue outline over a faint fill,
so the share's colour stays readable under it. The key's two sizes (100 million, 10 million) are drawn at the map's current zoom.

**People.** People without safely managed drinking water = 2024 population (UN World Population Prospects 2024, medium variant,
`data/raw/wpp2024_population.csv`, in `countries.json` as `pop`) × the JMP share. Only the 158 economies with an estimate can be counted,
so the totals are a floor: 1.98 billion people, 1.16 billion of them in the 40 highest-need economies; 70% of the people counted in economies
with a tariff live where it is above the median economy's (two large economies account for 40% of them). Checked in `validation.json`
(`people_without_2024`).

**Imports per person** (the story's chapter 2): an economy's imports of the 16 goods from all partners, a year, 2022–2024 average (a year
without trade counts as zero; `CONFIG.ppYears`, `PP_YEARS`) ÷ its 2024 population (`Data.perPerson`), so that one large order does not set
an economy's figure. An economy whose trade is recorded under a partner's (a territory, or a micro-state in a customs union with a
neighbour, e.g. Liechtenstein, Monaco, Puerto Rico) reports no imports of its own and is left out rather than counted as zero.
These are listed in `CONFIG.recordedWith`: in `data/raw/comtrade_wwt.csv.gz` they have no code of their own, as reporter or as partner
(Comtrade 251 France includes Monaco and the French overseas departments, Mayotte since 2014, a partner up to 2013; 757 Switzerland,
Liechtenstein; 842 the United States of America, Puerto Rico and the United States Virgin Islands; 826 the United Kingdom, the Isle of Man).
Their profile says why their imports and exports are $0, and the tooltips of both per-person maps give each economy without a figure
its reason (`Data.ppNoData`: an open ship registry, every year 2022-2024 incomplete, no population figure, trade recorded with another
economy's, no imports on record, and on the need and imports map no WHO/UNICEF estimate).
A group's figure is the **median economy** (`Data.perPersonMedian`), not total ÷ population, so that the two largest importers among the
highest-need economies do not set it; the EU's members in a group count as one (their imports ÷ their population).
2022–2024 average: best-access quarter $122 (18 economies, the EU's 17 members there as one), world $19.7 (194), the 40 highest-need
economies $4.7, the 43 LDCs with a figure $2.4 (2024 alone, as before 8 December 2026: $133, $21.7, $5.6, $2.8). Left out (section 2b): the open
ship registries (the Marshall Islands, Liberia) and the years in which neither side reported (Belarus 2022–2024: no figure; the Islamic
Republic of Iran and Dominica: 2022–2023 averaged); before that, world $19.6 (197), LDCs $2.4 (44). The highest-need economies imported
2.1× as much a year in 2022–2024 as in 2010–2012, but 79% of their imports go to two large economies; the other 38 imported 1.7× as much,
against 1.65× for the world. Some of these goods also serve industry, so the figures measure the
equipment available, not water use alone. On the story's map: circles sized by imports per person (economies of 1 million people or
more, capped at $300; `VIEW3D.perPerson*`). Checked in `validation.json` (`imports_per_person_2024`).

**On the Trade flows map** (menu "Colour", `fm=perperson` and `fm=needimp`; not experimental). Both use the 2022–2024 average whatever
the year chosen (the population is UN WPP 2024 only, so another year's imports would be divided by a later population) and follow the goods
selected. *Imports per person* (`Data.perPersonMap`): every economy with a population and imports of its own, 220 for all goods (223 before the data corrections); five
bands with breaks at $5, $20, $50 and $150 (`CONFIG.flowMaps.perperson`, `PP_BANDS`), so the re-export hubs above $1,000 share the top
band (48 / 51 / 35 / 55 / 31 economies); the median economy (the EU once) is $19.7. *Need and imports* (`Data.needAndImports`): the share without safely managed drinking
water against imports per person, each against its median across the 121 economies with both, the EU counted once (share
population-weighted, imports per person = its members' imports ÷ their population; its members take its place). Medians 32.0% and
$18.17; 45 economies have the share above and imports per person below the median (1.30 billion people without safely managed drinking
water), 15 both above, 16 both below, 45 (the EU among them) the share below and imports per person above. Against 2024 alone, six economies
change class: Bhutan and Fiji leave the first class (imports per person now above the median), Tonga joins it, Albania and Algeria move to
both below, the Russian Federation to imports above. Economies without one of the
two values are hatched. The classes say where the two measures stand, not what an economy needs: these are imports, not equipment
installed or in use, and equipment made at home is not counted. A profile adds that an economy also exports the goods when its
exports are more than 25% of its imports (both 2022–2024 averages; `CONFIG.exporterNoteShare`, a working threshold, not an estimate; 63
of the 147 economies with both values, EU members counted one by one); the map is not changed. Checked in `validation.json` (`imports_per_person_map_2024`,
`need_and_imports_2024`).

## 5. Core indicator: tariffs by need quarter

Economies with both a tariff and a need estimate are ranked by need. The median tariff of the top quarter (≥ Q3)
is compared with that of the bottom quarter (≤ Q1). This is recomputed for the selected goods, tariff measure and region.

**The European Union counts once** in every comparison across economies (`Data.units` in `src/data.js`, `unit_pts` in the pipeline):
the need quarters, the median economy that centres the colour scale (4.06% instead of 3.50%) and the story's scatter. Its 27 members apply one
common external tariff (1.23% on these goods); counted one by one they filled 19 of the 34 places of the best-access quarter with the same
rate. The EU's need is the share of the EU population without safely managed drinking water (population-weighted, 2.8%). Duties are still
computed per member (they are what each member pays), and intra-EU trade stays duty-free.

| Global, all 16 goods, MFN (EU once, 108 economies) | Q1 (low need) | Q2 | Q3 | Q4 (high need) |
|---|---|---|---|---|
| Median MFN tariff | 3.00% | 2.51% | 3.57% | 6.41% |

Spearman rank correlation between need and MFN tariff: 0.43 (n = 108). Before the data corrections (section 2b): 2.68% / 2.51% / 3.57% / 6.41%,
2.4×, n = 109; Serbia came in, Mayotte and Turkmenistan went out (both were in the best-access quarter).

How much the gap depends on the counting and on the goods (`validation.json`, `tariff_gap_sensitivity`):

| Counting | Economies | Q4 | Q1 | Ratio | Spearman |
|---|---|---|---|---|---|
| EU once, 16 goods (the dashboard) | 108 | 6.41% | 3.00% | 2.1× | 0.43 |
| EU members one by one | 134 | 6.40% | 1.23% | 5.2× | 0.52 |
| EU once, tariff year 2020 or later | 102 | 6.41% | 2.68% | 2.4× | 0.45 |
| EU once, without monitoring & control (10 goods) | 108 | 7.25% | 3.28% | 2.2× | 0.38 |
| EU once, filtration, aeration and process (7 goods) | 108 | 7.86% | 3.00% | 2.6× | 0.43 |
| EU once, spare parts only (3 goods) | 108 | 6.67% | 3.00% | 2.2× | 0.39 |
| EU once, the machines of those parts (5 goods) | 106 | 7.40% | 4.00% | 1.9× | 0.29 |

Spare parts against machines (the story's chapter 5; `SETS` in `src/data.js`): the parts of pumps, of compressors and fans, and of filters
(HS 841391, 841490, 842199) against those machines (HS 841350, 841370, 841440, 841480, 842121). Where access is least, parts face 6.7%,
nearly as much as the machines (7.4%); where it is best, 3.0% against 4.0%. Instrument parts (HS 902790) are left out, as their instruments
(monitoring and control) are not among the machines compared.

The direction holds however it is counted; the size of the gap depends mostly on the EU. Treating trade inside other customs unions
(SACU, EAC, ECOWAS, CEMAC, GCC, EAEU, Mercosur, Andean Community) as duty-free would lower the 2024 duty estimate by 0.8% (0.1% for the
highest-need economies), so it is not modelled.

## 6. Map geometry

- Projection: Equal Earth (`d3.geoEqualEarth`), rendered as a Three.js plane viewed with an orthographic camera at 52° elevation.
  An orthographic camera keeps wall heights comparable anywhere on the map.
- The ground is a 4096-px canvas texture (need choropleth with white UN borders, disputed borders dashed/dotted, Aksai Chin hatched).
- **Walls**: each economy's outline is projected to Equal Earth unit coordinates, pulled 0.0035 units inwards (shapely `buffer(-d)`)
  so that neighbours do not share a line, and simplified. Economies too small to survive the inset (78, mostly SIDS and territories)
  get a symbolic 9-sided ring around their label point.
- Wall height is linear in the tariff up to a 20% cap. Colour is diverging around the **median economy** for the selected goods and measure (all economies with data, the EU counted once; 4.06% for all 16 goods, MFN): UN blue below, neutral grey at the median, UNCTAD red above, dark red at the 20% cap (`TARIFF_SCALE`, recomputed in `Data.computeTariffView`). Height stays the absolute tariff.
  Opacity also increases with the tariff, so low-tariff walls recede.
- **Longitude offset**: the UN TopoJSON is stored relative to a central meridian of ~11.31°E. Label points and other real
  coordinates are rotated by `CONFIG.geoLonOffset` before projection (measured on Cap-Vert −11.298, Cape Agulhas −11.311).

## 7. Known limitations

- Data corrections and what they leave out: section 2b. In plain words, also:
  - the rates of the Bahamas, Bermuda and the Cayman Islands are the general schedules of economies outside the WTO or of territories; exemptions are not modelled;
  - Switzerland and Liechtenstein have rates for only some of the 16 codes (7 and 6);
  - the Tariffs map's earlier years come from `public/data/tariffs-annual.json` (`scripts/fetch_wits_mfn_annual.ps1`, the WITS API, reported
    simple averages). Where the raw WITS extract (`data/raw/wits_tariffs_wwt.csv`) has a tariff line but no simple average for a code, most
    likely a duty that is not ad valorem (Switzerland and Liechtenstein charge by weight), the API reports 0%: all 28 such cells, while the 3,002
    cells that both sources have agree to 0.01. For the year of an economy's latest rates the map therefore uses tariffs.json
    (`Data.computeMapTariffView`), so French Polynesia 2023 (9.09% over 11 codes; the API 6.25% over 16), Sri Lanka 2023 (6.15%/13 against
    5.00/16), Egypt 2019 (5.19/14 against 4.84/15), Palau 2023 (3.00/14 against 2.80/15), Switzerland 2023 (0.0 over 7 against 16) and
    Liechtenstein 2021 (0.0 over 6 against 15) show the profile's figure; their earlier years on the map may count such codes as duty-free;
  - the annual file has no Serbia yet (WITS code 891, read by the fetch script from now on but not refetched): the map shows Serbia for 2021,
    the year of its latest rates, and in the latest-available view; the Federated States of Micronesia, Gibraltar, Kiribati and Somalia, which
    the raw WITS extract lacks, are not drawn in any year (`CONFIG.annualOnlyTariffs` names the one exception, Mayotte up to 2013);
  - code 902789 exists only from HS 2022, so economies on an earlier nomenclature have no rate for it (73 of the 193 with MFN rates);
  - imports from unspecified partners ("areas, nes") are not counted;
  - large one-off project deliveries appear in single years (none in 2022-2024, the years behind imports per person);
  - South Africa's 2024 imports of HS 842199 probably include parts for catalytic converters;
  - several large economies (China and Australia among them) have only urban JMP estimates and so no need figure; the highest-need group is drawn from the economies that have an estimate;
  - Türkiye's all-goods MFN mean in WDI jumps from 10.78% (2021) to 16.97% (2022), the year paired with its 2023 rates: its difference is −11.8 points (−5.6 against 2021); the pairing rule is not changed for one economy;
  - 91 economies have no report of their own for 2024: their imports are known only from their suppliers' reports.
- The tariff is a single snapshot (latest year). Only trade flows change during the year animation.
- Simple averages give equal weight to each HS line, whatever its importance in WWT projects.
- Dual-use HS codes overstate WWT-specific trade. In 2024 the monitoring & control group is 48.8% of the value of the 16 goods, and one code
  alone (853710, boards and panels for electric control) is 30.9%; the tariff gap holds without them (7.25% against 3.28%, table in section 5).
- Least developed countries: the UN list of 44 (OHRLLS). Bangladesh, Lao PDR and Nepal are due to leave it on 24 November 2026 and are still counted, as they were
  in the data years. Tuvalu, which does not report to Comtrade, is added to the flags the pipeline reads (`LDC_EXTRA` in `scripts/m49_regions.py`).
- Development status (developed / developing) is UNCTAD's classification; the 14 small economies it does not list (Liechtenstein, Monaco, Bermuda, Saint Pierre
  and Miquelon and others) take the UN convention (Europe, Northern America, Australia and New Zealand are developed; `M49_DEVELOPED`).
- Mirror values mix CIF (importer) and FOB (exporter) valuations; for economies that have not yet reported the latest year (most LDCs for 2024), duties computed on FOB values are slightly low.

## 8. Release and data package

`CONFIG.release` (footer, methodology, image exports) and `RELEASE` in `scripts/process_wwt.py` name the version (1.0, November 2026).
The pipeline writes `public/data/download/wwt-dashboard-data.zip` (Export → Data package): `economies.csv` (need, population, people
without safely managed drinking water, MFN average and tariff year, the MFN average on all goods with its year and the difference, 2024 imports and exports, estimated duties at MFN rates, mirror share, and the flags of section 2b:
`imports_incomplete_years`, `imports_understated_years`, `ship_registry`, and `mfn_old_schedule_pct` / `mfn_old_schedule_year`: a schedule
from before 2015 in columns of its own, with `mfn_tariff_pct` and `tariff_year` left blank on purpose for those economies),
`tariffs_mfn_hs6.csv`, `products.csv` and a `README.txt` data dictionary. Entries carry a fixed date, so the file is byte-identical on every
run. Bilateral trade is not repackaged: it is UN Comtrade's data, and the explorer's Trade flows (CSV) export gives the corridors of any view.
