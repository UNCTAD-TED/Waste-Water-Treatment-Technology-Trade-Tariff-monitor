"""Independent audit of the dashboard's headline figures.

Recomputes the figures the story and the Methodology state, from the raw inputs only (data/raw and the UNCTAD classification), following the
definitions in docs/METHODOLOGY.md. It does NOT import or reuse scripts/process_wwt.py, so an error in the pipeline shows up as a difference.
It compares with scripts/validation.json (the pipeline's own figures, which qa/interact.mjs checks against the app).

Usage:  python scripts/audit_figures.py        (exit 1 if a figure differs by more than its tolerance)
"""
import csv
import json
import os
import sys

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RAW = os.path.join(REPO, 'data', 'raw')
PUB = os.path.join(REPO, 'public', 'data')
HS = ['841350', '841370', '841391', '841440', '841480', '841490', '842121', '842199', '841989', '847982',
      '853710', '902610', '902620', '902730', '902789', '902790']
CODE_FIX = {251: 250, 579: 578, 699: 356, 757: 756, 842: 840, 490: 158}     # METHODOLOGY section 2
Y0, Y1 = 2010, 2024
PP_YEARS, FIRST_YEARS = (2022, 2023, 2024), (2010, 2011, 2012)     # imports per person: yearly averages (METHODOLOGY section 4)
PARTS, MACHINES = ['841391', '841490', '842199'], ['841350', '841370', '841440', '841480', '842121']
MONITORING = ['853710', '902610', '902620', '902730', '902789', '902790']

rows = []          # (figure, audit, pipeline, tolerance)

# Data corrections (docs/METHODOLOGY.md, "Data corrections"), restated here from the Methodology, not imported from the pipeline
SERBIA_WITS = 891                       # WITS reports Serbia's tariff under this code only
NO_OWN_TARIFF = {'MYT'}                 # Mayotte: a 2013 schedule from before it entered the EU customs territory
MIN_TARIFF_YEAR = 2015                  # older MFN schedules are left out of every comparison and estimate
DROP_CELLS = [(364, 626, '841391', 2013), (140, 796, '842121', 2024)]      # (importer reporting, partner, HS, year): import cells
FORMER_SUDAN, SUDAN = 736, 729          # 2010-2011: Sudan's former code
PRK_EXPORTS_FROM = 2018                 # no exports from the Democratic People's Republic of Korea from this year
SHIP_REGISTRIES = {'MHL', 'LBR'}        # left out of imports per person
NEITHER_SHARE = 0.2                     # a supplier of at least a fifth of imports that does not report either


def check(name, audit, pipeline, tol=0.0, rel=0.0):
    """`rel`: relative tolerance for figures the pipeline rounds (trade to whole USD per HS code, need to 0.1 point)."""
    rows.append((name, audit, pipeline, max(tol, abs(pipeline or 0) * rel)))


# ── Codes: M49 -> ISO3 from the UN names file (the pipeline uses pycountry) ─────────────────────────
with open(os.path.join(RAW, 'un_m49_names.csv'), encoding='utf-8') as f:
    m49 = {int(r['M49']): r['ISO3'] for r in csv.DictReader(f)}
m49[158] = 'TWN'


def iso(code):
    return m49.get(CODE_FIX.get(int(code), int(code)))


# ── Water (JMP), population (WPP), classification ───────────────────────────────────────────────────
jmp = pd.read_csv(os.path.join(RAW, 'who_unicef_jmp_drinking_water.csv'))
jmp = jmp[(jmp.IsLatestYear == True) & (jmp.Dim1 == 'Total')]       # noqa: E712
need = {r.SpatialDimValueCode: 100 - r.FactValueNumeric for r in jmp.itertuples()}
wpp = pd.read_csv(os.path.join(RAW, 'wpp2024_population.csv'))
pop = {r.ISO3: r.PopTotal * 1000 for r in wpp[wpp.Year == Y1].itertuples()}
cls = json.load(open(os.path.join(PUB, 'country_classification.json'), encoding='utf-8'))
ldc_unctad = set(cls['development']['1610']['countries'])

