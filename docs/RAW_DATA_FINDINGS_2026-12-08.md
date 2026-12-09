# Raw-data audit: WWT Trade & Tariff Monitor (`data/raw/`)

Read-only audit, 8–9 December 2026. The audit used only the files in `data/raw/`, plus one read of `scripts/process_wwt.py` to see how they are used.
Scripts: `C:\Users\larat\AppData\Local\Temp\claude\s\375786389749\scratchpad\audit_raw\*.py` (a_ … s_). Each takes the raw folder as its argument.
`e_build.py` rebuilds the pipeline's mirror-reconciled flow table by the same rules. It gives 97.41% importer-reported value, as METHODOLOGY states (97.4%).
`r_headline.py` reproduces `validation.json`'s headline exactly: 109 units; quarter medians 2.68 / 2.51 / 3.57 / 6.41; Spearman 0.427; median economy 4.03.
The impact figures below are computed from that reproduction.

Files: no file in `data/raw/` is newer than the audit. Four were modified on 8 Dec 2026: `wdi_mfn_all_goods.csv` (untracked), `README.md`, `wdi_gdp.csv` and `comtrade_total_imports.csv`. The raw README explains all four (retrieved 2026-12-08).

**Counts: severity 1 = 9, severity 2 = 17, severity 3 = 8.**

---

## Severity 1: a clearly wrong figure about a named economy, or a moved headline

### S1-1 Mayotte's tariff predates its entry into the EU customs union, and it moves the headline
- **Source:** `wits_tariffs_wwt.csv`, reporter 175 "Mayotte", MFN, tariff year **2013**, HS2012 (H4). All 15 codes are **10.0%**; AHS is 2.23%.
- **Problem:** Mayotte has been an EU outermost region, inside the EU customs territory, since 1 January 2014. A 2013 "MFN 10%" has not been its tariff for 12 years.
- **How it reaches the screen:** JMP gives Mayotte a need of 7.5% (2023 total) and WPP gives 0.33 million people, so Mayotte is a separate non-EU unit in the need-quarter comparison and on the tariff map. Dropping it alone moves the **low-need quarter median from 2.68% to 2.36%**, the gap from **2.39× to 2.72×**, and Spearman from 0.427 to 0.445.
- **Confidence:** high.
- **Handling:** fix in the pipeline. Drop MYT's WITS record, or give it the EU's rates, and re-state the headline.

### S1-2 Turkmenistan's tariff is from 2002 (all zero), and it also sits in the low-need quarter
- **Source:** WITS reporter 795, MFN tariff year **2002**, HS1996 (H1). All 15 codes are **0.0%**. WDI gives a 5.06% all-goods mean, also for 2002.
- **How it reaches the screen:** need 5.2% (JMP 2024), so it is in the low-need quarter. Dropping both Mayotte and Turkmenistan gives a low-need median of **3.00%** and a gap of **2.14×** (n=107). The pipeline's existing "tariff year 2020 or later" sensitivity returns 2.68% again.
  So the headline low-need median is 2.36%, 2.68% or 3.00% depending on which stale records are kept: **the "2.4×" is fragile at the low end.**
- The profile shows "0%, 2002" for an economy whose 2026 tariff is unknown.
- **Confidence:** high that the record is stale; unknown whether 0% still holds.
- **Handling:** exclude tariffs older than a cut-off (for example before 2015: DJI, ERI, MYT, TKM) from the map colour and the comparisons, or show them as "outdated". Re-state the headline with a stated rule.

### S1-3 Trade disappears where neither side reports: Belarus and Russia 2022–2024, Iran 2024
- **Source:** `comtrade_wwt.csv.gz`. Belarus (112) and Russia (643) report nothing for 2022–2024, so their bilateral flows vanish entirely.
  - Russia→Belarus was $116.8M in 2020, $132.2M in 2021, then **0** in 2022–2024.
  - Belarus→Russia was about $140M a year, then **0**.
  - Belarus's imports go **$416M (2021) → $133M (2022), $177M, $188M**. The −68% is an artefact.
  - Russia's 2022 drop (−40%: $5.77B → $3.45B) also lacks Belarus.
- **Iran 2024:** Iran reported in 2023, but neither Iran nor the UAE reports for 2024. The UAE→Iran route goes from **$181.1M (2023) to 0 (2024)**.
  Iran's imports show **$890M (2023) → $527M (2024)**; its estimated duties lose about $20M at its 11.85% MFN.
  The same applies, with smaller sums, to UAE→Sudan, Libya and Afghanistan, and Russia→Türkiye/Mongolia/Viet Nam in 2024.
