"""Fetch GDP (current US$) by economy from the World Bank WDI API v2 (no key needed).

Source:     World Bank, World Development Indicators (WDI), https://api.worldbank.org/v2/
Indicator:  NY.GDP.MKTP.CD (GDP, current US$), years 2010-2024, all economies (aggregates dropped:
            only countries whose region.id != 'NA' in https://api.worldbank.org/v2/country are kept)
URL:        https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.CD?date=2010:2024&format=json&per_page=20000
Retrieved:  2026-12-08
Output:     data/raw/wdi_gdp.csv  (iso3,year,gdp_usd; sorted by iso3, year; null values omitted; integer US$)
Run:        python scripts/fetch_wdi_gdp.py
Needs:      requests
"""
import csv
import pathlib
import sys

import requests

BASE = "https://api.worldbank.org/v2"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / "wdi_gdp.csv"


def get_pages(url, params):
    out, page = [], 1
    while True:
        r = requests.get(url, params={**params, "page": page}, timeout=120)
        r.raise_for_status()
        j = r.json()
        if not isinstance(j, list) or len(j) < 2 or j[1] is None:
            raise SystemExit(f"Unexpected response from {url}: {str(j)[:300]}")
        meta, rows = j
        out += rows
        if page >= int(meta["pages"]):
            return out
        page += 1


def main():
    countries = get_pages(f"{BASE}/country", {"format": "json", "per_page": 400})
    keep = {c["id"] for c in countries if c["region"]["id"] != "NA"}
    rows = get_pages(f"{BASE}/country/all/indicator/NY.GDP.MKTP.CD",
                     {"date": "2010:2024", "format": "json", "per_page": 20000})
    recs = {}
    for r in rows:
        iso = r.get("countryiso3code") or ""
        if iso not in keep or r["value"] is None:
            continue
        recs[(iso, int(r["date"]))] = int(round(float(r["value"])))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["iso3", "year", "gdp_usd"])
        for (iso, y) in sorted(recs):
            w.writerow([iso, y, recs[(iso, y)]])
    print(f"{len(recs)} rows, {len({k[0] for k in recs})} economies -> {OUT}")


if __name__ == "__main__":
    sys.exit(main())
