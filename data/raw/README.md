# Raw inputs of the data pipeline

`npm run data` (`python scripts/process_wwt.py`) reads only the files below plus two files in `public/`
(see the docstring of `scripts/process_wwt.py`). Outputs go to `public/data/` and `scripts/validation.json`.
Re-running the pipeline on these files reproduces the committed outputs byte for byte.

| File | Content | Notes |
|---|---|---|
| `comtrade_wwt.csv.gz` | UN Comtrade bilateral trade, 16 HS6 codes, 2010–2024 (USD) | Reduced extract of the full country report (~190 MB, not stored here): only `Import Value (USD)` / `Export Value (USD)` rows and the columns the pipeline reads. Rebuild with `python scripts/extract_comtrade.py <Country_Report.csv>` |
| `wits_tariffs_wwt.csv` | WITS/TRAINS simple-average tariffs per reporter and HS6 (MFN, AHS, BND), tariff years 1992–2023 | WITS job 3168187, HS nomenclature, 16 products |
| `who_unicef_jmp_drinking_water.csv` | WHO/UNICEF JMP "Population using safely managed drinking-water services (%)", 2000–2024 | WHO GHO export, last modified 2026-01-22; pipeline keeps `IsLatestYear` rows |
| `wpp2024_population.csv` | UN World Population Prospects 2024: total population (thousands), medium variant, 2010–2024, countries and areas | Reduced from `WPP2024_TotalPopulationBySex.csv.gz` (UN DESA Population Division, downloaded 2026-11-03) with `python scripts/extract_wpp.py <file>`. The pipeline uses 2024 |
| `un_m49_names.csv` | Official UN names of countries and areas (English), M49 and ISO3 codes | UNSD M49 standard, [overview page](https://unstats.un.org/unsd/methodology/m49/overview/) saved 2026-11-03 and reduced with `python scripts/extract_m49.py <page.html>`. Used for every name and map label; economies outside M49 keep UNCTAD's name (China, Taiwan Province of) |
| `wdi_mfn_all_goods.csv` | MFN tariff, simple mean, all products (%), by economy, 2000–2024 (`iso3,year,mfn_all_pct`; aggregates dropped except the EU, `EUU`; nulls omitted). The latest year in the series is 2022 | World Bank, WDI indicator `TM.TAX.MRCH.SM.FN.ZS` (from WITS/TRAINS) via the API v2 (no key), retrieved 2026-12-08. Rebuild with `python scripts/fetch_wdi_mfn.py`. The pipeline sets each economy's MFN average on the 16 goods against it |
| `meta.json` | ISO3 country names and label coordinates | From the UNCTAD map-chart style package |

Also read by the pipeline (and by the app): `public/data/country_classification.json` (UNCTAD regions and
development status) and `public/assets/worldmap-economies-4326.topo.json` (UN map). The 64 economies that UNCTAD's
classification leaves without a region (small states and territories) take their UNSD M49 continent from `scripts/m49_regions.py`.
`countries.json` also carries each economy's UNCTAD subregion (`sub`, the finest level of the classification) and the UN list of
landlocked developing countries (`lldc`, 32, UN-OHRLLS, in `scripts/m49_regions.py`) for the Monitor's economic groups.

## The treatment page (`treatment.html`)

`npm run data:treatment` (`python scripts/process_treatment.py`) reads the files below, `public/data/countries.json`
(written by `npm run data`, so run that first) and the UN map. Outputs go to `public/data/treatment/` and
`scripts/validation_treatment.json`; re-running reproduces them byte for byte. The extract scripts need `tifffile`,
`imagecodecs` and `scipy` (only to rebuild these files from the downloads, not for `npm run data:treatment`).
`extract_citycells.py` reads `ghs_pop_2025_grids.npz` and `public/data/countries.json`, so run it after `extract_ghspop.py`
and `npm run data`; then re-run `npm run data:treatment`. Both GHS-POP extracts also read `hydrowaste_v10.csv.gz` (the people of
each cell with no plant on record within 10 km), so re-run them when the plants change.

| File | Content | Notes |
|---|---|---|
| `hydrowaste_v10.csv.gz` | HydroWASTE v1.0: 58,502 wastewater treatment plants (location, status, people served, level of treatment, quality flags), December 2021 | Ehalt Macedo et al. (2022), *ESSD* 14, 559–577, doi:10.5194/essd-14-559-2022; [figshare](https://figshare.com/articles/dataset/HydroWASTE_version_1_0/14847786) `HydroWASTE_v10.zip` (CC BY 4.0, downloaded 2026-11-25). Columns reduced with `python scripts/extract_hydrowaste.py <HydroWASTE_v10.csv>` |
| `ghs_ucdb_2025.csv` | GHS Urban Centre Database 2025 (R2024A V1.2): 11,422 urban centres, name, country, centroid, area, population 2025, capital | European Commission JRC, doi:10.2905/1a338be6-7eaf-480c-9664-3a8ade88cbcd (CC BY 4.0); theme "general characteristics" (`GHS_UCDB_THEME_GENERAL_CHARACTERISTICS_GLOBE_R2024A_V1_2.zip`, downloaded 2026-11-25). Reduced with `python scripts/extract_ucdb.py <…GLOBE_R2024A.gpkg>`; the centroids are World Mollweide metres in the source and are converted to lon/lat |
| `ghs_pop_2025_grids.npz` | GHS-POP 2025 (R2023A, 30 arc-seconds): one population grid per economy of the UN map (cells as small as keep ≤ 16,000 populated cells) and a world grid of 0.25° | European Commission JRC, [GHS-POP](https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php) `GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.zip` (CC BY 4.0, ~480 MB, downloaded 2026-11-25). Reduced with `python scripts/extract_ghspop.py <…_V1_0.tif>`: economies rasterised from the UN map's `economies-color` layer (areas of no economy stay neutral; coastal cells join the nearest economy within ~9 km). With each economy's people with no plant on record within 10 km (`far_total`) and, per cell, their share in 255ths (`far`, `world_far`): a 30″ cell's people count when no counted plant lies within 10 km of its centre |
| `ghs_pop_2025_cities.npz` | GHS-POP 2025 in 1 km cells (30 arc-seconds, whole people) around 1,399 cities: in each economy drawn coarser than 1 km, its 10 largest urban centres, its capital and every centre of a million people or more; a square window of 2 × the centre's radius + 10 km on each side (15–50 km) | Same download as above. Cut with `python scripts/extract_citycells.py <…_V1_0.tif>`: a cell belongs to the economy its centre lies in (the rule `process_treatment.py` uses for plants and cities), only the city's economy's cells are kept; `far` as in the grids |
| `wdi_gdp.csv` | GDP (current US$) by economy, 2010–2024 (`iso3,year,gdp_usd`; aggregates dropped, nulls omitted). Feeds the Monitor's experimental trade-economics indicators | World Bank, WDI indicator `NY.GDP.MKTP.CD` via the API v2 (no key), retrieved 2026-12-08. Rebuild with `python scripts/fetch_wdi_gdp.py` |
| `comtrade_total_imports.csv` | Total merchandise imports (HS, all commodities, World as partner) by reporter, 2010–2024 (`reporter_code,iso3,year,import_usd`; groups such as the EU and reporters without an ISO3 code dropped). Feeds the Monitor's experimental trade-economics indicators | UN Comtrade API (`/data/v1/get/C/A/HS`, `cmdCode=TOTAL`, `flowCode=M`, `partnerCode=0`), retrieved 2026-12-08. Rebuild with `python scripts/fetch_comtrade_total.py`; needs the environment variable `COMTRADE_KEY` (a Comtrade subscription key, never stored in the repo) |

Setup: `pip install -r requirements.txt`.
