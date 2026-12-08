"""Experimental trade-economics indicators for the Monitor's Trade flows lens and its profiles: the size of each economy
(GDP), its total merchandise imports, and a gravity model of the trade in the 16 goods. Writes public/data/economics.json
and scripts/validation_economics.json. Run after `npm run data` (it reads the outputs of process_wwt.py).

Inputs:
  data/raw/wdi_gdp.csv                  World Bank WDI, GDP (current US$), 2010-2024   (scripts/fetch_wdi_gdp.py)
  data/raw/comtrade_total_imports.csv   UN Comtrade, total merchandise imports, 2010-2024 (scripts/fetch_comtrade_total.py)
  data/raw/ghs_ucdb_2025.csv            GHS urban centres: each economy's largest city places it for distances
  public/data/countries.json, tariffs.json, water.json, flows/2024.json   (npm run data)

Outputs (public/data/economics.json):
  years                 2010..2024 (the index of the two series below)
  gdp[iso]              GDP, current USD, one value per year (null where WDI has none)
  imports[iso]          total merchandise imports, current USD, one value per year (null where Comtrade has none)
  gravity               the model (2024, all 16 goods): method, sample, coefficients with robust standard errors, fit, the
                        tariff elasticity, and per importer [actual imports from the exporters in the sample, predicted]

The gravity model (Santos Silva and Tenreyro 2006, Poisson pseudo-maximum likelihood, PPML): for every exporter i that sold more
than $1M of the goods in 2024 and every importer j with a GDP, an MFN tariff and a place,
    X_ij = exp(a_i + b1 ln GDP_j + b2 ln distance_ij + b3 ln(1 + t_ij) + b4 same region_ij) * e_ij
with exporter fixed effects a_i (each exporter's capacity to supply), zeros kept, t_ij = the importer's simple-average MFN tariff
(0 between EU members, as the duties assume), distance between the economies' largest cities (great circle, km). b3 is the
elasticity of imports to (1 + tariff). Predicted imports of j = sum over i of the fitted X_ij: an importer buying less than
predicted trades below what its size, distance and tariff suggest. A cross-section of one year, no importer effects, no trade
agreements other than the EU: experimental, for discussion, not for ranking economies.

Usage:  python scripts/process_economics.py      (npm run data:economics)
"""
import csv
import json
import math
import os
import unicodedata

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RAW = os.path.join(REPO, 'data', 'raw')
DATA = os.path.join(REPO, 'public', 'data')

YEARS = list(range(2010, 2025))
PRODUCTS = ['841350', '841370', '841391', '841440', '841480', '841490', '842121', '842199', '841989', '847982',
            '853710', '902610', '902620', '902730', '902789', '902790']     # the order of the 16 values in flows and tariffs
HS_SCOPE_CHANGED = {'841480', '841490', '842199', '902789'}                 # left out of multi-product averages (HS2022 scope)
MIN_EXPORTS = 1e6           # exporters in the gravity sample: more than this in 2024 (a fixed effect needs trade to estimate)
LIT_ELASTICITY = -4.0       # trade elasticity used when the estimate is not usable (Head and Mayer 2014: around -4 to -5)


def load_json(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def fold(s):
    return ''.join(ch for ch in unicodedata.normalize('NFD', s) if unicodedata.category(ch) != 'Mn').lower().replace('’', "'")


def series(path, col, key='iso3'):
    out = {}
    with open(path, encoding='utf-8') as f:
        for r in csv.DictReader(f):
            y = int(r['year'])
            if y in YEARS and r[col] not in ('', None):
                out.setdefault(r[key], [None] * len(YEARS))[YEARS.index(y)] = float(r[col])
    return out


def great_circle(a, b):
    (lon1, lat1), (lon2, lat2) = a, b
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(min(1.0, h)))


