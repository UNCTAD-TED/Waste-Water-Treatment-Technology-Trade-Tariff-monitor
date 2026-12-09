# Fact register: the figures and statements the dashboard makes

Audit of 2026-12-02 (release 1.0). Each figure was recomputed from `data/raw` by `scripts/audit_figures.py`, which does not use
`scripts/process_wwt.py`, and compared with `scripts/validation.json` (the pipeline) and, through `qa/interact.mjs`, with the app.
Run it with `npm run audit`. Tolerances: the pipeline rounds trade to whole USD and need to 0.1 point, so people and trade totals agree to 0.05%.

**Data corrections of 9 December 2026** (docs/METHODOLOGY.md, section 2b; the audit restates them): Serbia's tariff read, Mayotte's 2013
schedule and the schedules older than 2015 (Turkmenistan, Eritrea, Djibouti) left out of comparisons and estimates, two rows excluded, no
DPRK exports from 2018, Sudan 2010-2011, four SIDS added, the ship registries and the years in which neither side reported left out of
imports per person. The rows below give the figures after them; the figure before is in brackets where it moved.

## Status of the figures (priority A: what leaves the dashboard)

| Where | Statement | Definition | Audit | Status |
|---|---|---|---|---|
| Cover, ch. 3 | 6.4% against 3.0% (was 2.7%) | median MFN tariff of the highest-need and the best-access quarter of the 108 economies with both figures (EU once; was 109); 27 economies each | 6.41 / 3.00, ratio 2.14 (was 2.39) | Confirmed |
| Cover, ch. 3 | 7 in 10 people | people without safely managed water living where the tariff is above the median economy's (4.06%; was 4.03%) | 69.5% of 1.95 bn (was 69.6%) | Confirmed |
| Cover, ch. 6 | $870 million a year at most, at MFN rates (two significant figures since 8 December 2026; was "$871 million") | MFN duties estimated on 2024 imports of the 40 highest-need importers (need ≥ 52.2%) | $870.67M (was $870.83M) | Confirmed (an upper bound: preferences not modelled) |
| Cover | $272 billion | 2024 imports of the 16 HS6 codes, all partners, importer-reported with exporter mirror | $272.107B (was $272.109B) | Confirmed; **48.8% is monitoring & control, 30.9% one code (853710)**: wording amended |
| Ch. 1 | 1.2 bn of 2.0 bn people | UN WPP 2024 × JMP share, 158 economies | 1.16 bn / 1.98 bn | Confirmed (a floor) |
| Ch. 2 | $4.7 against $122 per person a year | median economy, EU members as one; imports 2022–2024 average ÷ population 2024 (before: 2024 alone, $5.6 / $133) | 4.687 / 122.21 | Confirmed |
| Ch. 2 | imports 2.1×, 79% to two economies, the other 38 1.7× | highest need, 2022–2024 ÷ 2010–2012 yearly averages (before: 2024 ÷ 2010, 2.6×, 80%, 1.6×) | 2.10×, 78.7%, 1.72× | Confirmed |
| Ch. 3 | median tariff 4.1% (was 4.0%); two economies 40% | median economy, EU once | 4.06%; 39.9% | Confirmed |
| Ch. 4 | 26 of the 38 with tariff data; 928 million | need ≥ 52.2% and tariff > 4.06% | 928.2 M | Confirmed |
| Ch. 6 | twice their share (13.0% of duties, was 13.1%; 6.6% of imports) | see finding 6 | 13.0% / 6.7% like for like | Confirmed |
| Trade flows map (added 2026-12-08) | supplier concentration bands 6 / 73 / 83 / 25, median 0.28 (EU as one entity; before: 94 / 54 / 50 / 15, 0.17; 6 / 74 / 82 / 25 before the data corrections) | HHI of each importer's suppliers' shares, 2024, all goods, importers of $1M or more (187, the EU once); the EU one supplier and one importer (extra-EU imports), its members take its value (0.14) | identical | Confirmed |
| Trade flows: What the data say | 45% from developing economies; China 32%; 16 of 40 over half from one supplier; median HHI 0.30 vs 0.28 (the EU one supplier and one importer; before: 15 of 40, 0.24 vs 0.17) | highest-need economies (need ≥ 52.2%), 2024, all goods | identical | Confirmed |
| Trade flows map: duties exports face | median exporter $2.37 per $100 (135 exporters; was $2.40, 136) | MFN duty estimate on each exporter's sales, its markets with tariff data | identical | Confirmed (an upper bound) |
| World profile; economy profile (added 2026-12-08) | 11 of the 158 economies with both rates (was 12 of 160) tax this equipment above their own MFN average for all goods; "x.x points above/below its average for all goods (y.y%, year)" | MFN average on the 16 goods minus the WDI all-goods MFN mean (TM.TAX.MRCH.SM.FN.ZS) of the same year, else the nearest within two years; EU once | 11 / 142 below / 5 same; median −5.12 points; EU −4.01 | Confirmed (WDI ends in 2022: most pairs are 2023 rates against 2022) |
| Compare › Need × tariff title | 26 economies; 928 million people | as ch. 4, the EU as one bubble | see ch. 4 | Confirmed |
| Trade Access; group profiles: without the MFN tariff | = the estimated MFN duties of the economy or group | no model: the duties themselves | see the duty figures | Confirmed |
| Ch. 6 | up to $680 million less; LDCs $6.58 per $100, 6.2 times the best-access rate (was $6.74 and 6.4 times: Djibouti's and Eritrea's old schedules no longer count) | rate of the best-access group (≤ Q1 of 158) | $680M; $6.58 | Confirmed |
| Ch. 7 | 8–10 December 2026, Abu Dhabi | | UN conference page (indico.un.org/event/1025676) | Confirmed externally |
| Ch. 7 | UNCTAD's question | quoted from UNCTAD's input, p. 15 | | Confirmed (read in the PDF) |
| Methodology | EU tariff 1.23%, EU need 2.8%, median 3.50% with members one by one (was 3.53%), 19 of the 34 places | | all four agree | Confirmed |
| Trade flows legend, Methodology | 15,309 routes in 2024 (15,328 before the data corrections); the 20 / 50 / 100 largest carry 25.0% / 39.2% / 52.2% of world value (by direction of trade N→S / S→N / S→S / N→N: 4/6/3/7, 7/8/7/28, 20/20/14/46); routes inside a region: Africa 693, Americas 725, Asia 1,230 (was 1,232), Europe 1,546, Oceania 82 | routes with $1 or more; direction = UNCTAD's developed economies; region = the five regions of countries.json (the audit: UNCTAD's regions, 56 small economies from countries.json) | all agree (`within_region_2024`) | Confirmed |
| What the data say (world, regions) | imports from the importer's own region: world 51%; Europe 68%, Asia 49%, Americas 40%, Africa 7%, Oceania 4% | 2024, all goods, trade between EU members included | all agree; the audit takes UNCTAD's regions, and countries.json for 56 small economies (0.14% of value) | Confirmed |

