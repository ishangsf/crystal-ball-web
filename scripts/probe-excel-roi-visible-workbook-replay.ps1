[CmdletBinding()]
param(
  [Parameter()]
  [string]$WorkbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Return on Investment.xlsx',
  [Parameter()]
  [string]$InputPath = 'artifacts/roi-public-trial-values-raw-a.json',
  [Parameter()]
  [string]$OutputPath = 'artifacts/roi-excel-visible-workbook-replay-probe.json',
  [Parameter()]
  [ValidateRange(30, 600)]
  [int]$TimeoutSeconds = 240
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Ensure-NativeType {
  if (-not ([System.Management.Automation.PSTypeName]'RoiExcelWorkbookProbe.NativeMethods').Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace RoiExcelWorkbookProbe {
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

$expectedAssumptions = @(
  'H21','D21','G21','E21','F21',
  'E25','G25','F25','H25','D25',
  'E30','H30','F30','D30','G30',
  'E34','F34','G34','D34','H34',
  'D38','E38','H38','G38','F38'
)
$targetReference = 'D15'
$sheetName = 'ROI Model'
$resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath -ErrorAction Stop).Path
$resolvedInput = (Resolve-Path -LiteralPath $InputPath -ErrorAction Stop).Path
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
if ([string]::Equals($resolvedOutput, $resolvedWorkbook, [StringComparison]::OrdinalIgnoreCase) -or [string]::Equals($resolvedOutput, $resolvedInput, [StringComparison]::OrdinalIgnoreCase)) { throw 'OutputPath 不得覆盖源工作簿或输入证据。' }
$outputDirectory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null }
$workbookHashBefore = (Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash
$inputHash = (Get-FileHash -LiteralPath $resolvedInput -Algorithm SHA256).Hash
$capture = Get-Content -LiteralPath $resolvedInput -Raw | ConvertFrom-Json
if ($capture.status -ne 'completed' -or $capture.runConfiguration.trials -ne 1000 -or $capture.extraction.table.trials.Count -ne 1000) { throw '输入不是完整的 ROI 公开 Trial Values。' }
$referenceSet = @($capture.extraction.table.columns.PSObject.Properties.Name)
foreach ($reference in $expectedAssumptions) {
  if ($referenceSet -notcontains "$sheetName!$reference") { throw "缺少公开假设列：$sheetName!$reference" }
}
if ($referenceSet -notcontains "$sheetName!$targetReference") { throw "缺少公开预测列：$sheetName!$targetReference" }

Ensure-NativeType
$excel = $null
$workbook = $null
$worksheet = $null
$excelProcessId = 0
$excelStartTicks = 0
$startedAt = Get-Date
$probe = [ordered]@{
  schemaVersion = '1.0.0'
  evidenceType = 'excel-roi-visible-workbook-replay-probe'
  status = 'blocked'
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  source = [ordered]@{ workbookPath = $resolvedWorkbook; workbookSha256Before = $workbookHashBefore; workbookSha256After = $null; sourceWorkbookModified = $null; inputPath = $resolvedInput; inputSha256 = $inputHash; sheetName = $sheetName; assumptionReferences = $expectedAssumptions; forecastReference = $targetReference; oraclePrivatePayloadRead = $false; sourceVbaExecuted = $false; workbookOpenedReadOnly = $false; workbookSaved = $false; externalLinksUpdated = $false; macrosDisabled = $true }
  execution = [ordered]@{ engine = 'Microsoft Excel visible workbook calculation'; excelVersion = $null; calculationMode = 'manual'; completed = 0; durationMs = 0 }
  comparison = $null
  results = @()
  cleanup = [ordered]@{ isolatedExcelProcessId = 0; isolatedExcelProcessStartTime = $null; isolatedExcelProcessStartTimeTicks = 0; closeWithoutSaveRequested = $false; quitRequested = $false; forcedTermination = $false; processExited = $false }
  diagnostics = @()
}

try {
  $excel = New-Object -ComObject Excel.Application
  Start-Sleep -Milliseconds 2000
  Invoke-ComRetry { $excel.Visible = $false }
  Invoke-ComRetry { $excel.DisplayAlerts = $false }
  Invoke-ComRetry { $excel.AskToUpdateLinks = $false }
  Invoke-ComRetry { $excel.EnableEvents = $false }
  Invoke-ComRetry { $excel.AutomationSecurity = 3 }
  $excelProcessId = [uint32][RoiExcelWorkbookProbe.NativeMethods]::WindowProcessId([IntPtr](Invoke-ComRetry { $excel.Hwnd }))
  if ($excelProcessId -le 0) { throw '无法取得隔离 Excel PID。' }
  $ownedProcess = Get-Process -Id ([int]$excelProcessId) -ErrorAction Stop
  if (-not [string]::Equals([string]$ownedProcess.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase)) { throw '隔离进程不是 Excel。' }
  $excelStartTicks = $ownedProcess.StartTime.ToUniversalTime().Ticks
  $probe.cleanup.isolatedExcelProcessId = [int]$excelProcessId
  $probe.cleanup.isolatedExcelProcessStartTime = $ownedProcess.StartTime.ToUniversalTime().ToString('o')
  $probe.cleanup.isolatedExcelProcessStartTimeTicks = $excelStartTicks
  $probe.execution.excelVersion = [string](Invoke-ComRetry { $excel.Version })
  $workbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbook, 0, $true) } $TimeoutSeconds
  $probe.source.workbookOpenedReadOnly = [bool](Invoke-ComRetry { $workbook.ReadOnly })
  if (-not $probe.source.workbookOpenedReadOnly) { throw 'ROI 源工作簿未以只读方式打开。' }
  Invoke-ComRetry { $excel.Calculation = -4135 }
  $worksheet = Invoke-ComRetry { $workbook.Worksheets.Item($sheetName) }

  $exact = 0
  $maximumAbsoluteDifference = 0.0
  $firstDifference = $null
  foreach ($row in $capture.extraction.table.trials) {
    if ([int]$row.trialIndex -ne $probe.execution.completed) { throw 'Trial Values 索引不连续。' }
    foreach ($reference in $expectedAssumptions) {
      $property = $row.PSObject.Properties["$sheetName!$reference"]
      if ($null -eq $property) { throw "公开假设列映射缺失：$reference" }
      $value = [double]$property.Value
      if (-not [double]::IsFinite($value)) { throw "公开假设值非有限：$reference" }
      $cell = Invoke-ComRetry { $worksheet.Range($reference) }
      try { Invoke-ComRetry { $cell.Value2 = $value } } finally { Release-ComObject $cell }
    }
    Invoke-ComRetry { $excel.CalculateFullRebuild() } $TimeoutSeconds
    $forecastCell = Invoke-ComRetry { $worksheet.Range($targetReference) }
    try { $excelValue = [double](Invoke-ComRetry { $forecastCell.Value2 }) } finally { Release-ComObject $forecastCell }
    if (-not [double]::IsFinite($excelValue)) { throw 'Excel 可见工作表回放返回非有限预测值。' }
    $forecastProperty = $row.PSObject.Properties["$sheetName!$targetReference"]
    if ($null -eq $forecastProperty) { throw '公开预测列映射缺失。' }
    $oracleValue = [double]$forecastProperty.Value
    $isExact = [object]::Equals($excelValue, $oracleValue)
    if ($isExact) { $exact += 1 }
    $difference = [Math]::Abs($excelValue - $oracleValue)
    $maximumAbsoluteDifference = [Math]::Max($maximumAbsoluteDifference, $difference)
    if ($null -eq $firstDifference -and -not $isExact) { $firstDifference = [ordered]@{ trialIndex = [int]$row.trialIndex; excel = $excelValue; oracle = $oracleValue; absoluteDifference = $difference } }
    $probe.results += [ordered]@{ trialIndex = [int]$row.trialIndex; excel = $excelValue; oracle = $oracleValue; exact = $isExact }
    $probe.execution.completed += 1
  }
  $probe.comparison = [ordered]@{ exactMatchCount = $exact; differentCount = 1000 - $exact; maximumAbsoluteDifference = $maximumAbsoluteDifference; firstDifference = $firstDifference }
  $probe.status = 'completed'
  $probe.diagnostics += '仅向只读工作簿的公开假设单元格写入内存值并读取公开预测单元格；关闭时不保存，未读取 Oracle 私有载荷。'
} catch {
  $probe.status = 'blocked'
  $probe.diagnostics += $_.Exception.ToString()
} finally {
  Release-ComObject $worksheet
  if ($null -ne $workbook) {
    $probe.cleanup.closeWithoutSaveRequested = $true
    try { Invoke-ComRetry { $workbook.Close($false) } 15 } catch { $probe.status = 'blocked'; $probe.diagnostics += "工作簿 Close(false) 失败：$($_.Exception.Message)" }
  }
  Release-ComObject $workbook
  if ($null -ne $excel) {
    $probe.cleanup.quitRequested = $true
    try { Invoke-ComRetry { $excel.Quit() } 15 } catch { $probe.status = 'blocked'; $probe.diagnostics += "Excel Quit 失败：$($_.Exception.Message)" }
  }
  Release-ComObject $excel
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
  if ($excelProcessId -gt 0 -and $excelStartTicks -gt 0) {
    $exited = $false
    $deadline = (Get-Date).AddSeconds(10)
    do {
      $remaining = Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue
      if ($null -eq $remaining) { $exited = $true; break }
      Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    if (-not $exited) {
      $remaining = Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue
      if ($null -ne $remaining) {
        $remainingTicks = 0
        try { $remainingTicks = $remaining.StartTime.ToUniversalTime().Ticks } catch { $probe.status = 'blocked'; $probe.diagnostics += "无法复核残留进程身份：$($_.Exception.Message)" }
        if ([string]::Equals([string]$remaining.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase) -and $remainingTicks -eq $excelStartTicks) {
          try { Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop; $probe.cleanup.forcedTermination = $true } catch { $probe.status = 'blocked'; $probe.diagnostics += "精确终止隔离 Excel 失败：$($_.Exception.Message)" }
        } else { $probe.status = 'blocked'; $probe.diagnostics += '残留进程身份不匹配，拒绝终止。' }
      }
      $exited = $null -eq (Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue)
    }
    $probe.cleanup.processExited = [bool]$exited
    if (-not $probe.cleanup.processExited) { $probe.status = 'blocked'; $probe.diagnostics += '隔离 Excel 未确认退出。' }
  }
  try {
    $probe.source.workbookSha256After = (Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash
    $probe.source.sourceWorkbookModified = -not [string]::Equals($probe.source.workbookSha256Before, $probe.source.workbookSha256After, [StringComparison]::OrdinalIgnoreCase)
    if ($probe.source.sourceWorkbookModified) { $probe.status = 'blocked'; $probe.diagnostics += '源工作簿 SHA-256 发生变化。' }
  } catch { $probe.status = 'blocked'; $probe.diagnostics += "源工作簿 SHA-256 复核失败：$($_.Exception.Message)" }
  $probe.execution.durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds)
}

$probe | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $resolvedOutput -Encoding UTF8
Write-Output (($probe | ConvertTo-Json -Depth 4) | ConvertFrom-Json | Select-Object status, execution, comparison, cleanup, diagnostics | ConvertTo-Json -Depth 8)
