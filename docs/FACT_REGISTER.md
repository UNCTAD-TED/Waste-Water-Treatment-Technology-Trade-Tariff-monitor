# Fact register: the figures and statements the dashboard makes

Audit of 2026-12-02 (release 1.0). Each figure was recomputed from `data/raw` by `scripts/audit_figures.py`, which does not use
`scripts/process_wwt.py`, and compared with `scripts/validation.json` (the pipeline) and, through `qa/interact.mjs`, with the app.
Run it with `npm run audit`. Tolerances: the pipeline rounds trade to whole USD and need to 0.1 point, so people and trade totals agree to 0.05%.

## Status of the figures (priority A: what leaves the dashboard)

| Where | Statement | Definition | Audit | Status |
|---|---|---|---|---|
| Cover, ch. 3 | 6.4% against 2.7% | median MFN tariff of the highest-need and the best-access quarter of the 109 economies with both figures (EU once); 28 economies each | 6.41 / 2.68, ratio 2.39 | Confirmed |
| Cover, ch. 3 | 7 in 10 people | people without safely managed water living where the tariff is above the median economy's (4.03%) | 69.6% of 1.95 bn | Confirmed |
| Cover, ch. 6 | $871 million | MFN duties estimated on 2024 imports of the 40 highest-need importers (need ≥ 52.2%) | $870.83M | Confirmed (an upper bound: preferences not modelled) |
| Cover | $272 billion | 2024 imports of the 16 HS6 codes, all partners, importer-reported with exporter mirror | $272.11B | Confirmed; **48.8% is monitoring & control, 30.9% one code (853710)**: wording amended |
| Ch. 1 | 1.2 bn of 2.0 bn people | UN WPP 2024 × JMP share, 158 economies | 1.16 bn / 1.98 bn | Confirmed (a floor) |
| Ch. 2 | $5.6 against $133 per person | median economy, EU members as one | 5.57 / 133.41 | Confirmed |
| Ch. 2 | imports 2.6×, 80% to two economies | highest need, 2024 ÷ 2010 | 2.59×, 79.8% | Confirmed |
| Ch. 3 | median tariff 4.0%; two economies 40% | median economy, EU once | 4.03%; 39.8% | Confirmed |
| Ch. 4 | 26 of 38; 928 million | need ≥ 52.2% and tariff > 4.03% | 928.3 M | Confirmed |
| Ch. 6 | twice their share (13.1% of duties, 6.6% of imports) | see finding 6 | 13.1% / 6.7% like for like | Confirmed |
| Trade flows map (added 2026-12-08) | supplier concentration bands 94 / 54 / 50 / 15, median 0.17 | HHI of each importer's suppliers' shares, 2024, all goods, importers over $1M (213) | identical | Confirmed |
| Trade flows: What the data say | 45% from developing economies; China 32%; 15 of 40 over half from one supplier; median HHI 0.24 vs 0.17 | highest-need economies (need ≥ 52.2%), 2024, all goods | identical | Confirmed |
| Trade flows map: duties exports face | median exporter $2.40 per $100 (136 exporters) | MFN duty estimate on each exporter's sales, its markets with tariff data | identical | Confirmed (an upper bound) |
| Compare › Need × tariff title | 26 economies; 928 million people | as ch. 4, the EU as one bubble | see ch. 4 | Confirmed |
| Compare › Imports × model; profiles' simulators | 27 of 38; $2.48B vs $4.56B; $1.72B–$4.74B | gravity models (experimental): `scripts/process_economics.py`, `validation_economics.json` | checked by QA against the pipeline, not by this audit | Experimental |
| Ch. 6 | $680 million less; LDCs $6.74 per $100 | rate of the best-access group (≤ Q1 of 158) | $680M; $6.74 | Confirmed |
| Ch. 7 | 8–10 December 2026, Abu Dhabi | | UN conference page (indico.un.org/event/1025676) | Confirmed externally |
| Ch. 7 | UNCTAD's question | quoted from UNCTAD's input, p. 15 | | Confirmed (read in the PDF) |
| Methodology | EU tariff 1.23%, EU need 2.8%, median 3.53% with members one by one, 19 of the 34 places | | all four agree | Confirmed |

## Findings and what was done

1. **The $272 billion is not all water-treatment equipment.** Control panels (853710) are 30.9% of the value, the whole monitoring & control group
   48.8%. The cover now says "meters and controls ... (many also used in industry)"; section 7 of the Methodology says it with the numbers. The tariff gap
   holds without the group (7.25% against 3.14%).
2. **Tuvalu was missing from the LDC flags** (the UN list has 44; the data had 43; Tuvalu does not report to Comtrade). Added (`LDC_EXTRA`). LDCs per $100:
   $6.75 → $6.74; imports per person in the LDCs $2.77 → $2.80 (44 economies). The audit now checks the flags against the UN list.
   Bangladesh, Lao PDR and Nepal are due to leave the list on 24 November 2026; they are counted, as in the data years, and the Methodology says so.
3. **Development status defaulted to "developing"** for the 14 small economies UNCTAD's list leaves out (Liechtenstein, Monaco, Bermuda, ...).
   They now take the UN convention (`M49_DEVELOPED`).
4. **64 economies had no region** (13 of the 135 bubbles). Fixed on 2026-12-01 (`scripts/m49_regions.py`).
5. **Three cuts are called "best access" / "highest need"**: the quarters of the 109 economies with a tariff (28 each; the 6.4% / 2.7%), the quarters of the
   158 with a JMP estimate (40 highest need; 18 best access with imports and population; the duties and imports per person), and the 38 of the 40 that have
   a tariff (26 of 38). Each is documented in the Methodology; the story's text does not say which one it uses. **Open: decide whether to label them.**
6. Imports share (6.6%) uses all importers as the denominator, duties (13.1%) only importers with tariff data; like for like it is 6.7%. "Twice" holds. No change.
7. Tariff years run from 2002 to 2023 (152 of 196 economies are 2023); the source line says "2023 for most economies". The gap is the same from 2020 on.
8. **The footnote of chapter 3 was replaced by a one-line source** (decision of 2026-12-02): the basis of "7 in 10" (1.95 bn people counted) and the
   disclosure that two economies hold 40% of them are no longer on the page; they remain in the Methodology (`docs/METHODOLOGY.md`, section 4).
9. QA: the 3D zoom check read the camera while it was moving and failed about half the runs (also in CI); it now waits for the camera.

## Not audited (open)

- JMP, WPP, WITS and Comtrade values against their websites (the audit starts from the extracts in `data/raw`).
- The Methodology's customs-union sensitivity (0.8%, 0.1%) and the product descriptions.
- The treatment page's figures beyond its own checks (`qa/treatment.mjs`).
- Whether tariff lines of the 16 codes are comparable across HS versions (WITS native nomenclature H0 to H6 in the extract).