## Findings and what was done

1. **The $272 billion is not all water-treatment equipment.** Control panels (853710) are 30.9% of the value, the whole monitoring & control group
   48.8%. The cover now says "meters and controls ... (many also used in industry)"; section 7 of the Methodology says it with the numbers. The tariff gap
   holds without the group (7.25% against 3.28%; 3.14% before the data corrections).
2. **Tuvalu was missing from the LDC flags** (the UN list has 44; the data had 43; Tuvalu does not report to Comtrade). Added (`LDC_EXTRA`). LDCs per $100:
   $6.75 → $6.74; imports per person in the LDCs $2.77 → $2.80 (44 economies). The audit now checks the flags against the UN list.
   Bangladesh, Lao PDR and Nepal are due to leave the list on 24 November 2026; they are counted, as in the data years, and the Methodology says so.
3. **Development status defaulted to "developing"** for the 14 small economies UNCTAD's list leaves out (Liechtenstein, Monaco, Bermuda, ...).
   They now take the UN convention (`M49_DEVELOPED`).
4. **64 economies had no region** (13 of the 135 bubbles). Fixed on 2026-12-01 (`scripts/m49_regions.py`).
5. **Three cuts are called "best access" / "highest need"**: the quarters of the 109 economies with a tariff (28 each; the 6.4% / 2.7%; since the data corrections 108, 27 each, 6.4% / 3.0%), the quarters of the
   158 with a JMP estimate (40 highest need; 18 best access with imports and population; the duties and imports per person), and the 38 of the 40 that have
   a tariff (26 of 38). Each is documented in the Methodology. Chapter 4 now says which cut it uses ("26 of the 38 with tariff data", 9 December 2026); the other chapters' cuts are still unlabelled. **Open: decide whether to label them.**
6. Imports share (6.6%) uses all importers as the denominator, duties (13.0%; 13.1% before the data corrections) only importers with tariff data; like for like it is 6.7%. "Twice" holds. No change.
7. Tariff years ran from 2002 to 2023 (152 of 196 economies were 2023; since the data corrections 152 of 193); the source line says "2023 for most economies". The gap is the same from 2020 on.
   Since 9 December 2026 schedules older than 2015 (Turkmenistan 2002, Eritrea 2006, Djibouti 2014) are shown in the profile only; the years used run from 2016 to 2023 (193 economies).
8. **The footnote of chapter 3 was replaced by a one-line source** (decision of 2026-12-02): the basis of "7 in 10" (1.95 bn people counted) and the
   disclosure that two economies hold 40% of them are no longer on the page; they remain in the Methodology (`docs/METHODOLOGY.md`, section 4).
9. QA: the 3D zoom check read the camera while it was moving and failed about half the runs (also in CI); it now waits for the camera.

## Not audited (open)

- JMP, WPP, WITS and Comtrade values against their websites (the audit starts from the extracts in `data/raw`).
- The Methodology's customs-union sensitivity (0.8%, 0.1%) and the product descriptions.
- The treatment page's figures beyond its own checks (`qa/treatment.mjs`).
- Whether tariff lines of the 16 codes are comparable across HS versions (WITS native nomenclature H0 to H6 in the extract).
