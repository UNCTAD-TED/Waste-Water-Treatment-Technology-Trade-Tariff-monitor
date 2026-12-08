"""Experimental trade-economics indicators for the Monitor's Trade flows lens and its profiles: the size of each economy
(GDP) and its total merchandise imports. Writes public/data/economics.json and scripts/validation_economics.json. Run after
`npm run data` (it reads the outputs of process_wwt.py).

Inputs:
  data/raw/wdi_gdp.csv                  World Bank WDI, GDP (current US$), 2010-2024   (scripts/fetch_wdi_gdp.py)
  data/raw/comtrade_total_imports.csv   UN Comtrade, total merchandise imports, 2010-2024 (scripts/fetch_comtrade_total.py)
  public/data/countries.json, flows/2024.json   (npm run data)

Outputs (public/data/economics.json):
  years                 2010..2024 (the index of the two series below)
  gdp[iso]              GDP, current USD, one value per year (null where WDI has none)
  imports[iso]          total merchandise imports, current USD, one value per year (null where Comtrade has none)

A gravity model of the trade in the goods was tried in the night of 7-8 December 2026 and withdrawn on 8 December: with one MFN rate per
importer, which barely moves over time, its tariff elasticity could not be told apart from the EU single market's effect
(see docs/EXPERIMENTAL_ECONOMICS.md).

Usage:  python scripts/process_economics.py      (npm run data:economics)
"""
import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
RAW = os.path.join(REPO, 'data', 'raw')
DATA = os.path.join(REPO, 'public', 'data')

YEARS = list(range(2010, 2025))


def load_json(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def series(path, col, key='iso3'):
    out = {}
    with open(path, encoding='utf-8') as f:
        for r in csv.DictReader(f):
            y = int(r['year'])
            if y in YEARS and r[col] not in ('', None):
                out.setdefault(r[key], [None] * len(YEARS))[YEARS.index(y)] = float(r[col])
    return out


def main():
    countries = load_json(os.path.join(DATA, 'countries.json'))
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

    out = {'years': YEARS, 'gdp': gdp, 'imports': imp,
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
