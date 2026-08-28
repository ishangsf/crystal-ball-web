[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$WorkbookPath,

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string[]]$AssumptionReference = @('Model!G11', 'Model!G12'),

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string]$ForecastReference = 'Model!P6',

    [Parameter()]
    [ValidateRange(5, 120)]
    [int]$TimeoutSeconds = 30,

    [Parameter()]
    [string]$OutputPath = 'artifacts/crystal-ball-public-object-type-inventory.json'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$devKitPath = 'C:\Program Files\Oracle\Crystal Ball\CBDevKit.xla'
$cbBinaryPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBAddIn.dll'
$cbComPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBCOMDevKit.dll'
if (-not (Test-Path -LiteralPath $devKitPath -PathType Leaf)) { throw "未找到 Crystal Ball DevKit：$devKitPath" }
if (-not (Test-Path -LiteralPath $cbBinaryPath -PathType Leaf)) { throw "未找到 Crystal Ball 程序文件：$cbBinaryPath" }
if (-not (Test-Path -LiteralPath $cbComPath -PathType Leaf)) { throw "未找到 CBCOMDevKit 程序集：$cbComPath" }

$resolvedWorkbookPath = (Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedOutputPath = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
$workbookSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $resolvedWorkbookPath).Hash

function Invoke-ComBounded {
    param([Parameter(Mandatory)][scriptblock]$Action)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        try { return (& $Action) }
        catch {
            if ($_.Exception.HResult -notin @(-2147418111, -2147417846) -or (Get-Date) -ge $deadline) { throw }
            Start-Sleep -Milliseconds 250
        }
    } while ((Get-Date) -lt $deadline)
    throw 'Crystal Ball 公共对象查询超时。'
}

function Invoke-DevKitMacro {
    param([Parameter(Mandatory)][object]$Excel, [Parameter(Mandatory)][string]$Macro, [object[]]$Arguments = @())
    $qualified = "'$script:DevKitWorkbookName'!$Macro"
    Invoke-ComBounded {
        switch ($Arguments.Count) {
            0 { $Excel.Run($qualified) }
            1 { $Excel.Run($qualified, $Arguments[0]) }
            2 { $Excel.Run($qualified, $Arguments[0], $Arguments[1]) }
            default { throw "参数数量不受支持：$($Arguments.Count)" }
        }
    }
}

function Convert-RawValue {
    param([object]$Value)
    if ($null -eq $Value) { return $null }
    if ($Value -is [System.Array]) { return @($Value | ForEach-Object { Convert-RawValue $_ }) }
    return [ordered]@{ type = $Value.GetType().FullName; value = [string]$Value }
}

function Query-Indexes {
    param([Parameter(Mandatory)][object]$Excel, [Parameter(Mandatory)][string]$Macro, [Parameter(Mandatory)][string]$Reference, [Parameter(Mandatory)][int[]]$Indexes)
    $values = [ordered]@{}
    $errors = [ordered]@{}
    foreach ($index in $Indexes) {
        try { $values[[string]$index] = Convert-RawValue (Invoke-DevKitMacro $Excel $Macro @($Reference, $index)) }
        catch { $errors[[string]$index] = [ordered]@{ hresult = $_.Exception.HResult; message = $_.Exception.Message } }
    }
    [ordered]@{
        macro = $Macro
        reference = $Reference
        requestedIndexes = @($Indexes)
        values = $values
        errors = $errors
        status = if ($errors.Count -eq $Indexes.Count) { 'unavailable' } elseif ($errors.Count) { 'partial' } else { 'raw-values-available' }
        semanticMapping = '仅保留公开 API 原始返回值；未将索引解释为分布、参数、冻结状态或概率。'
    }
}

