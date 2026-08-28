[CmdletBinding()]
param(
  [Parameter()]
  [string]$WorkbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Return on Investment.xlsx',
  [Parameter()]
  [string]$InputPath = 'artifacts/roi-public-trial-values-raw-a.json',
  [Parameter()]
  [string]$AnalysisPath = 'artifacts/roi-irr-numeric-parity-analysis.json',
  [Parameter()]
  [string]$OutputPath = 'artifacts/roi-visible-formula-excel-probe.json',
  [Parameter()]
  [ValidateRange(30, 1800)]
  [int]$TimeoutSeconds = 300
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$expectedWorkbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398'
$expectedTrials = 1000
$sheetName = 'ROI Model'
$forecastReference = 'D15'
$assumptionReferences = @('D21','E21','F21','G21','H21','D25','E25','F25','G25','H25','D30','E30','F30','G30','H30','D34','E34','F34','G34','H34','D38','E38','F38','G38','H38')
$cashFlowReferences = @('C53','D53','E53','F53','G53','H53')

function Ensure-NativeType {
  if (-not ([System.Management.Automation.PSTypeName]'RoiVisibleFormulaProbe.NativeMethods').Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace RoiVisibleFormulaProbe {
  public static class NativeMethods {
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    public static uint WindowProcessId(IntPtr hWnd) { uint processId; return hWnd == IntPtr.Zero || GetWindowThreadProcessId(hWnd, out processId) == 0 ? 0 : processId; }
  }
}
'@ -Language CSharp
  }
}

function Invoke-ComRetry {
  param([Parameter(Mandatory)][scriptblock]$Action, [int]$RetrySeconds = 120)
  $deadline = (Get-Date).AddSeconds($RetrySeconds)
  do {
    try { return & $Action }
    catch {
      if ($_.Exception.HResult -notin @(-2147418111, -2147417846, -2146777998) -or (Get-Date) -ge $deadline) { throw }
      Start-Sleep -Milliseconds 300
    }
  } while ($true)
}

function Release-ComObject {
  param([object]$Value)
  if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) {
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value)
  }
}

function Get-OrderedBits {
  param([Parameter(Mandatory)][double]$Value)
  $bits = [BitConverter]::DoubleToInt64Bits($Value)
  if ($bits -lt 0) { return [decimal]([Int64]::MinValue) - [decimal]$bits }
  return [decimal]$bits
}

function Get-UlpDistance {
  param([Parameter(Mandatory)][double]$Left, [Parameter(Mandatory)][double]$Right)
  return [Math]::Abs((Get-OrderedBits $Left) - (Get-OrderedBits $Right)).ToString('0', [Globalization.CultureInfo]::InvariantCulture)
}

function Get-OutputPath {
  param([Parameter(Mandatory)][string]$Path)
  if ([IO.Path]::IsPathRooted($Path)) { return [IO.Path]::GetFullPath($Path) }
  return [IO.Path]::GetFullPath((Join-Path (Get-Location) $Path))
}

function Get-FiniteDouble {
  param([Parameter(Mandatory)][object]$Value, [Parameter(Mandatory)][string]$Label)
  try { $number = [double]$Value } catch { throw "$Label 无法转换为数值。" }
  if (-not [double]::IsFinite($number)) { throw "$Label 必须是有限数值。" }
  return $number
}

function Wait-CalculationDone {
  param([Parameter(Mandatory)][object]$Excel, [int]$WaitSeconds = 60)
  $deadline = (Get-Date).AddSeconds($WaitSeconds)
  do {
    $state = [int](Invoke-ComRetry { $Excel.CalculationState })
    if ($state -eq 0) { return }
    Start-Sleep -Milliseconds 100
  } while ((Get-Date) -lt $deadline)
  throw "Excel 计算未在 ${WaitSeconds} 秒内完成。"
}

