param(
    [string]$OutputPath = 'artifacts/ana-005-predictor-ui-report-svg-reflection-audit.json'
)

$ErrorActionPreference = 'Stop'

function Get-Sha256([string]$Path) {
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToUpperInvariant()
}

function Get-FileRecord([string]$Path, [string]$Format, [string]$Inspection) {
    $item = Get-Item -LiteralPath $Path
    $bytes = [IO.File]::ReadAllBytes($Path)
    $prefixLength = [Math]::Min(15, $bytes.Length - 1)
    $prefix = (($bytes[0..$prefixLength] | ForEach-Object { $_.ToString('X2') }) -join '')
    return [ordered]@{
        path = [IO.Path]::GetFullPath($Path)
        fileName = $item.Name
        byteLength = $bytes.Length
        sha256 = Get-Sha256 $Path
        format = $Format
        magicPrefix = $prefix
        structuralInspection = $Inspection
    }
}

function Read-ZipEntry([IO.Compression.ZipArchive]$Zip, [string]$Name) {
    $entry = $Zip.GetEntry($Name)
    if ($null -eq $entry) { return $null }
    $reader = [IO.StreamReader]::new($entry.Open())
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Get-OoxmlTemplateRecord([string]$Path) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $record = Get-FileRecord $Path 'OOXML macro-enabled template container' 'ZIP entry and visible sheet XML metadata only; no VBA stream was opened or executed.'
    $zip = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        $entries = @($zip.Entries | ForEach-Object { $_.FullName })
        $workbookXml = Read-ZipEntry $zip 'xl/workbook.xml'
        $sheetXml = Read-ZipEntry $zip 'xl/worksheets/sheet1.xml'
        $contentTypes = Read-ZipEntry $zip '[Content_Types].xml'
        $sheetNames = @([regex]::Matches([string]$workbookXml, '<sheet\s+name="([^"]+)"') | ForEach-Object { $_.Groups[1].Value })
        $dimension = [regex]::Match([string]$sheetXml, '<dimension\s+ref="([^"]+)"').Groups[1].Value
        $cellReferences = @([regex]::Matches([string]$sheetXml, '<c\s+r="([A-Z]+\d+)"') | ForEach-Object { $_.Groups[1].Value })
        $formulaCount = @([regex]::Matches([string]$sheetXml, '<f(?:\s[^>]*)?>')).Count
        $record.container = [ordered]@{
            entries = $entries
            hasVbaProjectEntry = $entries -contains 'xl/vbaProject.bin'
            workbookSheetNames = $sheetNames
            worksheetDimension = if ($dimension) { $dimension } else { $null }
            worksheetCellReferences = $cellReferences
            worksheetFormulaCount = $formulaCount
            declaredContentType = if ($contentTypes -match 'macroEnabled') { 'macro-enabled-template-content-type' } else { 'non-macro-enabled-content-type' }
        }
    } finally { $zip.Dispose() }
    return $record
}

function Get-DocsRecord([string]$Root, [string]$FileName, [hashtable]$Checks) {
    $path = Join-Path $Root $FileName
    $content = Get-Content -Raw -LiteralPath $path
    $plain = [regex]::Replace($content, '<[^>]+>', ' ')
    $plain = [System.Net.WebUtility]::HtmlDecode($plain)
    $plain = [regex]::Replace($plain, '\s+', ' ')
    $contractChecks = [ordered]@{}
    foreach ($entry in $Checks.GetEnumerator()) {
        $contractChecks[$entry.Key] = $plain.IndexOf([string]$entry.Value, [StringComparison]::OrdinalIgnoreCase) -ge 0
    }
    return [ordered]@{
        fileName = $FileName
        path = [IO.Path]::GetFullPath($path)
        byteLength = ([IO.File]::ReadAllBytes($path)).Length
        sha256 = Get-Sha256 $path
        contractChecks = $contractChecks
    }
}

