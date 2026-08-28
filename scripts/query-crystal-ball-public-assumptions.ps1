[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$WorkbookPath,

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string[]]$AssumptionReference = @('Model!D11', 'Model!D12'),

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string]$ForecastReference = 'Model!D15',

    [Parameter()]
    [ValidateRange(1, 10000000)]
    [int]$Trials = 1000,

    [Parameter()]
    [ValidateRange(1, 2147483647)]
    [int]$Seed = 999,

    [Parameter()]
    [double[]]$Percentile = @(0, 1, 5, 10, 25, 50, 75, 90, 95, 99, 100),

    [Parameter()]
    [ValidateRange(1, 1000000)]
    [int]$DataCount = 1000,

    [Parameter()]
    [ValidateRange(5, 300)]
    [int]$TimeoutSeconds = 120,

    [Parameter()]
    [string]$OutputPath = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$devKitPath = 'C:\Program Files\Oracle\Crystal Ball\CBDevKit.xla'
$cbBinaryPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBAddIn.dll'
if (-not (Test-Path -LiteralPath $devKitPath -PathType Leaf)) {
    throw "未找到 Crystal Ball DevKit：$devKitPath"
}
if (-not (Test-Path -LiteralPath $cbBinaryPath -PathType Leaf)) {
    throw "未找到 Crystal Ball 程序文件：$cbBinaryPath"
}

