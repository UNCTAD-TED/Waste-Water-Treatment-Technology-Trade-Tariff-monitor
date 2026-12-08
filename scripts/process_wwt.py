"""
UNCTAD WWT dashboard — data pipeline.

Inputs  (all inside this repository, see data/raw/README.md):
  data/raw/comtrade_wwt.csv.gz                  bilateral trade, 16 HS6 codes, 2010-2024 (scripts/extract_comtrade.py)
  data/raw/wits_tariffs_wwt.csv                 WITS tariffs (MFN / AHS / BND), latest year per reporter
  data/raw/who_unicef_jmp_drinking_water.csv    WHO/UNICEF JMP, % using safely managed drinking water
  data/raw/wpp2024_population.csv               UN World Population Prospects 2024, total population (scripts/extract_wpp.py)
  data/raw/un_m49_names.csv                     official UN names, UNSD M49 standard (scripts/extract_m49.py)
  data/raw/meta.json                            ISO3 names + label coordinates
  public/data/country_classification.json       UNCTAD regions & development status (also read by the app)
  scripts/m49_regions.py                        UNSD M49 continents for the economies UNCTAD's classification leaves without a region
  public/assets/worldmap-economies-4326.topo.json  UN map (wall geometry; also drawn by the app)

Outputs (public/data/):
  countries.json  {iso3: {m49, name, coords, region, dev, ldc, sids, eu, pop}}  (pop = 2024 population, people; absent if WPP has none)
  products.json   HS codes, descriptions, technology groups
  tariffs.json    {iso3: {MFN: {year, r: [16 rates|null]}, AHS: {...}}}
  water.json      {iso3: {without, urban, rural, year}}
  flows/YYYY.json [[exp, imp, [16 values USD]], ...]  (importer-reported preferred, exporter mirror fallback)
  trend.json      {iso3: [imports, exports]} totals over all partners, flat year-major [year_index*16 + hs_index]
                  (lets the country panel draw its 2010-2024 trend without loading every flows/YYYY.json)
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
from m49_regions import FALLBACK_REGION, LDC_EXTRA, LLDC, M49_DEVELOPED  # local helper (scripts/m49_regions.py)
from shapely.geometry import Polygon, MultiPolygon, Point
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RAW = os.path.join(REPO, 'data', 'raw')
PUBLIC = os.path.join(REPO, 'public')
OUT = os.path.join(PUBLIC, 'data')
os.makedirs(os.path.join(OUT, 'flows'), exist_ok=True)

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
    tr = tr.assign(rep=tr.Reporter_Code.map(m49_to_iso3), par=tr.Partner_Code.map(m49_to_iso3))
    tr = tr.dropna(subset=['rep', 'par'])
    tr = tr[tr.rep != tr.par]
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
    report['trade_rows'] = int(len(m))
    report['share_importer_reported'] = round(float((m.v * m.src).sum() / m.v.sum()), 4)
    # Per importer, latest year: the share of its imports known only from the exporters' reports (mirror, FOB).
    # High where an economy reports little to Comtrade, so its figures are less certain (the profile says so).
    ml = m[m.year == str(YEARS[-1])]
    ml = ml.assign(mv=ml.v.where(~ml.src, 0)).groupby('imp')[['v', 'mv']].sum()
    mirror = {iso: round(float(r.mv / r.v), 3) for iso, r in ml.iterrows() if r.v > 0}

    active = set(m.exp) | set(m.imp)
    flow_sizes = {}
    year_totals = {}
    trend = {}   # iso3 -> [imports, exports], each flat year-major: [(year_index * len(HS)) + hs_index]

    def trend_rec(iso):
        if iso not in trend:   # (setdefault would build the zero lists on every call)
            trend[iso] = [[0] * (len(YEARS) * len(HS)) for _ in range(2)]
        return trend[iso]

    for y, g in m.groupby('year'):
        g = g.assign(i=g.HS_Code.map(HS_IDX))
        g = g.dropna(subset=['i'])
        out = []
        y0 = YEARS.index(int(y)) * len(HS)
        for (e, i_), gg in g.groupby(['exp', 'imp']):
            vals = [0] * len(HS)
            for idx, v in zip(gg.i, gg.v):
                vals[int(idx)] += int(round(v))
            out.append([e, i_, vals])
            for k, v in enumerate(vals):
                if v:
                    trend_rec(i_)[0][y0 + k] += v
                    trend_rec(e)[1][y0 + k] += v
        flow_sizes[y] = dump(f'flows/{y}.json', out)
        year_totals[y] = int(g.v.sum())
    dump('trend.json', {iso: trend[iso] for iso in sorted(trend)})
    report['flow_file_kb'] = {k: round(v / 1024) for k, v in flow_sizes.items()}
    report['world_total_by_year'] = year_totals

    # ── Tariffs ──────────────────────────────────────────────────────────────
    print('reading tariffs ...')
    tf = pd.read_csv(os.path.join(RAW, 'wits_tariffs_wwt.csv'), encoding='latin-1', dtype={'Product': str})
    tf = tf[tf.DutyType.isin(['MFN', 'AHS'])]
    tf = tf.assign(iso=tf.Reporter.map(m49_to_iso3)).dropna(subset=['iso'])
    tariffs = {}
    for (iso, dt), g in tf.groupby(['iso', 'DutyType']):
        rates = [None] * len(HS)
        for p, v in zip(g.Product, g['Simple Average']):
            if p in HS_IDX and pd.notna(v):
                rates[HS_IDX[p]] = round(float(v), 2)
        tariffs.setdefault(iso, {})[dt] = {'year': int(g['Tariff Year'].max()), 'r': rates}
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
            'ldc': iso in ldcs or ldc_flag, 'sids': sids, 'eu': iso in eu_members, 'lldc': iso in LLDC,
        }
        subs = sorted((sub_names[r] for r in regs if r in sub_names), key=lambda x: -x[1])
        if subs:
            countries[iso]['sub'] = subs[0][0]
        if iso in pop:
            countries[iso]['pop'] = pop[iso]
        if iso in mirror:
            countries[iso]['mirror'] = mirror[iso]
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
    import numpy as np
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

    # Imports per person (the story's equipment chapter; must match src/data.js perPersonMedian): imports of the 16 goods
    # from all partners in the latest year ÷ UN population. An economy whose trade is recorded under a partner's reports no
    # imports and is left out. The median across a group, the EU's members in the group counted as one (their imports ÷
    # their population). Groups: the best-access and highest-need quarters (all economies with a JMP estimate), every economy
    # with trade, the LDCs. Growth: imports in the latest year ÷ the first, with the two largest importers' share disclosed.
    def imports(iso, yi):
        r = trend.get(iso)
        return sum(r[0][yi * len(HS):(yi + 1) * len(HS)]) if r else 0
    yl = len(YEARS) - 1

    def pp_median(isos):
        vals, ev, ep = [], 0.0, 0
        for k in isos:
            v = imports(k, yl)
            if k not in pop or v <= 0:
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
    big = sorted(high_need, key=lambda k: -imports(k, yl))
    def grow(isos):
        return round(sum(imports(k, yl) for k in isos) / sum(imports(k, 0) for k in isos), 3)
    report['imports_per_person_2024'] = {
        'best_access': pp_median(best), 'world': pp_median(trend), 'high_need': pp_median(high_need),
        'ldc': pp_median([k for k in countries if countries[k]['ldc']]),
        'growth_since_2010': {
            'world': grow(trend), 'high_need': grow(high_need), 'high_need_without_top2': grow(big[2:]),
            'high_need_top2_share': round(sum(imports(k, yl) for k in big[:2]) / sum(imports(k, yl) for k in high_need), 3),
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
    # suppliers' shares of its 2024 imports of the 16 goods (0-1); economies importing less than HHI_MIN_IMPORTS are left out.
    sup = {}
    for e, i, vals in flows24:
        v = sum(vals)
        if v > 0:
            sup.setdefault(i, []).append(v)
    hhi = {i: sum((v / sum(vs)) ** 2 for v in vs) for i, vs in sup.items() if sum(vs) >= HHI_MIN_IMPORTS}
    cuts = (0.15, 0.25, 0.5)
    hv = sorted(hhi.values())
    report['hhi_2024'] = {
        'economies': len(hhi),
        'median': round((hv[len(hv) // 2] + hv[(len(hv) - 1) // 2]) / 2, 4),
        'bands': [sum(1 for h in hv if (k == 0 or h >= cuts[k - 1]) and (k == 3 or h < cuts[k])) for k in range(4)],
        'sample': {iso: round(hhi[iso], 4) for iso in ('KEN', 'IND', 'BRA', 'RUS', 'ETH', 'DEU') if iso in hhi},
    }

    # Trade flows' "What the data say" for the highest-need economies (must match src/data.js Data.flowFacts): developing
    # economies' share of their imports, the largest supplier's, how many buy over half from one supplier (among those with an
    # HHI), their median HHI against all importers'
    high_imp = {i for i, w in water.items() if w.get('without', -1) >= q3}
    tot = south = 0.0
    sup_high = {}
    for e, i, vals in flows24:
        v = sum(vals)
        if v <= 0 or i not in high_imp:
            continue
        tot += v
        if countries.get(e, {}).get('dev', 'south') != 'north':
            south += v
        sup_high[e] = sup_high.get(e, 0.0) + v
    top_e = max(sup_high, key=sup_high.get)
    top_share = {}
    for i, vs in sup.items():
        if sum(vs) >= HHI_MIN_IMPORTS:
            top_share[i] = max(vs) / sum(vs)
    mine = sorted(hhi[i] for i in high_imp if i in hhi)
    allh = sorted(hhi.values())
    med = lambda v: (v[len(v) // 2] + v[(len(v) - 1) // 2]) / 2      # noqa: E731
    report['flows_facts_2024'] = {
        'south_share': round(south / tot, 4), 'top': top_e, 'top_share': round(sup_high[top_e] / tot, 4),
        'with_hhi': len(mine), 'over_half_one_supplier': sum(1 for i in high_imp if i in top_share and top_share[i] > 0.5),
        'median_hhi': round(med(mine), 4), 'median_hhi_all': round(med(allh), 4),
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

README = """UNCTAD - Water and wastewater treatment equipment: trade and tariffs
Data package, version {release}