function Get-ReflectionSurface([string]$Path) {
    $record = [ordered]@{
        path = [IO.Path]::GetFullPath($Path)
        byteLength = ([IO.File]::ReadAllBytes($Path)).Length
        sha256 = Get-Sha256 $Path
        reflectionOnly = $true
        workbookOpened = $false
        workbookWritten = $false
        macrosExecuted = $false
        privatePayloadRead = $false
        privatePayloadInterpreted = $false
        status = 'blocked'
        reflectionError = $null
        assemblyName = $null
        assemblyVersion = $null
        exportedTypeCount = 0
        selectedTypes = @()
        selectedMembers = @()
        reportFieldSurface = [ordered]@{
            reportTypes = @()
            chartTypes = @()
            resultTypes = @()
            methodNames = @()
            propertyNames = @()
            conclusion = 'Reflection can enumerate managed Predictor.Net metadata only; it cannot expose Excel Predictor UI ranking, report workbook population, or SVG geometry.'
        }
    }
    try {
        $assemblyDirectory = Split-Path -Parent $Path
        foreach ($dependency in Get-ChildItem -LiteralPath $assemblyDirectory -Filter '*.dll' -File) {
            try { [Reflection.Assembly]::ReflectionOnlyLoadFrom($dependency.FullName) | Out-Null } catch { }
        }
        $assembly = [Reflection.Assembly]::ReflectionOnlyLoadFrom($Path)
        $record.assemblyName = $assembly.GetName().Name
        $record.assemblyVersion = $assembly.GetName().Version.ToString()
        $types = @($assembly.GetExportedTypes())
        $record.exportedTypeCount = $types.Count
        $selected = @($types | Where-Object { $_.FullName -match '(?i)Predictor|Report|Chart|Result|Forecast|Method|Series|ARIMA|Regression' } | Sort-Object FullName)
        $record.selectedTypes = @($selected | ForEach-Object { $_.FullName })
        $members = @()
        foreach ($type in $selected) {
            $members += @($type.GetMethods([Reflection.BindingFlags]'Public,Instance,Static,DeclaredOnly') | Where-Object { $_.Name -match '(?i)Report|Chart|Result|Forecast|Method|Series|Fit|Residual|Confidence|Interval|Best|Error|Statistic' } | ForEach-Object { [ordered]@{ type = $type.FullName; kind = 'method'; name = $_.Name; signature = $_.ToString() } })
            $members += @($type.GetProperties([Reflection.BindingFlags]'Public,Instance,Static,DeclaredOnly') | Where-Object { $_.Name -match '(?i)Report|Chart|Result|Forecast|Method|Series|Fit|Residual|Confidence|Interval|Best|Error|Statistic' } | ForEach-Object { [ordered]@{ type = $type.FullName; kind = 'property'; name = $_.Name; signature = $_.PropertyType.FullName } })
        }
        $record.selectedMembers = @($members | Sort-Object type,kind,name)
        $record.reportFieldSurface.reportTypes = @($types | Where-Object { $_.FullName -match '(?i)Report' } | ForEach-Object { $_.FullName })
        $record.reportFieldSurface.chartTypes = @($types | Where-Object { $_.FullName -match '(?i)Chart|SVG' } | ForEach-Object { $_.FullName })
        $record.reportFieldSurface.resultTypes = @($types | Where-Object { $_.FullName -match '(?i)Result|Forecast' } | ForEach-Object { $_.FullName })
        $record.reportFieldSurface.methodNames = @($members | Where-Object { $_.kind -eq 'method' } | ForEach-Object { $_.name } | Sort-Object -Unique)
        $record.reportFieldSurface.propertyNames = @($members | Where-Object { $_.kind -eq 'property' } | ForEach-Object { $_.name } | Sort-Object -Unique)
        $record.status = 'reflection-complete-ui-surface-not-exposed'
    } catch {
        $record.reflectionError = $_.Exception.Message
        $record.status = 'reflection-unavailable'
    }
    return $record
}

$binRoot = 'C:\Program Files\Oracle\Crystal Ball\Bin'
$docsRoot = 'C:\Program Files\Oracle\Crystal Ball\Docs\en\predictor_users_guide'
$predictorNetPath = Join-Path $binRoot 'Predictor.Net.dll'
$predictorReportXlt = Join-Path $binRoot 'PredictorReport.XLT'
$predictorReportXltm = Join-Path $binRoot 'PredictorReport.XLTM'
$reportXlt = Join-Path $binRoot 'REPORT.XLT'
$reportXltm = Join-Path $binRoot 'REPORT.XLTM'

