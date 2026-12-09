import { CONFIG, ppSpan } from './config.js';

export const METHODOLOGY_HTML = `
<section class="method-section">
    <h3 class="method-section-title" id="methodology-sources">Data sources and version</h3>
    <p class="method-note">UNCTAD calculations based on UN Comtrade, WITS/TRAINS, WHO/UNICEF JMP 2024, UN World Population Prospects 2024 and the World Bank's World Development Indicators.
    Duties are estimates at MFN rates (trade value × the importer's MFN tariff on each product), an upper bound.</p>
    <dl class="method-dl">
        <dt>Version</dt><dd>${CONFIG.release}</dd>
        <dt>Data</dt><dd>UN Comtrade, 2010–2024 (16 HS codes); annual WITS/TRAINS MFN rates for the Tariffs map, and the latest rate per economy for country profiles and duty estimates;
        WHO/UNICEF JMP, latest year per economy (WHO data of 22 January 2026); UN World Population Prospects 2024, medium variant, 2024;
        World Bank World Development Indicators, the MFN average on all goods (TM.TAX.MRCH.SM.FN.ZS, retrieved 8 December 2026).</dd>
        <dt>Download</dt><dd>The <a href="${CONFIG.download}" download>data package (ZIP)</a>: every economy (need, people, tariff and its average for all goods, imports, estimated duties,
        mirror share, the data-correction flags: incomplete or understated imports, ship registry, a schedule from before 2015) and every MFN rate by HS code, with a data dictionary. Bilateral trade is UN Comtrade's: Export → Trade flows (CSV) gives the corridors of any view.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">What the explorer shows</h3>
    <p class="method-note">The map shows <strong>water need</strong> in cream, amber, orange and brick, and <strong>tariffs</strong> in peach, coral and crimson.
    <strong>Trade routes</strong> are sized by trade value and coloured by the direction of trade between developed and developing economies. The map has three lenses:</p>
    <dl class="method-dl">
        <dt>Tariffs</dt><dd>Each economy is coloured by its simple-average MFN tariff on the selected goods. Pale peach shows lower tariffs and deeper red shows higher tariffs. The tick on the scale marks the median economy. The Colour field offers a second map, <strong>against its average for all goods</strong>: the MFN average on the selected goods minus the economy's MFN average on all goods (World Bank), in percentage points; orange where these goods are taxed more than the economy's imports on average, purple where less, pale within half a point (about as much as the all-goods average moves in a year or two). It says nothing about why. EU members show the EU's value.</dd>
        <dt>Trade flows</dt><dd>The 20, 50 or 100 largest routes (the switch above the map): worldwide, within a selected region (exporter and importer both in it; a region with fewer routes shows them all), into an economic group's members (the highest-need economies are a group) or into a selected economy, coloured by the direction of trade: developed → developing (blue), developing → developed (green), developing → developing (yellow), developed → developed (purple), as in UNCTAD's SHC monitor; the legend switches each direction off and on. In 2024 the 20 largest routes carry a quarter of world trade in the 16 goods, the 100 largest about half. Width is the square root of trade value (the 98th percentile of the routes drawn at full width). Moving dashes show the direction. The land shows each economy's supplier concentration (HHI), the duties its exports face, its imports per person, or need and imports${CONFIG.showExperimental ? ', or one of two experimental measures (below)' : ''}. The profile opens with <strong>What the data say</strong>: for the highest-need economies (or a group's members), the share of their imports supplied by developing economies and by the largest supplier, how many buy over half from one supplier, and their median supplier concentration against all importers'; for the world and for a region, the share of imports that comes from the importer's own region (trade between EU members included).</dd>
        <dt>Safe water</dt><dd>The share of the population without safely managed drinking water. Darker brick shows a larger share. Hatching marks economies without a WHO/UNICEF estimate. Blue circles show the number of people without it (area-proportional; UN population ${CONFIG.defaultYear} × the WHO/UNICEF share), one per economy, EU members each on their own; no circle under ${CONFIG.peopleCircles.min / 1e6} million people.</dd>
    </dl>
    <p class="method-note">The other views are <strong>Trends</strong> (who supplies and who buys, year by year) and <strong>Compare</strong> (need against tariff, one bubble per economy). The profile on the right shows the world or region in scope, or the selected economy: its estimated import duties as one total, and its suppliers with their trade value. Routes show trade value only, and the Tariffs map draws none: one MFN rate per importer cannot say what a given route pays, since preferences differ by partner.</p>
</section>

<section class="method-section">
    <h3 class="method-section-title">Terms</h3>
    <dl class="method-dl">
        <dt>MFN tariff</dt><dd>Most-favoured-nation tariff: the rate an economy applies to imports from all WTO members, before any preferential agreement.
        Here, the simple average over the 16 HS codes of each code's simple-average rate (WITS/TRAINS, latest year).</dd>
        <dt>Against its average for all goods</dt><dd>The profile sets an economy's MFN average on these goods against its MFN average on all goods (simple mean, World Bank World Development Indicators, TM.TAX.MRCH.SM.FN.ZS, from WITS/TRAINS), in percentage points. The all-goods average is taken for the year of the economy's rates on these goods, else the nearest year within two years (the earlier on a tie), else not shown; the World Bank series ends in 2022, so rates of 2023 are set against 2022. EU members take the EU's value; across economies the EU counts once. Both are simple averages of national tariff lines, so the difference says how these goods are treated in the tariff schedule, not what is collected.</dd>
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
        <dt>Supplier concentration (HHI)</dt><dd>The Trade flows map colours each economy by the Herfindahl–Hirschman index of its suppliers' shares of its imports of the selected goods in the selected year: the sum of the squared shares, from near 0 (many small suppliers) to 1 (a single one). 1 ÷ HHI is the equivalent number of equal suppliers. The bands follow competition practice (below 0.15 diversified, 0.15–0.25 moderately and above 0.25 highly concentrated) with one more at 0.5: above it the largest supplier holds over half. The EU counts as one economy: its 27 members are one supplier, and one importer whose suppliers are outside the EU (trade between members is left out); its members are coloured with its value and their profiles say so. Importers with less than $1 million of imports are left out: there is not enough trade to measure (the same rule for the duties exports face, for exporters).</dd>
        <dt>Imports per person</dt><dd>An economy's imports of the 16 goods from all partners, a year, ${ppSpan()} average (a year without trade counts as zero) ÷ its population in ${CONFIG.defaultYear} (UN World Population Prospects 2024): three years, so that one large order does not set the figure. For a group, the median economy, the EU's members counted as one; economies whose trade is recorded under a partner's are left out.
        The Trade flows map of that name shows it for the selected goods, in five bands with breaks at $${CONFIG.flowMaps.perperson.bands.slice(0, -1).join(', $')} and $${CONFIG.flowMaps.perperson.bands.at(-1)} (a few re-export hubs pass $1,000), always the ${ppSpan()} average, whatever the year chosen (the population figures are for ${CONFIG.defaultYear} only).</dd>
        <dt>Need and imports</dt><dd>A Trade flows map that puts two measures side by side: the share of people without safely managed drinking water (WHO/UNICEF JMP) and imports per person (above), each against its median across the economies with both, the EU counted once (its share population-weighted, its imports per person = its members' imports ÷ their population; its members take its place). Four classes: the share above the median and imports per person below it (the darkest colour), both above, both below, the share below and imports per person above. Above = above the median; a value at the median counts as below. Imports ${ppSpan()} and the selected goods, whatever the year chosen. Economies without one of the two values are hatched.</dd>
        <dt>What these two maps do not say</dt><dd>They are imports, not equipment installed or in use: equipment made at home is not counted, and some goods are re-exported. They show where economies stand against the median, not how much equipment any of them needs, which these data cannot tell. When an economy's exports of the goods are more than ${Math.round(CONFIG.exporterNoteShare * 100)}% of its imports (both ${ppSpan()} averages; a working threshold, not an estimate), its profile says that it also exports this equipment, so its imports may understate what it uses; the map is not changed.</dd>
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
        <dd>Choose the economic group <strong>Highest-need economies</strong> to see the largest routes into the 40 economies where at least 52% of the population go without safely managed drinking water.</dd>
        <dt>Display threshold</dt>
        <dd>The Trade flows map draws the 20, 50 or 100 largest routes (the Routes switch). Exports (CSV) cover every corridor.</dd>
    </dl>
</section>

<section class="method-section">
    <h3 class="method-section-title">Tariffs</h3>
    <dl class="method-dl">
        <dt>Source</dt>
        <dd>The map uses annual <a href="https://wits.worldbank.org/witsapiintro.aspx">WITS / UNCTAD TRAINS</a> MFN records for the selected year. Hatching marks missing comparable rates. When WITS has no schedules for the selected year, as in 2024 at retrieval, the map switches to the labelled latest-available snapshot. Country profiles, Story, and duty estimates use that same snapshot. For the year of an economy's latest rates the map shows the same figure as its profile; the annual records fill the earlier years only, and are not used for an economy without rates of its own (Mayotte's before 2014 excepted).</dd>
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

<section class="method-section" id="methodology-corrections">
    <h3 class="method-section-title">Data corrections</h3>
    <p class="method-note">The source files are never edited. Each correction is a named rule of the data pipeline, checked against the row it names,
    and its effect is recorded with the data.</p>
    <dl class="method-dl">
        <dt>Serbia's tariff</dt><dd>WITS carries it only under the code of the former Serbia and Montenegro; it is read as Serbia's (Montenegro reports on its own).</dd>
        <dt>Sudan, 2010–2011</dt><dd>Sudan and its partners reported these years under the code of the former Sudan; they are read as Sudan's and include what is now South Sudan (independent on 9 July 2011). No trade is counted twice.</dd>
        <dt>Mayotte</dt><dd>Its only tariff record is a 2013 schedule, from before it entered the EU customs territory (2014). Like Réunion, Guadeloupe, Martinique and French Guiana, it has no tariff of its own and is shown as no data.</dd>
        <dt>Tariffs older than ${CONFIG.tariffMinYear}</dt><dd>An MFN schedule from before ${CONFIG.tariffMinYear} (Turkmenistan 2002, Eritrea 2006, Djibouti 2014) is shown in the economy's profile with its year,
        but left out of every comparison and estimate: the medians and need quarters, the map and its colour centre, the rankings, the comparison with the all-goods average and the duties.
        These economies count as without tariff data, and the Tariffs map draws them as no data.</dd>
        <dt>Two rows left out</dt><dd>The Islamic Republic of Iran's report of $304.5 million of pump parts from Timor-Leste in 2013 (Timor-Leste's own exports of them that year: $24,375);
        the Central African Republic's report of $1.60 million of water-filtering machinery from the Turks and Caicos Islands in 2024, most likely a partner-code error.</dd>
        <dt>Democratic People's Republic of Korea</dt><dd>It does not report; rows naming it as the origin of these machines from 2018 are other economies' reports, and under the UN sanctions regime they cannot be its exports. They are left out; its imports are kept.</dd>
        <dt>Small island developing States</dt><dd>The flag comes from UN Comtrade's reporters; Bahrain, the Marshall Islands, Nauru and Tuvalu, on the UN-OHRLLS list, are added.
        Territories that are not UN members keep Comtrade's flag, which is not consistent among them.</dd>
        <dt>Open ship registries</dt><dd>The recorded imports of the Marshall Islands and Liberia include equipment delivered to ships registered there (ballast-water systems).
        They are left out of imports per person and of need and imports (no data there); their trade and routes stay.</dd>
        <dt>Trade recorded with another economy's</dt><dd>UN Comtrade records the trade of some economies with that of another: France's includes Monaco and the
        French overseas departments (Guadeloupe, French Guiana, Martinique, Réunion, and Mayotte since 2014), Switzerland's includes Liechtenstein, that of the
        United States of America includes Puerto Rico and the United States Virgin Islands, and the United Kingdom's the Isle of Man. They have no code of their
        own in the data, so their imports and exports show as $0: their profile says why, and the per-person maps give them no figure, saying why on hover.</dd>
        <dt>Years in which neither side reported</dt><dd>When an economy did not report a year and a supplier of at least a fifth of its imports (in the last year it reported) did not either,
        their trade of that year is missing, not zero: Belarus 2022–2024 (the Russian Federation), the Islamic Republic of Iran and Dominica 2024 (the United Arab Emirates).
        Those years are hatched in its charts and left out of its imports per person (the other years averaged). No value is changed or estimated.</dd>
        <dt>Own reports far below the partners'</dt><dd>Where an economy's own report of 2022–2024 is less than half of what its partners report for the same goods and suppliers
        (with at least $1 million reported by the partners), its profile says its imports may be understated (Iraq, Myanmar, Panama and Kyrgyzstan among them). The own report is still used.</dd>
        <dt>Large values not verified</dt><dd>Gabon's report of $170.7 million of HS 847982 to the Congo in 2015 (almost all of its exports of the code that year), and Seychelles' report of
        $59.3 million of HS 842121 from Hong Kong, China in 2017 (Hong Kong reports none): kept as reported, but probably not what they seem.</dd>
    </dl>
    <dl class="method-dl">
        <dt>Limitations</dt>
        <dd><ul class="method-list">
            <li>The rates of the Bahamas, Bermuda and the Cayman Islands are the general schedules of economies outside the WTO or of territories; exemptions are not modelled.</li>
            <li>Switzerland and Liechtenstein have rates for only some of the 16 codes (7 and 6).</li>
            <li>The Tariffs map's earlier years come from a separate query of WITS (one record per economy and year). Where WITS's own extract has a tariff line but no simple average for a code (most likely a duty that is not ad valorem: Switzerland and Liechtenstein charge theirs by weight), that query reports 0%. For the year of an economy's latest rates the map therefore shows its profile's figure; for French Polynesia, Sri Lanka (both 2023: 9.1% and 6.2%, against 6.3% and 5.0% in the annual query), Egypt (2019), Palau (2023), Switzerland (2023) and Liechtenstein (2021) the two sources differ only by such codes. Earlier years on the map may count them as duty-free.</li>
            <li>Serbia's annual rates are not in that query yet (WITS keeps them under the code of the former Serbia and Montenegro): the map shows Serbia for 2021, the year of its latest rates, and in the latest-available view.</li>
            <li>Code 902789 exists only from HS 2022: economies whose schedule uses an earlier nomenclature have no rate for it (73 of the 193 with MFN rates).</li>
            <li>Imports from unspecified partners ("areas, nes") are not counted.</li>
            <li>Large one-off project deliveries appear in single years (none in 2022–2024, the years behind imports per person).</li>
            <li>South Africa's 2024 imports of HS 842199 probably include parts for catalytic converters.</li>
            <li>Several large economies (China and Australia among them) have only urban WHO/UNICEF estimates and so no need figure; the highest-need group is drawn from the economies that have an estimate.</li>
            <li>Türkiye's all-goods MFN average in WDI jumps from 10.8% (2021) to 17.0% (2022), the year paired with its rates: its difference is −11.8 points, against −5.6 with 2021's average. The pairing rule is not changed for one economy.</li>
            <li>91 economies have no report of their own for 2024: their imports are known only from their suppliers' reports.</li>
        </ul></dd>
    </dl>
</section>

<section class="method-section">
    ${CONFIG.showExperimental ? `<h3 class="method-section-title" id="methodology-economics">Trade economics (experimental)</h3>
    <p class="method-note">Two measures on the Trade flows map and the <strong>Trade Access</strong> section of a profile are experimental: offered for discussion,
    not for ranking economies. These goods also serve industry, mining and buildings, so they measure equipment trade, not water investment.</p>` : '<h3 class="method-section-title" id="methodology-economics">Trade Access</h3>'}
    <dl class="method-dl">
        ${CONFIG.showExperimental ? `<dt>Imports per $1,000 of GDP</dt><dd>Imports of the selected goods in the selected year ÷ GDP (World Bank WDI, current US$; the latest of the two years before when the year is missing) × 1,000.</dd>
        <dt>Share of all imports, against the world</dt><dd>The goods' share of the economy's total merchandise imports (UN Comtrade, TOTAL from all partners) ÷ the same share for all the economies with both figures (1 = the world's share): an import counterpart of Balassa's revealed comparative advantage.</dd>` : ''}
        <dt>Without the MFN tariff</dt><dd>In a profile's Trade Access section and a group's profile: the estimated MFN duties on the year's imports, which importers would no longer pay and budgets would forgo. Trade is held as it is: how much more an economy would import without the tariff is not estimated.</dd>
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
        economies): the difference from the duties actually collected comes mainly from free trade agreements and duty exemptions.</dd>
        <dt>Interpretation</dt>
        <dd>A static, first-order estimate of the extra cost on water treatment equipment, shown as "at MFN rates" and as an upper bound (two significant figures, e.g. $6.7B, $870M; trade values keep three).</dd>
        <dt>Limitations</dt>
        <dd>Tariff preferences and duty exemptions are not counted, including the exemptions often granted to public or aid-financed water projects; nor are smuggling or the imports that the tariff prevents. With the applied rates that include preferences (not shown until they are validated), the estimate would be about a third lower.</dd>
        <dt>Arc encoding</dt>
        <dd>Every route runs from supplier to importer. Line width represents trade value. On highlighted routes, dashes move in the direction of trade.</dd>
        <dt>No duty per route or supplier</dt>
        <dd>Duties are shown as a total per importer (and summed over groups), never per route or per supplier: one MFN rate per importer cannot say what a given partner pays, since preferences differ by partner. Routes and the profile's suppliers carry their trade value only, and the Tariffs map draws no routes.</dd>
        <dt>A route's history</dt>
        <dd>On Trade flows, a click on a route (or on a supplier's years in an economy's import table) shows the importer's imports of the selected goods from that supplier, ${CONFIG.years[0]}–${CONFIG.years[CONFIG.years.length - 1]}, and the supplier's share of the importer's imports in the first and the latest year with trade between them. Hatched years are known only from the supplier's report (mirror data, valued FOB, without freight and insurance): a step between them and the years the importer reported may not be a real change. Routes under $${CONFIG.pairMinValue / 1e6} million in every year are not charted. Trade value only, as everywhere: no duty per route.</dd>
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
    share of the EU population without safely managed drinking water. Globally, for all 16 goods (MFN), the quarter medians are 3.0%, 2.5%, 3.6% and
    6.4% (108 economies, Spearman rank correlation 0.43).</p>
    <table class="method-table">
        <thead><tr><th>How the difference is counted</th><th>Economies</th><th>Least access</th><th>Best access</th><th>Ratio</th></tr></thead>
        <tbody>
            <tr><td>EU once, 16 goods (the dashboard)</td><td>108</td><td>6.4%</td><td>3.0%</td><td>2.1×</td></tr>
            <tr><td>EU members one by one</td><td>134</td><td>6.4%</td><td>1.2%</td><td>5.2×</td></tr>
            <tr><td>EU once, tariff year 2020 or later</td><td>102</td><td>6.4%</td><td>2.7%</td><td>2.4×</td></tr>
            <tr><td>EU once, without monitoring &amp; control (10 goods)</td><td>108</td><td>7.3%</td><td>3.3%</td><td>2.2×</td></tr>
            <tr><td>EU once, filtration, aeration and process (7 goods)</td><td>108</td><td>7.9%</td><td>3.0%</td><td>2.6×</td></tr>
            <tr><td>EU once, spare parts only (3 goods)</td><td>108</td><td>6.7%</td><td>3.0%</td><td>2.2×</td></tr>
        </tbody>
    </table>
    <p class="method-note">The direction holds however the difference is counted; its size depends mostly on how the EU is counted. Figures are checked against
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