# ── Tariffs (WITS MFN): simple mean of the HS6 simple averages that have a rate ─────────────────────
tf = pd.read_csv(os.path.join(RAW, 'wits_tariffs_wwt.csv'), encoding='latin-1', dtype={'Product': str})
tf = tf[(tf.DutyType == 'MFN') & tf.Product.isin(HS)].rename(columns={'Simple Average': 'sa', 'Tariff Year': 'ty'})
tf = tf.assign(iso=tf.Reporter.map(lambda c: 'SRB' if c == SERBIA_WITS else iso(c))).dropna(subset=['iso'])
tf = tf[~tf.iso.isin(NO_OWN_TARIFF)]
rate = {}          # iso -> {hs: rate}
year = {}
for r in tf.itertuples():
    if pd.notna(r.sa):
        rate.setdefault(r.iso, {})[r.Product] = float(r.sa)
    year[r.iso] = max(year.get(r.iso, 0), int(r.ty))
too_old = sorted(k for k, y in year.items() if y < MIN_TARIFF_YEAR)
for k in too_old:
    rate.pop(k, None); year.pop(k, None)
print(f'  [info] MFN schedules older than {MIN_TARIFF_YEAR} left out: {", ".join(too_old)}; Serbia from WITS code {SERBIA_WITS}: {"SRB" in rate}')
tariff = {k: float(np.mean(list(v.values()))) for k, v in rate.items() if v}

# ── Trade 2024 and 2010: importer-reported preferred, the exporter's report as the mirror ───────────
tr = pd.read_csv(os.path.join(RAW, 'comtrade_wwt.csv.gz'), encoding='utf-8-sig', dtype={'HS_Code': str},
                 usecols=['Reporter_Code', 'EU', 'LDC', 'Partner_Code', 'HS_Code', 'Indicator', *[str(y) for y in range(Y0, Y1 + 1)]], low_memory=False)
eu_members = {iso(c) for c in tr[tr.EU == 'Y'].Reporter_Code.unique()} - {None}
ldc_flag = {iso(c) for c in tr[tr.LDC == 'Y'].Reporter_Code.unique()} - {None}
for rep_, par_, hs_, y_ in DROP_CELLS:
    tr.loc[(tr.Reporter_Code == rep_) & (tr.Partner_Code == par_) & (tr.HS_Code == hs_) & (tr.Indicator == 'Import Value (USD)'), str(y_)] = np.nan
tr.loc[tr.Reporter_Code == FORMER_SUDAN, 'Reporter_Code'] = SUDAN
tr.loc[tr.Partner_Code == FORMER_SUDAN, 'Partner_Code'] = SUDAN
tr = tr[(tr.Partner_Code != 0)]
tr = tr[tr.HS_Code.isin(HS)].assign(rep=lambda d: d.Reporter_Code.map(iso), par=lambda d: d.Partner_Code.map(iso)).dropna(subset=['rep', 'par'])
tr = tr[tr.rep != tr.par]
reported = {(ind, y): set(tr.rep[(tr.Indicator == ind) & tr[str(y)].notna()]) for ind in ('Import Value (USD)', 'Export Value (USD)') for y in range(Y0, Y1 + 1)}


def flows(y):
    y = str(y)
    imp = tr[tr.Indicator == 'Import Value (USD)'].rename(columns={'rep': 'imp', 'par': 'exp'})[['exp', 'imp', 'HS_Code', y]].rename(columns={y: 'vi'})
    exp = tr[tr.Indicator == 'Export Value (USD)'].rename(columns={'rep': 'exp', 'par': 'imp'})[['exp', 'imp', 'HS_Code', y]].rename(columns={y: 've'})
    imp = imp.groupby(['exp', 'imp', 'HS_Code'], as_index=False).vi.sum()
    exp = exp.groupby(['exp', 'imp', 'HS_Code'], as_index=False).ve.sum()
    m = imp.merge(exp, on=['exp', 'imp', 'HS_Code'], how='outer')
    m['v'] = m.vi.where(m.vi.notna() & (m.vi > 0), m.ve)
    m['mirror'] = ~(m.vi.notna() & (m.vi > 0))
    m = m[m.v > 0]
    if int(y) >= PRK_EXPORTS_FROM:
        m = m[m.exp != 'PRK']
    return m