def ppml(y, X, fe, iters=200, tol=1e-10):
    """Poisson pseudo-maximum likelihood with one set of fixed effects (`fe`: group index per row), by iteratively
    reweighted least squares; the fixed effects are concentrated out at each step (their closed form). Returns the
    coefficients, robust (sandwich, clustered by nothing: HC0) standard errors, the fitted values and the iterations."""
    n, k = X.shape
    g = fe.max() + 1
    b = np.zeros(k)
    a = np.log(np.bincount(fe, weights=y, minlength=g) / np.bincount(fe, minlength=g) + 1e-12)
    dev_old = None
    for it in range(iters):
        eta = a[fe] + X @ b
        mu = np.exp(eta)
        # Newton step on b with the fixed effects partialled out (weighted within transformation)
        w = mu
        z = eta - a[fe] + (y - mu) / mu
        sw = np.bincount(fe, weights=w, minlength=g)
        Xm = np.stack([np.bincount(fe, weights=w * X[:, j], minlength=g) / sw for j in range(k)], axis=1)
        zm = np.bincount(fe, weights=w * z, minlength=g) / sw
        Xt = X - Xm[fe]
        zt = z - zm[fe]
        b = np.linalg.solve(Xt.T @ (Xt * w[:, None]), Xt.T @ (w * zt))
        # fixed effects in closed form given b: a_i = log(sum y / sum exp(Xb)) over the exporter's rows
        xb = X @ b
        a = np.log(np.bincount(fe, weights=y, minlength=g) / np.bincount(fe, weights=np.exp(xb), minlength=g))
        mu = np.exp(a[fe] + xb)
        pos = y > 0
        dev = 2 * (np.sum(y[pos] * np.log(y[pos] / mu[pos])) - np.sum(y - mu))
        if dev_old is not None and abs(dev - dev_old) <= tol * max(1.0, abs(dev)):
            break
        dev_old = dev
    # robust variance of b (the fixed effects partialled out)
    w = mu
    sw = np.bincount(fe, weights=w, minlength=g)
    Xm = np.stack([np.bincount(fe, weights=w * X[:, j], minlength=g) / sw for j in range(k)], axis=1)
    Xt = X - Xm[fe]
    H = Xt.T @ (Xt * w[:, None])
    S = Xt.T @ (Xt * ((y - mu) ** 2)[:, None])
    Hi = np.linalg.inv(H)
    V = Hi @ S @ Hi
    return b, np.sqrt(np.diag(V)), mu, it + 1


def demean(V, w, groups, sizes, tol=1e-11, iters=500):
    """Weighted within transformation of the columns of V by several sets of fixed effects (alternating projections)."""
    V = V.copy()
    for _ in range(iters):
        delta = 0.0
        for fe, g in zip(groups, sizes):
            sw = np.bincount(fe, weights=w, minlength=g)
            for j in range(V.shape[1]):
                m = np.bincount(fe, weights=w * V[:, j], minlength=g) / sw
                V[:, j] -= m[fe]
                delta = max(delta, float(np.abs(m).max()))
        if delta < tol:
            break
    return V


def ppml_hdfe(y, X, groups, cluster, iters=100, tol=1e-9):
    """PPML with several sets of fixed effects (as ppmlhdfe: Correia, Guimaraes and Zylkin 2020), by IRLS with the fixed
    effects partialled out by alternating projections; standard errors clustered by `cluster` (here the pair)."""
    sizes = [int(g.max()) + 1 for g in groups]
    mu = (y + y.mean()) / 2
    eta = np.log(mu)
    dev_old, b = None, np.zeros(X.shape[1])
    for it in range(iters):
        w = mu
        z = eta + (y - mu) / mu
        V = demean(np.column_stack([z, X]), w, groups, sizes)
        zt, Xt = V[:, 0], V[:, 1:]
        b = np.linalg.solve(Xt.T @ (Xt * w[:, None]), Xt.T @ (w * zt))
        eta = z - (zt - Xt @ b)
        mu = np.exp(eta)
        pos = y > 0
        dev = 2 * (np.sum(y[pos] * np.log(y[pos] / mu[pos])) - np.sum(y - mu))
        if dev_old is not None and abs(dev - dev_old) <= tol * max(1.0, abs(dev)):
            break
        dev_old = dev
    w = mu
    Xt = demean(X.astype(float), w, groups, sizes)
    H = Xt.T @ (Xt * w[:, None])
    scores = Xt * (y - mu)[:, None]
    nc = int(cluster.max()) + 1
    Sg = np.stack([np.bincount(cluster, weights=scores[:, j], minlength=nc) for j in range(X.shape[1])], axis=1)
    k = X.shape[1]
    adj = nc / (nc - 1) * (len(y) - 1) / (len(y) - k)
    Hi = np.linalg.inv(H)
    V = Hi @ (Sg.T @ Sg) @ Hi * adj
    return b, np.sqrt(np.diag(V)), mu, it + 1