How to cite: UNCTAD (2026). Wastewater Treatment Technology: Trade & Tariff Monitor. UN Trade and Development (UNCTAD), Geneva. Version {release}.

Sources: UN Comtrade (trade, 2010-2024, importer-reported with exporter mirror fallback); WITS/TRAINS (MFN simple-average
tariffs, latest year per economy); WHO/UNICEF JMP (population using safely managed drinking-water services, latest year);
UN World Population Prospects 2024 (population, 2024). Calculations: UNCTAD.

economies.csv - one row per economy
  iso3, m49, name, region            UNCTAD region; development = developed | developing
  ldc, sids, eu                      1 = least developed country / small island developing State / EU member
  population_2024                    people (UN WPP 2024, medium variant)
  without_safe_water_pct, jmp_year   % of the population without safely managed drinking water (100 - JMP share)
  people_without_safe_water          population_2024 x without_safe_water_pct / 100
  mfn_tariff_pct, tariff_year        simple average of the MFN rates of the 16 HS codes with a rate
  imports_2024_usd, exports_2024_usd the 16 goods, all partners
  est_duties_2024_mfn_usd            sum over corridors of trade value x the importer's MFN rate per HS code (intra-EU
                                     trade duty-free): an upper bound, as tariff preferences and duty exemptions are not counted
  mirror_share_imports_2024          share of imports known only from the exporters' reports (FOB)