$legacyPredictor = Get-FileRecord $predictorReportXlt 'OLE Compound File legacy Excel template' 'Hash and magic header only; legacy OLE streams and any macro bytes were not decoded or executed.'
$legacyReport = Get-FileRecord $reportXlt 'OLE Compound File legacy Excel template' 'Hash and magic header only; legacy OLE streams and any macro bytes were not decoded or executed.'
$predictorTemplate = Get-OoxmlTemplateRecord $predictorReportXltm
$reportTemplate = Get-OoxmlTemplateRecord $reportXltm

$docs = @(
    Get-DocsRecord $docsRoot 'apas02.html' ([hashtable]@{ shampooBestMethod = 'BEST method is ARIMA(1,1,2)'; predictionPercentiles = '2.5th and 97.5th percentiles'; pastedForecastRange = 'C43 to C56'; resultsWindow = 'Predictor Results window' })
    Get-DocsRecord $docsRoot 'apas03s03.html' ([hashtable]@{ createReport = 'Create a Report'; separateWorkbook = 'separate workbook'; reportBySeries = 'each dependent and independent variable' })
    Get-DocsRecord $docsRoot 'apas03s04.html' ([hashtable]@{ resultsTable = 'Results Table'; methodsTable = 'Methods Table'; fittedResidualForecast = 'fit values and residuals for historical data' })
    Get-DocsRecord $docsRoot 'ch04s02.html' ([hashtable]@{ chart = 'charts that can show historical data, fitted values, predicted data'; report = 'Generate a report summarizing the findings'; interactiveTables = 'interactive table' })
    Get-DocsRecord $docsRoot 'ch04s07.html' ([hashtable]@{ resultsTable = 'Results Table'; methodsTable = 'Methods Table'; errors = 'error measures' })
    Get-DocsRecord $docsRoot 'ch04s07s01.html' ([hashtable]@{ bestMethod = 'using the best method'; parametersStatistics = 'parameters and statistics'; errorMetrics = 'RMSE, MAD, and MAPE' })
)

$reflection = Get-ReflectionSurface $predictorNetPath
$numericEvidencePath = 'artifacts/predictor-shampoo-public-api-evidence.json'
$numericEvidence = if (Test-Path -LiteralPath $numericEvidencePath) { Get-Content -Raw -Encoding UTF8 -LiteralPath $numericEvidencePath | ConvertFrom-Json } else { $null }

