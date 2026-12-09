# Trade economics in the Monitor (experimental)

Added on 8 December 2026 for review. Everything here is labelled **Experimental** in the app. **Hidden since 8 December 2026:**
the two experimental measures (imports per $1,000 of GDP, share of all imports against the world) are behind one flag,
`CONFIG.showExperimental` in `src/config.js` (default off). Off, they are not in the Trade flows menu, the profile's Trade Access
or the economies CSV; an old link with `fm=intensity` or `fm=special` opens the default measure; Trade Access then holds only
non-experimental content and drops "(experimental)" from its title. Their code, `public/data/economics.json` and its validation
stay; `qa/interact.mjs` still checks their figures in the browser (`Data.intensity`, `Data.specialisation`) with the flag off.

## What a reader sees

| Where | What | Question it answers |
|---|---|---|
| Trade flows map, menu "Map:" | **Supplier concentration (HHI)**, the default (not experimental) | How many suppliers does an economy buy this equipment from, and how much from the largest? (The EU counts as one supplier and one importer, buying from outside the EU; its members show its value.) |
| same menu | **Duties its exports face** (per $100 exported; not experimental, an upper bound) | What do its customers' MFN tariffs cost its exports? |
| same menu | **Imports per person** (a year, 2022–2024 average ÷ population 2024; not experimental: the story's figure, `imports_per_person_map_2024` in `validation.json`) | How much of the equipment does it import for its population? |
| same menu | **Need and imports** (imports 2022–2024 average; not experimental: the share without safely managed drinking water and imports per person, each above or below its median, the EU once; `need_and_imports_2024`) | Where does it stand against the median on both? Not how much it needs: these are imports, equipment made at home is not counted |
| same menu, only with `CONFIG.showExperimental` | **Imports per $1,000 of GDP** | How much equipment does it buy for the size of its economy? |
| same menu, only with `CONFIG.showExperimental` | **Share of all imports, against the world** | Do these goods weigh more or less in its imports than in the world's? |
| World / group profile in Trade flows | **What the data say**: three quotable sentences (copy button) | Who supplies the highest-need economies (or a group), how concentrated? |
| Profile › Trade Access | **Supplier concentration 2010–2024** (on request) | Did the largest supplier's share grow? (The EU as above) |
| Profile › Trade Access | Supplier concentration against the median economy and the region (the EU once); with the flag, the two experimental measures too | The economy's position in one place |
| Profile › Trade Access; group profile | **Without the MFN tariff**: the estimated MFN duties, which importers would no longer pay | What would removing the tariff save? (trade held as it is) |

## Data

| File | Source | Script |
|---|---|---|
| `data/raw/wdi_gdp.csv` | World Bank WDI, GDP (current US$), 2010–2024 | `scripts/fetch_wdi_gdp.py` |
| `data/raw/comtrade_total_imports.csv` | UN Comtrade, total merchandise imports (TOTAL, partner World), 2010–2024 | `scripts/fetch_comtrade_total.py` (needs `COMTRADE_KEY`) |
| `public/data/economics.json` | both series | `npm run data:economics` (after `npm run data`) |

Coverage in 2024: GDP for 199 of the 233 economies with a population; Comtrade totals for 148 (166 in 2023). The browser
falls back to the latest of the two years before. `scripts/validation_economics.json` records the indicators'
medians and samples; `qa/interact.mjs` checks the browser's figures against it.

## Withdrawn: a gravity model (8 December 2026)

A gravity model of the 2024 trade in the 16 goods (PPML with exporter fixed effects, 136 exporters x 184 importers) and a panel
version (2012-2024, exporter-year and importer fixed effects) were built in the night of 7-8 December and withdrawn the same day,
before they were published. They fed a Trade flows map ("Imports against a gravity model"), a second Compare chart and tariff
simulators in the profiles.

**Why.** The solvers were right (they match statsmodels to four decimals on the real data), but the tariff effect was not
identified. The tariff is one simple-average MFN rate per importer, set to 0 between EU members. Intra-EU trade is 19% of the
trade and large for reasons other than the tariff (the single market), so the tariff term absorbed the EU's effect:

| tariff coefficient (s.e.) | as estimated | with a dummy for trade between EU members | with pair fixed effects (time variation only) |
|---|---|---|---|
| cross-section, 2024 | -2.07 (0.99) | -1.12 (1.04) | - |
| panel, 2012-2024 | -5.25 (2.36) | +1.54 (1.09) | +1.92 (1.03) |

The panel's -5.25, presented as "each economy's own tariff changes" and in line with the literature, was the EU single market. Only
55 of 183 importers' MFN rates on the goods moved by more than a point over 2012-2024 (median range 0.18 points): too little variation
to estimate an elasticity. The ratio of actual to predicted imports was robust (rank correlation 0.99 with the EU dummy), but it
does not say why an economy buys less, and without a credible tariff response the simulators' imports would have rested on a
borrowed number. What the profiles keep is mechanical: without its MFN tariff, an economy's importers would save the estimated duties.

**What it would take.** Bilateral, product-level applied (AHS) rates, which vary across pairs and over time, and pair fixed effects
(Yotov et al. 2016); better suited to a working paper than to the Monitor.