$resolvedWorkbook = $null
$resolvedInput = $null
$resolvedAnalysis = $null
$resolvedOutput = $null
$workbookHashBefore = $null
$inputHash = $null
$analysisHash = $null
$excel = $null
$sourceWorkbook = $null
$sourceWorksheet = $null
$derivedWorkbook = $null
$derivedWorksheet = $null
$excelProcessId = 0
$excelStartTicks = 0
$startedAt = Get-Date
$probe = [ordered]@{
  schemaVersion = '1.0.0'
  evidenceType = 'roi-visible-formula-excel-probe'
  status = 'blocked'
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  source = [ordered]@{
    workbookPath = $WorkbookPath
    workbookSha256Before = $null
    workbookSha256After = $null
    sourceWorkbookModified = $null
    workbookOpenedReadOnly = $false
    workbookSaved = $false
    sourceVbaExecuted = $false
    externalLinksUpdated = $false
    macrosDisabled = $true
    privateOraclePayloadRead = $false
    sheetName = $sheetName
    forecastReference = $forecastReference
    assumptionReferences = $assumptionReferences
    cashFlowReferences = $cashFlowReferences
  }
  inputs = [ordered]@{ rawPath = $InputPath; rawSha256 = $null; analysisPath = $AnalysisPath; analysisSha256 = $null; trialCount = $expectedTrials }
  execution = [ordered]@{ engine = 'Microsoft Excel visible formula calculation'; excelVersion = $null; calculationMode = 'manual'; completed = 0; durationMs = 0; derivedWorkbookUnsaved = $true; inputReadbackExactCount = 0; workbookContext = $null; trialZeroInputChanged = $false; trialZeroOutputsChanged = $null }
  visibleFormulaContract = $null
  comparison = $null
  results = @()
  cleanup = [ordered]@{ isolatedExcelProcessId = 0; isolatedExcelProcessStartTime = $null; isolatedExcelProcessStartTimeTicks = 0; sourceCloseWithoutSaveRequested = $false; derivedCloseWithoutSaveRequested = $false; quitRequested = $false; forcedTermination = $false; processExited = $false }
  diagnostics = @()
}