tariffs_mfn_hs6.csv - iso3, hs6, mfn_rate_pct (WITS/TRAINS simple average of the national lines), tariff_year

products.csv - hs6, group, description

Notes: in comparisons across economies the dashboard counts the EU once (one common external tariff). Applied (AHS)
tariffs are not included until they are validated. Empty cell = no data.
"""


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
        w = water.get(iso)
        tr = trend.get(iso)
        people = c.get('pop') * w['without'] / 100 if w and c.get('pop') else None
        rows.append([iso, c['m49'], c['name'], c['region'] or '', 'developed' if c['dev'] == 'north' else 'developing',
                     int(c['ldc']), int(c['sids']), int(c['eu']), c.get('pop', ''),
                     w['without'] if w else '', w.get('year', '') if w else '', round(people) if people is not None else '',
                     round(sum(r) / len(r), 2) if r else '', t['year'] if t else '',
                     sum(tr[0][y0:y0 + n]) if tr else '', sum(tr[1][y0:y0 + n]) if tr else '',
                     round(duty_mfn[iso]) if iso in duty_mfn else '', c.get('mirror', '')])
    economies = table(['iso3', 'm49', 'name', 'region', 'development', 'ldc', 'sids', 'eu', 'population_2024',
                       'without_safe_water_pct', 'jmp_year', 'people_without_safe_water', 'mfn_tariff_pct', 'tariff_year',
                       'imports_2024_usd', 'exports_2024_usd', 'est_duties_2024_mfn_usd', 'mirror_share_imports_2024'], rows)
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
    return {'release': RELEASE, 'economies': len(rows), 'tariff_rows': len(trows), 'zip_kb': round(os.path.getsize(path) / 1024)}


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