- **Confidence:** high (verified row by row).
- **Handling:** flag BLR, RUS 2022–24 and IRN 2024 as incomplete in the profile and the Over time chart. Leave them out of the per-person and need-and-imports maps for affected years, or carry the last pair value forward with a hatch. Do not show the drops as real.

### S1-4 Iraq: a partial importer report replaces fuller partner reports, so 2024 falls by half
- **Source:** Comtrade, reporter 368. Iraq reports only scattered cells; the pipeline takes any positive importer value over the partner's.
  For the cells Iraq reported, Iraq says **$176M against $638M** from its partners in 2024. In 2021 it is $18M against $261M; in 2023, $23M against $221M.
- **Result:** Iraq shows **$954M (2023, mostly mirror) → $456M (2024)**. Imports per person and the trend are wrong. Iraq has no tariff, so duties are unaffected.
- **Example cells:** 853710 from Türkiye, 2023: Iraq $4.68M against Türkiye $33.2M. 841490 and 847982, 2024: $84K/$92K against $4.3M/$4.5M.
- **Confidence:** high that the 2024 drop is an artefact.
- **Handling:** pipeline rule. Where an importer's own report covers less than about 50% of what partners report for the same cells in a year, use the partner figure (or the larger), or flag it. Other importer-years under this ratio are listed in S2-8.

### S1-5 Liberia and the Marshall Islands: ship-registry deliveries counted as national imports
- **Source:** Comtrade mirror data. China's exports of HS 842121 (water-filtering machinery, which covers ship ballast-water treatment systems) are reported:
  - to the Marshall Islands: $38.5M (2019), $55.3M, $52.0M, $53.0M, $26.3M, $10.2M (2024);
  - to Liberia: $76.5M (2021), $61.7M, $42.8M, $15.9M (2024).
- **Marshall Islands:** the 16 goods equal **19–66% of its GDP every year 2019–2024**. That is not possible for domestic use. It gives **$1,842 per person (2022–24)**, the highest of any economy, and MHL is not flagged SIDS (S2-13).
- **Liberia (LDC):** its own reports (2019–2023, about $5–16M) win over partner reports of $79–124M (ratio 0.04–0.09). In 2024 Liberia did not report, so the mirror takes over and imports jump **$26M → $104.5M (×4)**.
- **Confidence:** high.
- **Handling:** exclude or flag mirror imports into open ship registries (MHL, LBR; Panama, Malta and the Bahamas report themselves). At least footnote them, and leave MHL off the per-person map.

### S1-6 Central African Republic 2024: Turks and Caicos as its second supplier
- **Source:** Comtrade, CAF reporting (140), partner 796 (Turks and Caicos Islands), HS 842121, 2024: **$1,601,444**. That is 97% of CAF's 842121 imports ($1.65M) and **27% of CAF's 2024 imports of the 16 goods ($5.87M)**.
- The Turks and Caicos Islands export no such goods. This is almost certainly a partner-code error.
- CAF is the highest-need economy (93.8% without safely managed water). Its supplier table and routes would show "Turks and Caicos Islands" second, after China ($1.93M).
- **Confidence:** medium-high.
- **Handling:** exclude the row (or the TCA→CAF pair), and footnote it.

### S1-7 Democratic People's Republic of Korea: "exports eight times imports" comes from mis-coded partners
- **Source:** Comtrade. DPRK does not report. Its 2024 "exports" ($0.38M) are other importers' reports with DPRK as origin: **Poland $279.5K (HS 841480; $290–400K every year 2021–2024)**, Côte d'Ivoire $28K, Angola $26K, Zimbabwe $8K, and others.
  Its 2024 "imports" are China's export report only: $46.7K. Ratio 8.2.
- UN Security Council resolution 2397 (2017) bans DPRK exports of machinery and electrical equipment (HS 84–85). These rows are therefore either mis-coded Republic of Korea origin, which is common in Comtrade, or would imply sanctions breaches. Neither belongs on screen.
- **Confidence:** medium-high that these are reporting errors (they cannot be proven from the data).
- **Handling:** suppress DPRK as an exporter from 2018 onwards (or entirely), so that no "also exports" note appears. Footnote it.

