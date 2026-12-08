import { CONFIG } from './config.js';

export const METHODOLOGY_HTML = `
<section class="method-section">
    <h3 class="method-section-title" id="methodology-sources">Data sources and version</h3>
    <p class="method-note">UNCTAD calculations based on UN Comtrade, WITS/TRAINS, WHO/UNICEF JMP 2024 and UN World Population Prospects 2024.
    Duties are estimates at MFN rates (trade value × the importer's MFN tariff on each product), an upper bound.</p>
    <dl class="method-dl">
        <dt>Version</dt><dd>${CONFIG.release}</dd>
        <dt>Data</dt><dd>UN Comtrade, 2010–2024 (16 HS codes); annual WITS/TRAINS MFN rates for the Tariffs map, and the latest rate per economy for country profiles and duty estimates;
        WHO/UNICEF JMP, latest year per economy (WHO data of 22 January 2026); UN World Population Prospects 2024, medium variant, 2024.</dd>
        <dt>Download</dt><dd>The <a href="${CONFIG.download}" download>data package (ZIP)</a>: every economy (need, people, tariff, imports, estimated duties,
        mirror share) and every MFN rate by HS code, with a data dictionary. Bilateral trade is UN Comtrade's: Export → Trade flows (CSV) gives the corridors of any view.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">What the explorer shows</h3>
    <p class="method-note">The map shows <strong>water need</strong> in cream, amber, orange and brick, and <strong>tariffs</strong> in peach, coral and crimson.
    <strong>Trade routes</strong> are sized by trade value and coloured by the direction of trade between developed and developing economies. The map has three lenses:</p>
    <dl class="method-dl">
        <dt>Tariffs</dt><dd>Each economy is coloured by its simple-average MFN tariff on the selected goods. Pale peach shows lower tariffs and deeper red shows higher tariffs. The tick on the scale marks the median economy.</dd>
        <dt>Trade flows</dt><dd>The 15 largest routes into the highest-need economies (or the 25 largest into all economies, an economic group or a selected economy), coloured by the direction of trade: developed → developing (blue), developing → developed (green), developing → developing (yellow), developed → developed (purple), as in UNCTAD's SHC monitor; the legend switches each direction off and on. Width is the square root of trade value (the 98th percentile of the routes drawn at full width). Moving dashes show the direction. The land shows each economy's supplier concentration (HHI), or one of three experimental measures (below). The profile opens with <strong>What the data say</strong>: for the highest-need economies (or a group's members), the share of their imports supplied by developing economies and by the largest supplier, how many buy over half from one supplier, and their median supplier concentration against all importers'.</dd>
        <dt>Safe water</dt><dd>The share of the population without safely managed drinking water. Darker brick shows a larger share. Hatching marks economies without a WHO/UNICEF estimate.</dd>
    </dl>
    <p class="method-note">The other views are <strong>Trends</strong> (who supplies and who buys, year by year) and <strong>Compare</strong> (need against tariff, one bubble per economy). The profile on the right shows the world or region in scope, or the selected economy and its estimated import duties by supplier.</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Terms</h3>
    <dl class="method-dl">
        <dt>MFN tariff</dt><dd>Most-favoured-nation tariff: the rate an economy applies to imports from all WTO members, before any preferential agreement.
        Here, the simple average over the 16 HS codes of each code's simple-average rate (WITS/TRAINS, latest year).</dd>
        <dt>HS code</dt><dd>Harmonized System: the international classification of traded goods; six digits identify a product (for example 842121, machinery for filtering or purifying water).</dd>
        <dt>Safely managed drinking water</dt><dd>Water from an improved source on the premises, available when needed and free from contamination (SDG indicator 6.1.1, WHO/UNICEF JMP).</dd>
        <dt>Economy</dt><dd>A country or territory with its own trade and tariff statistics, as in UNCTAD's statistics. The EU's members are economies; in comparisons across economies the EU counts once.</dd>
        <dt>Region</dt><dd>UNCTAD's five regions: Africa, Americas, Asia, Europe, Oceania. Small states and territories that UNCTAD's classification does not list (Seychelles, Tonga and French Polynesia, for example) are placed in their UN M49 continent. The location menu breaks each region down into UNCTAD's subregions (Sub-Saharan Africa into Eastern, Middle, Southern and Western Africa).</dd>
        <dt>Economic groups</dt><dd>Developed and developing economies as classified by UNCTAD; the UN lists of least developed countries (44), landlocked developing countries (LLDCs, 32, UN-OHRLLS) and small island developing States (SIDS); the 27 EU members; the highest-need economies. A group's figures add up its members' trade with all partners, trade between members included; its median MFN tariff counts the EU once.</dd>
        <dt>Highest-need economies</dt><dd>The quarter of the 158 economies with a JMP estimate where the share without safely managed drinking water is highest (at least 52%, so most people go without).</dd>
        <dt>Least developed countries</dt><dd>The UN group of low-income economies facing severe structural impediments to sustainable development (LDCs): 44 on the UN list. Bangladesh, Lao PDR and Nepal are due to leave it on 24 November 2026 and are still counted here, as they were in the data years.</dd>
        <dt>Estimated duties</dt><dd>Trade value × the importer's MFN rate on each product: an upper bound of what is collected, since tariff preferences and duty exemptions are not counted.</dd>
        <dt>Mirror data</dt><dd>Trade known only from the partner's report (the exporter's, for imports).</dd>
        <dt>Duties its exports face</dt><dd>A Trade flows map measure seen from the exporter's side: the estimated MFN duties on an economy's sales of the selected goods in its markets with tariff data (the importers' HS rates, intra-EU trade duty-free), per $100 exported. An upper bound: preferences and regional agreements (the EAC, SACU, the AfCFTA…) are not counted. Exporters selling under $1 million are left out.</dd>
        <dt>Supplier concentration (HHI)</dt><dd>The Trade flows map colours each economy by the Herfindahl–Hirschman index of its suppliers' shares of its imports of the selected goods in the selected year: the sum of the squared shares, from near 0 (many small suppliers) to 1 (a single one). 1 ÷ HHI is the equivalent number of equal suppliers. The bands follow competition practice (below 0.15 diversified, 0.15–0.25 moderately and above 0.25 highly concentrated) with one more at 0.5: above it the largest supplier holds over half. Economies importing less than $1 million are left out; trade between EU members counts as trade between economies.</dd>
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
        <dd>The Trade Flow map draws up to ten routes. Exports (CSV) cover every corridor.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Tariffs</h3>
    <dl class="method-dl">
        <dt>Source</dt>
        <dd>The map uses annual <a href="https://wits.worldbank.org/witsapiintro.aspx">WITS / UNCTAD TRAINS</a> MFN records for the selected year. Hatching marks missing comparable rates. When WITS has no schedules for the selected year, as in 2024 at retrieval, the map switches to the labelled latest-available snapshot. Country profiles, Story, and duty estimates use that same snapshot.</dd>
        <dt>Measures</dt>
        <dd><strong>MFN</strong>: the most-favoured-nation applied rate, i.e. what an economy charges on imports from WTO members before any preferential agreement. Preferential (effectively applied) rates are not shown yet.</dd>
        <dt>Aggregation</dt>
        <dd>The map uses a simple average of available comparable HS6 rates. To keep multi-product selections comparable over time, the map excludes four codes whose scope changed in HS2022 (841480, 841490, 842199, 902789). Individually, those four use reported HS2022 rates only. The Story wall uses the simple average of the snapshot’s HS6 rates.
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
    <h3 class="method-section-title" id="methodology-economics">Trade economics (experimental)</h3>
    <p class="method-note">Three measures on the Trade flows map and the <strong>Trade Access</strong> section of a profile are experimental: offered for discussion,
    not for ranking economies. These goods also serve industry, mining and buildings, so they measure equipment trade, not water investment.</p>
    <dl class="method-dl">
        <dt>Imports per $1,000 of GDP</dt><dd>Imports of the selected goods in the selected year ÷ GDP (World Bank WDI, current US$; the latest of the two years before when the year is missing) × 1,000.</dd>
        <dt>Share of all imports, against the world</dt><dd>The goods' share of the economy's total merchandise imports (UN Comtrade, TOTAL from all partners) ÷ the same share for all the economies with both figures (1 = the world's share): an import counterpart of Balassa's revealed comparative advantage.</dd>
        <dt>Imports against a gravity model</dt><dd>A gravity model of the 2024 trade in all 16 goods, estimated by Poisson pseudo-maximum likelihood (PPML; Santos Silva and Tenreyro, 2006) with exporter fixed effects, zero flows kept:
        X<sub>ij</sub> = exp(a<sub>i</sub> + b<sub>1</sub> ln GDP<sub>j</sub> + b<sub>2</sub> ln distance<sub>ij</sub> + b<sub>3</sub> ln(1 + tariff<sub>ij</sub>) + b<sub>4</sub> same region<sub>ij</sub>).
        136 exporters (over $1 million of sales) × 184 importers with a GDP and an MFN tariff, 24,894 pairs (12,962 with trade). Distance: between the economies' largest cities (GHS Urban Centre Database), else their label points.
        Estimates (robust standard errors): GDP of the importer 0.8819 (0.0219), distance -0.4955 (0.0678), tariff -2.0698 (0.9926), same region 0.3202 (0.1494); pseudo-R² 0.7534.
        The map shows each importer's actual imports from the model's exporters ÷ the sum of its fitted values: below 1, it buys less than its size, distance and tariff predict. One year, no importer effects, no trade agreements other than the EU's customs union.</dd>
        <dt>Compare: imports × model</dt><dd>Compare's second chart places each importer in the model (the EU as one, its members added up) by predicted imports (across) and actual imports (up), both on log scales, with the 45° line (as predicted) and the lines at half and twice; area = people without safely managed drinking water, highest-need economies outlined. Its title counts the highest-need economies below the line and adds up, for all of them, the imports the model gains with no MFN tariff (actual imports × ((1 ÷ (1 + tariff))<sup>b<sub>3</sub></sup> − 1)).</dd>
        <dt>Within economies (panel)</dt><dd>The same model on 2012–2024 with exporter-year and importer fixed effects (316,837 rows, standard errors clustered by pair) identifies the tariff elasticity from each importer's own tariff changes (annual WITS MFN rates on the 12 goods whose HS scope did not change; a year without a report takes the latest earlier one): tariff -5.2475 (2.3636), GDP 0.531 (0.073), distance -0.565 (0.0376), same region 0.304 (0.0988). The literature puts the trade elasticity at about −4 to −5 (Head and Mayer, 2014).</dd>
        <dt>Tariff simulator</dt><dd>In a profile's Trade Access section and a group's profile: imports from suppliers that pay the MFN rate change by ((1 + new tariff) ÷ (1 + current tariff))<sup>b</sup>, with b the within-economy elasticity (the cross-section one gives the low end of the range shown); the duty revenue scales the HS rates in proportion. Partial equilibrium: prices abroad, preferences and other policies stay as they are. An illustration, not a forecast.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Estimated import duties</h3>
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
        <dd>Every route runs from supplier to importer. Line width represents trade value. On highlighted routes, dashes move in the direction of trade.</dd>
        <dt>Duties by supplier</dt>
        <dd>The country profile shows annual imports, estimated duties and duty per $100 imported for each supplier. The effective rate can differ by supplier because each sends a different mix of products. With a single HS code selected, covered imports share its rate, except for duty-free intra-EU trade.</dd>
        <dt>Compare (need against tariff)</dt>
        <dd>Each bubble is an economy with both a water-need and a tariff estimate, the EU as one bubble (one common tariff; need population-weighted; duties and imports added up); size = estimated duties paid (or imports), colour = tariff on the map's scale,
        or the region or level of development (developed, developing, least developed).
        The shaded corner is the <strong>high need · high tariff</strong> group, counted in the chart's title with the people without safely managed drinking water who live there: the top-quarter need cut-off (about the point where a majority lacks safely managed water)
        and a tariff above the median economy. These thresholds are relative, not policy standards. Need and tariff are single-year figures, so choosing another year only
        changes the bubble sizes. Economies without a safely-managed-water estimate (e.g. China) cannot be placed and are named under the chart.</dd>
        <dt>Trends</dt>
        <dd>A ranking of the economies that supply or buy the selected goods, by trade value. The timeline selects the year from 2010 to 2024.</dd>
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

<section class="method-section">
    <h3 class="method-section-title">How to cite</h3>
    <p class="method-cite">UNCTAD (2026). <em>Wastewater Treatment Technology: Trade &amp; Tariff Monitor.</em> UN Trade and Development (UNCTAD), Geneva. Version ${CONFIG.release}.</p>
</section>
`;