f24, f10 = flows(Y1), flows(Y0)
world = f24.v.sum()
check('world imports 2024, USD', world, json.load(open(os.path.join(HERE, 'validation.json')))['world_total_by_year']['2024'], rel=1e-6)
V = json.load(open(os.path.join(HERE, 'validation.json'), encoding='utf-8'))

# ── Duties 2024 (MFN): value x the importer's rate; a missing HS rate -> the importer's mean; intra-EU duty-free ──
def importer_rates(i):
    r = rate.get(i)
    if not r:
        return None
    m = float(np.mean(list(r.values())))
    return {h: r.get(h, m) for h in HS}


R = {i: importer_rates(i) for i in rate}
f24 = f24.assign(has=f24.imp.map(lambda i: R.get(i) is not None))
f24['r'] = [R[i][h] if R.get(i) else np.nan for i, h in zip(f24.imp, f24.HS_Code)]
f24['duty'] = np.where(f24.exp.isin(eu_members) & f24.imp.isin(eu_members), 0.0, f24.v * f24.r / 100)
duty_by_imp = f24.groupby('imp').duty.sum()
valued = f24[f24.has]
q3 = float(np.quantile(list(need.values()), 0.75))
q1 = float(np.quantile(list(need.values()), 0.25))
high = {i for i, w in need.items() if w >= q3}
low = {i for i, w in need.items() if w <= q1}
check('MFN duties 2024, total USD', duty_by_imp.sum(), V['duty_2024_MFN']['total'], rel=1e-6)
check('MFN duties 2024, highest-need importers USD', duty_by_imp[duty_by_imp.index.isin(high)].sum(), V['duty_2024_MFN']['high_need_importers'], rel=1e-6)
check('highest-need cut-off (Q3 of 158), %', q3, V['duty_2024_MFN']['q3_need'], 0.02)
check('economies with a JMP estimate', len(need), V['water_countries'])

# ── Units: the EU counts once (need population-weighted, tariff = the members' mean) ────────────────
def units(tar):
    pts, eu_t, eu_w = [], [], []
    for k, w in need.items():
        if k not in tar:
            continue
        if k in eu_members:
            eu_t.append(tar[k])
            if k in pop:
                eu_w.append((pop[k], w))
        else:
            pts.append((k, w, tar[k]))
    if eu_t and eu_w:
        pts.append(('EU', sum(p * w for p, w in eu_w) / sum(p for p, _ in eu_w), float(np.mean(eu_t))))
    return pd.DataFrame(pts, columns=['iso', 'need', 'tariff'])


def quarters(df):
    q1_, q3_ = np.quantile(df.need, 0.25), np.quantile(df.need, 0.75)           # linear, as d3.quantile; <= Q1, >= Q3 (the app)
    return df[df.need <= q1_].tariff.median(), df[df.need >= q3_].tariff.median(), len(df[df.need <= q1_]), len(df[df.need >= q3_])