### S1-8 Timor-Leste → Iran, 2013: $304.5M of pump parts
- **Source:** Comtrade, Iran's report (364), partner 626 (Timor-Leste), HS 841391, 2013: **$304,506,273**.
  Timor-Leste's own World exports of 841391 in 2013 were **$24,375**. Iran's 841391 imports were $328.6M in 2013 against $29.8M in 2014; this one row is 93% of them.
- **Effect:** Iran's 2013 imports show $751M (about $447M without the row). Timor-Leste (an LDC) shows **$304.7M of exports in 2013**, against at most $2.1M in every other year.
- **Confidence:** very high.
- **Handling:** exclude the row.

### S1-9 Sudan 2010–2011: imports dropped because they were reported under code 736
- **Source:** Comtrade. Sudan reported 2010–2011 under **736 ("Sudan, former")**, and partners also used 736 for exports to it. `DROP_CODES` drops 736.
  - Lost imports Sudan reported: **$96.2M (2010), $66.1M (2011)**.
  - Lost partner exports: $160.0M and $142.9M.
- **Effect:** Sudan's Over time chart shows **$0 in 2010 and $0.7M in 2011**, against about $50–80M a year from 2012.
- **Confidence:** high.
- **Handling:** map 736 to SDN for 2010–2011, with a footnote that it includes South Sudan before July 2011, or blank those years rather than showing zero.

---

## Severity 2: defensible, but should carry a note

