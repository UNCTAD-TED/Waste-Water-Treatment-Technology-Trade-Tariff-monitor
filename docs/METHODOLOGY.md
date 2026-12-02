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
- **High-need importers** switch: keeps only flows into economies in the global top quarter of need (JMP).
- Display threshold: the SHC adaptive rule (at most 40 arcs, with a floor of $10M globally or $1M for a region, lower for country selections).
  CSV exports ignore the threshold.

## 3. Tariffs

- Source: WITS/TRAINS extract (`data/tariff`), one tariff year per reporter and duty type (mostly 2023; the panel shows the year).
- MFN = most-favoured-nation applied rate. AHS = effectively applied rate, including preferences.
- Wall value = **simple mean of the HS-6 simple-average rates** over the selected codes that have a rate.
  Trade-weighted averages are not used, because high tariffs depress imports and so would be under-weighted.
- EU members are reported individually in the extract (common external tariff). The "European Union" aggregate (918) is dropped.

## 3b. Estimated duties paid

- Corridor duty = Σ over the selected HS codes of trade value × importer's rate (MFN or AHS, HS-6 simple average, latest year).
  A missing HS rate falls back to the importer's mean rate. Importers without any tariff data have no duty estimate (shown as "no data").
- Intra-EU trade is duty-free (customs union, 27 members flagged in Comtrade). Other preferences are not modelled, so MFN is an upper bound.
- 2024, all 16 goods: **MFN $6.66B** in total, of which **$871M** paid by importers in the global top quarter of need
  (≥ 52.17% without safely managed water). With AHS: $4.57B / $538M.
  The dashboard reproduces these figures exactly (checked by `qa/interact.mjs` against `scripts/validation.json`).
- Arcs: width = duties paid (USD), colour = effective duty rate on the corridor (duties ÷ trade value, `CONFIG.arcRate`):
  pale yellow (below) → UN yellow at the **world average effective rate** (trade-weighted over all corridors whose importer has
  tariff data, recomputed for the selected goods/measure; 2.46% for all goods, MFN, 2024) → orange (above), 15%+ brown; the first half of
  each arc (shipment before duty) is grey. The KPI "Effective duty rate" uses the same definition, so globally it equals the yellow midpoint (tick on the legend bar).
  Arcs have a white casing so they stay visible over red walls. "Colour: N/S" restores the development-status colours.
  Auto thresholds are scaled by 0.05 in duty mode (global floor $500K).

## 3c. 2D view

Top-down flat map with the walls hidden. The ground is unchanged (need, UN purple). The tariff is carried by the importer circles instead:
colour = the importer's simple-average tariff for the active goods and measure (`tariffColor`, the same median-centred scale as the wall colour),
size = estimated duties paid (minimum radius `VIEW3D.circleMinRadius2d`). Economies without tariff data get a grey circle.
The "high need · high tariff" group (`Data.burden`: need at or above the cut-off of the *Importers: High need* switch, i.e. the top quarter of the 158 economies with a JMP
estimate (52.2%, about a majority), and a tariff above the median economy `TARIFF_SCALE.median`, i.e. the red side of the colour scale; economies with both) is not a map colour; it drives the shaded corner of the analysis scatter and the list below it.
The thresholds are relative, not policy standards (the WTO/WITS "international tariff peak" of 15 % applies to single tariff lines, and no economy reaches it as a simple average).
With the median economy counted with the EU once (4.03%, section 5), the group holds 26 of the 38 highest-need economies with a tariff (all 16 goods, MFN, 2024),
home to 928 million people without safely managed drinking water.
The scatter uses linear axes, a dashed line at the median tariff (the colour centre), a tooltip per dot, and states which economies lack a
water estimate (and therefore cannot be placed).

## 4. Water-access need

WHO/UNICEF JMP, indicator `WSH_WATER_SAFELY_MANAGED`, national total, latest year (`IsLatestYear`).
Need = 100 − % using safely managed drinking-water services. There are 158 economies with an estimate.
Some large economies (for example China, Kenya and Australia) have no safely-managed estimate. They are shown with a grey diagonal hatch, not a flat colour, so that "no data" can never be read as "low need" (the flat light grey was almost identical to the low-need / low-tariff class).

**People.** People without safely managed drinking water = 2024 population (UN World Population Prospects 2024, medium variant,
`data/raw/wpp2024_population.csv`, in `countries.json` as `pop`) × the JMP share. Only the 158 economies with an estimate can be counted,
so the totals are a floor: 1.98 billion people, 1.16 billion of them in the 40 highest-need economies; 70% of the people counted in economies
with a tariff live where it is above the median economy's (two large economies account for 40% of them). Checked in `validation.json`
(`people_without_2024`).

**Imports per person** (the story's chapter 2): an economy's imports of the 16 goods from all partners in 2024 ÷ its 2024 population
(`Data.perPerson`). An economy whose trade is recorded under a partner's (a territory, or a micro-state in a customs union with a
neighbour, e.g. Liechtenstein, Monaco, Puerto Rico) reports no imports of its own and is left out rather than counted as zero.
A group's figure is the **median economy** (`Data.perPersonMedian`), not total ÷ population, so that the two largest importers among the
highest-need economies do not set it; the EU's members in a group count as one (their imports ÷ their population).
2024: best-access quarter $133 (18 economies, the EU's 17 members there as one), world $21.7 (197), the 40 highest-need economies $5.6,
the 44 LDCs $2.8. The highest-need economies' imports grew 2.6× since 2010, but 80% of their 2024 imports go to two large
economies; the other 38 grew 1.6×, against 1.9× for the world. Some of these goods also serve industry, so the figures measure the
equipment available, not water use alone. On the story's map: circles sized by imports per person (economies of 1 million people or
more, capped at $300; `VIEW3D.perPerson*`). Checked in `validation.json` (`imports_per_person_2024`).