U = units({k: round(v, 2) for k, v in tariff.items()})          # the pipeline rounds each economy to 2 decimals
lo, hi, nlo, nhi = quarters(U)
check('units with need and tariff (EU once)', len(U), V['need_tariff_n'])
check('median MFN tariff, best-access quarter, %', lo, V['need_quartile_median_tariff'][0], 0.006)
check('median MFN tariff, highest-need quarter, %', hi, V['need_quartile_median_tariff'][3], 0.006)
check('ratio highest / best', hi / lo, V['tariff_gap_sensitivity']['eu_once']['gap'], 0.01)
U['q'] = pd.qcut(U.need, 4, labels=False)
check('Q4 median by pandas qcut (the pipeline) %', U[U.q == 3].tariff.median(), V['need_quartile_median_tariff'][3], 0.006)
check('Spearman need~tariff', U[['need', 'tariff']].corr(method='spearman').iloc[0, 1], V['need_tariff_spearman'], 0.001)
print(f'  [info] quarter sizes by the app rule: best access {nlo} economies, highest need {nhi} (of {len(U)}); the "40 highest-need" is another set (Q3 of 158)')

# median economy (the colour centre) and people
all_units = units({k: round(v, 2) for k, v in tariff.items()})       # economies with need only (water)
others = [v for k, v in tariff.items() if k not in eu_members]
eu_t = [tariff[k] for k in eu_members if k in tariff]
med_all = float(np.median([round(v, 2) for v in others] + [round(np.mean([round(tariff[k], 2) for k in eu_members if k in tariff]), 2)]))
check('median economy tariff (EU once), %', med_all, V['people_without_2024']['median_tariff_eu_once'], 0.006)
without = {k: pop[k] * w / 100 for k, w in need.items() if k in pop}
pw = V['people_without_2024']
check('people without safe water (158 economies)', sum(without.values()), pw['total'], rel=5e-4)
check('  ...in the highest-need economies', sum(v for k, v in without.items() if k in high), pw['high_need'], rel=5e-4)
with_t = [k for k in without if k in tariff]
above = [k for k in with_t if round(tariff[k], 2) > pw['median_tariff_eu_once']]
check('  ...where the tariff is above the median, share of those with a tariff', sum(without[k] for k in above) / sum(without[k] for k in with_t), pw['above_median_tariff'] / pw['with_tariff'], 2e-4)
top2 = sum(sorted((without[k] for k in above), reverse=True)[:2]) / sum(without[k] for k in above)
print(f'  [info] two largest of those above the median account for {top2:.1%} (story says 40%)')
check('  ...in high need AND high tariff (26 of 38 group), people', sum(without[k] for k in above if k in high), pw['high_need_high_tariff'], rel=5e-4)

# imports per person, medians (EU members of a group counted as one)
imp24 = f24.groupby('imp').v.sum()
imp10 = f10.groupby('imp').v.sum()
# imports per person: the yearly average of 2022-2024 (a year without trade = 0) ÷ the 2024 population; growth: against 2010-2012
def imp_avg(years):
    return pd.concat([flows(y).groupby('imp').v.sum() for y in years], axis=1).fillna(0).sum(axis=1) / len(years)


imp_pp, imp_first = imp_avg(PP_YEARS), imp_avg(FIRST_YEARS)
# Imports per person: the years in which neither the importer nor a supplier of a fifth of its imports (in the last year it reported)
# reported are left out of its average; the open ship registries have none
_fl = {y: flows(y) for y in range(Y0, Y1 + 1)}
neither = {}
for y in PP_YEARS:
    for i_ in set(_fl[y].imp) | {k for yy in range(Y0, y) for k in _fl[yy].imp}:
        if i_ in reported[('Import Value (USD)', y)]:
            continue
        ref = next((yy for yy in range(y - 1, Y0 - 1, -1) if i_ in reported[('Import Value (USD)', yy)]), None)
        if ref is None:
            continue
        g_ = _fl[ref][_fl[ref].imp == i_].groupby('exp').v.sum()
        if g_.sum() > 0 and any(s >= NEITHER_SHARE and e not in reported[('Export Value (USD)', y)] for e, s in (g_ / g_.sum()).items()):
            neither.setdefault(i_, []).append(y)