| # | Source | Economy / year / code | Values | What it affects | Confidence it is a defect | Handling |
|---|---|---|---|---|---|---|
| S2-1 | WITS | **Serbia**, under reporter **891** "Serbia, FR (Serbia/Montenegro)", MFN 2021, H5 | 15 codes, average **4.25%**; dropped by `DROP_CODES` | Serbia shows "no tariff" (need 25%, 6.7M people, $490M of imports in 2024). World duty total is short by about $20M (0.3% of $6.66B). Median economy 4.03→4.06; quarter medians unchanged (n 109→110) | High (mapping gap) | Map 891→SRB in the tariff reader only (Montenegro 499 is reported separately). Re-check `validation.json` |
| S2-2 | WITS | **Djibouti**, MFN **2014** (H3), shown second in the ranking | 22.87% (13 codes at 26%); WDI all-goods 20.86% (2014) agrees | Tariff ranking. DJI has no JMP estimate, so it is not in need comparisons. In 2024 its imports are mirror-only and **double** ($20M→$46M): its own reports were only 0.27–0.32 of partners' (transit to Ethiopia) | Medium (stale; transit) | Show the tariff year in the ranking; footnote Djibouti as a transit hub |
| S2-3 | WITS | **Bahamas** 2022 (38.28%: 13 codes at 45%, 853710 at 5%), **Bermuda** 2023 (22.27%), **Cayman Islands** 2021 (22%, flat, H2) | WDI all-goods 31.5 / 23.4 / 20.9% | Top of the tariff ranking. These are real general rates of non-WTO members or territories. AHS equals MFN, so exemptions are not visible. None has a JMP estimate | Low (likely true) | Footnote: "general tariff of a non-WTO member; exemptions not modelled" |
| S2-4 | WITS | Other stale MFN years: Eritrea 2006, Tunisia 2016, **Tuvalu 2017** (need 91.3%, third highest), State of Palestine 2017, Yemen 2017, **Afghanistan 2018** (need 69.5%), Sao Tome and Principe 2019, Egypt 2019 | — | TUV and AFG sit in the high-need quarter median. Together with S1-1/S1-2, the headline depends on records 7–24 years old | Medium | Show the year wherever the rate appears; state the age rule used for the headline |
| S2-5 | WITS | Code gaps: **Switzerland** has 7 of 16 codes, all 0; **Liechtenstein** 6 of 16, all 0, and no trade of its own; Sri Lanka lacks 841440/480/490; French Polynesia lacks 5; Palau 853710; Egypt 847982; **902789 is missing for 86 reporters** (HS2017-or-earlier nomenclature: 9027.89 exists only from HS2022) | — | The duty estimate fills missing codes with the economy's mean. Swiss 0% is right for 2024 (industrial tariffs abolished 1 Jan 2024), but the "2023" label is not | Low | Footnote nomenclature and code coverage; label Switzerland's year as 2024 |
| S2-6 | Comtrade | **Russia** 2022–24 and **Bangladesh** 2019–24 rest on mirror data only | Russia→Bangladesh $91.5M (2020), **$281.8M (2021; 853710 $165.9M)**, then 0 in 2022–24, when neither side reports. The Rooppur power plant was still being equipped | BGD's 2022–24 imports and per-person figure may be understated; BGD's 2021 spike ($1,048M) is one project | Medium | Footnote; see S1-3 |
| S2-7 | Comtrade | Partners dropped as "nes" | **Slovakia** from 568 "Other Europe nes": 10–14% of imports 2014–2017 (841391, $105–130M a year). **Russia** from 568: $243–472M (2015–2017; 841989 up to $439M). **France** from 899 "Areas nes": $242M (2024, 2.9%; 853710 $119M) | Importer totals (sum of partners) understated by these shares; duties on France's unallocated part not counted | High (by design) | Footnote; optionally add unallocated imports to totals (no route) |
| S2-8 | Comtrade | Importers whose own report wins although partners report far more (own ÷ partners for the same cells, partners over $50M): **Myanmar** 0.33–0.45 every year to 2024; **Panama** 0.28–0.44 (Colón Free Zone); **Kyrgyzstan** 0.27–0.39 (2022–24); **Ghana 2024** 0.47; Malta 0.24–0.47; Cyprus about 0.45; Tajikistan 2023 0.27; Bahamas 2020–21; Iran 2010–16 | — | These levels are low. The 2024 switch to mirror data makes **Lao PDR double** ($67M→$131M; own ratio 0.50 in 2023), Djibouti ×2.3, Tajikistan ×2.6 | Medium | One consistent rule (see S1-4), or flag the years where the source switches |
| S2-9 | Comtrade | One-sided project spikes, importer-reported, exporter reports about 0 under the code: **Korea→Kazakhstan 2019 $1.08B** (56% of KAZ 2019), **China→Kuwait 2018 $413M** (30%), **US→Azerbaijan 2014 $163M** (44%), Japan→Venezuela 2011 $317M, Germany→Namibia 2010 $64M (63%), US→Singapore 2014 $672M, Thailand→Australia 2010 $362M, Morocco→Spain 2016–17 $319–364M | 240 spikes over 10× their neighbouring years; 53 confirmed by the other side | Over time charts and route histories. None in the 2022–24 window that drives per-person figures | Medium (probably real projects classified differently) | Footnote one-off project years; no change |
| S2-10 | Comtrade | **Gabon→Congo 2015**, HS 847982, $170.7M (Gabon's report) | 99.7% of Gabon's World exports of the code that year ($0.6M in 2014, $1.4M in 2016); 60.6% of Congo's 2015 imports; Congo reported no such import | Congo's and Gabon's Over time charts | Medium-high | Exclude the row |
| S2-11 | Comtrade | **Hong Kong→Seychelles 2017**, HS 842121, $59.3M (Seychelles' report) | Seychelles' imports $69.8M against $7–10M in nearby years; Hong Kong reports $0 to Seychelles, and its World exports of 842121 were $29.4M | Seychelles' Over time chart | Medium-high | Exclude or flag |
| S2-12 | Comtrade | **South Africa 2024**, HS 842199 from North Macedonia **$141.3M** and Poland $63.2M (South Africa's report) | North Macedonia's World exports of 842199: $0.19M. Probably autocatalyst parts (both countries host catalyst plants), not water equipment | +10% on South Africa's 2024 imports; about $15M of duties at 7.5% | Medium | Footnote, or exclude MKD/POL→ZAF 842199 in 2024 |
| S2-13 | Comtrade flags (SIDS) | SIDS taken from the reporters' flags only: **Bahrain, Marshall Islands, Nauru, Tuvalu** (UN-member SIDS) are not flagged. Non-UN-member SIDS are inconsistent: ABW, BMU, CUW, CYM, MSR, NCL, PYF, TCA flagged; AIA, VGB, COK, NIU, PRI, GUM, ASM, MNP, SXM, VIR not | 42 flagged | SIDS group totals and medians | High (list membership; my recollection of the UN-OHRLLS list) | Use an explicit SIDS list in the pipeline, as for LLDC |
| S2-14 | JMP | No national total for **China, Australia, Rwanda, Zambia, El Salvador, Uruguay** (urban only); nothing for **Kenya**. Large economies with no estimate include many likely high-need LDCs (Niger, Mali, Burkina Faso, Somalia, South Sudan, Burundi, Haiti, Yemen, Guinea, Sudan, Angola, Cameroon) and Türkiye, Thailand, Argentina, Saudi Arabia | 158 with an estimate. Latest year 2024 for 154; **Grenada 2017**, **Congo 2021**, Mayotte 2023 | The "40 highest-need" quarter is the top quarter *of those with an estimate*. People without safe water (1.98 billion) is a floor | High (coverage) | Already partly said. Add that the high-need group excludes several LDCs that have no estimate |
| S2-15 | `wdi_mfn_all_goods.csv` | **Türkiye** all-goods MFN 10.78% (2021) → **16.97% (2022)**, paired with its 2023 rates (5.21%) → −11.76 points (−5.57 against 2021). Congo has one WDI year (2022: 18.03%). USA 2019 10.17% (3.5% either side) is anomalous, but no pairing uses 2019 except Egypt and Sao Tome and Principe | — | "Against all goods" map and profile card | Low-medium | Footnote Türkiye (additional duties may be included in WDI 2022) |
| S2-16 | Comtrade | 2024 importer reports missing for **91 economies**, including UAE ($3.64B), Viet Nam ($2.75B), Russia, Iran, Bangladesh, Ethiopia, Mongolia and Lao PDR | Mirror against own reports for 2021–23: UAE 0.93–0.96, Viet Nam 0.90–0.93, Ethiopia about 1.0, Mongolia about 1.0, so the level holds; Lao PDR, Djibouti and Liberia do not (S1-5, S2-8) | Mirror share; FOB under CIF (pairs with both: CIF/FOB 0.963 in 2024) | Low | Already disclosed; keep the profile note |
| S2-17 | WITS × Comtrade | **Iraq, DPRK, Somalia, South Sudan** (each over 10M people) have no tariff, and Iraq imported $456–954M a year | — | No duty estimate, shown as no data | Low (true gap) | Leave; already shown as no data |

---

## Severity 3: cosmetic, or already handled

| # | Source | Finding | Handling |
|---|---|---|---|
| S3-1 | Comtrade × WPP | Territories inside another reporter: France (251) includes Guadeloupe, Martinique, Réunion, French Guiana and Monaco (never a partner); the USA (842) includes Puerto Rico and the US Virgin Islands; Switzerland (757) includes Liechtenstein. WPP counts their people separately, so France's and the USA's imports per person are overstated by about 3% and 1%. JMP and WPP have the territories, trade has none: shown as no data, as METHODOLOGY says | Footnote or leave |
| S3-2 | Comtrade | Re-export and transit hubs: Singapore $963 per person, Hong Kong $341, UAE $282, Netherlands $329, Belgium $296. Hong Kong's re-exports to China ($0.77–1.19B a year) are correctly not used, because China's own report (origin-based) wins | Already in METHODOLOGY (top band) |
| S3-3 | Comtrade | Mirror rows for tiny territories at implausible amounts per person: Holy See $995, Falkland Islands $531, Saint Helena $337, Tokelau (Belgium→Tokelau $3.7M in 2010) | Below the 1-million-people circle threshold; leave |
| S3-4 | Comtrade | North Macedonia's 2017 exports were 99% to "Areas nes" ($114.7M). No effect, because partner reports are used | Leave |
| S3-5 | `comtrade_total_imports.csv` | 148 reporters in 2024 (175 in 2010). Latest year before 2022 for 24 economies (Russia and Belarus 2021, Venezuela 2013, Syria 2010, Bangladesh 2018 …). Sudan under two reporter codes (729 and 736), with no overlapping years | Experimental indicators only; disclose coverage |
| S3-6 | `wdi_gdp.csv` | Real but striking: Zimbabwe 2017 +148% (currency), Nigeria 2024 −48% (devaluation), Macao 2020/2023, Monaco $288k per person | Leave |
| S3-7 | `meta.json` | Comtrade-style informal names ("USA", "Lao People's Dem. Rep.", "Faroe Isds") are unused, because M49 names take precedence. Kiribati's label sits at −168.73°, in the Phoenix/Line Islands, not Tarawa (173°E) | Leave, or move Kiribati's label |
| S3-8 | Groups | LDCs: Bangladesh, Lao PDR and Nepal were due to graduate on 24 Nov 2026, and METHODOLOGY still counts them. I cannot confirm whether the graduation took effect | Re-check the OHRLLS list before the conference |

---

## Checked and clean (so a missing finding means something)

- **Comtrade structure:** 345,866 rows, 16 HS codes, 194 reporters, 249 partners.
  - No duplicate reporter–partner–HS–flow rows. No negative values; only 499 zero cells.
  - SIDS/LDC/EU flags are consistent per reporter. The EU flag is exactly the 27 members.
  - The sum of partners equals the World row within 0.1% for all 4,989 reporter–flow–years, except Paraguay's 2024 imports (+3.3%).
  - Every reporter code maps except 736. Partner 490 ("Other Asia nes") → Taiwan carries $70.8B and code 158 never occurs, so nothing is double-counted.
  - World, EU (918), bunkers (837), free zones (838) and "nes" codes are all dropped. Bunkers and free zones together total under $1.8B over 15 years.
  - The pipeline's reconciliation reproduces: 97.4% of value is importer-reported, and yearly world totals rise from $140B to $272B.
- **Exporters:** where exports exceed 1.5× imports (North Macedonia, Romania, Bulgaria, Hungary, Estonia, Latvia, Portugal, Serbia, Malta, Mexico), the gap comes from importer-confirmed HS 853710 control boards (automotive and electrical supply chains). This is real manufacturing, already covered by the dual-use caveat. The only implausible exporter is DPRK (S1-7).
- **WITS:**
  - Exactly one tariff year per reporter and duty type; no duplicates; one nomenclature per reporter; AHS year equals MFN year everywhere; AHS never above MFN.
  - **All 27 EU members carry identical rates (mean 1.231%).**
  - SACU, EAC, ECOWAS, CEMAC, EAEU and the GCC-5 are internally identical (Saudi Arabia and Cabo Verde differ legitimately).
  - Venezuela's rates equal Brazil's on 15 codes, but with its own line counts and import values: the shared Mercosur structure, not a copy.
  - Flat-rate reporters are genuine (Chile 6%, Mongolia 5%, Bhutan 10%, Libya 5%, Samoa 8%, Nauru 10%, Timor-Leste 2.5%, Palau 3%).
  - All-zero reporters are plausible (Canada, Japan, Norway, Iceland, Hong Kong, Macao, Singapore, Georgia, Albania, Peru, Mauritius, Seychelles, Papua New Guinea, Brunei, Cook Islands, the EAEU at 0% except 902790), apart from Turkmenistan 2002 (S1-2).
  - No MFN line above 55%; no simple average above 45%.
- **JMP:** one indicator; values within 0–100; `IsLatestYear` equals the maximum period for every location and dimension, and is the same year for total, urban and rural. No year-to-year change above 5 points in any series. The total always lies within the urban–rural range where both exist.
- **WPP:** 237 codes × 2010–2024, with no duplicates, nulls or non-positive values. Large yearly changes (Oman, Lebanon, Jordan, Qatar, Ukraine) are real. Every economy with a JMP estimate has a population.
- **M49 names:** 248 rows, no duplicate ISO3 or M49. Codes agree with ISO numeric. Names are current (Türkiye, Czechia, Eswatini, North Macedonia, Netherlands (Kingdom of the), Côte d'Ivoire, Cabo Verde …).
- **GDP and total imports:** no duplicates or non-positive values. The 16 goods never exceed total imports (median share 0.97% in 2024; only Brunei 2018 is above 5%). They exceed 1% of GDP only in small or industrial economies, apart from the Marshall Islands (S1-5).
- **WDI all-goods pairing:** reproduces METHODOLOGY's numbers (largest above: Maldives +7.8).

## What I could not check

- Tariff rates against national schedules or the WTO IDB (no network). The Bahamas' 45%, Djibouti's 26% and the zeros are checked only for internal consistency and against WDI.
- `public/data/country_classification.json` (UNCTAD LDC list and development status) and the LLDC and LDC_EXTRA lists in `scripts/m49_regions.py`: these are outside `data/raw` and were being edited. LDC membership is checked only through the Comtrade flags.
- Whether the one-sided project spikes (Kazakhstan 2019, Kuwait 2018 …) are real deliveries.
- Whether the reduced Comtrade extract matches the original 190 MB report (not stored).
- The treatment page's raw files (HydroWASTE, GHS-UCDB, GHS-POP npz).
- The public outputs themselves; impacts above come from my own reproduction of the pipeline logic, which matched `validation.json` at the baseline.
