"""
UNCTAD WWT dashboard — data pipeline.

Inputs  (all inside this repository, see data/raw/README.md):
  data/raw/comtrade_wwt.csv.gz                  bilateral trade, 16 HS6 codes, 2010-2024 (scripts/extract_comtrade.py)
  data/raw/wits_tariffs_wwt.csv                 WITS tariffs (MFN / AHS / BND), latest year per reporter
  data/raw/who_unicef_jmp_drinking_water.csv    WHO/UNICEF JMP, % using safely managed drinking water
  data/raw/wpp2024_population.csv               UN World Population Prospects 2024, total population (scripts/extract_wpp.py)
  data/raw/un_m49_names.csv                     official UN names, UNSD M49 standard (scripts/extract_m49.py)
  data/raw/wdi_mfn_all_goods.csv                MFN simple mean on all goods, World Bank WDI (scripts/fetch_wdi_mfn.py)
  data/raw/meta.json                          ISO3 names + label coordinates
  public/data/country_classification.json       UNCTAD regions & development status (also read by the app)
  scripts/m49_regions.py                        UNSD M49 continents for the economies UNCTAD's classification leaves without a region
  public/assets/worldmap-economies-4326.topo.json  UN map (wall geometry; also drawn by the app)

Outputs (public/data/):
  countries.json  {iso3: {m49, name, coords, region, dev, ldc, sids, eu, pop}}  (pop = 2024 population, people; absent if WPP has none)
  products.json   HS codes, descriptions, technology groups
  tariffs.json    {iso3: {MFN: {year, r: [16 rates|null], all?: [MFN mean on all goods %, its year]}, AHS: {...}}}
  water.json      {iso3: {without, urban, rural, year}}
  flows/YYYY.json [[exp, imp, [16 values USD]], ...]  (importer-reported preferred, exporter mirror fallback)
  trend.json      {iso3: [imports, exports]} totals over all partners, flat year-major [year_index*16 + hs_index]
                  (lets the country panel draw its 2010-2024 trend without loading every flows/YYYY.json)
  pairs/IMP.json  {y0: 2010, s: {exp: [[year_index, mirror_pct, [16 values USD]], ...]}}: one importer's suppliers year by year
                  (a route's history in one small fetch); mirror_pct = share of that year's value known only from the
                  supplier's report (FOB), 0-100; years without trade left out
  walls.json      {iso3: [[x,y,...flat ring in Equal Earth unit coords], ...]}
  scripts/validation.json  summary figures, checked against the app by qa/interact.mjs
"""
import csv
import json
import math
import os
import sys

import pandas as pd
import pycountry
import topojson_decode  # local helper (scripts/topojson_decode.py)
from m49_regions import FALLBACK_REGION, LDC_EXTRA, LLDC, M49_DEVELOPED, SIDS_EXTRA  # local helper (scripts/m49_regions.py)
from shapely.geometry import Polygon, MultiPolygon, Point
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RAW = os.path.join(REPO, 'data', 'raw')
PUBLIC = os.path.join(REPO, 'public')
OUT = os.path.join(PUBLIC, 'data')
os.makedirs(os.path.join(OUT, 'flows'), exist_ok=True)
os.makedirs(os.path.join(OUT, 'pairs'), exist_ok=True)

YEARS = list(range(2010, 2025))

# ── Products & technology groups ─────────────────────────────────────────────
GROUPS = [
    ('pumping',    'Pumping',                   ['841350', '841370', '841391']),
    ('aeration',   'Aeration & air handling',   ['841440', '841480', '841490']),
    ('filtration', 'Filtration & purification', ['842121', '842199']),
    ('process',    'Process equipment',         ['841989', '847982']),
    ('monitoring', 'Monitoring & control',      ['853710', '902610', '902620', '902730', '902789', '902790']),
]
HS = [c for _, _, codes in GROUPS for c in codes]
HS_IDX = {c: i for i, c in enumerate(HS)}

# ── Country codes ────────────────────────────────────────────────────────────
# Comtrade / WITS reporter codes that differ from ISO M49
CODE_FIX = {251: 250, 579: 578, 699: 356, 757: 756, 842: 840, 490: 158}
DROP_CODES = {0, 200, 736, 891, 918, 568, 577, 899, 530, 838, 10, 837, 839, 473, 527, 636, 637, 80}

# ── Data corrections (docs/METHODOLOGY.md, "Data corrections"; what each rule touched: validation.json, data_corrections) ──────
# The raw files are never edited: each correction is a named rule or list here, checked against the raw row it names.
# A1. WITS carries Serbia's tariff only under reporter 891 ("Serbia, FR (Serbia/Montenegro)"; Montenegro reports under 499 on its
#     own). The tariff reader maps 891 to Serbia; trade keeps dropping 891 (Comtrade reports Serbia under 688).
WITS_REPORTER_FIX = {891: 'SRB'}
# A2. Sudan reported 2010-2011 under 736 ("Sudan, former"), and its partners used 736 too; from 2012 it is 729. Those two years
#     include what is now South Sudan (independent on 9 July 2011). 736 is read as Sudan for these years only; no cell of
#     2010-2011 is reported under both codes (checked: no double count).
FORMER_SUDAN = {'code': 736, 'iso': 'SDN', 'years': (2010, 2011), 'with': 'SSD', 'since': '9 July 2011'}
# A3. Mayotte's only WITS record is a 2013 schedule, from before it entered the EU customs territory (1 January 2014). The other French
#     outermost regions (Réunion, Guadeloupe, Martinique, French Guiana) have no WITS record of their own: France's tariff, the EU's
#     common one, covers them, and they are drawn as no data. Mayotte follows the same convention: its record is not read.
EXCLUDED_TARIFF_RECORDS = {'MYT': 'a 2013 schedule from before Mayotte entered the EU customs territory (2014); like the other French '
                                  'outermost regions it has no tariff of its own'}
# A4. Tariff age: an MFN schedule older than this year is kept for the economy's profile (with its year) but left out of every
#     comparison and estimate (medians, need quarters, the map and its colour centre, rankings, the all-goods comparison, duties): in
#     tariffs.json it is stored as MFN_old / AHS_old, which nothing but the profile reads (CONFIG.tariffMinYear).
TARIFF_MIN_YEAR = 2015
# A5. Single rows left out (each checked against its raw value before it is dropped; the exporter's own report, if any, then counts).
EXCLUDED_ROWS = [
    {'reporter': 364, 'partner': 626, 'hs': '841391', 'year': 2013, 'flow': 'Import Value (USD)', 'value': 304506273,
     'reason': "the Islamic Republic of Iran's report of $304.5M of pump parts from Timor-Leste, whose own world exports of the "
               "code that year were $24,375 (93% of Iran's imports of the code that year)"},
    {'reporter': 140, 'partner': 796, 'hs': '842121', 'year': 2024, 'flow': 'Import Value (USD)', 'value': 1601444,
     'reason': "the Central African Republic's report of $1.60M of water-filtering machinery from the Turks and Caicos Islands, "
               "which export no such goods (27% of its 2024 imports of the 16 goods): most likely a partner-code error"},
]
# A6. Exports of the Democratic People's Republic of Korea from 2018: it does not report, and rows naming it as origin are other
#     economies' reports (mostly one reporter); under the UN sanctions regime (Security Council resolution 2397, 2017) they cannot be
#     its exports of these machines. Dropped as exporter from that year on; its imports are kept.
NO_EXPORTS_FROM = {'PRK': 2018}
# B1. Open ship registries: partner-reported deliveries of ballast-water systems (HS 842121) to ships registered there are recorded as
#     the economy's imports. Left out of imports per person and of need and imports (drawn as no data there; CONFIG.shipRegistry);
#     their trade totals and routes stay.
SHIP_REGISTRY = ['MHL', 'LBR']
# B2. Years in which neither side reports: an importer with no report of its own for a year, whose supplier of at least this share of
#     its imports (in the last earlier year it reported) does not report that year either, is flagged incomplete for that year: the
#     year is left out of its imports per person (the other years averaged) and marked in its charts. Values are not changed.
INCOMPLETE_SUPPLIER_SHARE = 0.2
# B3. An importer's own report far below its partners' reports of the same cells (exporter, HS code; both reported): below this
#     ratio in a year, its profile says its imports may be understated. Values are not changed. Only where the partners' reports of
#     those cells reach UNDERSTATED_MIN_USD (a ratio on a few small cells says little).
UNDERSTATED_RATIO = 0.5
UNDERSTATED_MIN_USD = 1e6
UNDERSTATED_YEARS = (2022, 2023, 2024)


