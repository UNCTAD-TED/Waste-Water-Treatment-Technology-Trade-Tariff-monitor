"""Fetch the MFN tariff on all goods by economy from the World Bank WDI API v2 (no key needed).

Source:     World Bank, World Development Indicators (WDI), https://api.worldbank.org/v2/ (from WITS/TRAINS)
Indicator:  TM.TAX.MRCH.SM.FN.ZS (Tariff rate, most favored nation, simple mean, all products, %), years 2000-2024, all
            economies (aggregates dropped: only countries whose region.id != 'NA' in https://api.worldbank.org/v2/country are
            kept) and the European Union (EUU), whose common external tariff its members apply
URL:        https://api.worldbank.org/v2/country/all/indicator/TM.TAX.MRCH.SM.FN.ZS?date=2000:2024&format=json&per_page=20000
Retrieved:  2026-12-08
Output:     data/raw/wdi_mfn_all_goods.csv  (iso3,year,mfn_all_pct; sorted by iso3, year; null values omitted; 2 decimals)
Run:        python scripts/fetch_wdi_mfn.py
Needs:      requests
Used by:    scripts/process_wwt.py: the MFN average on the 16 goods against the economy's MFN average on all goods
"""
import csv
import pathlib
import sys

import requests

BASE = "https://api.worldbank.org/v2"
INDICATOR = "TM.TAX.MRCH.SM.FN.ZS"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / "wdi_mfn_all_goods.csv"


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
    keep = {c["id"] for c in countries if c["region"]["id"] != "NA"} | {"EUU"}
    rows = get_pages(f"{BASE}/country/all/indicator/{INDICATOR}",
                     {"date": "2000:2024", "format": "json", "per_page": 20000})
    recs = {}
    for r in rows:
        iso = r.get("countryiso3code") or ""
        if iso not in keep or r["value"] is None:
            continue
        recs[(iso, int(r["date"]))] = round(float(r["value"]), 2)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["iso3", "year", "mfn_all_pct"])
        for (iso, y) in sorted(recs):
            w.writerow([iso, y, f"{recs[(iso, y)]:.2f}"])
    print(f"{len(recs)} rows, {len({k[0] for k in recs})} economies -> {OUT}")


if __name__ == "__main__":
    sys.exit(main())