def main():
    countries = load_json(os.path.join(DATA, 'countries.json'))
    tariffs = load_json(os.path.join(DATA, 'tariffs.json'))
    flows = load_json(os.path.join(DATA, 'flows', '2024.json'))
    report = {}

    # ── Size and total imports ─────────────────────────────────────────────
    gdp = series(os.path.join(RAW, 'wdi_gdp.csv'), 'gdp_usd')
    imp = series(os.path.join(RAW, 'comtrade_total_imports.csv'), 'import_usd')
    gdp = {k: v for k, v in gdp.items() if k in countries}
    imp = {k: v for k, v in imp.items() if k in countries}
    i24 = YEARS.index(2024)
    report['gdp'] = {'economies': len(gdp), 'with_2024': sum(1 for v in gdp.values() if v[i24]),
                     'world_2024': round(sum(v[i24] or 0 for v in gdp.values()))}
    report['imports'] = {'economies': len(imp), 'with_2024': sum(1 for v in imp.values() if v[i24]),
                         'world_2024': round(sum(v[i24] or 0 for v in imp.values()))}

    # ── Where each economy is: its largest urban centre (GHS UCDB), else its label point ──────────────────
    by_name = {fold(c['name']): iso for iso, c in countries.items()}
    place, biggest = {}, {}
    with open(os.path.join(RAW, 'ghs_ucdb_2025.csv'), encoding='utf-8') as f:
        for r in csv.DictReader(f):
            iso = by_name.get(fold(r['country']))
            if iso and float(r['pop'] or 0) > biggest.get(iso, -1):
                biggest[iso] = float(r['pop'] or 0)
                place[iso] = (float(r['lon']), float(r['lat']))
    report['places'] = {'largest_city': len(place)}
    for iso, c in countries.items():
        if iso not in place and c.get('coords'):
            place[iso] = tuple(c['coords'])
    report['places']['label_point'] = len(place) - report['places']['largest_city']

    # ── Gravity model, 2024, all goods ───────────────────────────────────────
    def mfn(iso):
        r = (tariffs.get(iso) or {}).get('MFN')
        v = [x for x in (r or {}).get('r', []) if x is not None]
        return sum(v) / len(v) if v else None

    trade, exports = {}, {}
    for e, i, vals in flows:
        v = sum(vals)
        if v > 0:
            trade[(e, i)] = v
            exports[e] = exports.get(e, 0) + v

    def gdp_at(iso):        # 2024, else 2023 (WDI is a year behind for some economies)
        s = gdp.get(iso)
        return s and (s[i24] or s[i24 - 1])

    importers = sorted(j for j in countries if gdp_at(j) and mfn(j) is not None and j in place
                       and any(k[1] == j for k in trade))
    exporters = sorted(i for i, v in exports.items() if v > MIN_EXPORTS and i in place)
    region = {k: c.get('region') for k, c in countries.items()}
    rows, ys, fes = [], [], []
    for fi, i in enumerate(exporters):
        for j in importers:
            if i == j:
                continue
            eu = bool(countries[i].get('eu') and countries[j].get('eu'))
            t = 0.0 if eu else mfn(j)
            d = max(great_circle(place[i], place[j]), 50.0)     # neighbours' largest cities can be close: a floor of 50 km
            rows.append([math.log(gdp_at(j)), math.log(d), math.log(1 + t / 100), float(region[i] == region[j] and region[i] is not None)])
            ys.append(trade.get((i, j), 0.0) / 1e6)            # USD millions: keeps the exponentials tame
            fes.append(fi)
    X, y, fe = np.array(rows), np.array(ys), np.array(fes)
    names = ['ln_gdp_importer', 'ln_distance', 'ln_1_plus_tariff', 'same_region']
    b, se, mu, iters = ppml(y, X, fe)
    pseudo_r2 = float(np.corrcoef(y, mu)[0, 1] ** 2)
    est = float(b[2])
    usable = -15 < est < -0.5 and abs(est / se[2]) >= 2
    actual, predicted = {}, {}
    pairs = [(i, j) for i in exporters for j in importers if i != j]
    for (i, j), yy, m in zip(pairs, y, mu):
        actual[j] = actual.get(j, 0.0) + yy
        predicted[j] = predicted.get(j, 0.0) + m
    gravity = {
        'year': 2024, 'goods': 'all', 'method': 'PPML with exporter fixed effects (Santos Silva and Tenreyro 2006)',
        'exporters': len(exporters), 'importers': len(importers), 'pairs': len(y), 'positive': int((y > 0).sum()),
        'coef': {n: round(float(v), 4) for n, v in zip(names, b)},
        'se': {n: round(float(v), 4) for n, v in zip(names, se)},
        'pseudo_r2': round(pseudo_r2, 4), 'iterations': iters,
        'elasticity': {'estimate': round(est, 3), 'se': round(float(se[2]), 3), 'used': round(est, 3) if usable else LIT_ELASTICITY,
                       'source': 'model' if usable else 'literature (Head and Mayer 2014)'},
        # [actual imports from the sample's exporters, predicted], USD
        'importers_fit': {j: [round(actual[j] * 1e6), round(predicted[j] * 1e6)] for j in importers},
    }
    ratio = sorted(actual[j] / predicted[j] for j in importers if predicted[j] > 0)
    report['gravity'] = {k: v for k, v in gravity.items() if k != 'importers_fit'}
    report['gravity']['ratio_median'] = round((ratio[len(ratio) // 2] + ratio[(len(ratio) - 1) // 2]) / 2, 4)
    report['gravity']['sample'] = {j: round(actual[j] / predicted[j], 4) for j in ('KEN', 'ETH', 'IND', 'BRA', 'NGA', 'DEU') if j in predicted}

    # ── Indicators the browser computes (must match src/data.js Data.econAt / intensity / specialisation), 2024, all goods:
    # imports of the 16 goods per $1,000 of GDP; their share of the economy's total merchandise imports over the world's share
    # (the economies with both figures). GDP and total imports: the year, else the latest of the two years before.
    def latest(s, iso):
        v = s.get(iso)
        return next((v[k] for k in (i24, i24 - 1, i24 - 2) if v and v[k]), None)
    wwt = {}
    for e, i, vals in flows:
        v = sum(vals)
        if v > 0:
            wwt[i] = wwt.get(i, 0.0) + v
    inten = {i: v / latest(gdp, i) * 1000 for i, v in wwt.items() if latest(gdp, i)}
    both = [i for i in wwt if latest(imp, i)]
    world_share = sum(wwt[i] for i in both) / sum(latest(imp, i) for i in both)
    spec = {i: wwt[i] / latest(imp, i) / world_share for i in both}

    def med(d):
        v = sorted(d.values())
        return (v[len(v) // 2] + v[(len(v) - 1) // 2]) / 2
    report['intensity_2024'] = {'economies': len(inten), 'median': round(med(inten), 4),
                                'world': round(sum(wwt[i] for i in inten) / sum(latest(gdp, i) for i in inten) * 1000, 4),
                                'sample': {k: round(inten[k], 4) for k in ('KEN', 'ETH', 'IND', 'BRA', 'NGA', 'DEU') if k in inten}}
    report['specialisation_2024'] = {'economies': len(spec), 'median': round(med(spec), 4), 'world_share': round(world_share, 6),
                                     'sample': {k: round(spec[k], 4) for k in ('KEN', 'ETH', 'IND', 'BRA', 'NGA', 'DEU') if k in spec}}

    # ── A panel version, 2012-2024: the tariff elasticity from changes within each importer over time ───────────
    # PPML with exporter-year and importer fixed effects (importer GDP, its MFN tariff of the year, distance, same region),
    # standard errors clustered by pair. Annual MFN: public/data/tariffs-annual.json (WITS, reported years; the 12 goods whose HS
    # scope did not change, as the Tariffs map averages them; a missing year takes the importer's latest earlier report).
    annual = load_json(os.path.join(DATA, 'tariffs-annual.json'))
    stable = [k for k, code in enumerate(PRODUCTS) if code not in HS_SCOPE_CHANGED]
    panel_years = list(range(2012, 2025))
    t_of, last = {}, {}
    for yr in range(2010, 2025):
        for iso, rates in (annual.get(str(yr)) or {}).items():
            v = [rates[k][0] for k in stable if rates[k] is not None and rates[k][0] is not None]
            if v:
                last[iso] = sum(v) / len(v)
        for iso, v in last.items():
            t_of[(iso, yr)] = v
    flows_by = {}
    for yr in panel_years:
        for e, i, vals in load_json(os.path.join(DATA, 'flows', f'{yr}.json')):
            v = sum(vals)
            if v > 0:
                flows_by[(e, i, yr)] = v
    prow, py, fe_et, fe_j, cl = [], [], [], [], []
    imp_ix = {j: n for n, j in enumerate(importers)}
    pair_ix = {}
    for ti, yr in enumerate(panel_years):
        yi = YEARS.index(yr)
        for fi, i in enumerate(exporters):
            for j in importers:
                if i == j:
                    continue
                gj = gdp.get(j, [None] * len(YEARS))[yi]
                tj = 0.0 if (countries[i].get('eu') and countries[j].get('eu')) else t_of.get((j, yr))
                if not gj or tj is None:
                    continue
                d = max(great_circle(place[i], place[j]), 50.0)
                prow.append([math.log(gj), math.log(1 + tj / 100), math.log(d), float(region[i] == region[j] and region[i] is not None)])
                py.append(flows_by.get((i, j, yr), 0.0) / 1e6)
                fe_et.append(ti * len(exporters) + fi)
                fe_j.append(imp_ix[j])
                cl.append(pair_ix.setdefault((i, j), len(pair_ix)))
    Xp, yp = np.array(prow), np.array(py)
    keep = np.bincount(np.array(fe_et), weights=yp)[np.array(fe_et)] > 0          # an exporter-year with no trade has no effect to estimate
    keep &= np.bincount(np.array(fe_j), weights=yp)[np.array(fe_j)] > 0
    remap = lambda a: np.unique(np.array(a)[keep], return_inverse=True)[1]        # noqa: E731
    bp, sep, _, itp = ppml_hdfe(yp[keep], Xp[keep], [remap(fe_et), remap(fe_j)], remap(cl))
    pnames = ['ln_gdp_importer', 'ln_1_plus_tariff', 'ln_distance', 'same_region']
    gravity['panel'] = {
        'years': [panel_years[0], panel_years[-1]], 'method': 'PPML with exporter-year and importer fixed effects, errors clustered by pair',
        'rows': int(keep.sum()), 'positive': int((yp[keep] > 0).sum()), 'pairs': int(remap(cl).max() + 1), 'iterations': itp,
        'coef': {n: round(float(v), 4) for n, v in zip(pnames, bp)}, 'se': {n: round(float(v), 4) for n, v in zip(pnames, sep)},
    }
    report['gravity']['panel'] = gravity['panel']
    # the simulators' central response: the within-economy (panel) estimate; the cross-section one is the low end of a range
    gravity['elasticity']['panel'] = round(float(bp[1]), 3)
    gravity['elasticity']['panel_se'] = round(float(sep[1]), 3)
    report['gravity']['elasticity'] = gravity['elasticity']

    # The Compare chart's headline (must match src/views/compare.js _renderGravity): the highest-need economies in the model (need
    # at or above the upper quartile of all JMP estimates, the EU apart), those buying less than predicted, and the imports the
    # model adds with no MFN tariff (actual imports x ((1 / (1 + t)) ** elasticity - 1)).
    water = load_json(os.path.join(DATA, 'water.json'))
    need = sorted(w['without'] for w in water.values() if w.get('without') is not None)
    pos = 0.75 * (len(need) - 1)
    q3 = need[int(pos)] + (need[min(int(pos) + 1, len(need) - 1)] - need[int(pos)]) * (pos - int(pos))
    el_used = gravity['elasticity']['used']
    high = [j for j in importers if not countries[j].get('eu') and water.get(j, {}).get('without', -1) >= q3]
    under = [j for j in high if actual[j] < predicted[j]]
    report['compare_gravity'] = {
        'high_need': len(high), 'under': len(under),
        'under_actual': round(sum(actual[j] for j in under) * 1e6), 'under_predicted': round(sum(predicted[j] for j in under) * 1e6),
        'gain_without_mfn': round(sum(actual[j] * 1e6 * ((1 / (1 + mfn(j) / 100)) ** el_used - 1) for j in high if mfn(j) > 0)),
        'gain_without_mfn_panel': round(sum(actual[j] * 1e6 * ((1 / (1 + mfn(j) / 100)) ** gravity['elasticity']['panel'] - 1)
                                            for j in high if mfn(j) > 0)),
    }

    out = {'years': YEARS, 'gdp': gdp, 'imports': imp, 'gravity': gravity,
           'sources': {'gdp': 'World Bank, World Development Indicators (NY.GDP.MKTP.CD), retrieved 2026-12-08',
                       'imports': 'UN Comtrade, total merchandise imports (TOTAL, partner World), retrieved 2026-12-08'}}

    out['gdp'] = {k: [None if x is None else round(x) for x in v] for k, v in sorted(gdp.items())}
    out['imports'] = {k: [None if x is None else round(x) for x in v] for k, v in sorted(imp.items())}
    with open(os.path.join(DATA, 'economics.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(out, f, separators=(',', ':'), ensure_ascii=False)
    with open(os.path.join(HERE, 'validation_economics.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