try {
  if ([string]::IsNullOrWhiteSpace($WorkbookPath) -or [string]::IsNullOrWhiteSpace($InputPath) -or [string]::IsNullOrWhiteSpace($AnalysisPath) -or [string]::IsNullOrWhiteSpace($OutputPath)) { throw 'WorkbookPath、InputPath、AnalysisPath 和 OutputPath 不得为空。' }
  $resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath -ErrorAction Stop).Path
  $resolvedInput = (Resolve-Path -LiteralPath $InputPath -ErrorAction Stop).Path
  $resolvedAnalysis = (Resolve-Path -LiteralPath $AnalysisPath -ErrorAction Stop).Path
  $resolvedOutput = Get-OutputPath $OutputPath
  $outputDirectory = Split-Path -Parent $resolvedOutput
  if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null }
  if (@($resolvedWorkbook, $resolvedInput, $resolvedAnalysis) -contains $resolvedOutput) { throw 'OutputPath 不得覆盖源工作簿或输入证据。' }
  $workbookHashBefore = (Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash.ToUpperInvariant()
  $inputHash = (Get-FileHash -LiteralPath $resolvedInput -Algorithm SHA256).Hash.ToUpperInvariant()
  $analysisHash = (Get-FileHash -LiteralPath $resolvedAnalysis -Algorithm SHA256).Hash.ToUpperInvariant()
  if ($workbookHashBefore -ne $expectedWorkbookSha256) { throw "ROI 工作簿 SHA-256 不匹配：$workbookHashBefore。" }
  $raw = Get-Content -LiteralPath $resolvedInput -Raw | ConvertFrom-Json
  $analysis = Get-Content -LiteralPath $resolvedAnalysis -Raw | ConvertFrom-Json
  if ($raw.status -ne 'completed' -or $raw.runConfiguration.trials -ne $expectedTrials -or $raw.extraction.table.trials.Count -ne $expectedTrials) { throw 'ROI 公开 Trial Values 不是完整的 1000 条输入。' }
  if ($analysis.evidenceType -ne 'roi-irr-numeric-parity-analysis' -or $analysis.sampleCount -ne $expectedTrials -or $analysis.cashFlowSamples.Count -ne $expectedTrials) { throw 'ROI IRR 分析证据不是完整的 1000 条现金流。' }
  $probe.source.workbookPath = $resolvedWorkbook
  $probe.source.workbookSha256Before = $workbookHashBefore
  $probe.inputs.rawPath = $resolvedInput
  $probe.inputs.rawSha256 = $inputHash
  $probe.inputs.analysisPath = $resolvedAnalysis
  $probe.inputs.analysisSha256 = $analysisHash

  Ensure-NativeType
  $excel = New-Object -ComObject Excel.Application
  Invoke-ComRetry { $excel.Visible = $false }
  Invoke-ComRetry { $excel.DisplayAlerts = $false }
  Invoke-ComRetry { $excel.AskToUpdateLinks = $false }
  Invoke-ComRetry { $excel.EnableEvents = $false }
  Invoke-ComRetry { $excel.AutomationSecurity = 3 }
  Start-Sleep -Milliseconds 2000
  $excelProcessId = [uint32][RoiVisibleFormulaProbe.NativeMethods]::WindowProcessId([IntPtr](Invoke-ComRetry { $excel.Hwnd }))
  if ($excelProcessId -le 0) { throw '无法取得隔离 Excel PID。' }
  $ownedProcess = Get-Process -Id ([int]$excelProcessId) -ErrorAction Stop
  if (-not [string]::Equals([string]$ownedProcess.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase)) { throw '隔离进程不是 Excel。' }
  $excelStartTicks = $ownedProcess.StartTime.ToUniversalTime().Ticks
  $probe.cleanup.isolatedExcelProcessId = [int]$excelProcessId
  $probe.cleanup.isolatedExcelProcessStartTime = $ownedProcess.StartTime.ToUniversalTime().ToString('o')
  $probe.cleanup.isolatedExcelProcessStartTimeTicks = $excelStartTicks
  $probe.execution.excelVersion = [string](Invoke-ComRetry { $excel.Version })

  $sourceWorkbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbook, 0, $true) } $TimeoutSeconds
  $probe.source.workbookOpenedReadOnly = [bool](Invoke-ComRetry { $sourceWorkbook.ReadOnly })
  if (-not $probe.source.workbookOpenedReadOnly) { throw '源工作簿未以只读模式打开。' }
  $sourceWorksheet = Invoke-ComRetry { $sourceWorkbook.Worksheets.Item($sheetName) }
  $forecastCell = Invoke-ComRetry { $sourceWorksheet.Range($forecastReference) }
  $forecastFormula = [string](Invoke-ComRetry { $forecastCell.Formula })
  Release-ComObject $forecastCell
  if ($forecastFormula -ne '=IF(ISERROR(IRR(C53:H53))=TRUE,"N/A",IRR(C53:H53))') { throw "ROI Model!D15 可见公式不符合公开合同：$forecastFormula" }
  $formulaMap = [ordered]@{ forecast = $forecastFormula; cashFlows = [ordered]@{} }
  foreach ($address in $cashFlowReferences) { $cell = Invoke-ComRetry { $sourceWorksheet.Range($address) }; try { $formulaMap.cashFlows[$address] = [string](Invoke-ComRetry { $cell.Formula }) } finally { Release-ComObject $cell } }
  $probe.visibleFormulaContract = $formulaMap

  # Copy every source worksheet into a new unsaved workbook. The source remains
  # read-only; only this complete disposable workbook receives trial inputs.
  $sourceSheetCount = [int](Invoke-ComRetry { $sourceWorkbook.Worksheets.Count })
  $sourceNameCount = [int](Invoke-ComRetry { $sourceWorkbook.Names.Count })
  if ($sourceSheetCount -le 0) { throw '源工作簿没有可复制的工作表。' }
  Invoke-ComRetry { $sourceWorkbook.Worksheets.Copy() }
  $derivedWorkbook = Invoke-ComRetry { $excel.ActiveWorkbook }
  if ($null -eq $derivedWorkbook) { throw '未创建内存派生工作簿。' }
  $derivedName = [string](Invoke-ComRetry { $derivedWorkbook.Name })
  $sourceName = [string](Invoke-ComRetry { $sourceWorkbook.Name })
  if ([string]::Equals($derivedName, $sourceName, [StringComparison]::OrdinalIgnoreCase)) { throw '派生工作簿身份与源工作簿相同。' }
  $derivedSheetCount = [int](Invoke-ComRetry { $derivedWorkbook.Worksheets.Count })
  $derivedNameCount = [int](Invoke-ComRetry { $derivedWorkbook.Names.Count })
  if ($derivedSheetCount -ne $sourceSheetCount -or $derivedNameCount -ne $sourceNameCount) { throw "派生工作簿上下文不完整：工作表 $derivedSheetCount/$sourceSheetCount，名称 $derivedNameCount/$sourceNameCount。" }
  $probe.execution.workbookContext = [ordered]@{
    sourceWorkbookName = $sourceName
    derivedWorkbookName = $derivedName
    sourceSheetCount = $sourceSheetCount
    derivedSheetCount = $derivedSheetCount
    sourceDefinedNameCount = $sourceNameCount
    derivedDefinedNameCount = $derivedNameCount
    completeWorkbookCopy = $true
  }
  $derivedWorksheet = Invoke-ComRetry { $derivedWorkbook.Worksheets.Item($sheetName) }
  Invoke-ComRetry { $excel.Calculation = -4135 }
  # Calculate the complete copied workbook once so all dependency caches and
  # defined-name links are live. Per-trial Calculate below is then sufficient
  # after the 25 individual input writes and avoids an O(1000) full rebuild.
  # CalculateFull is the Excel COM full-workbook calculation; FullRebuild is
  # intentionally avoided because this workbook's named dependencies can make
  # a rebuild unbounded while adding no evidence value.
  Invoke-ComRetry { $excel.CalculateFull() } 60
  Wait-CalculationDone -Excel $excel -WaitSeconds 60

  $overallDeadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $excelVsOracleExact = 0
  $excelVsFormulaExact = 0
  $cashFlowExactTrials = 0
  $maximumOracleDifference = 0.0
  $maximumFormulaDifference = 0.0
  $firstOracleDifference = $null
  $firstFormulaDifference = $null
  $inputReadbackExactCount = 0
  $baselineFlows = [double[]]@()
  foreach ($address in $cashFlowReferences) { $cell = Invoke-ComRetry { $sourceWorksheet.Range($address) }; try { $baselineFlows += Get-FiniteDouble (Invoke-ComRetry { $cell.Value2 }) "基线 $address" } finally { Release-ComObject $cell } }
  $baselineForecastCell = Invoke-ComRetry { $sourceWorksheet.Range($forecastReference) }
  try { $baselineForecast = Get-FiniteDouble (Invoke-ComRetry { $baselineForecastCell.Value2 }) '基线 D15' } finally { Release-ComObject $baselineForecastCell }
  $trialZeroInputChanged = $false
  foreach ($address in $assumptionReferences) { $cell = Invoke-ComRetry { $sourceWorksheet.Range($address) }; try { $baselineValue = Get-FiniteDouble (Invoke-ComRetry { $cell.Value2 }) "基线 $address"; $trialValue = Get-FiniteDouble $raw.extraction.table.trials[0].PSObject.Properties["$sheetName!$address"].Value "$address[0]"; if (-not [object]::Equals($baselineValue, $trialValue)) { $trialZeroInputChanged = $true } } finally { Release-ComObject $cell } }
  $probe.execution.trialZeroInputChanged = $trialZeroInputChanged
  $trialZeroOutputsChanged = $null
  for ($index = 0; $index -lt $expectedTrials; $index += 1) {
    if ((Get-Date) -ge $overallDeadline) { throw "Excel 可见公式探针超时：$index/$expectedTrials。" }
    $rawRow = $raw.extraction.table.trials[$index]
    $analysisRow = $analysis.cashFlowSamples[$index]
    if ([int]$rawRow.trialIndex -ne $index -or [int]$analysisRow.trialIndex -ne $index) { throw "Trial Values 索引不连续：$index。" }
    foreach ($rowNumber in @(21, 25, 30, 34, 38)) {
      $values = [object[,]]::new(1, 5)
      $columnIndex = 0
      foreach ($column in @('D', 'E', 'F', 'G', 'H')) {
        $address = "$column$rowNumber"
        $property = $rawRow.PSObject.Properties["$sheetName!$address"]
        if ($null -eq $property) { throw "缺少公开假设值：$address[$index]。" }
        $values[0, $columnIndex] = Get-FiniteDouble $property.Value "$address[$index]"
        $columnIndex += 1
      }
      $range = Invoke-ComRetry { $derivedWorksheet.Range("D$rowNumber:H$rowNumber") }
      try { for ($columnIndex = 0; $columnIndex -lt 5; $columnIndex += 1) { $cell = Invoke-ComRetry { $derivedWorksheet.Range("$(@('D','E','F','G','H')[$columnIndex])$rowNumber") }; try { $number = [double]$values[0, $columnIndex]; Invoke-ComRetry { $cell.Value2 = $number }; $readback = Get-FiniteDouble (Invoke-ComRetry { $cell.Value2 }) "$($cell.Address)[$index]"; if (-not [object]::Equals($number, $readback)) { throw "输入回读不一致：$rowNumber/$columnIndex。" }; $inputReadbackExactCount += 1; $probe.execution.inputReadbackExactCount = $inputReadbackExactCount } finally { Release-ComObject $cell } } } finally { Release-ComObject $range }
    }
    # Workbook.Calculate is not exposed by this Excel COM wrapper. Application
    # Calculate is the supported equivalent and keeps the source read-only.
    Invoke-ComRetry { $excel.Calculate() } 60
    Wait-CalculationDone -Excel $excel -WaitSeconds 60
    $flowRange = Invoke-ComRetry { $derivedWorksheet.Range('C53:H53') }
    try {
      $flowValues = Invoke-ComRetry { $flowRange.Value2 }
      if ($flowValues -is [Array] -and $flowValues.Rank -eq 2) { $excelFlows = [double[]]@(0..5 | ForEach-Object { Get-FiniteDouble $flowValues.GetValue(0, $_) "C53:H53[$index]" }) }
      elseif ($flowValues -is [Array] -and $flowValues.Rank -eq 1 -and $flowValues.Count -eq 6) { $excelFlows = [double[]]@($flowValues | ForEach-Object { Get-FiniteDouble $_ "C53:H53[$index]" }) }
      else { throw 'Excel C53:H53 未返回可验证的六列数组。' }
    } finally { Release-ComObject $flowRange }
    $forecastCell = Invoke-ComRetry { $derivedWorksheet.Range($forecastReference) }
    try { $excelIrr = Get-FiniteDouble (Invoke-ComRetry { $forecastCell.Value2 }) "D15[$index]" } finally { Release-ComObject $forecastCell }
    $oracleIrr = Get-FiniteDouble $rawRow.PSObject.Properties["$sheetName!$forecastReference"].Value "Oracle D15[$index]"
    $formulaFlows = [double[]]@($analysisRow.cashFlows | ForEach-Object { Get-FiniteDouble $_ "公式引擎现金流[$index]" })
    $formulaIrr = Get-FiniteDouble $analysis.currentFormulaEngine.results[$index] "公式引擎 D15[$index]"
    $flowExact = $true
    for ($flowIndex = 0; $flowIndex -lt $cashFlowReferences.Count; $flowIndex += 1) { if (-not [object]::Equals($excelFlows[$flowIndex], $formulaFlows[$flowIndex])) { $flowExact = $false; $delta = [Math]::Abs($excelFlows[$flowIndex] - $formulaFlows[$flowIndex]); $maximumFormulaDifference = [Math]::Max($maximumFormulaDifference, $delta); if ($null -eq $firstFormulaDifference) { $firstFormulaDifference = [ordered]@{ trialIndex = $index; address = $cashFlowReferences[$flowIndex]; excel = $excelFlows[$flowIndex]; formulaEngine = $formulaFlows[$flowIndex]; absoluteDifference = $delta; ulpDistance = Get-UlpDistance $excelFlows[$flowIndex] $formulaFlows[$flowIndex] } } } }
    if ($flowExact) { $cashFlowExactTrials += 1 }
    $oracleExact = [object]::Equals($excelIrr, $oracleIrr)
    $formulaExact = [object]::Equals($excelIrr, $formulaIrr)
    if ($oracleExact) { $excelVsOracleExact += 1 }
    if ($formulaExact) { $excelVsFormulaExact += 1 }
    $oracleDifference = [Math]::Abs($excelIrr - $oracleIrr)
    $formulaDifference = [Math]::Abs($excelIrr - $formulaIrr)
    $maximumOracleDifference = [Math]::Max($maximumOracleDifference, $oracleDifference)
    $maximumFormulaDifference = [Math]::Max($maximumFormulaDifference, $formulaDifference)
    if ($null -eq $firstOracleDifference -and -not $oracleExact) { $firstOracleDifference = [ordered]@{ trialIndex = $index; excel = $excelIrr; oracle = $oracleIrr; absoluteDifference = $oracleDifference; ulpDistance = Get-UlpDistance $excelIrr $oracleIrr } }
    if ($null -eq $firstFormulaDifference -and -not $formulaExact) { $firstFormulaDifference = [ordered]@{ trialIndex = $index; excel = $excelIrr; formulaEngine = $formulaIrr; absoluteDifference = $formulaDifference; ulpDistance = Get-UlpDistance $excelIrr $formulaIrr } }
    $probe.results += [ordered]@{ trialIndex = $index; excelCashFlows = $excelFlows; formulaEngineCashFlows = $formulaFlows; oracleD15 = $oracleIrr; excelD15 = $excelIrr; formulaEngineD15 = $formulaIrr; cashFlowsExact = $flowExact; excelVsOracleExact = $oracleExact; excelVsFormulaEngineExact = $formulaExact }
    $probe.execution.completed = $index + 1
    if ($index -eq 0 -and $trialZeroInputChanged) {
      $changed = $false
      for ($flowIndex = 0; $flowIndex -lt $baselineFlows.Count; $flowIndex += 1) { if (-not [object]::Equals($baselineFlows[$flowIndex], $excelFlows[$flowIndex])) { $changed = $true } }
      if ([object]::Equals($baselineForecast, $excelIrr)) { $changed = $changed } else { $changed = $true }
      $trialZeroOutputsChanged = $changed
      $probe.execution.trialZeroOutputsChanged = $changed
      if (-not $changed) { throw 'trial0 输入与基线不同但可见现金流/D15 未变化，拒绝可能的陈旧计算结果。' }
    }
  }
  $probe.comparison = [ordered]@{
    excelVsOracle = [ordered]@{ exactMatchCount = $excelVsOracleExact; differentCount = $expectedTrials - $excelVsOracleExact; maximumAbsoluteDifference = $maximumOracleDifference; firstDifference = $firstOracleDifference }
    excelVsFormulaEngine = [ordered]@{ exactMatchCount = $excelVsFormulaExact; differentCount = $expectedTrials - $excelVsFormulaExact; maximumAbsoluteDifference = $maximumFormulaDifference; firstDifference = $firstFormulaDifference }
    visibleCashFlowsVsFormulaEngine = [ordered]@{ exactTrialCount = $cashFlowExactTrials; differentTrialCount = $expectedTrials - $cashFlowExactTrials; maximumAbsoluteDifference = $maximumFormulaDifference; firstDifference = $firstFormulaDifference }
    inputReadbackExactCount = $inputReadbackExactCount
    interpretation = if ($cashFlowExactTrials -eq $expectedTrials -and $excelVsOracleExact -lt $expectedTrials) { '差异主要出现在 IRR 迭代/数值口径。' } elseif ($cashFlowExactTrials -lt $expectedTrials) { '可见现金流已出现差异，不能将 D15 差异单独归因于 IRR。' } else { 'Excel、公式引擎和 Oracle 序列逐项一致。' }
  }
  $probe.status = 'completed'
  $probe.diagnostics += '源工作簿只读打开；仅向未保存内存派生副本注入公开假设，并读取公开 C53:H53/D15。未执行 VBA、未读取私有载荷、未保存源或派生工作簿。'
} catch {
  $probe.status = 'blocked'
  $probe.diagnostics += $_.Exception.ToString()
} finally {
  if ($null -ne $derivedWorkbook) { $probe.cleanup.derivedCloseWithoutSaveRequested = $true; try { Invoke-ComRetry { $derivedWorkbook.Close($false) } 15 } catch { $probe.status = 'blocked'; $probe.diagnostics += "派生工作簿 Close(false) 失败：$($_.Exception.Message)" } }
  Release-ComObject $derivedWorksheet
  Release-ComObject $derivedWorkbook
  if ($null -ne $sourceWorkbook) { $probe.cleanup.sourceCloseWithoutSaveRequested = $true; try { Invoke-ComRetry { $sourceWorkbook.Close($false) } 15 } catch { $probe.status = 'blocked'; $probe.diagnostics += "源工作簿 Close(false) 失败：$($_.Exception.Message)" } }
  Release-ComObject $sourceWorksheet
  Release-ComObject $sourceWorkbook
  if ($null -ne $excel) { $probe.cleanup.quitRequested = $true; try { Invoke-ComRetry { $excel.Quit() } 15 } catch { $probe.status = 'blocked'; $probe.diagnostics += "Excel Quit 失败：$($_.Exception.Message)" } }
  Release-ComObject $excel
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
  if ($excelProcessId -gt 0 -and $excelStartTicks -gt 0) {
    $exited = $false
    $deadline = (Get-Date).AddSeconds(10)
    do { $remaining = Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue; if ($null -eq $remaining) { $exited = $true; break }; Start-Sleep -Milliseconds 250 } while ((Get-Date) -lt $deadline)
    if (-not $exited) {
      $remaining = Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue
      if ($null -ne $remaining) {
        $remainingTicks = 0
        try { $remainingTicks = $remaining.StartTime.ToUniversalTime().Ticks } catch { $probe.status = 'blocked'; $probe.diagnostics += "无法复核残留进程身份：$($_.Exception.Message)" }
        if ([string]::Equals([string]$remaining.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase) -and $remainingTicks -eq $excelStartTicks) { try { Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop; $probe.cleanup.forcedTermination = $true } catch { $probe.status = 'blocked'; $probe.diagnostics += "精确终止隔离 Excel 失败：$($_.Exception.Message)" } } else { $probe.status = 'blocked'; $probe.diagnostics += '残留进程身份不匹配，拒绝终止。' }
      }
      $exited = $null -eq (Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue)
    }
    $probe.cleanup.processExited = [bool]$exited
    if (-not $probe.cleanup.processExited) { $probe.status = 'blocked'; $probe.diagnostics += '隔离 Excel 未确认退出。' }
  } else { $probe.status = 'blocked'; $probe.diagnostics += '未能建立可审计的隔离 Excel 进程身份。' }
  if ($null -ne $resolvedWorkbook -and (Test-Path -LiteralPath $resolvedWorkbook)) {
    try { $probe.source.workbookSha256After = (Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash.ToUpperInvariant(); $probe.source.sourceWorkbookModified = -not [string]::Equals($probe.source.workbookSha256Before, $probe.source.workbookSha256After, [StringComparison]::OrdinalIgnoreCase); if ($probe.source.sourceWorkbookModified) { $probe.status = 'blocked'; $probe.diagnostics += '源工作簿 SHA-256 发生变化。' } } catch { $probe.status = 'blocked'; $probe.diagnostics += "源工作簿 SHA-256 复核失败：$($_.Exception.Message)" }
  }
  $probe.execution.durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds)
}

if ($null -eq $resolvedOutput) { $resolvedOutput = Get-OutputPath $OutputPath }
$probe | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $resolvedOutput -Encoding UTF8
Write-Output (($probe | ConvertTo-Json -Depth 5) | ConvertFrom-Json | Select-Object status, execution, comparison, cleanup, diagnostics | ConvertTo-Json -Depth 8)
