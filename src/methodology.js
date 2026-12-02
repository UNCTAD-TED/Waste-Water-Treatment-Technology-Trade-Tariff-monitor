import { CONFIG } from './config.js';

export const METHODOLOGY_HTML = `
<section class="method-section">
    <h3 class="method-section-title">What the explorer shows</h3>
    <p class="method-note">One variable, one hue, in every view: <strong>need</strong> (share of the population without safely managed drinking water) in UN purple,
    the <strong>tariff</strong> in UN red above and UN blue below the median economy, <strong>duties and trade</strong> in UN yellow to brown. The map has four lenses,
    each answering one question with one encoding:</p>
    <dl class="method-dl">
        <dt>Tariffs</dt><dd>Each economy coloured by its simple-average MFN tariff on the selected goods. <strong>3D walls</strong> raise a wall as high as the tariff along each border, on the need ground; with a region chosen, only its walls stand.</dd>
        <dt>Duties paid</dt><dd>One circle per importer: <strong>size</strong> = estimated duties paid this year, <strong>colour</strong> = duties on every $100 it imported. Pointing at an economy draws its largest supplier corridors.</dd>
        <dt>Trade flows</dt><dd>Arcs from supplier to importer: the 15 largest corridors into the highest-need economies, the 40 largest into all economies, or each supplier's trade with an importing region. With an economy selected: its suppliers or its markets.</dd>
        <dt>Safe water</dt><dd>The share of the population without safely managed drinking water. Hatched: no WHO/UNICEF estimate.</dd>
    </dl>
    <p class="method-note">The other views: <strong>Over time</strong> (who supplies and who buys, year by year) and <strong>Compare</strong> (need against tariff, one bubble per economy). The profile on the right shows the world or region in scope, or the selected economy.</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Terms</h3>
    <dl class="method-dl">
        <dt>MFN tariff</dt><dd>Most-favoured-nation tariff: the rate an economy applies to imports from all WTO members, before any preferential agreement.
        Here, the simple average over the 16 HS codes of each code's simple-average rate (WITS/TRAINS, latest year).</dd>
        <dt>HS code</dt><dd>Harmonized System: the international classification of traded goods; six digits identify a product (for example 842121, machinery for filtering or purifying water).</dd>
        <dt>Safely managed drinking water</dt><dd>Water from an improved source on the premises, available when needed and free from contamination (SDG indicator 6.1.1, WHO/UNICEF JMP).</dd>
        <dt>Economy</dt><dd>A country or territory with its own trade and tariff statistics, as in UNCTAD's statistics. The EU's members are economies; in comparisons across economies the EU counts once.</dd>
        <dt>Region</dt><dd>UNCTAD's five regions: Africa, Americas, Asia, Europe, Oceania. Small states and territories that UNCTAD's classification does not list (Seychelles, Tonga and French Polynesia, for example) are placed in their UN M49 continent.</dd>
        <dt>Highest-need economies</dt><dd>The quarter of the 158 economies with a JMP estimate where the share without safely managed drinking water is highest (at least 52%, so most people go without).</dd>
        <dt>Least developed countries</dt><dd>The UN group of low-income economies facing severe structural impediments to sustainable development (LDCs): 44 on the UN list. Bangladesh, Lao PDR and Nepal are due to leave it on 24 November 2026 and are still counted here, as they were in the data years.</dd>
        <dt>Estimated duties</dt><dd>Trade value × the importer's MFN rate on each product: an upper bound of what is collected, since tariff preferences and duty exemptions are not counted.</dd>
        <dt>Mirror data</dt><dd>Trade known only from the partner's report (the exporter's, for imports).</dd>
        <dt>Imports per person</dt><dd>An economy's imports of the 16 goods from all partners in ${CONFIG.defaultYear} ÷ its population (UN World Population Prospects 2024). For a group, the median economy, the EU's members counted as one; economies whose trade is recorded under a partner's are left out.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Products</h3>
    <dl class="method-dl">
        <dt>Coverage</dt>
        <dd>16 HS 6-digit codes that cover equipment used in water and wastewater treatment, grouped into five technology groups:
        <strong>Pumping</strong> (841350, 841370, 841391); <strong>Aeration &amp; air handling</strong> (841440, 841480, 841490);
        <strong>Filtration &amp; purification</strong> (842121, 842199); <strong>Process equipment</strong> (841989, 847982);
        <strong>Monitoring &amp; control</strong> (853710, 902610, 902620, 902730, 902789, 902790).</dd>
        <dt>Caveat</dt>
        <dd>Most of these codes also cover goods used outside water treatment (for example general-purpose pumps, compressors,
        control panels and laboratory instruments). Figures describe trade in <em>WWT-related goods</em>, not in water-treatment use only.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Trade data</h3>
    <dl class="method-dl">
        <dt>Source</dt>
        <dd>UN Comtrade, 2010–2024, current US dollars.</dd>
        <dt>Mirror data</dt>
        <dd>For each exporter–importer–product–year, the value reported by the importer is used. Where the importer does not report,
        the value reported by the exporter is used. About 97% of the value comes from importer reports.
        Many least developed countries report incompletely, so mirror data give them better coverage: for 2024, most of them have not
        reported yet, and their imports are known only from their suppliers' reports (valued FOB, without freight and insurance, so their
        duties are, if anything, slightly underestimated). The profile of an economy says when this applies.</dd>
        <dt>Direction</dt>
        <dd>Arcs are gross, directed flows from exporter to importer. They are not netted, because the tariff applies to gross imports.
        Arcs bend clockwise, so flows in opposite directions between the same pair do not overlap.</dd>
        <dt>High-need importers</dt>
        <dd>The <strong>Importers: High need</strong> switch keeps only flows into economies in the global top quarter of the share of population without safely managed drinking water.</dd>
        <dt>Display threshold</dt>
        <dd>"Trade flows into all economies" draws the 40 largest corridors in scope. Exports (CSV) cover every corridor.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Tariffs (walls)</h3>
    <dl class="method-dl">
        <dt>Source</dt>
        <dd>WITS / UNCTAD TRAINS, latest year available for each reporter (mostly 2023). The panel shows the year for each economy.</dd>
        <dt>Measures</dt>
        <dd><strong>MFN</strong>: the most-favoured-nation applied rate, i.e. what an economy charges on imports from WTO members before any preferential agreement. Preferential (effectively applied) rates are not shown yet.</dd>
        <dt>Aggregation</dt>
        <dd>For the selected goods, the wall shows the <em>simple average</em> of the HS 6-digit simple-average rates.
        Trade-weighted averages are not used: prohibitive tariffs suppress imports and would therefore receive little weight.</dd>
        <dt>Height</dt>
        <dd>Linear in the tariff and capped at 20%. Walls for the few economies above 20% stop at the cap; their exact rate is in the labels, tooltip and panel.
        Reference levels at 5, 10 and 20% appear on the ruler and, when an economy is selected, as dashed rings around its wall.</dd>
        <dt>Borders</dt>
        <dd>Walls follow each economy's border, pulled slightly inwards so that neighbours do not share one line.
        Economies too small to draw are shown as a symbolic ring, so small island developing States stay visible.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Estimated duties paid (arcs and KPIs)</h3>
    <dl class="method-dl">
        <dt>Formula</dt>
        <dd>For each exporter → importer corridor: Σ over the selected HS codes of <em>trade value × importer's tariff rate</em>.
        The rate is the importer's MFN rate for that HS code (latest year). Where one HS rate is missing, the importer's mean rate is used.</dd>
        <dt>Preferences</dt>
        <dd>Trade within the European Union is treated as duty-free (customs union). Other bilateral preferences are not modelled.
        MFN therefore gives an upper-bound estimate of the duties actually collected. Treating trade inside other customs unions (SACU, EAC, ECOWAS,
        CEMAC, GCC, EAEU, Mercosur, the Andean Community) as duty-free too would lower the 2024 total by less than 1% (0.1% for the highest-need
        economies): the gap to the duties actually collected comes mainly from free trade agreements and duty exemptions.</dd>
        <dt>Interpretation</dt>
        <dd>A static, first-order estimate of the extra cost on water treatment equipment. It does not account for exemptions for public utilities or donor projects, for smuggling, or for imports that the tariff prevents.</dd>
        <dt>Arc encoding</dt>
        <dd>Every arc runs from supplier to importer. Its <strong>first half</strong> is the shipment at its export price, i.e. before any duty: it takes the 0% colour of the duty-rate scale (grey), width = trade value. At the <strong>midpoint of every arc</strong> (the same place on all arcs, so small economies are as readable as large ones) the importer's duty is added: the line turns to the duty-rate colour and widens by the rate. The widening is exaggerated ×4 so that rates of 1–12% remain visible. Hover an arc for the exact rate and duty, and for the products shipped on that corridor.</dd>
        <dt>Why arcs into the same economy differ</dt>
        <dd>The importer sets a rate per HS code; each supplier ships a different mix of codes. The corridor's effective rate is the trade-weighted mix of the importer's rates, so, for example, a supplier shipping mostly water-purifying machinery (HS 842121) to Ethiopia faces 30%, while one shipping mostly control panels (HS 853710) faces 5%. With a single HS code selected, all arcs into one economy share its rate (except duty-free intra-EU trade). The arc tooltip lists the main products, their share and the importer's rate for each.</dd>
        <dt>Compare (need against tariff)</dt>
        <dd>Each bubble is an economy with both a water-need and a tariff estimate; size = estimated duties paid (or imports), colour = tariff on the map's scale,
        or the region or level of development (developed, developing, least developed). Beside the 3D walls the same chart sits in a bar that folds away,
        linked to the map both ways.
        The outlined corner is the <strong>high need · high tariff</strong> group: the top-quarter need cut-off (about the point where a majority lacks safely managed water)
        and a tariff above the median economy. These thresholds are relative, not policy standards. Need and tariff are single-year figures, so choosing another year only
        changes the bubble sizes. Economies without a safely-managed-water estimate (e.g. China) cannot be placed and are named under the chart.</dd>
        <dt>Over time</dt>
        <dd>A ranking of the economies that supply (or buy) the selected goods, by trade value, for each year 2010–2024; ▶ on the time line runs it. Tariffs are not shown over
        time: the data hold the latest year only, so duties for earlier years would be a counterfactual.</dd>
        <dt>Arc colour</dt>
        <dd>The duty rate on the corridor (duties ÷ trade value), on a scale anchored on the <strong>world average</strong> for the selected goods (e.g. $2.46 per $100 for all 16 goods, 2024):
        pale yellow below the world average, UN yellow at it, orange above, brown at $15 per $100 or more. The North/South category of a corridor is given in its tooltip.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Water access (ground)</h3>
    <dl class="method-dl">
        <dt>Indicator</dt>
        <dd>100 minus the share of the population using safely managed drinking-water services (SDG 6.1.1), national total, latest year (mostly 2024). "Safely managed" means an improved source located on premises, available when needed and free from faecal and priority chemical contamination; the remainder ("without") therefore also includes people who have a basic or limited service, unimproved sources or surface water.</dd>
        <dt>Source</dt>
        <dd>WHO/UNICEF Joint Monitoring Programme (JMP). Hatched land (grey diagonal lines) means no JMP estimate is available (e.g. China, Kenya, Australia). It is deliberately not a colour, so it cannot be mistaken for a low share.</dd>
        <dt>People</dt>
        <dd>People without safely managed drinking water = the 2024 population (UN World Population Prospects 2024, medium variant) × the JMP share above.
        Only the 158 economies with a JMP estimate can be counted, so totals (about 2.0 billion) are a floor: the JMP's own global estimate also covers the economies without one.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Duties on every $100 imported</h3>
    <p class="method-note">The estimated duties an economy (or a group) paid, divided by the value of its imports of the selected goods from all partners,
    × 100: the trade-weighted MFN rate it actually faces on what it buys. It differs from the simple-average tariff because it weights each product
    by what is imported (and intra-EU trade is duty-free). Groups: the highest-need economies (at least 52% of the population without safely managed
    drinking water) and the best-access quarter (the quarter of economies with a WHO/UNICEF estimate where the share is lowest).</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Tariffs by product</h3>
    <p class="method-note">The median MFN tariff on each of the 16 HS codes, in each quarter of economies sorted by the share of the population without
    safely managed drinking water (the same equal-count quarters as the KPI strip). Pump parts (841391), compressor and fan parts (841490), filter and purifier
    parts (842199) and instrument parts (902790) are the parts of the machines listed above them.</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Map data</h3>
    <p class="method-note">The map uses UNCTAD's map data (UN geospatial boundaries). Economies are coloured with its colouring layer, in which special areas
    take the colour of the economy named by their colour code; areas whose final status has not been agreed (Jammu and Kashmir, Abyei, disputed islands)
    are drawn in a neutral grey, and Aksai Chin is striped. Economies without a WHO/UNICEF estimate are hatched: they are not counted in the need figures.</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Time line (bottom)</h3>
    <p class="method-note">The area shows, for every year from 2010 to 2024, the imports of the selected goods by the economies in scope, <strong>from all partners</strong>
    (the per-economy totals of <code>data/trend.json</code>): the world, a region's economies, the highest-need importers, the selected importers or the focused economy;
    with only exporters selected, their exports. For a region this is more than the trade <em>within</em> the region that the map and the duty figures use.
    Click or drag on it, or use the year menu, to choose the year; &#9654; plays the years.</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Need vs tariff indicator (KPI bar)</h3>
    <p class="method-note">Economies with both a tariff and a water-access estimate are split into quarters by the share of the population
    without safely managed drinking water. The KPI bar compares the median tariff of the highest-need quarter with that of the lowest-need quarter,
    for the selected goods, tariff measure and region.</p>
    <p class="method-note"><strong>The European Union counts once.</strong> Its 27 members apply one common external tariff (1.23% on these goods).
    Counted one by one, they would fill 19 of the 34 places in the best-access quarter with the same rate and set its median. In every comparison
    across economies (the quarters, the median economy that centres the colour scale, the story's scatter) the EU is therefore one economy, with the
    share of the EU population without safely managed drinking water. Globally, for all 16 goods (MFN), the quarter medians are 2.7%, 2.5%, 3.6% and
    6.4% (109 economies, Spearman rank correlation 0.43).</p>
    <table class="method-table">
        <thead><tr><th>How the gap is counted</th><th>Economies</th><th>Least access</th><th>Best access</th><th>Ratio</th></tr></thead>
        <tbody>
            <tr><td>EU once, 16 goods (the dashboard)</td><td>109</td><td>6.4%</td><td>2.7%</td><td>2.4×</td></tr>
            <tr><td>EU members one by one</td><td>135</td><td>6.4%</td><td>1.2%</td><td>5.2×</td></tr>
            <tr><td>EU once, tariff year 2020 or later</td><td>101</td><td>6.4%</td><td>2.7%</td><td>2.4×</td></tr>
            <tr><td>EU once, without monitoring &amp; control (10 goods)</td><td>109</td><td>7.3%</td><td>3.1%</td><td>2.3×</td></tr>
            <tr><td>EU once, filtration, aeration and process (7 goods)</td><td>109</td><td>7.9%</td><td>2.9%</td><td>2.7×</td></tr>
            <tr><td>EU once, spare parts only (3 goods)</td><td>109</td><td>6.7%</td><td>2.7%</td><td>2.5×</td></tr>
        </tbody>
    </table>
    <p class="method-note">The direction holds however the gap is counted; its size depends mostly on how the EU is counted. Figures are checked against
    the pipeline (<code>scripts/validation.json</code>, <code>tariff_gap_sensitivity</code>).</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Map disclaimer</h3>
    <p class="method-note">The boundaries and names shown and the designations used on this map do not imply official endorsement or acceptance by the United Nations.
    Dotted and dashed lines represent approximate borders for which the final status has not yet been agreed.</p>
</section>

<section class="method-section method-section-last">
    <h3 class="method-section-title">Version and data</h3>
    <dl class="method-dl">
        <dt>Version</dt><dd>${CONFIG.release}</dd>
        <dt>Data</dt><dd>UN Comtrade, 2010–2024 (16 HS codes); WITS/TRAINS MFN tariffs, latest year per economy (2023 for most);
        WHO/UNICEF JMP, latest year per economy (WHO data of 22 January 2026); UN World Population Prospects 2024, medium variant, 2024.</dd>
        <dt>Download</dt><dd>The <a href="${CONFIG.download}" download>data package (ZIP)</a>: every economy (need, people, tariff, imports, estimated duties,
        mirror share) and every MFN rate by HS code, with a data dictionary. Bilateral trade is UN Comtrade's: Export → Trade flows (CSV) gives the corridors of any view.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">How to cite</h3>
    <p class="method-cite">UNCTAD (2026). <em>Wastewater Treatment Technology: Trade &amp; Tariff Monitor.</em> UN Trade and Development (UNCTAD), Geneva. Version ${CONFIG.release}.</p>
</section>
`;