$excel = $null
$devKitWorkbook = $null
$workbook = $null
$script:DevKitWorkbookName = 'CBDevKit.xla'
$startedAt = Get-Date
$status = 'blocked'
$diagnostics = [System.Collections.Generic.List[object]]::new()
try {
    $cbComAssembly = [Reflection.Assembly]::LoadFrom($cbComPath)
    $distributionType = $cbComAssembly.GetType('Decisioneering.CB.CBCOMDevKit.Simulation.DistributionTypes', $true)
    $distributionValues = [ordered]@{}
    foreach ($name in [Enum]::GetNames($distributionType)) {
        $distributionValues[$name] = [Convert]::ToInt32([Enum]::Parse($distributionType, $name))
    }
    $cbComVersion = $cbComAssembly.GetName().Version.ToString()
    $cbComSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $cbComPath).Hash

    $excel = New-Object -ComObject Excel.Application
    Start-Sleep -Seconds 5
    Invoke-ComBounded { $excel.Visible = $false }
    Invoke-ComBounded { $excel.DisplayAlerts = $false }
    Invoke-ComBounded { $excel.AskToUpdateLinks = $false }
    Invoke-ComBounded { $excel.EnableEvents = $false }
    Invoke-ComBounded { $excel.AutomationSecurity = 3 }
    $devKitWorkbook = Invoke-ComBounded { $excel.Workbooks.Open($devKitPath, 0, $true) }
    if (-not [bool](Invoke-ComBounded { $devKitWorkbook.ReadOnly })) { throw 'DevKit 未以只读模式打开。' }
    $script:DevKitWorkbookName = [string](Invoke-ComBounded { $devKitWorkbook.Name })
    if (-not [bool](Invoke-DevKitMacro $excel 'CBLoaded')) { throw 'Crystal Ball DevKit 未完成加载。' }
    $workbook = Invoke-ComBounded { $excel.Workbooks.Open($resolvedWorkbookPath, 0, $true) }
    if (-not [bool](Invoke-ComBounded { $workbook.ReadOnly })) { throw '源工作簿未以只读模式打开。' }

    $assumptions = [ordered]@{}
    foreach ($reference in $AssumptionReference) { $assumptions[$reference] = Query-Indexes $excel 'GetAssum' $reference @(1, 2, 3, 6, 7, 10) }
    $assumptionIndex2Repeats = [ordered]@{}
    foreach ($reference in $AssumptionReference) {
        $assumptionIndex2Repeats[$reference] = @(
            (Query-Indexes $excel 'GetAssum' $reference @(2)),
            (Query-Indexes $excel 'GetAssum' $reference @(2))
        )
    }
    $forecast = Query-Indexes $excel 'GetFore' $ForecastReference @(1, 2, 4, 5, 6, 7, 8, 9, 10)
    $status = 'completed-probe-blocked'
    $poissonConfirmed = $distributionValues.Contains('Poisson') -and $distributionValues.Poisson -eq 2 -and @($AssumptionReference | Where-Object {
        $repeats = $assumptionIndex2Repeats[$_]
        $repeats.Count -eq 2 -and @($repeats | Where-Object { $_.status -eq 'raw-values-available' -and $_.values.'2'.type -eq 'System.Int32' -and $_.values.'2'.value -eq '2' }).Count -eq 2
    }).Count -eq $AssumptionReference.Count
    if ($poissonConfirmed) { $diagnostics.Add('CBCOMDevKit DistributionTypes.Poisson=2，且 G11/G12 index 2 两次返回 System.Int32=2；仅确认对象类型，不推断参数/RNG。') }
    else { $diagnostics.Add('未能同时确认公开 Poisson=2 枚举和 G11/G12 index 2 的两次一致返回；保持类型 blocked。') }
    $diagnostics.Add('托管 CBCOMDevKit Assumption 类型仅公开 VarType、CellAddress、DisplayName、Cell/VCell 等属性，不公开分布参数。')
    $evidence = [ordered]@{
        schemaVersion = '1.0.0'
        evidenceType = 'crystal-ball-public-object-type-probe'
        generatedAt = (Get-Date).ToUniversalTime().ToString('o')
        status = $status
        source = [ordered]@{
            product = 'Oracle Crystal Ball'
            workbookPath = $resolvedWorkbookPath
            workbookSha256 = $workbookSha256
            workbookReadOnly = [bool](Invoke-ComBounded { $workbook.ReadOnly })
            workbookMacrosDisabled = $true
            externalLinksUpdated = $false
            sourceWorkbookWritten = $false
            privatePayloadRead = $false
            privatePayloadInterpreted = $false
            devKitPath = $devKitPath
            crystalBallBinaryPath = $cbBinaryPath
            cbComDevKit = [ordered]@{ path = $cbComPath; version = $cbComVersion; sha256 = $cbComSha256 }
        }
        request = [ordered]@{ assumptionReferences = @($AssumptionReference); forecastReference = $ForecastReference; objectIndexes = @(1, 2, 3, 6, 7, 10) }
        publicSurface = [ordered]@{
            getAssum = 'GetAssum(Object reference, Int32 index) => Object'
            getAssumData = 'not exposed by managed DevKit; XLA macro not available in prior public probe'
            managedAssumption = 'Decisioneering.CB.CBCOMDevKit.Simulation.Assumption: VarType, CellAddress, DisplayName, Exists, CellExists, Cell, VCell'
            distributionTypesAssembly = [ordered]@{ path = $cbComPath; version = $cbComVersion; sha256 = $cbComSha256; values = $distributionValues }
        }
        assumptions = $assumptions
        assumptionIndex2Repeats = $assumptionIndex2Repeats
        forecast = $forecast
        semanticDiagnostics = [ordered]@{
            distribution = [ordered]@{ status = if ($poissonConfirmed) { 'confirmed-public-enum-type-poisson' } else { 'unresolved' }; message = if ($poissonConfirmed) { '公开 CBCOMDevKit DistributionTypes 明确给出 Poisson=2，且 G11/G12 GetAssum index 2 两次返回 System.Int32=2；仅确认类型。' } else { '未确认公开 Poisson 枚举与对象索引的一致映射；不得标记为 Poisson。' }; parameters = 'unresolved' }
            parameters = [ordered]@{ status = 'unresolved'; message = 'GetAssum 原始索引值不具备已声明参数语义。' }
        }
        diagnostics = @($diagnostics)
        execution = [ordered]@{ durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds) }
    }
    $directory = Split-Path -Parent $resolvedOutputPath
    if (-not (Test-Path -LiteralPath $directory)) { New-Item -ItemType Directory -Path $directory | Out-Null }
    [IO.File]::WriteAllText($resolvedOutputPath, ($evidence | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false))
    Write-Output $resolvedOutputPath
} catch {
    throw "公开对象类型探针失败闭合：$($_.Exception.Message)"
} finally {
    if ($null -ne $workbook) { try { Invoke-ComBounded { $workbook.Close($false) } } catch { } }
    if ($null -ne $devKitWorkbook) { try { Invoke-ComBounded { $devKitWorkbook.Close($false) } } catch { } }
    if ($null -ne $excel) { try { Invoke-ComBounded { $excel.Quit() } } catch { } }
    foreach ($com in @($workbook, $devKitWorkbook, $excel)) {
        if ($null -ne $com -and [Runtime.InteropServices.Marshal]::IsComObject($com)) { [Runtime.InteropServices.Marshal]::FinalReleaseComObject($com) }
    }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
}
