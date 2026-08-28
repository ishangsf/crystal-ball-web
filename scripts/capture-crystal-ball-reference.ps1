[CmdletBinding()]
param(
    [Parameter()]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$WorkbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Sales Projection.xlsx',

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string]$ForecastReference = 'Model!F15',

    [Parameter()]
    [ValidateRange(1, 10000000)]
    [int]$Trials = 1000,

    [Parameter()]
    [ValidateRange(1, 2147483647)]
    [int]$Seed = 999,

    [Parameter()]
    [ValidateSet('monte-carlo', 'latin-hypercube')]
    [string]$SamplingMethod = 'monte-carlo',

    [Parameter()]
    [ValidateSet('below', 'above')]
    [string]$PercentileDirection = 'below',

    [Parameter()]
    [ValidateRange(1, 1000000)]
    [int]$LatinHypercubeSampleSize = 500,

    [Parameter()]
    [ValidateRange(5, 300)]
    [int]$TimeoutSeconds = 120,

    [Parameter()]
    [string]$OutputPath = 'artifacts/crystal-ball-reference-sales-projection.json',

    [Parameter()]
    [ValidateSet('baseline', 'repeat')]
    [string]$CaptureRole = 'baseline',

    [Parameter()]
    [string]$RepeatOf = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ($CaptureRole -eq 'repeat' -and [string]::IsNullOrWhiteSpace($RepeatOf)) {
    throw '重复参考采集必须通过 -RepeatOf 指定基线 evidenceId。'
}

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
$resolvedOutputPath = if ([IO.Path]::IsPathRooted($OutputPath)) {
    [IO.Path]::GetFullPath($OutputPath)
} else {
    [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath))
}
$outputDirectory = Split-Path -Parent $resolvedOutputPath
if (-not (Test-Path -LiteralPath $outputDirectory)) {
    New-Item -ItemType Directory -Path $outputDirectory | Out-Null
}

function Invoke-ComRetry {
    param(
        [Parameter(Mandatory)]
        [scriptblock]$Action,
        [int]$RetrySeconds = 60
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
            Start-Sleep -Milliseconds 300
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
            default { throw "DevKit 宏参数数量超出采集器支持范围：$($Arguments.Count)" }
        }
    }
}

function Release-ComObject {
    param([object]$Value)
    if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) {
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value)
    }
}

