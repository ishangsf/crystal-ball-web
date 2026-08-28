[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
    [string]$WorkbookPath,

    [Parameter()]
    [ValidatePattern('^[^!]+![A-Z]+[1-9][0-9]*$')]
    [string[]]$AssumptionReference = @(
        'Model!D4', 'Model!D5', 'Model!D6', 'Model!D7',
        'Model!D8', 'Model!D9', 'Model!D10', 'Model!D11',
        'Model!D12', 'Model!D13', 'Model!D14', 'Model!D15'
    ),

    [Parameter()]
    [ValidateRange(5, 120)]
    [int]$RetrySeconds = 30,

    [Parameter()]
    [string]$OutputPath = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$devKitWorkbookPath = 'C:\Program Files\Oracle\Crystal Ball\CBDevKit.xla'
$devKitAssemblyPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\DevKit.dll'
$crystalBallBinaryPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBAddIn.dll'
foreach ($requiredPath in @($devKitWorkbookPath, $devKitAssemblyPath, $crystalBallBinaryPath)) {
    if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) {
        throw "未找到 Crystal Ball 公共 DevKit 依赖：$requiredPath"
    }
}

$resolvedWorkbookPath = (Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedDevKitWorkbookPath = (Resolve-Path -LiteralPath $devKitWorkbookPath).Path
$resolvedDevKitAssemblyPath = (Resolve-Path -LiteralPath $devKitAssemblyPath).Path
$sourceHash = (Get-FileHash -LiteralPath $resolvedWorkbookPath -Algorithm SHA256).Hash
$crystalBallVersion = (Get-Item -LiteralPath $crystalBallBinaryPath).VersionInfo.FileVersion

if ($null -eq ('SalesCorrelation.NativeMethods' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace SalesCorrelation {
    public static class NativeMethods {
        [DllImport("user32.dll", SetLastError=true)]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    }
}
'@
}

function Invoke-ComRetry {
    param(
        [Parameter(Mandatory)][scriptblock]$Action,
        [int]$Seconds = $RetrySeconds
    )
    $deadline = (Get-Date).AddSeconds($Seconds)
    do {
        try {
            return & $Action
        } catch {
            $isBusy = $_.Exception.HResult -in @(-2147418111, -2147417846)
            if (-not $isBusy -or (Get-Date) -ge $deadline) { throw }
            Start-Sleep -Milliseconds 250
        }
    } while ($true)
}

function Invoke-DevKitMacro {
    param(
        [Parameter(Mandatory)][object]$Excel,
        [Parameter(Mandatory)][string]$DevKitWorkbookName,
        [Parameter(Mandatory)][string]$Macro,
        [object[]]$Arguments = @(),
        [int]$RetrySeconds = $RetrySeconds
    )
    $qualifiedMacro = "'$DevKitWorkbookName'!$Macro"
    Invoke-ComRetry -Seconds $RetrySeconds {
        switch ($Arguments.Count) {
            0 { $Excel.Run($qualifiedMacro) }
            1 { $Excel.Run($qualifiedMacro, $Arguments[0]) }
            2 { $Excel.Run($qualifiedMacro, $Arguments[0], $Arguments[1]) }
            3 { $Excel.Run($qualifiedMacro, $Arguments[0], $Arguments[1], $Arguments[2]) }
            default { throw "DevKit 查询参数数量超出支持范围：$($Arguments.Count)" }
        }
    }
}

function Convert-PublicValue {
    param([object]$Value)
    if ($null -eq $Value) { return $null }
    if ($Value -is [double] -or $Value -is [float] -or $Value -is [decimal]) {
        return [double]$Value
    }
    if ($Value -is [byte] -or $Value -is [int16] -or $Value -is [int32] -or $Value -is [int64]) {
        return [long]$Value
    }
    if ($Value -is [bool]) { return [bool]$Value }
    if ($Value -is [System.Array]) { return @($Value | ForEach-Object { Convert-PublicValue $_ }) }
    return [string]$Value
}

function Convert-PublicMacroResult {
    param([object]$Value)
    if ($null -eq $Value) { return $null }
    $result = [ordered]@{ type = $Value.GetType().FullName }
    if ($Value.GetType().IsPrimitive -or $Value -is [decimal] -or $Value -is [string]) {
        $result.raw = Convert-PublicValue $Value
        return $result
    }
    foreach ($propertyName in @('IsOk', 'IsUnexpectedError', 'Value', 'OldValue', 'Error', 'Msg', 'DetailMsg', 'Title', 'ElapsedTimeInMS')) {
        $property = $Value.GetType().GetProperty($propertyName, [Reflection.BindingFlags]'Public,Instance')
        if ($null -ne $property -and $property.CanRead) {
            try { $result[$propertyName] = Convert-PublicValue ($property.GetValue($Value)) } catch { $result[$propertyName] = "读取失败：$($_.Exception.GetBaseException().Message)" }
        }
    }
    return $result
}

$excel = $null
$sourceWorkbook = $null
$devKitWorkbook = $null
$publicDevKit = $null
$startedAt = Get-Date
$excelProcessId = 0
$excelProcessStartTimeUtc = $null
$excelProcessStartTimeTicks = 0L
$sourceHashAfter = $null
$sourceWorkbookModified = $null
$cleanupFailure = $false
$processExited = $false
$forcedTermination = $false
$quitRequested = $false
$cleanupDiagnostics = @()
$cbLoadedObservations = @()
$evidence = [ordered]@{
    schemaVersion = '1.0.0'
    evidenceType = 'crystal-ball-public-correlation-query'
    capturedAt = $startedAt.ToUniversalTime().ToString('o')
    status = 'blocked'
    source = [ordered]@{
        product = 'Oracle Crystal Ball'
        crystalBallVersion = $crystalBallVersion
        workbookPath = $resolvedWorkbookPath
        workbookSha256 = $sourceHash
        workbookSha256After = $null
        sourceWorkbookModified = $null
        workbookReadOnly = $false
        workbookMacrosDisabled = $true
        externalLinksUpdated = $false
        sourceWorkbookWritten = $false
        privatePayloadRead = $false
        privatePayloadInterpreted = $false
        devKitAssemblyPath = $resolvedDevKitAssemblyPath
    }
    request = [ordered]@{ assumptionReferences = @($AssumptionReference); pairCount = 0; repeatedCallsPerPair = 2; reverseRepeatedCallsPerPair = 2 }
    result = [ordered]@{ successfulPairCount = 0; repeatMatchedPairCount = 0; finiteRangePairCount = 0; validDiagonalPairCount = 0; symmetricPairCount = 0; pairs = @(); referenceVariantProbe = @(); matrixProbe = @(); enumeration = @() }
    interpretation = [ordered]@{ rawValuesOnly = $true; correlationSemanticsClaimed = $false; message = '相关性公共接口尚未完成有界审计。' }
    execution = [ordered]@{ durationMs = 0; cbLoadedObservations = @(); commands = @('CBLoaded','GetCorrelationByRef','GetCorrelation','EnumCorrelation') }
    cleanup = [ordered]@{ isolatedExcelProcessId = 0; isolatedExcelProcessStartTime = $null; quitRequested = $false; forcedTermination = $false; processExited = $false; diagnostics = @() }
    diagnostics = @()
}
try {
    $excel = New-Object -ComObject Excel.Application
    # Crystal Ball registers its Excel automation surface asynchronously.
    # Match the proven reference-capture startup order before opening DevKit.
    Start-Sleep -Seconds 5
    Invoke-ComRetry { $excel.Visible = $false }
    Invoke-ComRetry { $excel.DisplayAlerts = $false }
    Invoke-ComRetry { $excel.AskToUpdateLinks = $false }
    Invoke-ComRetry { $excel.EnableEvents = $false }
    # msoAutomationSecurityForceDisable. The source workbook's VBA is never executed.
    Invoke-ComRetry { $excel.AutomationSecurity = 3 }

    $excelHwnd = [IntPtr](Invoke-ComRetry { $excel.Hwnd })
    [uint32]$excelProcessIdNative = 0
    [void][SalesCorrelation.NativeMethods]::GetWindowThreadProcessId($excelHwnd, [ref]$excelProcessIdNative)
    if ($excelProcessIdNative -le 0) { throw '无法取得隔离 Excel 进程身份。' }
    $excelProcessId = [int]$excelProcessIdNative
    $ownedExcelProcess = Get-Process -Id $excelProcessId -ErrorAction Stop
    if ($ownedExcelProcess.ProcessName -ine 'EXCEL') { throw '隔离 Excel 进程名称不匹配。' }
    $excelProcessStartTimeUtc = $ownedExcelProcess.StartTime.ToUniversalTime()
    $excelProcessStartTimeTicks = $excelProcessStartTimeUtc.Ticks

    $devKitWorkbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedDevKitWorkbookPath, 0, $true) }
    if (-not [bool](Invoke-ComRetry { $devKitWorkbook.ReadOnly })) {
        throw 'Crystal Ball DevKit 未以只读模式打开。'
    }
    $devKitWorkbookName = [string](Invoke-ComRetry { $devKitWorkbook.Name })
    $loaded = $false
    $cbLoadedDeadline = (Get-Date).AddSeconds([Math]::Min(30, [Math]::Max(5, $RetrySeconds)))
    do {
        $loadedError = $null
        try { $loaded = [bool](Invoke-DevKitMacro -Excel $excel -DevKitWorkbookName $devKitWorkbookName -Macro 'CBLoaded' -RetrySeconds 1) }
        catch { $loaded = $false; $loadedError = $_.Exception.GetBaseException().Message }
        $cbLoadedObservations += [ordered]@{ utc = (Get-Date).ToUniversalTime().ToString('o'); loaded = $loaded; diagnostic = $loadedError }
        if (-not $loaded) { Start-Sleep -Milliseconds 500 }
    } while (-not $loaded -and (Get-Date) -lt $cbLoadedDeadline)
    if (-not $loaded) { throw 'Crystal Ball DevKit 未完成加载。' }

    $sourceWorkbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbookPath, 0, $true) }
    if (-not [bool](Invoke-ComRetry { $sourceWorkbook.ReadOnly })) {
        throw 'Oracle 示例工作簿未以只读模式打开。'
    }
    $worksheetName = ($AssumptionReference[0] -split '!', 2)[0]
    Invoke-ComRetry { $sourceWorkbook.Worksheets.Item($worksheetName).Activate() }

    [void][Reflection.Assembly]::LoadFrom($resolvedDevKitAssemblyPath)
    $devKitType = [Type]::GetType('Decisioneering.CB.CBDevKit.CBDevKit, DevKit', $true)
    $method = $devKitType.GetMethod('GetCorrelationByRef', [Type[]]@([object], [object]))
    if ($null -eq $method) { throw '公共 DevKit 未公开 GetCorrelationByRef(Object,Object)。' }
    $enumMethod = $devKitType.GetMethod('EnumCorrelation')
    if ($null -eq $enumMethod) { throw '公共 DevKit 未公开 EnumCorrelation(ref,ref,ref)。' }
    $publicDevKit = [Activator]::CreateInstance($devKitType)

    $pairs = @()
    for ($leftIndex = 0; $leftIndex -lt $AssumptionReference.Count; $leftIndex += 1) {
        for ($rightIndex = $leftIndex; $rightIndex -lt $AssumptionReference.Count; $rightIndex += 1) {
            $left = $AssumptionReference[$leftIndex]
            $right = $AssumptionReference[$rightIndex]
            $first = $null
            $second = $null
            $firstError = $null
            $secondError = $null
            $reverseFirst = $null
            $reverseSecond = $null
            $reverseFirstError = $null
            $reverseSecondError = $null
            try { $first = Convert-PublicValue (Invoke-DevKitMacro -Excel $excel -DevKitWorkbookName $devKitWorkbookName -Macro 'GetCorrelationByRef' -Arguments @($left, $right)) } catch { $firstError = $_.Exception.GetBaseException().Message }
            try { $second = Convert-PublicValue (Invoke-DevKitMacro -Excel $excel -DevKitWorkbookName $devKitWorkbookName -Macro 'GetCorrelationByRef' -Arguments @($left, $right)) } catch { $secondError = $_.Exception.GetBaseException().Message }
            if ($left -ne $right) {
                try { $reverseFirst = Convert-PublicValue (Invoke-DevKitMacro -Excel $excel -DevKitWorkbookName $devKitWorkbookName -Macro 'GetCorrelationByRef' -Arguments @($right, $left)) } catch { $reverseFirstError = $_.Exception.GetBaseException().Message }
                try { $reverseSecond = Convert-PublicValue (Invoke-DevKitMacro -Excel $excel -DevKitWorkbookName $devKitWorkbookName -Macro 'GetCorrelationByRef' -Arguments @($right, $left)) } catch { $reverseSecondError = $_.Exception.GetBaseException().Message }
            }
            $pairs += [ordered]@{
                left = $left
                right = $right
                first = $first
                second = $second
                repeatMatched = ($null -eq $firstError -and $null -eq $secondError -and (($first | ConvertTo-Json -Compress) -eq ($second | ConvertTo-Json -Compress)))
                reverseFirst = $reverseFirst
                reverseSecond = $reverseSecond
                reverseRepeatMatched = ($left -eq $right -or ($null -eq $reverseFirstError -and $null -eq $reverseSecondError -and (($reverseFirst | ConvertTo-Json -Compress) -eq ($reverseSecond | ConvertTo-Json -Compress))))
                symmetric = ($left -eq $right -or ($null -eq $reverseFirstError -and (($first | ConvertTo-Json -Compress) -eq ($reverseFirst | ConvertTo-Json -Compress))))
                firstError = $firstError
                secondError = $secondError
                reverseFirstError = $reverseFirstError
                reverseSecondError = $reverseSecondError
            }
        }
    }

    $successfulPairs = @($pairs | Where-Object { $null -eq $_.firstError -and $null -eq $_.secondError })
    $repeatMatchedPairs = @($successfulPairs | Where-Object { $_.repeatMatched })
    $finiteRangePairs = @($repeatMatchedPairs | Where-Object {
        $firstValue = [double]$_.first; $secondValue = [double]$_.second
        $_.first -is [ValueType] -and $_.second -is [ValueType] -and
        -not [double]::IsNaN($firstValue) -and -not [double]::IsInfinity($firstValue) -and
        -not [double]::IsNaN($secondValue) -and -not [double]::IsInfinity($secondValue) -and
        $firstValue -ge -1 -and $firstValue -le 1 -and $secondValue -ge -1 -and $secondValue -le 1
    })
    $validDiagonalPairs = @($finiteRangePairs | Where-Object { $_.left -ne $_.right -or [double]$_.first -eq 1 })
    $symmetricPairs = @($finiteRangePairs | Where-Object { $_.left -eq $_.right -or ($_.reverseRepeatMatched -and $_.symmetric) })
    $firstSheet = ($AssumptionReference[0] -split '!', 2)[0]
    $firstCell = ($AssumptionReference[0] -split '!', 2)[1]
    $secondCell = ($AssumptionReference[1] -split '!', 2)[1]
    $sourceWorkbookName = [string](Invoke-ComRetry { $sourceWorkbook.Name })
    $referenceVariantProbe = @()
    foreach ($variant in @(
        [ordered]@{ name = 'sheet-qualified'; left = $AssumptionReference[0]; right = $AssumptionReference[1] },
        [ordered]@{ name = 'active-sheet-local'; left = $firstCell; right = $secondCell },
        [ordered]@{ name = 'quoted-sheet-qualified'; left = "'$firstSheet'!$firstCell"; right = "'$firstSheet'!$secondCell" },
        [ordered]@{ name = 'workbook-sheet-qualified'; left = "[$sourceWorkbookName]$firstSheet!$firstCell"; right = "[$sourceWorkbookName]$firstSheet!$secondCell" }
    )) {
        try {
            $referenceVariantProbe += [ordered]@{
                name = $variant.name
                left = $variant.left
                right = $variant.right
                value = Convert-PublicValue (Invoke-DevKitMacro -Excel $excel -DevKitWorkbookName $devKitWorkbookName -Macro 'GetCorrelationByRef' -Arguments @($variant.left, $variant.right))
                error = $null
            }
        } catch {
            $referenceVariantProbe += [ordered]@{ name = $variant.name; left = $variant.left; right = $variant.right; value = $null; error = $_.Exception.GetBaseException().Message }
        }
    }
    $matrixProbe = @()
    for ($row = 1; $row -le $AssumptionReference.Count; $row += 1) {
        for ($column = 1; $column -le $AssumptionReference.Count; $column += 1) {
            try {
                $matrixProbe += [ordered]@{
                    assumptionReference = $AssumptionReference[0]
                    column = $column
                    row = $row
                    value = Convert-PublicValue (Invoke-DevKitMacro -Excel $excel -DevKitWorkbookName $devKitWorkbookName -Macro 'GetCorrelation' -Arguments @($AssumptionReference[0], $column, $row))
                    error = $null
                }
            } catch {
                $matrixProbe += [ordered]@{ assumptionReference = $AssumptionReference[0]; column = $column; row = $row; value = $null; error = $_.Exception.GetBaseException().Message }
            }
        }
    }
    $enumerated = @()
    $enumerationSeen = @{}
    for ($index = 0; $index -lt 256; $index += 1) {
        $arguments = [object[]]@($null, $null, $null)
        try {
            $returned = $enumMethod.Invoke($publicDevKit, $arguments)
            $entry = [ordered]@{
                index = $index
                assumption1 = Convert-PublicValue $arguments[0]
                assumption2 = Convert-PublicValue $arguments[1]
                correlation = Convert-PublicValue $arguments[2]
                result = Convert-PublicMacroResult $returned
                error = $null
            }
            $enumerated += $entry
            $key = "$($entry.assumption1)|$($entry.assumption2)|$($entry.correlation)|$($entry.result | ConvertTo-Json -Compress)"
            if ($enumerationSeen.ContainsKey($key)) { break }
            $enumerationSeen[$key] = $true
            if ($entry.result.Contains('IsOk') -and -not [bool]$entry.result.IsOk) { break }
        } catch {
            $enumerated += [ordered]@{ index = $index; assumption1 = $null; assumption2 = $null; correlation = $null; result = $null; error = $_.Exception.GetBaseException().Message }
            break
        }
    }
    $evidence = [ordered]@{
        schemaVersion = '1.0.0'
        evidenceType = 'crystal-ball-public-correlation-query'
        capturedAt = (Get-Date).ToUniversalTime().ToString('o')
        status = if ($validDiagonalPairs.Count -eq $pairs.Count -and $symmetricPairs.Count -eq $pairs.Count) { 'captured-repeatable-correlation-matrix' } elseif ($successfulPairs.Count) { 'unavailable-public-api-returned-noncoefficient-status-values' } else { 'unavailable' }
        source = [ordered]@{
            product = 'Oracle Crystal Ball'
            crystalBallVersion = $crystalBallVersion
            workbookPath = $resolvedWorkbookPath
            workbookSha256 = $sourceHash
            workbookSha256After = (Get-FileHash -LiteralPath $resolvedWorkbookPath -Algorithm SHA256).Hash
            sourceWorkbookModified = ((Get-FileHash -LiteralPath $resolvedWorkbookPath -Algorithm SHA256).Hash -ne $sourceHash)
            workbookReadOnly = [bool](Invoke-ComRetry { $sourceWorkbook.ReadOnly })
            workbookMacrosDisabled = $true
            externalLinksUpdated = $false
            sourceWorkbookWritten = $false
            privatePayloadRead = $false
            privatePayloadInterpreted = $false
            devKitAssemblyPath = $resolvedDevKitAssemblyPath
            publicType = $devKitType.FullName
            publicMethod = $method.ToString()
            publicEnumerationMethod = $enumMethod.ToString()
            excelProcessId = $excelProcessId
            excelProcessStartTime = $excelProcessStartTimeUtc.ToString('o')
        }
        request = [ordered]@{
            assumptionReferences = @($AssumptionReference)
            pairCount = $pairs.Count
            repeatedCallsPerPair = 2
            reverseRepeatedCallsPerPair = 2
        }
        result = [ordered]@{
            successfulPairCount = $successfulPairs.Count
            repeatMatchedPairCount = $repeatMatchedPairs.Count
            finiteRangePairCount = $finiteRangePairs.Count
            validDiagonalPairCount = $validDiagonalPairs.Count
            symmetricPairCount = $symmetricPairs.Count
            pairs = $pairs
            referenceVariantProbe = $referenceVariantProbe
            matrixProbe = $matrixProbe
            enumeration = $enumerated
        }
        interpretation = [ordered]@{
            rawValuesOnly = $true
            correlationSemanticsClaimed = ($validDiagonalPairs.Count -eq $pairs.Count -and $symmetricPairs.Count -eq $pairs.Count)
            message = if ($validDiagonalPairs.Count -eq $pairs.Count -and $symmetricPairs.Count -eq $pairs.Count) { '公共 DevKit 返回值通过有限范围、重复性、对角线和对称性校验；未执行正定性校验。' } else { '公共 GetCorrelationByRef/GetCorrelation 返回值未通过有限相关系数、对角线或对称性合同（当前观测到状态值 2）；EnumCorrelation 返回状态值且未填充输出参数，不得解释为相关矩阵。' }
        }
        execution = [ordered]@{ durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds); cbLoadedObservations = $cbLoadedObservations; commands = @('CBLoaded','GetCorrelationByRef','GetCorrelation','EnumCorrelation') }
    }
} catch {
    $evidence.status = 'blocked'
    $evidence.diagnostics += $_.Exception.GetBaseException().Message
} finally {
    try { $sourceHashAfter = (Get-FileHash -LiteralPath $resolvedWorkbookPath -Algorithm SHA256).Hash; $sourceWorkbookModified = ($sourceHashAfter -ne $sourceHash) } catch { $cleanupFailure = $true; $cleanupDiagnostics += "源 SHA after 读取失败：$($_.Exception.Message)" }
    if ($null -ne $sourceWorkbook) { try { Invoke-ComRetry { $sourceWorkbook.Close($false) } 10 } catch { $cleanupFailure = $true; $cleanupDiagnostics += "源工作簿关闭失败：$($_.Exception.Message)" } }
    if ($null -ne $devKitWorkbook) { try { Invoke-ComRetry { $devKitWorkbook.Close($false) } 10 } catch { $cleanupFailure = $true; $cleanupDiagnostics += "DevKit 关闭失败：$($_.Exception.Message)" } }
    if ($null -ne $excel) { $quitRequested = $true; try { Invoke-ComRetry { $excel.Quit() } 10 } catch { $cleanupFailure = $true; $cleanupDiagnostics += "Excel Quit 失败：$($_.Exception.Message)" } }
    if ($null -ne $publicDevKit -and [Runtime.InteropServices.Marshal]::IsComObject($publicDevKit)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($publicDevKit) }
    if ($null -ne $sourceWorkbook -and [Runtime.InteropServices.Marshal]::IsComObject($sourceWorkbook)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($sourceWorkbook) }
    if ($null -ne $devKitWorkbook -and [Runtime.InteropServices.Marshal]::IsComObject($devKitWorkbook)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($devKitWorkbook) }
    if ($null -ne $excel -and [Runtime.InteropServices.Marshal]::IsComObject($excel)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel) }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
    if ($excelProcessId -gt 0 -and $excelProcessStartTimeTicks -gt 0) {
        $waitDeadline = (Get-Date).AddSeconds(10)
        do {
            $remainingProcess = Get-Process -Id $excelProcessId -ErrorAction SilentlyContinue
            if ($null -eq $remainingProcess) { $processExited = $true; break }
            $remainingStartTicks = 0L
            try { $remainingStartTicks = $remainingProcess.StartTime.ToUniversalTime().Ticks } catch { $remainingStartTicks = -1L }
            if ($remainingProcess.ProcessName -ine 'EXCEL' -or $remainingStartTicks -ne $excelProcessStartTimeTicks) { $cleanupFailure = $true; $cleanupDiagnostics += '隔离 Excel 进程身份复核不匹配，拒绝终止。'; break }
            Start-Sleep -Milliseconds 250
        } while ((Get-Date) -lt $waitDeadline)
        if (-not $processExited -and -not $cleanupFailure) {
            try { Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop; $forcedTermination = $true } catch { $cleanupFailure = $true; $cleanupDiagnostics += "隔离 Excel 强制终止失败：$($_.Exception.Message)" }
            $processExited = ($null -eq (Get-Process -Id $excelProcessId -ErrorAction SilentlyContinue))
        }
    } else { $processExited = ($null -eq $excel) }
    if ($null -ne $evidence.source) { $evidence.source.workbookSha256After = $sourceHashAfter; $evidence.source.sourceWorkbookModified = $sourceWorkbookModified }
    $evidence.execution.cbLoadedObservations = $cbLoadedObservations
    $evidence.execution.durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds)
    $evidence.cleanup = [ordered]@{ isolatedExcelProcessId = $excelProcessId; isolatedExcelProcessStartTime = if ($null -ne $excelProcessStartTimeUtc) { $excelProcessStartTimeUtc.ToString('o') } else { $null }; quitRequested = $quitRequested; forcedTermination = $forcedTermination; processExited = $processExited; diagnostics = $cleanupDiagnostics }
    if ($sourceWorkbookModified -eq $true -or $cleanupFailure -or -not $processExited) { $evidence.status = 'blocked'; $evidence.diagnostics += @($cleanupDiagnostics | Where-Object { $_ }) }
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