$resolvedWorkbookPath = (Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedDevKitPath = (Resolve-Path -LiteralPath $devKitPath).Path

function Invoke-ComRetry {
    param(
        [Parameter(Mandatory)]
        [scriptblock]$Action,
        [int]$RetrySeconds = 30
    )

    $deadline = (Get-Date).AddSeconds($RetrySeconds)
    do {
        try {
            return & $Action
        } catch {
            $isBusy = $_.Exception.HResult -in @(-2147418111, -2147417846)
            if (-not $isBusy -or (Get-Date) -ge $deadline) {
                throw
            }
            Start-Sleep -Milliseconds 250
        }
    } while ($true)
}

function Invoke-DevKitMacro {
    param(
        [Parameter(Mandatory)]
        [object]$Excel,
        [Parameter(Mandatory)]
        [string]$Macro,
        [object[]]$Arguments = @()
    )

    $qualifiedMacro = "'$script:DevKitWorkbookName'!$Macro"
    return Invoke-ComRetry {
        switch ($Arguments.Count) {
            0 { $Excel.Run($qualifiedMacro) }
            1 { $Excel.Run($qualifiedMacro, $Arguments[0]) }
            2 { $Excel.Run($qualifiedMacro, $Arguments[0], $Arguments[1]) }
            3 { $Excel.Run($qualifiedMacro, $Arguments[0], $Arguments[1], $Arguments[2]) }
            default { throw "DevKit 查询参数数量超出支持范围：$($Arguments.Count)" }
        }
    }
}

function Convert-DevKitValue {
    param([object]$Value)
    if ($null -eq $Value) { return $null }
    if ($Value -is [System.Array]) {
        return @($Value | ForEach-Object { Convert-DevKitValue $_ })
    }
    if ($Value -is [System.IConvertible]) {
        try { return $Value.ToString([Globalization.CultureInfo]::InvariantCulture) } catch { }
    }
    return [string]$Value
}

function Get-ReferenceSheetName {
    param([Parameter(Mandatory)][string]$Reference)
    $parts = $Reference -split '!', 2
    if ($parts.Count -ne 2 -or [string]::IsNullOrWhiteSpace($parts[0])) {
        throw "Crystal Ball 对象引用无效：$Reference"
    }
    return $parts[0]
}

function Activate-ReferenceWorksheet {
    param(
        [Parameter(Mandatory)][object]$Workbook,
        [Parameter(Mandatory)][string]$Reference
    )
    $sheetName = Get-ReferenceSheetName -Reference $Reference
    $worksheet = Invoke-ComRetry { $Workbook.Worksheets.Item($sheetName) }
    Invoke-ComRetry { $worksheet.Activate() }
    return $worksheet
}

function Query-PublicValues {
    param(
        [Parameter(Mandatory)][object]$Excel,
        [Parameter(Mandatory)][string]$Macro,
        [Parameter(Mandatory)][string]$Reference,
        [Parameter(Mandatory)][object[]]$Arguments
    )
    $values = [ordered]@{}
    $errors = [ordered]@{}
    foreach ($argument in $Arguments) {
        $key = [string]$argument
        try {
            $values[$key] = Convert-DevKitValue (Invoke-DevKitMacro -Excel $Excel -Macro $Macro -Arguments @($Reference, $argument))
        } catch {
            $errors[$key] = $_.Exception.Message
        }
    }
    return [ordered]@{
        values = $values
        errors = $errors
        diagnostics = [ordered]@{
            macro = $Macro
            reference = $Reference
            requestedCount = $Arguments.Count
            valueCount = $values.Count
            errorCount = $errors.Count
            status = if ($values.Count -eq 0) { 'unavailable' } elseif ($errors.Count) { 'partial' } else { 'raw-values-available' }
            semanticMapping = '只记录公开 DevKit 宏返回值；未将任何未声明索引解释为分布参数。'
        }
    }
}

$excel = $null
$workbook = $null
$devKitWorkbook = $null
$script:DevKitWorkbookName = 'CBDevKit.xla'
$startedAt = Get-Date
try {
    $excel = New-Object -ComObject Excel.Application
    # Match the reference capture order so Crystal Ball has time to initialize.
    Start-Sleep -Seconds 5
    Invoke-ComRetry { $excel.Visible = $false }
    Invoke-ComRetry { $excel.DisplayAlerts = $false }
    Invoke-ComRetry { $excel.AskToUpdateLinks = $false }
    Invoke-ComRetry { $excel.EnableEvents = $false }
    # msoAutomationSecurityForceDisable; the source workbook's VBA never runs.
    Invoke-ComRetry { $excel.AutomationSecurity = 3 }

    # Excel.Run resolves workbook-qualified macros only when the DevKit
    # workbook is open in this isolated Excel instance. Keep it read-only and
    # use the workbook's actual name for the qualified macro calls.
    $devKitWorkbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedDevKitPath, 0, $true) } $TimeoutSeconds
    if (-not [bool](Invoke-ComRetry { $devKitWorkbook.ReadOnly })) {
        throw 'Crystal Ball DevKit 未以只读模式打开。'
    }
    $script:DevKitWorkbookName = [string](Invoke-ComRetry { $devKitWorkbook.Name })

    $loaded = [bool](Invoke-DevKitMacro -Excel $excel -Macro 'CBLoaded')
    if (-not $loaded) { throw 'Crystal Ball DevKit 未完成加载。' }

    # UpdateLinks=0、ReadOnly=$true; the source workbook is never written.
    $workbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbookPath, 0, $true) } $TimeoutSeconds
    if (-not [bool](Invoke-ComRetry { $workbook.ReadOnly })) {
        throw 'Oracle 示例工作簿未以只读模式打开。'
    }

    $percentileQueries = [ordered]@{}
    foreach ($reference in $AssumptionReference) {
        [void](Activate-ReferenceWorksheet -Workbook $workbook -Reference $reference)
        $query = Query-PublicValues -Excel $excel -Macro 'GetAssumPercent' -Reference $reference -Arguments $Percentile
        $percentileQueries[$reference] = $query
    }

    # Run the read-only copy using the same public DevKit preferences as the
    # Crystal Ball reference capture, then query assumption statistics/data.
    $runPreferences = @(
        @(1, $Trials, $null),
        @(4, $true, $null),
        @(7, 2, $null),
        @(8, 500, $null),
        @(28, $true, $null),
        @(31, $Seed, $null),
        @(40, $false, $null),
        @(47, $false, $null),
        @(51, $false, $null)
    )
    foreach ($preference in $runPreferences) {
        [void](Invoke-DevKitMacro -Excel $excel -Macro 'RunPrefsND' -Arguments $preference)
    }
    [void](Invoke-DevKitMacro -Excel $excel -Macro 'ResetND')
    [void](Invoke-DevKitMacro -Excel $excel -Macro 'RunRun')

    $completedTrials = $null
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        Start-Sleep -Milliseconds 500
        try { $completedTrials = [int](Invoke-DevKitMacro -Excel $excel -Macro 'GetForeStat' -Arguments @($ForecastReference, 1)) } catch { $completedTrials = $null }
        if ($null -ne $completedTrials -and $completedTrials -ge $Trials) { break }
    } while ((Get-Date) -lt $deadline)

    $statQueries = [ordered]@{}
    $dataQueries = [ordered]@{}
    $statIndexes = 1..20
    $dataIndexes = 1..([Math]::Min($DataCount, $Trials))
    foreach ($reference in $AssumptionReference) {
        [void](Activate-ReferenceWorksheet -Workbook $workbook -Reference $reference)
        $statQueries[$reference] = Query-PublicValues -Excel $excel -Macro 'GetAssumStat' -Reference $reference -Arguments $statIndexes
        $dataQueries[$reference] = Query-PublicValues -Excel $excel -Macro 'GetAssumData' -Reference $reference -Arguments $dataIndexes
    }

    $runStatus = if ($null -ne $completedTrials -and $completedTrials -ge $Trials) { 'completed' } else { 'blocked' }
    $evidence = [ordered]@{
        schemaVersion = '1.0.0'
        evidenceType = 'crystal-ball-devkit-public-assumption-query'
        capturedAt = (Get-Date).ToUniversalTime().ToString('o')
        source = [ordered]@{
            product = 'Oracle Crystal Ball'
            workbookPath = $resolvedWorkbookPath
            workbookReadOnly = [bool](Invoke-ComRetry { $workbook.ReadOnly })
            workbookMacrosDisabled = $true
            externalLinksUpdated = $false
            devKitPath = $devKitPath
            crystalBallBinaryPath = $cbBinaryPath
        }
        request = [ordered]@{
            assumptionReferences = @($AssumptionReference)
            forecastReference = $ForecastReference
            percentiles = @($Percentile)
            trials = $Trials
            seed = $Seed
            dataCount = @($dataIndexes).Count
        }
        run = [ordered]@{
            status = $runStatus
            completedTrials = $completedTrials
            samplingMethod = 'monte-carlo'
            useSameRandomNumbers = $true
        }
        assumptionPercentiles = $percentileQueries
        assumptionStatistics = $statQueries
        assumptionData = $dataQueries
        diagnostics = [ordered]@{
            publicPercentile = [ordered]@{
                status = if (@($percentileQueries.Values | Where-Object { $_.diagnostics.status -eq 'raw-values-available' }).Count -eq @($percentileQueries.Keys).Count) { 'raw-values-available' } else { 'unavailable-or-partial' }
                message = 'GetAssumPercent 为公开 DevKit 宏；返回值可与可见参数表的理论分位独立核对。'
            }
            publicStatistics = [ordered]@{
                status = if (@($statQueries.Values | Where-Object { $_.diagnostics.status -eq 'raw-values-available' }).Count -eq @($statQueries.Keys).Count) { 'raw-values-available' } else { 'unavailable-or-partial' }
                message = 'GetAssumStat 返回原始统计索引值；本证据不猜测索引编号含义。'
            }
            publicTrialData = [ordered]@{
                status = if (@($dataQueries.Values | Where-Object { $_.diagnostics.status -eq 'raw-values-available' }).Count -eq @($dataQueries.Keys).Count) { 'raw-values-available' } else { 'unavailable-or-partial' }
                message = 'GetAssumData 返回原始试验序列；只记录公开宏值，不从私有 CB_DATA_ 推断参数。'
            }
            externalBlocker = if ($runStatus -eq 'blocked') { '只读副本未在超时内报告完成试验数，GetAssumStat/GetAssumData 结果不能用于完整序列复验。' } else { $null }
        }
        execution = [ordered]@{ durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds) }
    }

    $json = $evidence | ConvertTo-Json -Depth 30
    if ($OutputPath.Trim()) {
        $resolvedOutputPath = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
        $outputDirectory = Split-Path -Parent $resolvedOutputPath
        if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Path $outputDirectory | Out-Null }
        [IO.File]::WriteAllText($resolvedOutputPath, $json, [Text.UTF8Encoding]::new($false))
        Write-Output $resolvedOutputPath
    } else {
        Write-Output $json
    }
} finally {
    if ($null -ne $workbook) {
        try { Invoke-ComRetry { $workbook.Close($false) } 10 } catch { Write-Warning $_.Exception.Message }
    }
    if ($null -ne $devKitWorkbook) {
        try { Invoke-ComRetry { $devKitWorkbook.Close($false) } 10 } catch { Write-Warning $_.Exception.Message }
    }
    if ($null -ne $excel) {
        try { Invoke-ComRetry { $excel.Quit() } 10 } catch { Write-Warning $_.Exception.Message }
    }
    if ($null -ne $workbook -and [Runtime.InteropServices.Marshal]::IsComObject($workbook)) { [Runtime.InteropServices.Marshal]::FinalReleaseComObject($workbook) }
    if ($null -ne $devKitWorkbook -and [Runtime.InteropServices.Marshal]::IsComObject($devKitWorkbook)) { [Runtime.InteropServices.Marshal]::FinalReleaseComObject($devKitWorkbook) }
    if ($null -ne $excel -and [Runtime.InteropServices.Marshal]::IsComObject($excel)) { [Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel) }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
}
