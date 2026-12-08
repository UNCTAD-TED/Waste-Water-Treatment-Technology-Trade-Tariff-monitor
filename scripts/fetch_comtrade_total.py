"""Fetch total merchandise imports by reporting economy from the UN Comtrade API.

Source:     UN Comtrade (https://comtradeapi.un.org), annual data, HS classification
Endpoint:   GET https://comtradeapi.un.org/data/v1/get/C/A/HS   (header Ocp-Apim-Subscription-Key from env COMTRADE_KEY)
Params:     period=<year>, cmdCode=TOTAL, flowCode=M, partnerCode=0 (World), maxRecords=250000, format=JSON,
            breakdownMode=classic, includeDesc=true; reporterCode is omitted (= all reporters). One call per year, 2010-2024.
Retrieved:  2026-12-08
Output:     data/raw/comtrade_total_imports.csv  (reporter_code,iso3,year,import_usd; sorted by iso3, year)
            Reporters without a 3-letter ISO code and groups (e.g. EU, code 97) are dropped.
Run:        set COMTRADE_KEY=<your key>   (PowerShell: $env:COMTRADE_KEY='...')   then   python scripts/fetch_comtrade_total.py
Needs:      requests. The key is never printed or written.
"""
import csv
import os
import pathlib
import sys
import time

import requests

URL = "https://comtradeapi.un.org/data/v1/get/C/A/HS"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / "comtrade_total_imports.csv"
YEARS = range(2010, 2025)


def fetch(year, key):
    params = {"period": year, "cmdCode": "TOTAL", "flowCode": "M", "partnerCode": 0, "maxRecords": 250000,
              "format": "JSON", "breakdownMode": "classic", "includeDesc": "true"}
    for attempt in range(1, 6):
        try:
            r = requests.get(URL, params=params, headers={"Ocp-Apim-Subscription-Key": key}, timeout=300)
            if r.status_code == 200:
                return r.json().get("data") or []
            err = f"HTTP {r.status_code}"
        except (requests.RequestException, ValueError) as e:
            err = type(e).__name__
        wait = 10 * 2 ** (attempt - 1)
        print(f"  {year}: {err}, attempt {attempt}/5" + (f", retry in {wait}s" if attempt < 5 else ""), flush=True)
        if attempt < 5:
            time.sleep(wait)
    raise SystemExit(f"Giving up on {year}")


def pick(rows):
    """One row per reporter: prefer motCode 0, customsCode C00, partner2Code 0; else largest primaryValue."""
    pref = [r for r in rows if r.get("motCode", 0) in (0, "0", None) and r.get("customsCode", "C00") in ("C00", None)
            and r.get("partner2Code", 0) in (0, "0", None)]
    pool = pref or rows
    return max(pool, key=lambda r: r.get("primaryValue") or 0)


def main():
    key = os.environ.get("COMTRADE_KEY")
    if not key:
        raise SystemExit("Set the COMTRADE_KEY environment variable")
    recs, dups = {}, 0
    for i, y in enumerate(YEARS):
        if i:
            time.sleep(1.5)
        data = fetch(y, key)
        by = {}
        for r in data:
            if r.get("partnerCode") != 0 or r.get("cmdCode") != "TOTAL" or r.get("flowCode") != "M":
                continue
            by.setdefault(r["reporterCode"], []).append(r)
        n = 0
        for code, rows in by.items():
            if len(rows) > 1:
                dups += 1
            r = pick(rows)
            iso = r.get("reporterISO")
            if not iso or len(iso) != 3 or not iso.isalpha() or code == 97 or r.get("primaryValue") is None:
                continue
            recs[(iso, y)] = (code, int(round(r["primaryValue"])))
            n += 1
        print(f"{y}: {len(data)} rows, {n} reporters", flush=True)
    print(f"duplicates resolved (reporter-years with several rows): {dups}")
    with open(OUT, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["reporter_code", "iso3", "year", "import_usd"])
        for (iso, y) in sorted(recs):
            w.writerow([recs[(iso, y)][0], iso, y, recs[(iso, y)][1]])
    print(f"{len(recs)} rows -> {OUT}")


if __name__ == "__main__":
    sys.exit(main())