print('  [info] importer-years left out of imports per person (neither side reported): ' + ', '.join(f'{k} {v}' for k, v in sorted(neither.items())))
check('importers with a year left out of imports per person (neither side reported)', len(neither), len(V['data_corrections']['incomplete_ppyears']))
_by = {y: _fl[y].groupby('imp').v.sum() for y in PP_YEARS}
imp_ppc = pd.Series({k: sum(_by[y].get(k, 0) for y in PP_YEARS if y not in neither.get(k, [])) / (len(PP_YEARS) - len(neither.get(k, [])))
                    for k in imp_pp.index if k not in SHIP_REGISTRIES and len(neither.get(k, [])) < len(PP_YEARS)})


def pp_median(isos):
    vals, ev, ep = [], 0.0, 0
    for k in isos:
        v = imp_ppc.get(k, 0)
        if k not in pop or v <= 0:
            continue
        if k in eu_members:
            ev += v; ep += pop[k]
        else:
            vals.append(v / pop[k])
    if ep:
        vals.append(ev / ep)
    return float(np.median(vals)), len(vals)


# The UN list of least developed countries (OHRLLS, 44; Bangladesh, Lao PDR and Nepal are due to leave it on 24 November 2026): hard-coded,
# so that the flags in countries.json (UNCTAD's list + Comtrade's flag + Tuvalu) are checked against the UN's own list.
UN_LDC = set('AFG AGO BGD BEN BFA BDI KHM CAF TCD COM COD DJI ERI ETH GMB GIN GNB HTI KIR LAO LSO LBR MDG MWI MLI MRT MOZ MMR NPL NER RWA SEN SLE SLB SOM SSD SDN TZA TLS TGO TUV UGA YEM ZMB'.split())
ldc_all = UN_LDC
flagged = {k for k, v in json.load(open(os.path.join(PUB, 'countries.json'), encoding='utf-8')).items() if v['ldc']}
check('economies flagged LDC in countries.json that are not on the UN list', len(flagged - UN_LDC), 0)
check('UN-list LDCs not flagged in countries.json', len(UN_LDC - flagged), 0)
P = V['imports_per_person_2024']
for nm, isos, key in (('best access', low, 'best_access'), ('world', set(imp_pp.index), 'world'), ('highest need', high, 'high_need'), ('LDCs', ldc_all, 'ldc')):
    m_, n_ = pp_median(isos)
    check(f'imports per person, median, {nm}, USD', m_, P[key]['median'], 0.001)
    check(f'  economies in that median ({nm})', n_, P[key]['n'])
gro = lambda isos, s: sum(s.get(k, 0) for k in isos)       # noqa: E731
check('imports growth 2010-2012 to 2022-2024 (yearly averages), highest need (x)', gro(high, imp_pp) / gro(high, imp_first), P['growth_since_2010']['high_need'], 0.002)
check('  ...world (x)', imp_pp.sum() / imp_first.sum(), P['growth_since_2010']['world'], 0.002)
big = sorted(high, key=lambda k: -imp_pp.get(k, 0))
check('  ...without the two largest importers (x)', gro(big[2:], imp_pp) / gro(big[2:], imp_first), P['growth_since_2010']['high_need_without_top2'], 0.002)
check('highest-need imports going to the two largest importers, share', gro(big[:2], imp_pp) / gro(high, imp_pp), P['growth_since_2010']['high_need_top2_share'], 0.002)

# duties per $100 by group and the story's shares
tot_v = valued.groupby('imp').v.sum()


def per100(isos):
    d = duty_by_imp[duty_by_imp.index.isin(isos)].sum(); v = tot_v[tot_v.index.isin(isos)].sum()
    return d / v * 100


