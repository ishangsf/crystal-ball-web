[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$WorkbookPath,

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string[]]$AssumptionReference = @(),

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string[]]$ForecastReference = @(),

    [Parameter()]
    [ValidateRange(5, 120)]
    [int]$TimeoutSeconds = 60,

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

function Query-Indexes {
    param(
        [Parameter(Mandatory)]
        [object]$Excel,
        [Parameter(Mandatory)]
        [string]$Macro,
        [Parameter(Mandatory)]
        [string]$Reference,
        [Parameter(Mandatory)]
        [int]$MaximumIndex
    )

    $values = [ordered]@{}
    $errorCount = 0
    $nullCount = 0
    $nonNullIndexes = [System.Collections.Generic.List[string]]::new()
    for ($index = 1; $index -le $MaximumIndex; $index += 1) {
        try {
            $value = Invoke-DevKitMacro -Excel $Excel -Macro $Macro -Arguments @($Reference, $index)
            $values[[string]$index] = Convert-DevKitValue $value
            if ($null -eq $value) {
                $nullCount += 1
            } else {
                [void]$nonNullIndexes.Add([string]$index)
            }
        } catch {
            $errorCount += 1
            $values[[string]$index] = [ordered]@{ error = $_.Exception.Message }
        }
    }
    $status = if ($errorCount -eq $MaximumIndex) {
        'unavailable'
    } elseif ($errorCount -gt 0 -or $nullCount -eq $MaximumIndex) {
        'partial-or-empty'
    } else {
        'raw-values-available'
    }
    return [ordered]@{
        values = $values
        diagnostics = [ordered]@{
            macro = $Macro
            reference = $Reference
            maximumIndex = $MaximumIndex
            errorCount = $errorCount
            nullCount = $nullCount
            nonNullIndexes = @($nonNullIndexes)
            status = $status
            semanticMapping = '未对私有索引含义作猜测；仅保留 DevKit 原始索引值。'
        }
    }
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

function New-SemanticDiagnostic {
    param(
        [Parameter(Mandatory)][string]$Domain,
        [Parameter(Mandatory)][string]$Status,
        [Parameter(Mandatory)][string]$Message,
        [Parameter(Mandatory)][string]$EvidenceBasis
    )
    return [ordered]@{
        domain = $Domain
        status = $Status
        message = $Message
        evidenceBasis = $EvidenceBasis
        semanticMapping = '未对 Oracle 私有 DevKit 索引或未暴露宏作猜测。'
    }
}

$excel = $null
$workbook = $null
$devKitWorkbook = $null
$script:DevKitWorkbookName = 'CBDevKit.xla'
$startedAt = Get-Date
try {
    $excel = New-Object -ComObject Excel.Application
    # Match the reference capture order: allow the installed Crystal Ball
    # add-in to initialize before changing Excel automation settings.
    Start-Sleep -Seconds 5
    Invoke-ComRetry { $excel.Visible = $false }
    Invoke-ComRetry { $excel.DisplayAlerts = $false }
    Invoke-ComRetry { $excel.AskToUpdateLinks = $false }
    Invoke-ComRetry { $excel.EnableEvents = $false }
    # msoAutomationSecurityForceDisable：只读取对象定义，不运行工作簿宏。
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

    # UpdateLinks=0、ReadOnly=$true；不更新外部链接，不写回 Oracle 示例。
    $workbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbookPath, 0, $true) } $TimeoutSeconds
    if (-not [bool](Invoke-ComRetry { $workbook.ReadOnly })) {
        throw 'Oracle 示例工作簿未以只读模式打开。'
    }

    $typeQueries = [ordered]@{}
    foreach ($macro in @('GetAssumTypes', 'GetForeTypes', 'GetForeStatTypes')) {
        try {
            $typeQueries[$macro] = Convert-DevKitValue (Invoke-DevKitMacro -Excel $excel -Macro $macro)
        } catch {
            $typeQueries[$macro] = [ordered]@{ error = $_.Exception.Message }
        }
    }

    $assumptions = [ordered]@{}
    $queryDiagnostics = [ordered]@{}
    foreach ($reference in $AssumptionReference) {
        [void](Activate-ReferenceWorksheet -Workbook $workbook -Reference $reference)
        $query = Query-Indexes -Excel $excel -Macro 'GetAssum' -Reference $reference -MaximumIndex 20
        $assumptions[$reference] = $query.values
        $queryDiagnostics["assumption:$reference"] = $query.diagnostics
    }

    $forecasts = [ordered]@{}
    foreach ($reference in $ForecastReference) {
        [void](Activate-ReferenceWorksheet -Workbook $workbook -Reference $reference)
        $definitionQuery = Query-Indexes -Excel $excel -Macro 'GetFore' -Reference $reference -MaximumIndex 20
        $statisticsQuery = Query-Indexes -Excel $excel -Macro 'GetForeStat' -Reference $reference -MaximumIndex 40
        $forecasts[$reference] = [ordered]@{
            definition = $definitionQuery.values
            statistics = $statisticsQuery.values
        }
        $queryDiagnostics["forecast:${reference}:GetFore"] = $definitionQuery.diagnostics
        $queryDiagnostics["forecast:${reference}:GetForeStat"] = $statisticsQuery.diagnostics
    }

    $semanticDiagnostics = [ordered]@{
        distribution = New-SemanticDiagnostic -Domain 'distribution' -Status 'unresolved' -Message '该只读对象查询未将 GetAssum 私有索引猜测为分布类型或参数；请以 DevKit 官方索引定义或人工核对为准。' -EvidenceBasis 'GetAssum 原始索引值（如存在）'
        freeze = New-SemanticDiagnostic -Domain 'freeze' -Status 'unresolved' -Message '未发现可可靠映射冻结状态的公开查询合同；没有从布尔或数值索引推断冻结语义。' -EvidenceBasis '未执行未声明的私有宏'
        correlation = New-SemanticDiagnostic -Domain 'correlation' -Status 'unresolved' -Message '该脚本只查询单对象 GetAssum/GetFore/GetForeStat，不执行或推断相关性对象；相关性需由独立只读登记证据确认。' -EvidenceBasis '查询范围不包含相关性宏'
    }
    foreach ($diagnostic in $queryDiagnostics.Values) {
        if ($diagnostic.status -eq 'unavailable') {
            $semanticDiagnostics["query-$($diagnostic.macro)"] = New-SemanticDiagnostic -Domain $diagnostic.macro -Status 'unavailable' -Message "无法调用 $($diagnostic.macro)；保留逐索引错误，不能据此声称对象参数或统计量已解析。" -EvidenceBasis "reference=$($diagnostic.reference)"
        }
    }

    $evidence = [ordered]@{
        schemaVersion = '1.0.0'
        evidenceType = 'crystal-ball-devkit-readonly-object-query'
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
        typeQueries = $typeQueries
        assumptions = $assumptions
        forecasts = $forecasts
        queryDiagnostics = $queryDiagnostics
        semanticDiagnostics = $semanticDiagnostics
        execution = [ordered]@{ durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds) }
    }

    $json = $evidence | ConvertTo-Json -Depth 20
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
