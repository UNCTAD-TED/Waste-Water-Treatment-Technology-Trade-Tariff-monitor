param([int]$StartYear = 2010, [int]$EndYear = 2024)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$products = (Get-Content (Join-Path $root 'public/data/products.json') -Raw | ConvertFrom-Json).hs
$countries = Get-Content (Join-Path $root 'public/data/countries.json') -Raw | ConvertFrom-Json -AsHashtable
$isoByReporter = @{}
foreach ($iso in $countries.Keys) {
    if ($countries[$iso].m49) { $isoByReporter[[int]$countries[$iso].m49] = $iso }
}
$aliases = @{ 251 = 250; 579 = 578; 699 = 356; 757 = 756; 842 = 840; 490 = 158 }
$base = 'https://wits.worldbank.org/API/V1/SDMX/V21/datasource/TRN/reporter/ALL/partner/000'
$dataset = [ordered]@{}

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
    $dataset["$year"] = $byReporter
    Write-Output "$year : $($byReporter.Count) reporters with MFN rates"
}

$dataset | ConvertTo-Json -Depth 8 -Compress | Set-Content -Encoding utf8 (Join-Path $root 'public/data/tariffs-annual.json')