print(f'  [info] duties per $100 imported: world {per100(set(tot_v.index)):.2f}, highest need {per100(high):.2f}, best access {per100(low):.2f}, LDCs {per100(ldc_all):.2f}')
print(f'  [info] highest-need share of imports {tot_v[tot_v.index.isin(high)].sum() / tot_v.sum():.1%}, of duties {duty_by_imp[duty_by_imp.index.isin(high)].sum() / duty_by_imp.sum():.1%}')
print(f'  [info] "would pay less at the best-access rate": ${tot_v[tot_v.index.isin(high)].sum() * (per100(high) - per100(low)) / 100 / 1e6:.0f}M')
by_hs = (f24.groupby('HS_Code').v.sum() / world).sort_values(ascending=False)
print('  [info] 2024 trade by HS6 (share): ' + ', '.join(f'{h} {v:.1%}' for h, v in by_hs.head(6).items()))
print(f'  [info] share of 2024 trade in monitoring & control: {f24[f24.HS_Code.isin(MONITORING)].v.sum() / world:.1%}')
print(f'  [info] tariff years of the {len(year)} reporters: ' + ', '.join(f'{y}:{n}' for y, n in sorted(pd.Series(year).value_counts().items())))
print(f'  [info] mirror share of 2024 value: {f24.v[f24.mirror].sum() / world:.1%} (importer-reported {1 - f24.v[f24.mirror].sum() / world:.1%})')


# ── Trade flows (added 2026-12-08): supplier concentration, "What the data say", the duties exports face ────────────
# Definitions: docs/EXPERIMENTAL_ECONOMICS.md and the Methodology (Terms). Recomputed from the raw trade and tariffs above.
# The EU is one supplier and one importer (extra-EU imports): members merged on both sides, trade between members dropped
eu_u = lambda s: s.where(~s.isin(eu_members), 'EU')      # noqa: E731
pair = f24.assign(exp=eu_u(f24.exp), imp=eu_u(f24.imp))
pair = pair[~((pair.exp == 'EU') & (pair.imp == 'EU'))].groupby(['exp', 'imp']).v.sum().reset_index()
tot_imp = pair.groupby('imp').v.sum()
shares = pair.assign(s=pair.v / pair.imp.map(tot_imp))
measured = tot_imp[tot_imp >= 1e6].index
hhi = shares[shares.imp.isin(measured)].groupby('imp').s.apply(lambda s: float((s ** 2).sum()))
top_share = shares[shares.imp.isin(measured)].groupby('imp').s.max()
H = V['hhi_2024']
check('supplier concentration (HHI): importers measured', len(hhi), H['economies'])
check('  median HHI', float(np.median(hhi)), H['median'], 0.0001)
bands = [int(((hhi >= lo_) & (hhi < hi_)).sum()) for lo_, hi_ in ((0, .15), (.15, .25), (.25, .5), (.5, 9))]
for k, (b_, p_) in enumerate(zip(bands, H['bands'])):
    check(f'  HHI band {k + 1} (economies)', b_, p_)
# developed economies: UNCTAD's list, and for the territories it leaves out the UN M49 'developed regions' (as the pipeline)
developed = set(cls['development']['1500']['countries']) | set('AND FRO GIB IMN LIE MCO SMR VAT BMU SPM CCK CXR HMD NFK'.split())
ph = pair[pair.imp.isin(high)]
F = V['flows_facts_2024']
check('highest-need imports from developing economies, share', ph[~ph.exp.isin(developed | {'EU'})].v.sum() / ph.v.sum(), F['south_share'], 0.0001)
check('  the EU as an importer: its value (= each member\'s)', hhi['EU'], H['eu_value'], 0.0001)
by_sup = ph.groupby('exp').v.sum().sort_values(ascending=False)
check(f'  ...from the largest supplier ({by_sup.index[0]}), share', by_sup.iloc[0] / ph.v.sum(), F['top_share'], 0.0001)
hm = [i for i in high if i in hhi.index]
check('  highest-need economies with an HHI', len(hm), F['with_hhi'])
check('  ...buying over half from one supplier', int((top_share[hm] > 0.5).sum()), F['over_half_one_supplier'])
check('  ...their median HHI', float(np.median(hhi[hm])), F['median_hhi'], 0.0001)
# Trade flows' routes and imports from the importer's own region (added 2026-12-08): the five regions of UNCTAD's classification; the small states and
# territories it leaves out take their region from countries.json (the pipeline's M49 continent), their share of value printed below
reg_of = {i: r['name'] for r in cls['regions'].values() if r['code'] in ('5100', '5200', '5300', '5400', '5500') for i in r['countries']}
cj = json.load(open(os.path.join(PUB, 'countries.json'), encoding='utf-8'))
fallback = {i for i in set(f24.exp) | set(f24.imp) if i not in reg_of}
reg_of.update({i: cj.get(i, {}).get('region') for i in fallback})
rr = f24[(f24.exp != 'ATA') & (f24.imp != 'ATA')]          # Antarctica (bunkers, expeditions) is no economy: the pipeline leaves it out
rr = rr.assign(re=rr.exp.map(reg_of), ri=rr.imp.map(reg_of))
rr = rr.assign(within=rr.re.notna() & (rr.re == rr.ri))
WR = V['within_region_2024']
check('imports from the importer\'s own region, world share', rr[rr.within].v.sum() / world, WR['world'], 0.0001)
for r_ in ('Africa', 'Americas', 'Asia', 'Europe', 'Oceania'):
    m_ = rr[rr.ri == r_]
    check(f'  ...{r_}', m_[m_.within].v.sum() / m_.v.sum(), WR['regions'][r_], 0.0001)