$excel = $null
$workbook = $null
$devKitWorkbook = $null
$script:DevKitWorkbookName = 'CBDevKit.xla'
$startedAt = Get-Date
try {
    $excel = New-Object -ComObject Excel.Application
    Start-Sleep -Seconds 5

    Invoke-ComRetry { $excel.Visible = $false }
    Invoke-ComRetry { $excel.DisplayAlerts = $false }
    Invoke-ComRetry { $excel.AskToUpdateLinks = $false }
    Invoke-ComRetry { $excel.EnableEvents = $false }
    # msoAutomationSecurityForceDisable。禁止执行被采集工作簿中的 VBA。
    Invoke-ComRetry { $excel.AutomationSecurity = 3 }

    # Excel.Run resolves workbook-qualified macros only when the DevKit
    # workbook is open in this isolated Excel instance. Keep it read-only and
    # leave AutomationSecurity forced off before opening the source workbook.
    $devKitWorkbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedDevKitPath, 0, $true) } $TimeoutSeconds
    if (-not [bool](Invoke-ComRetry { $devKitWorkbook.ReadOnly })) {
        throw 'Crystal Ball DevKit 未以只读模式打开。'
    }
    $script:DevKitWorkbookName = [string](Invoke-ComRetry { $devKitWorkbook.Name })

    $loaded = [bool](Invoke-DevKitMacro -Excel $excel -Macro 'CBLoaded')
    if (-not $loaded) {
        throw 'Crystal Ball DevKit 未完成加载。'
    }

    # UpdateLinks=0、ReadOnly=$true；不更新外部链接，不写回 Oracle 示例。
    $workbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbookPath, 0, $true) } $TimeoutSeconds
    $sheetName, $cellAddress = $ForecastReference -split '!', 2
    $worksheet = Invoke-ComRetry { $workbook.Worksheets.Item($sheetName) }
    Invoke-ComRetry { $worksheet.Activate() }
    Start-Sleep -Seconds 2

    $samplingValue = if ($SamplingMethod -eq 'latin-hypercube') { 1 } else { 2 }
    $runPreferences = @(
        @(1, $Trials, $null),                 # cbRunMaxTrials
        @(4, $true, $null),                  # cbRunSameRandoms
        @(7, $samplingValue, $null),         # cbRunSamplingMethod
        @(8, $LatinHypercubeSampleSize, $null), # cbRunSampleSize
        @(28, $true, $null),                 # cbRunHideForecasts
        @(31, $Seed, $null),                 # cbRunRandomSeed
        @(40, $false, $null),                # cbRunPrecisionControl
        @(47, ($PercentileDirection -eq 'above'), $null), # cbRunReversePercentiles
        @(51, $false, $null)                 # cbRunUserMacros
    )
    foreach ($preference in $runPreferences) {
        [void](Invoke-DevKitMacro -Excel $excel -Macro 'RunPrefsND' -Arguments $preference)
    }

    [void](Invoke-DevKitMacro -Excel $excel -Macro 'ResetND')
    [void](Invoke-DevKitMacro -Excel $excel -Macro 'RunRun')

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        Start-Sleep -Milliseconds 500
        $completedTrials = Invoke-DevKitMacro -Excel $excel -Macro 'GetForeStat' -Arguments @($ForecastReference, 1)
        if ($null -ne $completedTrials -and [int]$completedTrials -ge $Trials) {
            break
        }
    } while ((Get-Date) -lt $deadline)

    if ($null -eq $completedTrials -or [int]$completedTrials -ne $Trials) {
        throw "Crystal Ball 未在 ${TimeoutSeconds} 秒内完成 $Trials 次试验；当前完成：$completedTrials。"
    }

    $statisticIndexes = [ordered]@{
        trials = 1
        mean = 2
        median = 3
        mode = 4
        standardDeviation = 5
        variance = 6
        skewness = 7
        kurtosis = 8
        coefficientOfVariation = 9
        minimum = 10
        maximum = 11
        range = 12
        meanStandardError = 13
        baseCase = 14
    }
    $statistics = [ordered]@{}
    foreach ($entry in $statisticIndexes.GetEnumerator()) {
        $statistics[$entry.Key] = Invoke-DevKitMacro -Excel $excel -Macro 'GetForeStat' -Arguments @($ForecastReference, $entry.Value)
    }

    $percentileLevels = @(0, 1, 5, 10, 25, 50, 75, 90, 95, 99, 100)
    $percentiles = foreach ($level in $percentileLevels) {
        [ordered]@{
            level = $level
            value = Invoke-DevKitMacro -Excel $excel -Macro 'GetForePercent' -Arguments @($ForecastReference, $level)
        }
    }

    $trialValues = foreach ($index in 1..$Trials) {
        [double](Invoke-DevKitMacro -Excel $excel -Macro 'GetForeData' -Arguments @($ForecastReference, $index))
    }

    $forecastName = Invoke-DevKitMacro -Excel $excel -Macro 'GetFore' -Arguments @($ForecastReference, 1)
    $forecastUnits = Invoke-DevKitMacro -Excel $excel -Macro 'GetFore' -Arguments @($ForecastReference, 2)
    $workbookHash = (Get-FileHash -LiteralPath $resolvedWorkbookPath -Algorithm SHA256).Hash
    $cbVersion = (Get-Item -LiteralPath $cbBinaryPath).VersionInfo.FileVersion
    $officeConfiguration = Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction SilentlyContinue

    $evidence = [ordered]@{
        schemaVersion = '1.0.0'
        evidenceId = "EX-$([IO.Path]::GetFileNameWithoutExtension($resolvedWorkbookPath).ToUpperInvariant().Replace(' ', '-'))-$($sheetName.ToUpperInvariant())-$($cellAddress.ToUpperInvariant())-$Trials-SEED-$Seed-$($PercentileDirection.ToUpperInvariant())"
        captureRole = $CaptureRole
        repeatOf = if ($CaptureRole -eq 'repeat') { $RepeatOf } else { $null }
        capturedAt = (Get-Date).ToUniversalTime().ToString('o')
        source = [ordered]@{
            product = 'Oracle Crystal Ball'
            crystalBallVersion = $cbVersion
            excelVersion = [string](Invoke-ComRetry { $excel.Version })
            officeVersion = $officeConfiguration.VersionToReport
            workbookPath = $resolvedWorkbookPath
            workbookSha256 = $workbookHash
            workbookReadOnly = [bool](Invoke-ComRetry { $workbook.ReadOnly })
            workbookMacrosDisabled = $true
            externalLinksUpdated = $false
        }
        forecast = [ordered]@{
            reference = $ForecastReference
            worksheet = $sheetName
            cell = $cellAddress
            name = $forecastName
            units = $forecastUnits
        }
        runConfiguration = [ordered]@{
            trials = $Trials
            seed = $Seed
            useSameRandomNumbers = $true
            samplingMethod = $SamplingMethod
            latinHypercubeSampleSize = if ($SamplingMethod -eq 'latin-hypercube') { $LatinHypercubeSampleSize } else { $null }
            precisionControl = $false
            workbookUserMacros = $false
            forecastWindowsHidden = $true
        }
        statistics = $statistics
        percentileDirection = $PercentileDirection
        percentiles = $percentiles
        trialValues = @($trialValues)
        execution = [ordered]@{
            durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds)
            completedTrials = [int]$completedTrials
        }
    }

    $json = $evidence | ConvertTo-Json -Depth 10
    [IO.File]::WriteAllText($resolvedOutputPath, $json, [Text.UTF8Encoding]::new($false))
    [pscustomobject]@{
        evidenceId = $evidence.evidenceId
        outputPath = $resolvedOutputPath
        workbookSha256 = $workbookHash
        completedTrials = [int]$completedTrials
        mean = [double]$statistics.mean
        standardDeviation = [double]$statistics.standardDeviation
        firstTrial = [double]$trialValues[0]
    } | ConvertTo-Json -Compress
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
    Release-ComObject $workbook
    Release-ComObject $devKitWorkbook
    Release-ComObject $excel
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
}