## 5. Core indicator: tariffs by need quarter

Economies with both a tariff and a need estimate are ranked by need. The median tariff of the top quarter (≥ Q3)
is compared with that of the bottom quarter (≤ Q1). This is recomputed for the selected goods, tariff measure and region.

**The European Union counts once** in every comparison across economies (`Data.units` in `src/data.js`, `unit_pts` in the pipeline):
the need quarters, the median economy that centres the colour scale (4.03% instead of 3.53%) and the story's scatter. Its 27 members apply one
common external tariff (1.23% on these goods); counted one by one they filled 19 of the 34 places of the best-access quarter with the same
rate. The EU's need is the share of the EU population without safely managed drinking water (population-weighted, 2.8%). Duties are still
computed per member (they are what each member pays), and intra-EU trade stays duty-free.

| Global, all 16 goods, MFN (EU once, 109 economies) | Q1 (low need) | Q2 | Q3 | Q4 (high need) |
|---|---|---|---|---|
| Median MFN tariff | 2.68% | 2.51% | 3.57% | 6.41% |

Spearman rank correlation between need and MFN tariff: 0.43 (n = 109).

How much the gap depends on the counting and on the goods (`validation.json`, `tariff_gap_sensitivity`):

| Counting | Economies | Q4 | Q1 | Ratio | Spearman |
|---|---|---|---|---|---|
| EU once, 16 goods (the dashboard) | 109 | 6.41% | 2.68% | 2.4× | 0.43 |
| EU members one by one | 135 | 6.40% | 1.23% | 5.2× | 0.51 |
| EU once, tariff year 2020 or later | 101 | 6.41% | 2.68% | 2.4× | 0.46 |
| EU once, without monitoring & control (10 goods) | 109 | 7.25% | 3.14% | 2.3× | 0.37 |
| EU once, filtration, aeration and process (7 goods) | 109 | 7.86% | 2.91% | 2.7× | 0.42 |
| EU once, spare parts only (3 goods) | 109 | 6.67% | 2.66% | 2.5× | 0.38 |
| EU once, the machines of those parts (5 goods) | 107 | 7.40% | 4.00% | 1.9× | 0.29 |

Spare parts against machines (the story's chapter 5; `SETS` in `src/data.js`): the parts of pumps, of compressors and fans, and of filters
(HS 841391, 841490, 842199) against those machines (HS 841350, 841370, 841440, 841480, 842121). Where access is least, parts face 6.7%,
nearly as much as the machines (7.4%); where it is best, 2.7% against 4.0%. Instrument parts (HS 902790) are left out, as their instruments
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
- Wall height is linear in the tariff up to a 20% cap. Colour is diverging around the **median economy** for the selected goods and measure (all economies with data, the EU counted once; 4.03% for all 16 goods, MFN): UN blue below, neutral grey at the median, UNCTAD red above, dark red at the 20% cap (`TARIFF_SCALE`, recomputed in `Data.computeTariffView`). Height stays the absolute tariff.
  Opacity also increases with the tariff, so low-tariff walls recede.
- **Longitude offset**: the UN TopoJSON is stored relative to a central meridian of ~11.31°E. Label points and other real
  coordinates are rotated by `CONFIG.geoLonOffset` before projection (measured on Cap-Vert −11.298, Cape Agulhas −11.311).

## 7. Known limitations

- The tariff is a single snapshot (latest year). Only trade flows change during the year animation.
- Simple averages give equal weight to each HS line, whatever its importance in WWT projects.
- Dual-use HS codes overstate WWT-specific trade. In 2024 the monitoring & control group is 48.8% of the value of the 16 goods, and one code
  alone (853710, boards and panels for electric control) is 30.9%; the tariff gap holds without them (7.25% against 3.14%, table in section 5).
- Least developed countries: the UN list of 44 (OHRLLS). Bangladesh, Lao PDR and Nepal are due to leave it on 24 November 2026 and are still counted, as they were
  in the data years. Tuvalu, which does not report to Comtrade, is added to the flags the pipeline reads (`LDC_EXTRA` in `scripts/m49_regions.py`).
- Development status (developed / developing) is UNCTAD's classification; the 14 small economies it does not list (Liechtenstein, Monaco, Bermuda, Saint Pierre
  and Miquelon and others) take the UN convention (Europe, Northern America, Australia and New Zealand are developed; `M49_DEVELOPED`).
- Mirror values mix CIF (importer) and FOB (exporter) valuations; for economies that have not yet reported the latest year (most LDCs for 2024), duties computed on FOB values are slightly low.

## 8. Release and data package

`CONFIG.release` (footer, methodology, image exports) and `RELEASE` in `scripts/process_wwt.py` name the version (1.0, November 2026).
The pipeline writes `public/data/download/wwt-dashboard-data.zip` (Export → Data package): `economies.csv` (need, population, people
without safely managed drinking water, MFN average and tariff year, 2024 imports and exports, estimated duties at MFN rates, mirror share),
`tariffs_mfn_hs6.csv`, `products.csv` and a `README.txt` data dictionary. Entries carry a fixed date, so the file is byte-identical on every
run. Bilateral trade is not repackaged: it is UN Comtrade's data, and the explorer's Trade flows (CSV) export gives the corridors of any view.
