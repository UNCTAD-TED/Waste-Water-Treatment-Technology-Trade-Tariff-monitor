"""Continents (UNSD M49) for the economies that UNCTAD's classification (public/data/country_classification.json)
leaves without a region: small states and territories, plus Palestine and Macao. Used by process_wwt.py (countries.json,
so the Monitor's region views, colours and filters include them) and process_treatment.py (the treatment page's regions).
The names are UNCTAD's five regions, as in country_classification.json."""

M49_CONTINENT = {
    'Africa': 'CPV MYT REU SHN STP SYC IOT ATF',
    'Americas': 'ABW AIA ATG BES BLM BMU CUW CYM DMA FLK GLP GUF KNA LCA MSR MTQ SPM SXM TCA VCT VGB VIR BVT SGS',
    'Asia': 'MAC PSE',
    'Europe': 'AND FRO GIB IMN LIE MCO SMR VAT',
    'Oceania': 'ASM COK FSM GUM KIR MHL MNP NIU NRU PLW PYF TKL TON TUV WLF WSM CCK CXR HMD NFK PCN UMI',
}
FALLBACK_REGION = {iso: reg for reg, s in M49_CONTINENT.items() for iso in s.split()}

# Development status of the same economies, by the UN statistical convention (UNSD M49 "developed regions": Europe, Northern America,
# Australia and New Zealand, Japan); everything else is developing. UNCTAD's classification covers the other economies.
M49_DEVELOPED = set('AND FRO GIB IMN LIE MCO SMR VAT BMU SPM CCK CXR HMD NFK'.split())

# Least developed countries missing from UNCTAD's list and from Comtrade's LDC flag (Tuvalu does not report to Comtrade).
# The UN list has 44 (OHRLLS; Bangladesh, Lao PDR and Nepal are due to leave it on 24 November 2026 and are still counted).
LDC_EXTRA = {'TUV'}

# Small island developing States missing from Comtrade's SIDS flag (the only other source of the flag; it is set for reporters only, so
# these four UN members on the UN-OHRLLS list of small island developing States are added by name). Group membership is otherwise
# unchanged: territories that are not UN members are flagged as Comtrade flags them (see docs/METHODOLOGY.md, Data corrections).
SIDS_EXTRA = {'BHR', 'MHL', 'NRU', 'TUV'}

# Landlocked developing countries (LLDCs): the UN list of 32 (UN-OHRLLS), for the Monitor's economic groups.
LLDC = set('''AFG ARM AZE BTN BOL BWA BFA BDI CAF TCD SWZ ETH KAZ KGZ LAO LSO MWI MLI MNG NPL NER MKD PRY MDA RWA SSD TJK
TKM UGA UZB ZMB ZWE'''.split())
