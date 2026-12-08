# Trade economics in the Monitor (experimental)

Added on 8 December 2026 for review. Everything here is labelled **Experimental** in the app and can be withdrawn by removing
`public/data/economics.json` (the Trade flows map then offers supplier concentration only; the profile's Trade Access
section says it is loading).

## What a reader sees

| Where | What | Question it answers |
|---|---|---|
| Trade flows map, menu "Map:" | **Supplier concentration (HHI)**, the default (not experimental) | How dependent is an economy on a few suppliers of this equipment? |
| same menu | **Duties its exports face** (per $100 exported; not experimental, an upper bound) | What do its customers' MFN tariffs cost its exports? |
| same menu | **Imports per $1,000 of GDP** | How much equipment does it buy for the size of its economy? |
| same menu | **Share of all imports, against the world** | Do these goods weigh more or less in its imports than in the world's? |
| same menu | **Imports against a gravity model** | Does it buy less than its size, distance to suppliers and tariff predict? |
| Compare › "Imports × model" | Actual against predicted imports (log–log, 45° line), area = people without safe water | Which highest-need economies buy less than predicted, and what would removing MFN tariffs add? (27 of 38; +$1.72B a year) |
| World / group profile in Trade flows | **What the data say**: three quotable sentences (copy button) | Who supplies the highest-need economies (or a group), how concentrated? |
| Profile › Trade Access | **Supplier concentration 2010–2024** (on request) | Did dependence on one supplier grow? |
| Profile › Trade Access | The four measures, each against the median economy and the region | The economy's position in one place |
| Profile › Trade Access | **Tariff simulator** (slider) | What might a lower MFN tariff do to imports and to duty revenue? |
| Group profile (e.g. LDCs) | **Group tariff simulator**: every member cuts its MFN tariff by the same share | What if the LDCs removed MFN tariffs on these goods? (+$475M imports, −$233M duties, 2024) |

## Data

| File | Source | Script |
|---|---|---|
| `data/raw/wdi_gdp.csv` | World Bank WDI, GDP (current US$), 2010–2024 | `scripts/fetch_wdi_gdp.py` |
| `data/raw/comtrade_total_imports.csv` | UN Comtrade, total merchandise imports (TOTAL, partner World), 2010–2024 | `scripts/fetch_comtrade_total.py` (needs `COMTRADE_KEY`) |
| `public/data/economics.json` | both series + the gravity model | `npm run data:economics` (after `npm run data`) |

Coverage in 2024: GDP for 199 of the 233 economies with a population; Comtrade totals for 148 (166 in 2023). The browser
falls back to the latest of the two years before. `scripts/validation_economics.json` records the model and the indicators'
medians and samples; `qa/interact.mjs` checks the browser's figures against it.

## The gravity model

PPML (Santos Silva and Tenreyro 2006) with exporter fixed effects, zeros kept, 2024, all 16 goods:

    X_ij = exp(a_i + b1 ln GDP_j + b2 ln distance_ij + b3 ln(1 + tariff_ij) + b4 same region_ij)

136 exporters (over $1M of sales) × 184 importers with a GDP and an MFN tariff = 24,894 pairs (12,962 with trade). Distance
between the economies' largest cities (GHS UCDB), else their label points. Tariff = the importer's simple-average MFN rate,
0 between EU members.

| | estimate | robust s.e. |
|---|---|---|
| ln GDP of the importer | 0.882 | 0.022 |
| ln distance | −0.496 | 0.068 |
| ln (1 + tariff) | −2.070 | 0.993 |
| same region | 0.320 | 0.149 |

Pseudo-R² 0.75. The solver (numpy IRLS in `process_economics.py`) reproduces statsmodels' Poisson GLM with exporter dummies
exactly (coefficients and HC0 errors, checked 8 December 2026).

**Within economies (panel, 2012–2024).** Exporter-year and importer fixed effects, errors clustered by pair, 316,837 rows
(161,283 with trade), annual WITS MFN rates (`public/data/tariffs-annual.json`, the 12 goods whose HS scope did not change,
a missing year carried forward): tariff -5.2475 (2.3636), GDP 0.531 (0.073),
distance -0.565 (0.0376), same region 0.304 (0.0988). The two-way solver reproduces
statsmodels' coefficients exactly on simulated data. The simulators use this within-economy elasticity as the central response
(it measures what happens when an economy changes its own tariff, and sits in the literature's range) and show the
cross-section one as the low end.

**Reading it.** A 10% larger economy imports about 9% more; 10% more distance, about 5% less. The tariff elasticity of
about −2 is lower than the −4 to −5 typical of the literature (Head and Mayer 2014), so the simulator's responses are
cautious. It is estimated from differences between importers in one year, and many tariffs are close to each other.

**Limits.** One year, no importer fixed effects (by design, since the importer's position is what it measures), no free
trade agreements other than the EU, MFN rates rather than applied ones, and the goods also serve industry and mining.
A ratio below 1 can mean barriers, but also a smaller industrial base, aid-financed equipment recorded elsewhere, or
re-exports. Discussion material, not a ranking.

## Ideas not built (yet)
- Applied (AHS) rates in the model, once the user has validated them.