routes = rr.groupby(['exp', 'imp']).agg(v=('v', 'sum'), within=('within', 'first'), re=('re', 'first')).sort_values('v', ascending=False)
routes = routes[routes.v > 0]
side = lambda i: 'north' if i in developed else 'south'      # noqa: E731  UNCTAD's developed economies (the classification file)
routes['cat'] = [f'{side(e)}-{side(i)}' for e, i in routes.index]
check('routes (exporter-importer pairs) 2024, value of $1 or more once rounded to whole USD per HS code', int((rr.v.round().groupby([rr.exp, rr.imp]).sum() > 0).sum()), WR['routes'])
for n_ in (20, 50, 100):
    check(f'  the {n_} largest: share of world value', routes.v.iloc[:n_].sum() / world, WR['top'][str(n_)]['share'], 0.0001)
    for c_, k_ in routes.cat.iloc[:n_].value_counts().reindex(list(WR['top'][str(n_)]['by_development']), fill_value=0).items():
        check(f'  the {n_} largest: {c_}', int(k_), WR['top'][str(n_)]['by_development'][c_])
for r_ in ('Africa', 'Americas', 'Asia', 'Europe', 'Oceania'):     # what a region's map draws the largest of: both ends in the region
    check(f'  routes inside {r_} (exporter and importer both in it)', int((routes.within & (routes.re == r_)).sum()), WR['region_routes'][r_])
print(f'  [info] region from countries.json for {len(fallback)} small economies outside UNCTAD\'s regions: '
      f'{rr[rr.exp.isin(fallback) | rr.imp.isin(fallback)].v.sum() / world:.2%} of 2024 value')
fv = f24[f24.has].groupby('exp').agg(v=('v', 'sum'), d=('duty', 'sum'))
fv = fv[fv.v >= 1e6]
faced = fv.d / fv.v * 100
check('duties exports face: exporters measured', len(faced), V['faced_2024']['exporters'])
check('  median exporter, USD per $100', float(np.median(faced)), V['faced_2024']['median'], 0.0001)

# ── MFN on the 16 goods against the economy's MFN average on all goods (WDI TM.TAX.MRCH.SM.FN.ZS) ───────────────────
# The same year as the economy's rates, else the nearest within two years (the earlier on a tie); EU members take the EU's (EUU);
# the EU counts once (its members' differences, identical, averaged)
wdi = pd.read_csv(os.path.join(RAW, 'wdi_mfn_all_goods.csv'))
wdi_s = {k: dict(zip(g.year.astype(int), g.mfn_all_pct.astype(float))) for k, g in wdi.groupby('iso3')}
diff, eu_d, unpaired = {}, [], 0
for k, t in tariff.items():
    s = wdi_s.get('EUU' if k in eu_members else k, {})
    cand = sorted((abs(y - year[k]), y) for y in s if abs(y - year[k]) <= 2)
    if not cand:
        unpaired += 1
        continue
    d = t - s[cand[0][1]]
    if k in eu_members:
        eu_d.append(d)
    else:
        diff[k] = d
