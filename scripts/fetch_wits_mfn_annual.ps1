param([int]$StartYear = 2010, [int]$EndYear = 2024, [int[]]$Reporters = @())
# Refreshes public/data/tariffs-annual.json (the Tariffs map's years before each economy's latest schedule) from the WITS API
# (PowerShell 7). With -Reporters (WITS reporter codes, e.g. -Reporters 891) only those reporters are queried and merged into the
# existing file, so a missing economy can be added without refetching (and changing) the others.

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'public/data/tariffs-annual.json'
$products = (Get-Content (Join-Path $root 'public/data/products.json') -Raw | ConvertFrom-Json).hs
$countries = Get-Content (Join-Path $root 'public/data/countries.json') -Raw | ConvertFrom-Json -AsHashtable
$isoByReporter = @{}
foreach ($iso in $countries.Keys) {
    if ($countries[$iso].m49) { $isoByReporter[[int]$countries[$iso].m49] = $iso }
}
# WITS reporter codes that differ from UN M49. 891 (the former Serbia and Montenegro) is where WITS keeps Serbia's schedules;
# Montenegro reports under its own code (499). Must match WITS_REPORTER_FIX in scripts/process_wwt.py.
$aliases = @{ 251 = 250; 579 = 578; 699 = 356; 757 = 756; 842 = 840; 490 = 158; 891 = 688 }
$who = if ($Reporters.Count) { $Reporters -join ';' } else { 'ALL' }
$base = "https://wits.worldbank.org/API/V1/SDMX/V21/datasource/TRN/reporter/$who/partner/000"
$dataset = if ($Reporters.Count) { Get-Content $out -Raw | ConvertFrom-Json -AsHashtable } else { [ordered]@{} }

foreach ($year in $StartYear..$EndYear) {
    $byReporter = [ordered]@{}
    # WITS limits response size, so query the basket for one tariff year at a time.
    $codes = $products -join ';'
    $response = Invoke-WebRequest -UseBasicParsing -Uri "$base/product/$codes/year/$year/datatype/reported" -TimeoutSec 60 -SkipHttpErrorCheck
    if ($response.StatusCode -eq 404) {
        Write-Output "$year : WITS returned no observations"
        continue
    }
    if ($response.StatusCode -ne 200) { throw "WITS returned HTTP $($response.StatusCode) for $year" }
    [xml]$document = $response.Content
    foreach ($series in $document.SelectNodes("//*[local-name()='Series']")) {
        $reporter = [int]$series.REPORTER
        if ($aliases.ContainsKey($reporter)) { $reporter = $aliases[$reporter] }
        $iso = $isoByReporter[$reporter]
        $index = [array]::IndexOf($products, $series.PRODUCTCODE)
        if (!$iso -or $index -lt 0 -or $series.PARTNER -ne '000') { continue }
        foreach ($obs in $series.SelectNodes("*[local-name()='Obs']")) {
            if ($obs.TARIFFTYPE -ne 'MFN' -or $obs.OBS_VALUE_MEASURE -ne 'SimpleAverage' -or [int]$obs.TIME_PERIOD -ne $year -or !$obs.OBS_VALUE) { continue }
            if (!$byReporter.Contains($iso)) { $byReporter[$iso] = [object[]]::new($products.Length) }
            $byReporter[$iso][$index] = @([double]$obs.OBS_VALUE, [string]$obs.NOMENCODE)
        }
    }
    if ($Reporters.Count) {
        if (!$dataset.Contains("$year")) { $dataset["$year"] = [ordered]@{} }
        foreach ($iso in $byReporter.Keys) { $dataset["$year"][$iso] = $byReporter[$iso] }
    } else {
        $dataset["$year"] = $byReporter
    }
    Write-Output "$year : $($byReporter.Count) reporters with MFN rates"
}

$dataset | ConvertTo-Json -Depth 8 -Compress | Set-Content -Encoding utf8 $out