def m49_to_iso3(code):
    code = CODE_FIX.get(int(code), int(code))
    if code in DROP_CODES:
        return None
    if code == 158:
        return 'TWN'
    c = pycountry.countries.get(numeric=str(code).zfill(3))
    return c.alpha_3 if c else None


def iso3_to_m49(iso3):
    if iso3 == 'TWN':
        return '158'
    c = pycountry.countries.get(alpha_3=iso3)
    return c.numeric if c else None


NAME_FIX = {'FS Micronesia': 'Micronesia (Federated States of)', 'N. Mariana Isds': 'Northern Mariana Islands',
            'USA': 'United States', 'Br. Indian Ocean Terr.': 'British Indian Ocean Territory',
            'Holy See (Vatican City State)': 'Holy See'}


def tidy_name(n):
    n = NAME_FIX.get(n, n)
    return n.replace(' Isds', ' Islands').replace('Br. ', 'British ')


def un_names():
    """Official UN names (UNSD M49 standard, English) by ISO3: data/raw/un_m49_names.csv (scripts/extract_m49.py)."""
    with open(os.path.join(RAW, 'un_m49_names.csv'), encoding='utf-8') as f:
        return {r['ISO3']: r['Name'] for r in csv.DictReader(f)}


def load_json(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def dump(name, obj):
    p = os.path.join(OUT, name)
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(obj, f, separators=(',', ':'), ensure_ascii=False)
    return os.path.getsize(p)


def main():
    report = {}

    # ── Classification ───────────────────────────────────────────────────────
    cls = load_json(os.path.join(OUT, 'country_classification.json'))
    meta = load_json(os.path.join(RAW, 'meta.json'))
    region_names = {k: v['name'] for k, v in cls['regions'].items()}
    developed = set(cls['development']['1500']['countries'])
    ldcs = set(cls['development']['1610']['countries']) | LDC_EXTRA
    # UNCTAD's subregions (the finest level: Sub-Saharan Africa splits into Eastern, Middle, Southern and Western Africa)
    sub_names = {}
    for reg in cls['regions'].values():
        for sr in reg.get('subregions', []):
            sub_names[sr['code']] = (sr['name'], 1)
            for ssr in sr.get('subsubregions', []):
                sub_names[ssr['code']] = (ssr['name'], 2)

    # ── Trade ────────────────────────────────────────────────────────────────
    print('reading Comtrade ...')
    yrs = [str(y) for y in YEARS]
    tr = pd.read_csv(os.path.join(RAW, 'comtrade_wwt.csv.gz'), encoding='utf-8-sig',
                     low_memory=False, dtype={'HS_Code': str})
    sids_flags = {}
    eu_members = set()
    for _, r in tr.drop_duplicates('Reporter_Code').iterrows():
        iso = m49_to_iso3(r.Reporter_Code)
        if iso:
            sids_flags[iso] = (str(r.SIDS) == 'Y', str(r.LDC) == 'Y')
            if str(r.EU) == 'Y':
                eu_members.add(iso)
    tr = tr[tr.Indicator.isin(['Import Value (USD)', 'Export Value (USD)']) & (tr.Partner_Code != 0)]
    corrections = {}
    # A5: the rows of EXCLUDED_ROWS, each checked against its raw value
    corrections['excluded_rows'] = []
    for x in EXCLUDED_ROWS:
        hit = (tr.Reporter_Code == x['reporter']) & (tr.Partner_Code == x['partner']) & (tr.HS_Code == x['hs']) & (tr.Indicator == x['flow'])
        col = str(x['year'])
        vals = tr.loc[hit, col].dropna().tolist()
        if vals != [x['value']]:
            raise SystemExit(f'EXCLUDED_ROWS: {x} does not match the raw data ({vals})')
        tr.loc[hit, col] = float('nan')
        corrections['excluded_rows'].append({k: x[k] for k in ('reporter', 'partner', 'hs', 'year', 'value')})
    # A2: Sudan's former code, for its years only
    fs = FORMER_SUDAN
    other_years = [y for y in yrs if int(y) not in fs['years']]
    on_former = (tr.Reporter_Code == fs['code']) | (tr.Partner_Code == fs['code'])
    if tr.loc[on_former, other_years].notna().any().any():
        raise SystemExit('FORMER_SUDAN: code 736 is used outside 2010-2011')
    new_code = int(iso3_to_m49(fs['iso']))
    keep = [str(y) for y in fs['years']]
    for side, other in (('Partner_Code', 'Reporter_Code'), ('Reporter_Code', 'Partner_Code')):
        cnt = tr[tr[side].isin([fs['code'], new_code])].groupby([other, 'HS_Code', 'Indicator'])[keep].count()
        if (cnt > 1).any().any():
            raise SystemExit('FORMER_SUDAN: a cell is reported under both codes')
    corrections['former_sudan'] = {
        'years': list(fs['years']),
        'reported_by_sudan': {y: round(float(tr.loc[(tr.Reporter_Code == fs['code']) & (tr.Indicator == 'Import Value (USD)'), y].sum())) for y in keep},
        'reported_by_partners': {y: round(float(tr.loc[(tr.Partner_Code == fs['code']) & (tr.Indicator == 'Export Value (USD)'), y].sum())) for y in keep},
    }
    tr.loc[tr.Reporter_Code == fs['code'], 'Reporter_Code'] = new_code
    tr.loc[tr.Partner_Code == fs['code'], 'Partner_Code'] = new_code
    tr = tr.assign(rep=tr.Reporter_Code.map(m49_to_iso3), par=tr.Partner_Code.map(m49_to_iso3))
    tr = tr.dropna(subset=['rep', 'par'])
    tr = tr[tr.rep != tr.par]
    # who reported what, per year (B2): an economy reported its imports (exports) of a year if any of its rows has a value
    rep_imp, rep_exp = {}, {}
    for ind, store in (('Import Value (USD)', rep_imp), ('Export Value (USD)', rep_exp)):
        sub = tr[tr.Indicator == ind]
        for y in yrs:
            store[int(y)] = set(sub.rep[sub[y].notna()])
    imp = tr[tr.Indicator == 'Import Value (USD)'].rename(columns={'rep': 'imp', 'par': 'exp'})
    exp = tr[tr.Indicator == 'Export Value (USD)'].rename(columns={'rep': 'exp', 'par': 'imp'})
    key = ['exp', 'imp', 'HS_Code']
    imp_l = imp.melt(id_vars=key, value_vars=yrs, var_name='year', value_name='v_imp').dropna()
    exp_l = exp.melt(id_vars=key, value_vars=yrs, var_name='year', value_name='v_exp').dropna()
    imp_l = imp_l.groupby(key + ['year'], as_index=False).v_imp.sum()
    exp_l = exp_l.groupby(key + ['year'], as_index=False).v_exp.sum()
    m = imp_l.merge(exp_l, on=key + ['year'], how='outer')
    # Importer-reported (CIF) preferred; exporter-reported (FOB) mirror as fallback
    m['v'] = m.v_imp.where(m.v_imp.notna() & (m.v_imp > 0), m.v_exp)
    m['src'] = m.v_imp.notna() & (m.v_imp > 0)
    m = m[m.v > 0]
    # A6: no exports from these economies from the year given
    for e_, y_ in NO_EXPORTS_FROM.items():
        cut = (m.exp == e_) & (m.year.astype(int) >= y_)
        corrections['no_exports_from'] = {e_: {'from': y_, 'rows': int(cut.sum()),
                                               'value_by_year': {y: round(float(v)) for y, v in m[cut].groupby('year').v.sum().items()}}}
        m = m[~cut]
    report['trade_rows'] = int(len(m))
    report['share_importer_reported'] = round(float((m.v * m.src).sum() / m.v.sum()), 4)
    # Per importer, latest year: the share of its imports known only from the exporters' reports (mirror, FOB).
    # High where an economy reports little to Comtrade, so its figures are less certain (the profile says so).
    ml = m[m.year == str(YEARS[-1])]
    ml = ml.assign(mv=ml.v.where(~ml.src, 0)).groupby('imp')[['v', 'mv']].sum()
    mirror = {iso: round(float(r.mv / r.v), 3) for iso, r in ml.iterrows() if r.v > 0}

    # B2: importer-years where neither side reports (see INCOMPLETE_SUPPLIER_SHARE). The supplier's share is taken in the last
    # earlier year in which the importer reported its imports.
    by_pair = m.groupby(['imp', 'exp', 'year']).v.sum()
    tot_imp = m.groupby(['imp', 'year']).v.sum()
    incomplete = {}
    for i_ in sorted(set(m.imp)):
        for y in YEARS:
            if i_ in rep_imp[y]:
                continue
            ref = next((yy for yy in range(y - 1, YEARS[0] - 1, -1) if i_ in rep_imp[yy]), None)
            if ref is None or (i_, str(ref)) not in tot_imp.index:
                continue
            sup = by_pair.loc[i_].xs(str(ref), level='year') / tot_imp[(i_, str(ref))]
            gone = sorted(e for e, s in sup.items() if s >= INCOMPLETE_SUPPLIER_SHARE and e not in rep_exp[y])
            if gone:
                incomplete.setdefault(i_, {})[str(y)] = gone
    # B3: an importer's own report against its partners' reports of the same cells (both reported), per year
    both_ = m[(m.v_imp > 0) & (m.v_exp > 0) & m.year.astype(int).isin(UNDERSTATED_YEARS)]
    ratio = both_.groupby(['imp', 'year'])[['v_imp', 'v_exp']].sum()
    understated = {}
    for (i_, y), r in ratio.iterrows():
        if r.v_exp >= UNDERSTATED_MIN_USD and r.v_imp / r.v_exp < UNDERSTATED_RATIO:
            understated.setdefault(i_, {})[y] = round(float(r.v_imp / r.v_exp), 3)
    corrections['incomplete'] = incomplete
    corrections['understated'] = understated

    active = set(m.exp) | set(m.imp)
    flow_sizes = {}
    year_totals = {}
    trend = {}   # iso3 -> [imports, exports], each flat year-major: [(year_index * len(HS)) + hs_index]

    def trend_rec(iso):
        if iso not in trend:   # (setdefault would build the zero lists on every call)
            trend[iso] = [[0] * (len(YEARS) * len(HS)) for _ in range(2)]
        return trend[iso]

    pairs = {}   # importer -> exporter -> [[year_index, mirror_pct, [16 values]], ...] (pairs/IMP.json)
    for y, g in m.groupby('year'):
        g = g.assign(i=g.HS_Code.map(HS_IDX))
        g = g.dropna(subset=['i'])
        out = []
        yi = YEARS.index(int(y))
        y0 = yi * len(HS)
        for (e, i_), gg in g.groupby(['exp', 'imp']):
            vals = [0] * len(HS)
            for idx, v in zip(gg.i, gg.v):
                vals[int(idx)] += int(round(v))
            out.append([e, i_, vals])
            if sum(vals):
                mv = float(gg.v[~gg.src].sum()) / float(gg.v.sum())
                pairs.setdefault(i_, {}).setdefault(e, []).append([yi, int(round(mv * 100)), vals])
            for k, v in enumerate(vals):
                if v:
                    trend_rec(i_)[0][y0 + k] += v
                    trend_rec(e)[1][y0 + k] += v
        flow_sizes[y] = dump(f'flows/{y}.json', out)
        year_totals[y] = int(g.v.sum())
    dump('trend.json', {iso: trend[iso] for iso in sorted(trend)})
    report['pairs'] = write_pairs(pairs, trend)
    report['flow_file_kb'] = {k: round(v / 1024) for k, v in flow_sizes.items()}
    report['world_total_by_year'] = year_totals

    # ── Tariffs ──────────────────────────────────────────────────────────────
    print('reading tariffs ...')
    tf = pd.read_csv(os.path.join(RAW, 'wits_tariffs_wwt.csv'), encoding='latin-1', dtype={'Product': str})
    tf = tf[tf.DutyType.isin(['MFN', 'AHS'])]
    tf = tf.assign(iso=tf.Reporter.map(lambda c: WITS_REPORTER_FIX.get(int(c)) or m49_to_iso3(c))).dropna(subset=['iso'])     # A1
    tf = tf[~tf.iso.isin(EXCLUDED_TARIFF_RECORDS)]                                                                          # A3
    tariffs = {}
    for (iso, dt), g in tf.groupby(['iso', 'DutyType']):
        rates = [None] * len(HS)
        for p, v in zip(g.Product, g['Simple Average']):
            if p in HS_IDX and pd.notna(v):
                rates[HS_IDX[p]] = round(float(v), 2)
        tariffs.setdefault(iso, {})[dt] = {'year': int(g['Tariff Year'].max()), 'r': rates}
    # A4: schedules older than TARIFF_MIN_YEAR: kept for the profile only (MFN_old, AHS_old)
    old_tariffs = {}
    for iso in sorted(tariffs):
        if 'MFN' in tariffs[iso] and tariffs[iso]['MFN']['year'] < TARIFF_MIN_YEAR:
            old_tariffs[iso] = tariffs[iso]['MFN']['year']
            tariffs[iso] = {f'{dt}_old': rec for dt, rec in tariffs[iso].items()}
    corrections['tariffs'] = {
        'reporter_fix': {str(k): v for k, v in WITS_REPORTER_FIX.items()},
        'serbia_mfn': tariffs.get('SRB', {}).get('MFN', {}).get('year'),
        'excluded_records': sorted(EXCLUDED_TARIFF_RECORDS),
        'min_year': TARIFF_MIN_YEAR, 'older': old_tariffs,
    }
    # The economy's MFN average on all goods (WDI TM.TAX.MRCH.SM.FN.ZS, data/raw/wdi_mfn_all_goods.csv), paired with the year of
    # its rates on the 16 goods: the same year, else the nearest within MFN_ALL_MAX_GAP years (a tie: the earlier), else none.
    # EU members take the EU's value (EUU: the common external tariff). Stored as MFN.all = [pct, year] (src/data.js mfnAllGoods).
    wdi = pd.read_csv(os.path.join(RAW, 'wdi_mfn_all_goods.csv'))
    wdi_by = {}
    for r in wdi.itertuples():
        wdi_by.setdefault(r.iso3, {})[int(r.year)] = float(r.mfn_all_pct)
    mfn_all_pairing = {'same_year': 0, 'nearest_year': 0, 'none': []}
    for iso in sorted(tariffs):
        rec = tariffs[iso].get('MFN')
        if not rec:
            continue
        series, y = wdi_by.get('EUU' if iso in eu_members else iso, {}), rec['year']
        near = sorted((abs(yy - y), yy) for yy in series if abs(yy - y) <= MFN_ALL_MAX_GAP)
        if not near:
            mfn_all_pairing['none'].append(iso)
            continue
        yy = near[0][1]
        mfn_all_pairing['same_year' if yy == y else 'nearest_year'] += 1
        rec['all'] = [round(series[yy], 2), yy]
    dump('tariffs.json', tariffs)
    report['tariff_countries'] = len(tariffs)

    # ── Water (WHO/UNICEF JMP) ───────────────────────────────────────────────
    wd = pd.read_csv(os.path.join(RAW, 'who_unicef_jmp_drinking_water.csv'))
    wd = wd[wd.IsLatestYear == True]
    water = {}
    for iso, g in wd.groupby('SpatialDimValueCode'):
        rec = {}
        for dim, key_ in (('Total', 'without'), ('Urban', 'urban'), ('Rural', 'rural')):
            s = g[g.Dim1 == dim]
            if len(s):
                rec[key_] = round(100 - float(s.FactValueNumeric.iloc[0]), 1)
                if dim == 'Total':
                    rec['year'] = int(s.Period.iloc[0])
        if 'without' in rec:
            water[iso] = rec
    dump('water.json', water)
    report['water_countries'] = len(water)

    # ── Population (UN WPP 2024, medium variant): people, for "people without safely managed drinking water" ──
    wpp = pd.read_csv(os.path.join(RAW, 'wpp2024_population.csv'))
    pop = {r.ISO3: int(round(r.PopTotal * 1000)) for r in wpp[wpp.Year == YEARS[-1]].itertuples()}

    # ── Countries ────────────────────────────────────────────────────────────
    countries = {}
    all_iso = active | set(tariffs) | set(water) | set(cls['countries'])
    official = un_names()
    for iso in sorted(all_iso):
        c = cls['countries'].get(iso, {})
        regs = c.get('regions', [])
        top = next((region_names[r] for r in regs if r in ('5100', '5200', '5300', '5400', '5500')), None)
        top = top or FALLBACK_REGION.get(iso)     # UNCTAD's list leaves out small states and territories: their M49 continent
        sids, ldc_flag = sids_flags.get(iso, (False, False))
        # The official UN name (M49) first; else UNCTAD's classification (e.g. "China, Taiwan Province of"), then
        # Comtrade-style meta names, tidied. Labels on the map use the same official name: no informal short forms.
        name = official.get(iso) or c.get('name') or (meta.get(iso) or {}).get('name')
        if not name:
            pc = pycountry.countries.get(alpha_3=iso)
            name = pc.name if pc else iso
        name = tidy_name(name)
        countries[iso] = {
            'm49': iso3_to_m49(iso), 'name': name, 'short': name,
            'coords': (meta.get(iso) or {}).get('coords'),
            'region': top, 'dev': 'north' if iso in developed or (iso not in cls['countries'] and iso in M49_DEVELOPED) else 'south',
            'ldc': iso in ldcs or ldc_flag, 'sids': sids or iso in SIDS_EXTRA, 'eu': iso in eu_members, 'lldc': iso in LLDC,
        }
        subs = sorted((sub_names[r] for r in regs if r in sub_names), key=lambda x: -x[1])
        if subs:
            countries[iso]['sub'] = subs[0][0]
        if iso in pop:
            countries[iso]['pop'] = pop[iso]
        if iso in mirror:
            countries[iso]['mirror'] = mirror[iso]
        # data corrections the profile states (docs/METHODOLOGY.md, Data corrections)
        if iso == FORMER_SUDAN['iso']:
            countries[iso]['former'] = {'years': list(FORMER_SUDAN['years']), 'with': FORMER_SUDAN['with'], 'since': FORMER_SUDAN['since']}
        if iso in incomplete:
            countries[iso]['incomplete'] = incomplete[iso]       # {year: [suppliers that did not report either]}
        if iso in understated:
            countries[iso]['understated'] = understated[iso]     # {year: own report ÷ partners' reports of the same cells}
    dump('countries.json', countries)
    report['countries'] = len(countries)
    report['groups'] = {'lldc': sum(v['lldc'] for v in countries.values()), 'sids': sum(v['sids'] for v in countries.values()),
                        'ldc': sum(v['ldc'] for v in countries.values()), 'eu': sum(v['eu'] for v in countries.values()),
                        'subregions': len({v['sub'] for v in countries.values() if v.get('sub')}),
                        'without_subregion': sum(1 for v in countries.values() if not v.get('sub'))}
    report['countries_missing_coords'] = [k for k, v in countries.items() if not v['coords'] and k in active]

    dump('products.json', {
        'hs': HS,
        'desc': tr.drop_duplicates('HS_Code').set_index('HS_Code').Product_Description.reindex(HS).fillna('').tolist(),
        'groups': [{'id': gid, 'label': lab, 'codes': codes} for gid, lab, codes in GROUPS],
        'years': YEARS,
    })

    # ── Walls ────────────────────────────────────────────────────────────────
    print('building walls ...')
    walls, wall_report, centroids = build_walls(countries)
    dump('walls.json', walls)
    for iso, ll in centroids.items():
        if not countries[iso]['coords']:
            countries[iso]['coords'] = ll
    dump('countries.json', countries)
    report['countries_missing_coords'] = [k for k, v in countries.items() if not v['coords'] and k in active]
    report['countries_without_region'] = [k for k, v in countries.items() if not v['region']]      # none: every economy is in a region
    report['walls'] = wall_report

    # ── Checks (validation.json, read by qa/interact.mjs) ────────────────────
    def avg(iso, dt='MFN'):
        r = [x for x in tariffs.get(iso, {}).get(dt, {}).get('r', []) if x is not None]
        return round(sum(r) / len(r), 2) if r else None
    report['spot_mfn_avg'] = {k: avg(k) for k in ('ETH', 'COD', 'BHS', 'DEU', 'USA', 'CHN', 'KEN', 'NGA')}

    # MFN on the 16 goods against the economy's MFN average on all goods (must match src/data.js Data.mfnVsAll): the difference
    # in percentage points, one decimal; above / below / the same once rounded. Across economies the EU counts once (its members'
    # 16-goods average, identical, against the EU's all-goods value).
    import numpy as np
    def vs_all(iso):
        a, rec = avg(iso), tariffs.get(iso, {}).get('MFN', {})
        return round(a - rec['all'][0], 2) if a is not None and rec.get('all') else None
    va = {k: vs_all(k) for k in tariffs if k not in eu_members and vs_all(k) is not None}
    eu_va = [vs_all(k) for k in eu_members if vs_all(k) is not None]
    if eu_va:
        va['EU'] = round(sum(eu_va) / len(eu_va), 2)
    dv = sorted(va.values())
    sign = lambda d: round(d, 1)      # noqa: E731
    report['mfn_vs_all_goods'] = {
        'source': 'WDI TM.TAX.MRCH.SM.FN.ZS', 'max_year_gap': MFN_ALL_MAX_GAP,
        'pairing': {'same_year': mfn_all_pairing['same_year'], 'nearest_year': mfn_all_pairing['nearest_year'],
                    'none': len(mfn_all_pairing['none']), 'none_list': mfn_all_pairing['none']},
        'units': len(va), 'above': sum(1 for d in dv if sign(d) > 0), 'below': sum(1 for d in dv if sign(d) < 0),
        'same': sum(1 for d in dv if sign(d) == 0),
        'band_edges': list(VSALL_EDGES), 'bands': [sum(1 for d in dv if vsall_band(d) == k) for k in range(len(VSALL_EDGES) + 1)],
        'difference_pp': {'min': dv[0], 'p25': round(float(np.quantile(dv, 0.25)), 2), 'median': round(float(np.median(dv)), 2),
                          'p75': round(float(np.quantile(dv, 0.75)), 2), 'max': dv[-1]},
        'eu': va.get('EU'),
        'largest_above': [[k, va[k]] for k in sorted(va, key=lambda k: -va[k])[:5]],
        'largest_below': [[k, va[k]] for k in sorted(va, key=lambda k: va[k])[:5]],
        'sample': {k: [avg(k), tariffs[k]['MFN']['year'], *tariffs[k]['MFN'].get('all', [None, None])]
                   for k in ('ETH', 'KEN', 'NGA', 'IND', 'BRA', 'USA', 'CHN', 'DEU') if k in tariffs},
    }

    # Comparisons across economies count the EU once (must match src/data.js Data.units): its 27 members apply one
    # common external tariff. The EU's tariff = the mean of its members' averages (they are identical); its need = the
    # population-weighted share of the EU population without safely managed drinking water.
    def unit_pts(avg_of, keep=lambda k: True):
        pts, eu_t, eu_w = [], [], []
        for k in water:
            a = avg_of(k)
            if a is None or not keep(k):
                continue
            if k in eu_members:
                eu_t.append(a)
                if k in pop:
                    eu_w.append((pop[k], water[k]['without']))
            else:
                pts.append((water[k]['without'], a))
        if eu_t and eu_w:
            pts.append((sum(p * w for p, w in eu_w) / sum(p for p, _ in eu_w), sum(eu_t) / len(eu_t)))
        return pts

    def gap_stats(pts):
        df = pd.DataFrame(pts, columns=['without', 'tariff'])
        df['q'] = pd.qcut(df.without, 4, labels=False)
        q = df.groupby('q').tariff.median().round(2).tolist()
        return {'n': int(len(df)), 'quartile_median_tariff': q, 'gap': round(q[3] / q[0], 2),
                'spearman': round(float(df[['without', 'tariff']].corr(method='spearman').iloc[0, 1]), 3)}

    base = gap_stats(unit_pts(avg))
    report['need_quartile_median_tariff'] = base['quartile_median_tariff']
    report['need_tariff_spearman'] = base['spearman']
    report['need_tariff_n'] = base['n']

    # How much the headline gap depends on the counting and on the goods (docs/METHODOLOGY.md, section 5)
    def avg_on(codes):
        ix = [HS_IDX[c] for c in codes]
        def f(iso):
            r = tariffs.get(iso, {}).get('MFN', {}).get('r')
            v = [r[i] for i in ix if r and r[i] is not None]
            return round(sum(v) / len(v), 2) if v else None
        return f
    codes = dict((gid, c) for gid, _, c in GROUPS)
    eu27 = [(water[k]['without'], avg(k)) for k in water if avg(k) is not None]
    report['tariff_gap_sensitivity'] = {
        'eu_once': base,
        'eu_members_separately': gap_stats(eu27),
        'tariff_year_2020_on': gap_stats(unit_pts(avg, lambda k: tariffs[k]['MFN']['year'] >= 2020)),
        'without_monitoring_control': gap_stats(unit_pts(avg_on([c for c in HS if c not in codes['monitoring']]))),
        'filtration_aeration_process': gap_stats(unit_pts(avg_on(codes['filtration'] + codes['aeration'] + codes['process']))),
        # the story's spare-parts chapter: the parts of pumps, compressors and fans, and filters, against those machines
        # (src/data.js SETS)
        'parts_only': gap_stats(unit_pts(avg_on(['841391', '841490', '842199']))),
        'machines_only': gap_stats(unit_pts(avg_on(['841350', '841370', '841440', '841480', '842121']))),
    }

    # People without safely managed drinking water (2024 population × the latest JMP share), in the economies with both
    without = {k: pop[k] * w['without'] / 100 for k, w in water.items() if k in pop}
    q3 = float(np.quantile([w['without'] for w in water.values()], 0.75))
    eu_avgs = [avg(k) for k in eu_members if avg(k) is not None]
    units_t = [avg(k) for k in tariffs if avg(k) is not None and k not in eu_members] + ([sum(eu_avgs) / len(eu_avgs)] if eu_avgs else [])
    med = float(np.median(units_t))
    with_t = [k for k in without if avg(k) is not None]
    above = [k for k in with_t if avg(k) > med]
    report['people_without_2024'] = {
        'economies': len(without), 'total': round(sum(without.values())),
        'high_need': round(sum(v for k, v in without.items() if water[k]['without'] >= q3)),
        'with_tariff': round(sum(without[k] for k in with_t)), 'above_median_tariff': round(sum(without[k] for k in above)),
        'median_tariff_eu_once': round(med, 2),
        'high_need_high_tariff': round(sum(without[k] for k in above if water[k]['without'] >= q3)),
        'ldc': round(sum(v for k, v in without.items() if countries[k]['ldc'])),
    }

    # Imports per person (the story's equipment chapter; must match src/data.js perPersonMedian): the yearly average of imports of
    # the 16 goods from all partners over PP_YEARS (2022-2024; a year without trade counts as zero) ÷ UN population 2024. An economy
    # whose trade is recorded under a partner's reports no imports and is left out. The median across a group, the EU's members in
    # the group counted as one (their imports ÷ their population). Groups: the best-access and highest-need quarters (all economies
    # with a JMP estimate), every economy with trade, the LDCs. Growth: the PP_YEARS average ÷ the average of the first as many
    # years (2010-2012), with the two largest importers' share disclosed.
    def imports(iso, yi):
        r = trend.get(iso)
        return sum(r[0][yi * len(HS):(yi + 1) * len(HS)]) if r else 0
    pp_yi = [YEARS.index(y) for y in PP_YEARS]
    first_yi = list(range(len(PP_YEARS)))

    def imp_avg(iso, yis=pp_yi):
        return sum(imports(iso, yi) for yi in yis) / len(yis)

    # Imports per person's average (must match src/data.js Data.ppImports): the PP_YEARS an importer is not flagged incomplete in
    # (B2), averaged; None if none is left, and for the open ship registries (B1)
    def pp_imp(iso):
        if iso in SHIP_REGISTRY:
            return None
        yis = [YEARS.index(y) for y in PP_YEARS if str(y) not in incomplete.get(iso, {})]
        return imp_avg(iso, yis) if yis else None

    def pp_median(isos):
        vals, ev, ep = [], 0.0, 0
        for k in isos:
            v = pp_imp(k)
            if k not in pop or not v or v <= 0:
                continue
            if k in eu_members:
                ev += v; ep += pop[k]
            else:
                vals.append(v / pop[k])
        if ep:
            vals.append(ev / ep)
        return {'median': round(float(np.median(vals)), 3), 'n': len(vals)}
    q1 = float(np.quantile([w['without'] for w in water.values()], 0.25))
    best = [k for k in water if water[k]['without'] <= q1]
    high_need = [k for k in water if water[k]['without'] >= q3]
    big = sorted(high_need, key=lambda k: -imp_avg(k))
    def grow(isos):
        return round(sum(imp_avg(k) for k in isos) / sum(imp_avg(k, first_yi) for k in isos), 3)
    report['imports_per_person_2024'] = {
        'years': [PP_YEARS[0], PP_YEARS[-1]], 'population_year': YEARS[-1],
        'best_access': pp_median(best), 'world': pp_median(trend), 'high_need': pp_median(high_need),
        'ldc': pp_median([k for k in countries if countries[k]['ldc']]),
        'growth_since_2010': {
            'years': [[YEARS[0], YEARS[len(PP_YEARS) - 1]], [PP_YEARS[0], PP_YEARS[-1]]],
            'world': grow(trend), 'high_need': grow(high_need), 'high_need_without_top2': grow(big[2:]),
            'high_need_top2_share': round(sum(imp_avg(k) for k in big[:2]) / sum(imp_avg(k) for k in high_need), 3),
        },
    }

    # Trade flows map "Imports per person" (must match src/data.js Data.perPersonMap and CONFIG.flowMaps.perperson): every economy
    # with a population and imports of its own over PP_YEARS, all 16 goods; the median economy with the EU once (= the story's
    # world figure above); economies per band of PP_BANDS
    pp_all = {k: pp_imp(k) / pop[k] for k in sorted(trend) if k in pop and (pp_imp(k) or 0) > 0}
    report['imports_per_person_map_2024'] = {
        'years': [PP_YEARS[0], PP_YEARS[-1]],
        'economies': len(pp_all), 'median_eu_once': pp_median(pp_all)['median'],
        'bands': [sum(1 for v in pp_all.values() if sum(1 for t in PP_BANDS if v >= t) == b) for b in range(len(PP_BANDS) + 1)],
        'sample': {k: round(pp_all[k], 3) for k in ('ETH', 'NGA', 'IND', 'BRA', 'DEU', 'USA', 'SGP') if k in pp_all},
    }

    # Trade flows map "Need and imports" (must match src/data.js Data.needAndImports and CONFIG.flowMaps.needimp): the share without
    # safely managed drinking water against imports per person (above), each against its median across the economies with both,
    # the EU counted once (share population-weighted, imports per person = its members' imports / their population; its members take
    # its class). Above = above the median. A class says where the two measures stand, not what an economy needs.
    # Exporter note (src/data.js Data.exporterNote, CONFIG.exporterNoteShare): economies with both values whose exports of the
    # goods (PP_YEARS average) are more than EXPORTER_NOTE_SHARE of their imports (EU members one by one); their profile says their
    # imports may understate what they use. Counted per economy, not per unit.
    ni_names = ['water_above_imports_below', 'water_above_imports_above', 'water_below_imports_below', 'water_below_imports_above']
    gu, eu_imp, eu_pop, eu_need = [], 0.0, 0, 0.0
    both = [k for k in pp_all if k in water]
    for k in both:
        if k in eu_members:
            eu_imp += pp_imp(k); eu_pop += pop[k]; eu_need += water[k]['without'] * pop[k]
        else:
            gu.append((k, water[k]['without'], pp_all[k]))
    if eu_pop:
        gu.append(('EU', eu_need / eu_pop, eu_imp / eu_pop))
    g_need, g_pp = float(np.median([u[1] for u in gu])), float(np.median([u[2] for u in gu]))
    g_cls = {k: (0 if n > g_need else 2) + (1 if p > g_pp else 0) for k, n, p in gu}
    cls_of = lambda k: g_cls.get('EU' if k in eu_members else k)      # noqa: E731

    def exports(iso, yi):
        r = trend.get(iso)
        return sum(r[1][yi * len(HS):(yi + 1) * len(HS)]) if r else 0

    def exp_avg(iso):
        return sum(exports(iso, yi) for yi in pp_yi) / len(pp_yi)
    flagged = sorted(k for k in both if exp_avg(k) > EXPORTER_NOTE_SHARE * imp_avg(k))
    first = sorted(k for k, c in g_cls.items() if c == 0)
    report['need_and_imports_2024'] = {
        'units': len(gu), 'median_without_safe_water': round(g_need, 3), 'median_imports_per_person': round(g_pp, 3),
        'classes': {n: sum(1 for c in g_cls.values() if c == i) for i, n in enumerate(ni_names)},
        'eu': ni_names[g_cls['EU']] if 'EU' in g_cls else None,
        # the first class: the share without safe water above the median, imports per person below it
        'water_above_imports_below': first,
        'water_above_imports_below_people_without': round(sum(without[k] for k in first if k in without)),
        # an economy without a WHO/UNICEF estimate (KEN, CHN) or without imports of its own (PRI) has no class: drawn as no data
        'sample': {k: ni_names[cls_of(k)] if cls_of(k) is not None else None
                   for k in ('ETH', 'NGA', 'IND', 'BRA', 'MEX', 'USA', 'DEU', 'ROU', 'KEN', 'CHN', 'PRI')},
        'exporter_note': {
            'share': EXPORTER_NOTE_SHARE, 'economies_with_both': len(both), 'flagged': len(flagged),
            'flagged_in_first_class': sorted(k for k in flagged if cls_of(k) == 0),
            # the note itself, whether or not the economy has both values (TUR has no WHO/UNICEF estimate)
            'sample': {k: imp_avg(k) > 0 and exp_avg(k) > EXPORTER_NOTE_SHARE * imp_avg(k)
                       for k in ('IND', 'BRA', 'MEX', 'DEU', 'ROU', 'ETH', 'NGA', 'ZAF', 'TUR')},
        },
    }

    # Estimated duty burden (must match src/data.js Data.dutyOn / rateVector): sum over HS of value x rate/100,
    # missing HS rate -> the economy's mean available rate; intra-EU trade = 0 (customs union).
    for dt in ('MFN', 'AHS'):
        rates = {}
        for iso, rec in tariffs.items():
            if dt in rec:
                r = rec[dt]['r']; av = [x for x in r if x is not None]
                if av:
                    m = sum(av) / len(av)
                    rates[iso] = [x if x is not None else m for x in r]
        flows24 = json.load(open(os.path.join(OUT, 'flows', '2024.json'), encoding='utf-8'))
        tot = high = 0.0
        by_imp = {}
        for e, i, vals in flows24:
            if i not in rates:
                continue
            d = 0.0 if (e in eu_members and i in eu_members) else sum(v * r / 100 for v, r in zip(vals, rates[i]))
            by_imp[i] = by_imp.get(i, 0.0) + d
            tot += d
            if water.get(i, {}).get('without', -1) >= q3:
                high += d
        report[f'duty_2024_{dt}'] = {'total': round(tot), 'high_need_importers': round(high), 'q3_need': round(q3, 2)}
        if dt == 'MFN':
            duty_mfn = by_imp

    # Supplier concentration (must match src/data.js Data.hhi and CONFIG.hhi): per importer, the Herfindahl-Hirschman index of its
    # suppliers' shares of its 2024 imports of the 16 goods (0-1). The EU is one entity: its 27 members are one supplier, and one
    # importer whose suppliers are outside the EU (trade between members left out); its members take its value on the map.
    # Importers below HHI_MIN_IMPORTS (enough trade to measure) are left out. Counted per unit: the EU once.
    unit = lambda k: 'EU' if k in eu_members else k      # noqa: E731
    sup_by = {}
    for e, i, vals in flows24:
        v = sum(vals)
        ui, ue = unit(i), unit(e)
        if v > 0 and not (ui == 'EU' and ue == 'EU'):
            s = sup_by.setdefault(ui, {})
            s[ue] = s.get(ue, 0.0) + v
    sup = {i: list(s.values()) for i, s in sup_by.items()}
    hhi = {i: sum((v / sum(vs)) ** 2 for v in vs) for i, vs in sup.items() if sum(vs) >= HHI_MIN_IMPORTS}
    cuts = (0.15, 0.25, 0.5)
    hv = sorted(hhi.values())
    report['hhi_2024'] = {
        'eu': 'one supplier and one importer (extra-EU imports); members take its value',
        'economies': len(hhi),
        'median': round((hv[len(hv) // 2] + hv[(len(hv) - 1) // 2]) / 2, 4),
        'bands': [sum(1 for h in hv if (k == 0 or h >= cuts[k - 1]) and (k == 3 or h < cuts[k])) for k in range(4)],
        'sample': {iso: round(hhi[unit(iso)], 4) for iso in ('KEN', 'IND', 'BRA', 'RUS', 'ETH', 'DEU') if unit(iso) in hhi},
        'eu_value': round(hhi['EU'], 4) if 'EU' in hhi else None,
        'eu_top_supplier': max(sup_by['EU'], key=sup_by['EU'].get) if 'EU' in sup_by else None,
    }

    # Trade flows' "What the data say" for the highest-need economies (must match src/data.js Data.flowFacts): developing
    # economies' share of their imports, the largest supplier's, how many buy over half from one supplier (among those with an
    # HHI), their median HHI against all importers'. The EU is one supplier (and one importer), as above; no EU member is among
    # the highest-need economies, so trade between members never enters their imports.
    high_imp = {i for i, w in water.items() if w.get('without', -1) >= q3}
    tot = south = 0.0
    sup_high = {}
    for e, i, vals in flows24:
        v = sum(vals)
        if v <= 0 or i not in high_imp or (unit(i) == 'EU' and unit(e) == 'EU'):
            continue
        tot += v
        if countries.get(e, {}).get('dev', 'south') != 'north':
            south += v
        sup_high[unit(e)] = sup_high.get(unit(e), 0.0) + v
    top_e = max(sup_high, key=sup_high.get)
    top_share = {}
    for i, vs in sup.items():
        if sum(vs) >= HHI_MIN_IMPORTS:
            top_share[i] = max(vs) / sum(vs)
    mine = sorted(hhi[u] for u in {unit(i) for i in high_imp} if u in hhi)
    allh = sorted(hhi.values())
    med = lambda v: (v[len(v) // 2] + v[(len(v) - 1) // 2]) / 2      # noqa: E731
    report['flows_facts_2024'] = {
        'south_share': round(south / tot, 4), 'top': top_e, 'top_share': round(sup_high[top_e] / tot, 4),
        'with_hhi': len(mine), 'over_half_one_supplier': sum(1 for u in {unit(i) for i in high_imp} if u in top_share and top_share[u] > 0.5),
        'median_hhi': round(med(mine), 4), 'median_hhi_all': round(med(allh), 4),
    }

    # Trade flows' routes and "What the data say" (must match src/data.js Data.withinRegion / Data.filterFlows): the share of imports
    # (2024, all goods) from the importer's own region (one of the five regions of countries.json), for the world and each region;
    # trade between EU members is trade like any other here (within Europe). Also the share of world value the 20 / 50 / 100 largest
    # routes carry and their directions of trade (Data.category), and the routes inside each region (exporter and importer both in
    # it: what a region's Trade flows map draws, the largest 20 / 50 / 100 of them).
    reg = lambda k: countries.get(k, {}).get('region')      # noqa: E731
    imp_r, in_r = {}, {}
    routes = []
    for e, i, vals in flows24:
        v = sum(vals)
        if v <= 0:
            continue
        dv_ = lambda k: 'north' if countries.get(k, {}).get('dev') == 'north' else 'south'      # noqa: E731  (Data.dev / Data.category)
        routes.append((v, reg(e) is not None and reg(e) == reg(i), f'{dv_(e)}-{dv_(i)}'))
        r = reg(i)
        imp_r[r] = imp_r.get(r, 0.0) + v
        if r is not None and reg(e) == r:
            in_r[r] = in_r.get(r, 0.0) + v
    routes.sort(key=lambda x: -x[0])
    world_v = sum(v for v, _, _ in routes)
    region_routes = {}
    for e, i, vals in flows24:
        if sum(vals) > 0 and reg(i) is not None and reg(e) == reg(i):
            region_routes[reg(i)] = region_routes.get(reg(i), 0) + 1
    report['within_region_2024'] = {
        'world': round(sum(in_r.values()) / world_v, 4),
        'regions': {r: round(in_r.get(r, 0.0) / imp_r[r], 4) for r in ('Africa', 'Americas', 'Asia', 'Europe', 'Oceania')},
        'routes': len(routes),
        'region_routes': {r: region_routes.get(r, 0) for r in ('Africa', 'Americas', 'Asia', 'Europe', 'Oceania')},
        'top': {str(n): {'share': round(sum(v for v, _, _ in routes[:n]) / world_v, 4),
                         'by_development': {c: sum(1 for _, _, c_ in routes[:n] if c_ == c) for c in ('north-south', 'south-north', 'south-south', 'north-north')}}
                for n in (20, 50, 100)},
    }

    # Market access (must match src/data.js Data.faced): estimated MFN duties on each exporter's 2024 sales of all the goods,
    # per $100 exported, over its markets with tariff data (intra-EU duty-free); exporters selling under HHI_MIN_IMPORTS left out
    mfn_rates = {}
    for iso, rec in tariffs.items():
        if 'MFN' in rec:
            av = [x for x in rec['MFN']['r'] if x is not None]
            if av:
                m = sum(av) / len(av)
                mfn_rates[iso] = [x if x is not None else m for x in rec['MFN']['r']]
    fx = {}
    for e, i, vals in flows24:
        if i not in mfn_rates or sum(vals) <= 0:
            continue
        d = 0.0 if (e in eu_members and i in eu_members) else sum(v * r / 100 for v, r in zip(vals, mfn_rates[i]))
        r = fx.setdefault(e, [0.0, 0.0])
        r[0] += sum(vals)
        r[1] += d
    faced = {e: d / v * 100 for e, (v, d) in fx.items() if v >= HHI_MIN_IMPORTS}
    fv = sorted(faced.values())
    report['faced_2024'] = {'exporters': len(faced), 'median': round((fv[len(fv) // 2] + fv[(len(fv) - 1) // 2]) / 2, 4),
                            'sample': {k: round(faced[k], 4) for k in ('CHN', 'DEU', 'USA', 'IND', 'KEN', 'ZAF') if k in faced}}

    # Data corrections: what each rule touched (docs/METHODOLOGY.md, Data corrections)
    corrections['sids_extra'] = {'added': sorted(SIDS_EXTRA), 'sids_before': sum(1 for k in countries if sids_flags.get(k, (False,))[0]),
                                 'sids_after': sum(v['sids'] for v in countries.values())}
    corrections['ship_registry'] = {k: {'imports_per_person_without_rule': round(imp_avg(k) / pop[k], 2) if k in pop else None,
                                        'imports_2024': round(imports(k, len(YEARS) - 1))} for k in SHIP_REGISTRY}
    corrections['incomplete_ppyears'] = {k: sorted(int(y) for y in v if int(y) in PP_YEARS) for k, v in incomplete.items()
                                         if any(int(y) in PP_YEARS for y in v)}
    corrections['understated_years'] = list(UNDERSTATED_YEARS)
    corrections['understated_min_usd'] = UNDERSTATED_MIN_USD
    report['data_corrections'] = corrections
    report['download'] = write_download(countries, tariffs, water, trend, duty_mfn)
    with open(os.path.join(HERE, 'validation.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print(json.dumps({k: v for k, v in report.items() if k not in ('flow_file_kb', 'world_total_by_year')}, indent=1))


# ── Download package (Export → All data): public/data/download/wwt-dashboard-data.zip ─────────
# The figures behind the dashboard, per economy and per HS code, with a data dictionary. Bilateral trade is not
# repackaged (it is UN Comtrade's; the explorer exports the corridors of any view). Byte-identical on every run
# (fixed entry dates), like the rest of public/data. RELEASE must match CONFIG.release in src/config.js.
RELEASE = '1.0 (November 2026)'
HHI_MIN_IMPORTS = 1e6     # supplier concentration: economies importing less are left out (CONFIG.hhi.minImports)
PP_BANDS = (5, 20, 50, 150)   # imports per person, USD: the Trade flows map's bands (CONFIG.flowMaps.perperson.bands)
EXPORTER_NOTE_SHARE = 0.25    # exports above this share of imports: the profile's exporter note (CONFIG.exporterNoteShare); a working threshold
# The Tariffs map against all goods (must match CONFIG.tariffMaps.vsall and vsAllBand in src/config.js): band edges in points, on the
# difference rounded to one decimal; within half a point either way = the neutral band
VSALL_EDGES = (-10, -5, -0.5, 0.5, 5)


def vsall_band(d):
    r = round(d, 1)
    return 3 if abs(r) <= VSALL_EDGES[3] else 0 if r < VSALL_EDGES[0] else 1 if r < VSALL_EDGES[1] else 2 if r < 0 else 4 if r < VSALL_EDGES[4] else 5


PP_YEARS = (2022, 2023, 2024)  # imports per person: the yearly average of these years ÷ the 2024 population (CONFIG.ppYears)
MFN_ALL_MAX_GAP = 2          # years between the 16 goods' MFN rates and the all-goods MFN average (WDI) that still make a pair

README = """UNCTAD - Water and wastewater treatment equipment: trade and tariffs
Data package, version {release}

How to cite: UNCTAD (2026). Wastewater Treatment Technology: Trade & Tariff Monitor. UN Trade and Development (UNCTAD), Geneva. Version {release}.

Sources: UN Comtrade (trade, 2010-2024, importer-reported with exporter mirror fallback); WITS/TRAINS (MFN simple-average
tariffs, latest year per economy, 2015 or later); WHO/UNICEF JMP (population using safely managed drinking-water services, latest year);
UN World Population Prospects 2024 (population, 2024); World Bank WDI (MFN simple mean on all goods). Calculations: UNCTAD.

economies.csv - one row per economy
  iso3, m49, name, region            UNCTAD region; development = developed | developing
  ldc, sids, eu                      1 = least developed country / small island developing State / EU member
  population_2024                    people (UN WPP 2024, medium variant)
  without_safe_water_pct, jmp_year   % of the population without safely managed drinking water (100 - JMP share)
  people_without_safe_water          population_2024 x without_safe_water_pct / 100
  mfn_tariff_pct, tariff_year        simple average of the MFN rates of the 16 HS codes with a rate
  mfn_all_goods_pct, _year           the economy's MFN simple mean on all goods (World Bank WDI, TM.TAX.MRCH.SM.FN.ZS) of
                                     tariff_year, else the nearest year within two years (EU members: the EU's)
  mfn_vs_all_goods_pp                mfn_tariff_pct - mfn_all_goods_pct, percentage points
  imports_2024_usd, exports_2024_usd the 16 goods, all partners
  est_duties_2024_mfn_usd            sum over corridors of trade value x the importer's MFN rate per HS code (intra-EU
                                     trade duty-free): an upper bound, as tariff preferences and duty exemptions are not counted
  mirror_share_imports_2024          share of imports known only from the exporters' reports (FOB)
  imports_incomplete_years           years (2010-2024, ';'-separated) in which neither the economy nor a supplier of at least a
                                     fifth of its earlier imports reported their trade: the imports of those years are incomplete
  imports_understated_years          years 2022-2024 in which its own report is under half of its partners' reports of the same
                                     trade (at least USD 1 million): its imports may be understated
  ship_registry                      1 = open ship registry (the Marshall Islands, Liberia): its recorded imports include equipment
                                     delivered to ships registered there, so the dashboard shows no imports per person for it
  mfn_old_schedule_pct, _year        an economy whose latest MFN schedule is from before 2015: its simple average (the 16 HS codes
                                     with a rate) and its year, in columns of their own. mfn_tariff_pct and tariff_year are blank
                                     for it on purpose: a rate that old is kept out of the duties and every comparison (the
                                     dashboard shows it in the profile only, with its year); tariffs_mfn_hs6.csv does not list it

tariffs_mfn_hs6.csv - iso3, hs6, mfn_rate_pct (WITS/TRAINS simple average of the national lines), tariff_year

products.csv - hs6, group, description

Notes: in comparisons across economies the dashboard counts the EU once (one common external tariff). Applied (AHS)
tariffs are not included until they are validated. Empty cell = no data. A few source records are corrected or left out by
named rules (Serbia's WITS code, the former Sudan, tariff schedules before 2015, two implausible rows, the DPRK's exports
from 2018), and three flags above mark imports to read with care: see "Data corrections" in the dashboard's methodology.
"""


def write_pairs(pairs, trend):
    """pairs/IMP.json: each importer's suppliers year by year (a route's history in the Trade flows lens, src/data.js Data.pairSeries).
    Checks that the pairs add up: for every importer, year and HS code, the suppliers' values sum to its imports in trend.json.
    Samples for qa/interact.mjs: the largest 2024 route, and the largest 2024 route with years known only from the supplier's report."""
    import glob
    for old in glob.glob(os.path.join(OUT, 'pairs', '*.json')):
        if os.path.basename(old)[:-5] not in pairs:
            os.remove(old)
    sizes, bad = {}, 0
    n_hs, last = len(HS), len(YEARS) - 1
    for imp in sorted(pairs):
        sup = {e: sorted(rows) for e, rows in sorted(pairs[imp].items())}
        sums = [0] * (len(YEARS) * n_hs)
        for rows in sup.values():
            for yi, _, vals in rows:
                for k, v in enumerate(vals):
                    sums[yi * n_hs + k] += v
        bad += sums != trend[imp][0]
        sizes[imp] = dump(f'pairs/{imp}.json', {'y0': YEARS[0], 's': sup})

    def total(rows, yi):
        return next((sum(v) for y, _, v in rows if y == yi), 0)

    def sample(imp, exp):
        rows = pairs[imp][exp]
        series = [total(rows, yi) for yi in range(len(YEARS))]
        imp_tot = [sum(trend[imp][0][yi * n_hs:(yi + 1) * n_hs]) for yi in range(len(YEARS))]
        yrs = [yi for yi, v in enumerate(series) if v > 0]
        return {'exporter': exp, 'importer': imp, 'series': series,
                'mirror_years': [YEARS[yi] for yi, mp, _ in sorted(rows) if mp == 100],
                'first': [YEARS[yrs[0]], round(series[yrs[0]] / imp_tot[yrs[0]], 4)],
                'latest': [YEARS[yrs[-1]], round(series[yrs[-1]] / imp_tot[yrs[-1]], 4)]}
    by24 = sorted(((total(rows, last), i, e) for i, s_ in pairs.items() for e, rows in s_.items()), reverse=True)
    big = by24[0]
    mixed = next(x for x in by24 if any(mp == 100 for _, mp, _ in pairs[x[1]][x[2]]) and any(mp == 0 for _, mp, _ in pairs[x[1]][x[2]]))
    largest = max(sizes, key=sizes.get)
    return {'importers': len(sizes), 'pairs': sum(len(s_) for s_ in pairs.values()), 'adds_up_to_trend': bad == 0,
            'importers_not_adding_up': bad, 'largest_file': largest, 'largest_kb': round(sizes[largest] / 1024),
            'total_kb': round(sum(sizes.values()) / 1024),
            'samples': [sample(big[1], big[2]), sample(mixed[1], mixed[2])]}


def write_download(countries, tariffs, water, trend, duty_mfn):
    import csv
    import io
    import zipfile

    def table(header, rows):
        s = io.StringIO()
        w = csv.writer(s, lineterminator='\n')
        w.writerow(header)
        w.writerows(rows)
        return s.getvalue()

    n, y0 = len(HS), (len(YEARS) - 1) * len(HS)
    rows = []
    for iso, c in sorted(countries.items()):
        t = tariffs.get(iso, {}).get('MFN')
        r = [x for x in (t or {}).get('r', []) if x is not None]
        old = tariffs.get(iso, {}).get('MFN_old') or {}
        ro = [x for x in old.get('r', []) if x is not None]
        w = water.get(iso)
        tr = trend.get(iso)
        people = c.get('pop') * w['without'] / 100 if w and c.get('pop') else None
        rows.append([iso, c['m49'], c['name'], c['region'] or '', 'developed' if c['dev'] == 'north' else 'developing',
                     int(c['ldc']), int(c['sids']), int(c['eu']), c.get('pop', ''),
                     w['without'] if w else '', w.get('year', '') if w else '', round(people) if people is not None else '',
                     round(sum(r) / len(r), 2) if r else '', t['year'] if t else '',
                     t['all'][0] if t and t.get('all') else '', t['all'][1] if t and t.get('all') else '',
                     round(round(sum(r) / len(r), 2) - t['all'][0], 2) if r and t.get('all') else '',
                     sum(tr[0][y0:y0 + n]) if tr else '', sum(tr[1][y0:y0 + n]) if tr else '',
                     round(duty_mfn[iso]) if iso in duty_mfn else '', c.get('mirror', ''),
                     ';'.join(sorted(c.get('incomplete', {}))), ';'.join(sorted(c.get('understated', {}))),
                     int(iso in SHIP_REGISTRY), round(sum(ro) / len(ro), 2) if ro else '', old.get('year', '')])
    economies = table(['iso3', 'm49', 'name', 'region', 'development', 'ldc', 'sids', 'eu', 'population_2024',
                       'without_safe_water_pct', 'jmp_year', 'people_without_safe_water', 'mfn_tariff_pct', 'tariff_year',
                       'mfn_all_goods_pct', 'mfn_all_goods_year', 'mfn_vs_all_goods_pp', 'imports_2024_usd', 'exports_2024_usd', 'est_duties_2024_mfn_usd', 'mirror_share_imports_2024',
                       'imports_incomplete_years', 'imports_understated_years', 'ship_registry', 'mfn_old_schedule_pct', 'mfn_old_schedule_year'], rows)
    trows = [[iso, HS[k], v, rec['MFN']['year']] for iso, rec in sorted(tariffs.items()) if 'MFN' in rec
             for k, v in enumerate(rec['MFN']['r']) if v is not None]
    rates = table(['iso3', 'hs6', 'mfn_rate_pct', 'tariff_year'], trows)
    group_of = {c: lab for _, lab, codes in GROUPS for c in codes}
    desc = load_json(os.path.join(OUT, 'products.json'))['desc']
    products = table(['hs6', 'group', 'description'], [[c, group_of[c], d] for c, d in zip(HS, desc)])

    path = os.path.join(OUT, 'download', 'wwt-dashboard-data.zip')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with zipfile.ZipFile(path, 'w') as z:
        for name, text in (('README.txt', README.format(release=RELEASE)), ('economies.csv', economies),
                           ('tariffs_mfn_hs6.csv', rates), ('products.csv', products)):
            zi = zipfile.ZipInfo(name, date_time=(2026, 11, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, text.encode('utf-8'))
    flags = {'imports_incomplete': sum(1 for r in rows if r[-5]), 'imports_understated': sum(1 for r in rows if r[-4]),
             'ship_registry': sum(r[-3] for r in rows), 'mfn_old_schedule': sum(1 for r in rows if r[-1] != '' and r[-2] != '')}
    return {'release': RELEASE, 'economies': len(rows), 'economy_columns': len(rows[0]), 'flags': flags, 'tariff_rows': len(trows),
            'zip_kb': round(os.path.getsize(path) / 1024)}


# ── Equal Earth (unit radius, d3 screen convention: y down) ──────────────────
A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796
M = math.sqrt(3) / 2


def equal_earth(lon, lat):
    lam, phi = math.radians(lon), math.radians(lat)
    l = math.asin(M * math.sin(phi))
    l2 = l * l
    l6 = l2 * l2 * l2
    x = lam * math.cos(l) / (M * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2)))
    y = l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2))
    return x, -y


# The UN TopoJSON stores longitudes relative to ~11.31°E (decoded = real - 11.31).
# Walls stay in that map frame (same as the ground); real coordinates are rotated in JS.
GEO_LON_OFFSET = 11.31
INSET = 0.0035          # inward offset so neighbouring walls do not coincide
SIMPLIFY = 0.0012
MIN_RING_AREA = 2.5e-6  # drop tiny islets (but see SMALL_STATE cage)
CAGE_R = 0.009          # symbolic ring for very small states (SIDS etc.)


def build_walls(countries):
    topo = load_json(os.path.join(PUBLIC, 'assets', 'worldmap-economies-4326.topo.json'))
    # 'economies-color' is UNCTAD's colouring layer: each economy merged with the special areas whose colour-code is its own
    # (e.g. Arunachal Pradesh with India, Hala'ib Triangle with Sudan). Areas without a colour-code (Jammu and Kashmir, Abyei,
    # disputed islands) and Aksai Chin are separate features with a C-code and get no wall.
    feats = topojson_decode.features(topo, 'economies-color')
    m49_iso = {v['m49'].lstrip('0'): k for k, v in countries.items() if v['m49']}
    walls, cages, missing, centroids = {}, [], [], {}
    for f in feats:
        code = str(f['properties'].get('code', '')).lstrip('0')
        iso = m49_iso.get(code)
        if not iso:
            continue
        polys = []
        for rings in f['polygons']:
            ext = [equal_earth(lon, lat) for lon, lat in rings[0]]
            if len(ext) < 4:
                continue
            p = Polygon(ext).buffer(0)
            if not p.is_empty:
                polys.append(p)
        if not polys:
            missing.append(iso)
            continue
        geom = unary_union(polys)
        inset = geom.buffer(-INSET, join_style=2).simplify(SIMPLIFY)
        out = []
        for g in getattr(inset, 'geoms', [inset]):
            if g.is_empty or g.geom_type != 'Polygon' or g.area < MIN_RING_AREA:
                continue
            out.append([round(c, 5) for xy in g.exterior.coords for c in xy])
        if not out:
            # small state: symbolic circular cage around the largest part
            big = max(getattr(geom, 'geoms', [geom]), key=lambda g: g.area)
            c = big.centroid
            ring = Point(c.x, c.y).buffer(CAGE_R, 8).exterior.coords
            out = [[round(v, 5) for xy in ring for v in xy]]
            cages.append(iso)
        walls[iso] = out
        # lon/lat label point of the largest part (fallback when meta.json has no coords)
        ll_polys = [Polygon(r[0]).buffer(0) for r in f['polygons'] if len(r[0]) >= 4]
        if ll_polys:
            rp = max(ll_polys, key=lambda g: g.area).representative_point()
            lon = (rp.x + GEO_LON_OFFSET + 180) % 360 - 180      # map frame -> real longitude
            centroids[iso] = [round(lon, 3), round(rp.y, 3)]
    return walls, {'countries': len(walls), 'cages': cages, 'no_geometry': missing}, centroids


if __name__ == '__main__':
    sys.exit(main())