if eu_d:
    diff['EU'] = float(np.mean(eu_d))
dvals = np.array(list(diff.values()))
MV = V['mfn_vs_all_goods']
check('MFN vs all goods: economies with both (the EU once)', len(diff), MV['units'])
check('  ...the 16 goods taxed above their own all-goods average', int((np.round(dvals, 1) > 0).sum()), MV['above'])
check('  ...below it', int((np.round(dvals, 1) < 0).sum()), MV['below'])
check('  median difference, points', float(np.median(dvals)), MV['difference_pp']['median'], 0.01)
r1 = np.round(dvals, 1)          # the Tariffs map against all goods: bands on the difference rounded to one decimal (EU once)
aud_bands = [int((r1 < -10).sum()), int(((r1 >= -10) & (r1 < -5)).sum()), int(((r1 >= -5) & (r1 < -0.5)).sum()),
             int((np.abs(r1) <= 0.5).sum()), int(((r1 > 0.5) & (r1 < 5)).sum()), int((r1 >= 5).sum())]
for k_, (a_, p_) in enumerate(zip(aud_bands, MV.get('bands', [None] * 6))):
    check(f'  Tariffs map against all goods, band {k_ + 1} (economies)', a_, p_)
check('  the EU, points', diff.get('EU'), MV['eu'], 0.01)
check('  economies with MFN rates and no all-goods average within two years', unpaired, MV['pairing']['none'])

# ── Numbers quoted in docs/METHODOLOGY.md section 5 (the EU) and 3c ─────────────────────────────────
eu_pts = U[U.iso == 'EU'].iloc[0]
check('METHODOLOGY: the EU common tariff on these goods, %', eu_pts.tariff, 1.23, 0.006)
check('METHODOLOGY: EU need (population-weighted), %', eu_pts.need, 2.8, 0.05)
tar2 = {k: round(v, 2) for k, v in tariff.items()}
check('METHODOLOGY: median economy with the EU counted member by member, %', float(np.median(list(tar2.values()))), 3.50, 0.006)     # 3.53% before the data corrections
sep = pd.DataFrame([(k, need[k], tar2[k]) for k in need if k in tar2], columns=['iso', 'need', 'tariff'])
q1s = np.quantile(sep.need, 0.25)
best = sep[sep.need <= q1s]
check('METHODOLOGY: places in the best-access quarter, EU members one by one', len(best), 34)
check('METHODOLOGY: ...of which EU members', int(best.iso.isin(eu_members).sum()), 19)
check('METHODOLOGY: economies with the EU members one by one', len(sep), V['tariff_gap_sensitivity']['eu_members_separately']['n'])
check('METHODOLOGY: LDCs counted (UN list of 44)', len(ldc_all), 44)
check('METHODOLOGY: share of all-year value importer-reported', V['share_importer_reported'], 0.974, 0.0006)

# ── Report ──────────────────────────────────────────────────────────────────────────────────────────
bad = 0
print(f"{'figure':<84}{'audit':>18}{'pipeline':>18}  ok")
for name, a, p, tol in rows:
    if p is None:
        print(f'{name:<84}{a:>18.4f}{"-":>18}')
        continue
    ok = abs(a - p) <= max(tol, 1e-9)
    bad += not ok
    print(f'{name:<84}{a:>18,.4f}{p:>18,.4f}  {"ok" if ok else "DIFFERENT"}')
print('\nall figures agree' if not bad else f'\n{bad} figure(s) differ')
sys.exit(1 if bad else 0)