$output = [ordered]@{
    schemaVersion = '1.0.0'
    evidenceType = 'ana-005-predictor-ui-report-svg-reflection-audit'
    generatedAt = [DateTime]::UtcNow.ToString('o')
    status = 'blocked'
    parityStatus = 'oracle-predictor-ui-best-report-svg-golden-missing'
    relatedFunctionIds = @('ANA-005', 'GFX-004', 'GFX-005')
    scope = [ordered]@{
        oracleExampleWorkbooksOpened = $false
        oracleExampleWorkbooksWritten = $false
        macrosExecuted = $false
        externalLinksUpdated = $false
        privateOraclePayloadRead = $false
        privateOraclePayloadInterpreted = $false
        vbaBytesReadOrExecuted = $false
        predictorReportTemplatesReadAsBytes = $true
        predictorReportLegacyOleDecoded = $false
        predictorNetLoadedForReflectionOnly = ($reflection.reflectionOnly -eq $true)
        predictorNetMethodsInvoked = $false
        policy = 'Only template hashes/container metadata, public documentation text checks, and Predictor.Net managed reflection metadata were inspected. No Excel/COM/VBA/workbook run was performed.'
    }
    predictorNetReflection = $reflection
    templates = [ordered]@{
        predictorReportXLT = $legacyPredictor
        predictorReportXLTM = $predictorTemplate
        reportXLT = $legacyReport
        reportXLTM = $reportTemplate
        conclusion = 'XLTM files contain a REPORT worksheet shell with no populated report fields or formulas and no vbaProject.bin entry. XLT files are legacy OLE templates intentionally left undecoded. Template structure alone does not yield a Predictor Results run, UI BEST ranking, populated report, or SVG geometry.'
    }
    publicDocumentation = [ordered]@{
        guideRoot = $docsRoot
        documents = $docs
        documentedUiContract = [ordered]@{
            resultChart = @('historical values', 'fitted values', 'predicted values', 'prediction interval', '2.5th percentile', '97.5th percentile', 'events/period labels')
            bestAndMethods = @('series list', 'method list ordered best-fitting to worst-fitting', 'BEST method', 'current BEST parameters', 'historical statistics', 'error statistics')
            extractedResultsTable = @('historical fit values', 'historical residuals', 'forecast values', 'prediction interval bounds', 'optional events')
            extractedMethodsTable = @('all selected methods', 'parameters', 'statistics', 'RMSE', 'MAD', 'MAPE', 'best/override method marker')
            report = @('summary data', 'dependent and independent variable sections', 'chart and method-used indication')
            numericGoldStatus = 'documentation semantics only; no populated workbook, UI export, SVG, or numeric gold was obtained'
        }
    }
    existingNumericReference = [ordered]@{
        artifact = $numericEvidencePath
        status = if ($null -ne $numericEvidence) { $numericEvidence.status } else { 'missing' }
        parityStatus = if ($null -ne $numericEvidence) { $numericEvidence.parityStatus } else { $null }
        fixedApiMethod = 'Custom ARIMA(1,1,2)'
        uiAutomaticBestStatus = 'not-captured'
        reportAndSvgStatus = 'not-captured'
        conclusion = 'Predictor.Net fixed custom method output is a public numeric reference only; it does not expose the Excel UI method ranking, report workbook population, or SVG/Trend geometry.'
    }
    missingOracleGoldens = [ordered]@{
        uiBest = @('Shampoo UI automatic method gallery ordering and BEST selection', 'Bakery UI method ordering and BEST selection', 'Toledo dependent/independent series BEST or override markers', 'UI-selected method parameters and seasonality/event decisions')
        report = @('PredictorReport.XLT/XLTM populated output workbook', 'summary sheet fields and units', 'per-series chart/table fields', 'Results Table rows and columns', 'Methods Table rows, parameters, statistics, and highlighted method', 'report workbook hash from a real Create Report run')
        svgTrend = @('historical/fitted/forecast point series', 'prediction interval upper/lower geometry', 'period labels and units', 'event/seasonality markers', 'chart dimensions/styles and snapshot hash')
    }
    blockers = @(
        [ordered]@{ id = 'PREDICTOR-UI-001'; category = 'UI'; evidence = 'Public docs describe BEST and method ordering, but no UI run/export is available; Predictor.Net reflection does not expose Excel UI ranking state.' },
        [ordered]@{ id = 'PREDICTOR-REPORT-001'; category = 'LINEAGE'; evidence = 'Report templates are empty shells (XLTM REPORT! E1:J1; no vbaProject.bin); legacy XLT was not decoded. No populated Create Report workbook or field gold exists.' },
        [ordered]@{ id = 'PREDICTOR-RENDER-001'; category = 'TREND'; evidence = 'Public docs describe chart content, but no Oracle Predictor Results SVG/snapshot or chart geometry export was obtained.' },
        [ordered]@{ id = 'PREDICTOR-API-001'; category = 'API'; evidence = 'Predictor.Net fixed custom API output is numerically captured for Shampoo only; reflection does not provide UI/BEST/report/SVG gold.' }
    )
    recoveryConditions = @(
        'Run Oracle Predictor UI read-only against each fixed example and export the method gallery/BEST, parameters, fitted values, residuals, metrics, forecasts, intervals, labels, units, and event decisions.',
        'Use the documented Create Report and Extract Data flows to obtain populated Results Table, Methods Table, and report workbook hashes without mutating source workbooks.',
        'Capture Oracle Predictor Results chart/trend SVG or a supported structural snapshot containing history, fit, forecast, interval, labels, units, and event markers.',
        'Repeat each fixed UI configuration twice and compare report fields, result tables, and chart structure before considering parity.'
    )
    reproduce = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/inspect-predictor-ui-report-svg-public-surface.ps1'
}

$parent = Split-Path -Parent $OutputPath
if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent | Out-Null }
$output | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $OutputPath -Encoding UTF8
Write-Output (([ordered]@{ outputPath = $OutputPath; status = $output.status; reflectionStatus = $reflection.status; templateCount = 4; documentationCount = $docs.Count }) | ConvertTo-Json -Compress)
