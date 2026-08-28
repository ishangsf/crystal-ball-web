[CmdletBinding()]
param(
  [Parameter()]
  [string]$InputPath = 'artifacts/roi-irr-numeric-parity-analysis.json',
  [Parameter()]
  [string]$OutputPath = 'artifacts/roi-excel-irr-public-cashflow-probe.json',
  [Parameter()]
  [ValidateRange(30, 600)]
  [int]$TimeoutSeconds = 180
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Ensure-NativeType {
  if (-not ([System.Management.Automation.PSTypeName]'RoiExcelIrrProbe.NativeMethods').Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace RoiExcelIrrProbe {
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

$resolvedInput = (Resolve-Path -LiteralPath $InputPath -ErrorAction Stop).Path
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
if ([string]::Equals($resolvedInput, $resolvedOutput, [StringComparison]::OrdinalIgnoreCase)) { throw 'OutputPath 不得覆盖 InputPath。' }
$outputDirectory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null }
$inputHash = (Get-FileHash -LiteralPath $resolvedInput -Algorithm SHA256).Hash
$analysis = Get-Content -LiteralPath $resolvedInput -Raw | ConvertFrom-Json
if ($analysis.evidenceType -ne 'roi-irr-numeric-parity-analysis' -or $analysis.sampleCount -ne 1000 -or $analysis.cashFlowSamples.Count -ne 1000) { throw '输入不是完整的 ROI IRR 公开现金流分析。' }

Ensure-NativeType
$excel = $null
$excelProcessId = 0
$excelStartTicks = 0
$worksheetFunction = $null
$startedAt = Get-Date
$probe = [ordered]@{
  schemaVersion = '1.0.0'
  evidenceType = 'excel-roi-irr-public-cashflow-probe'
  status = 'blocked'
  generatedAt = (Get-Date).ToUniversalTime().ToString('o')
  source = [ordered]@{ inputPath = $resolvedInput; inputSha256 = $inputHash; sampleCount = 1000; oracleWorkbookOpened = $false; oraclePrivatePayloadRead = $false; workbookWritten = $false; macrosDisabled = $true; externalLinksUpdated = $false }
  execution = [ordered]@{ engine = 'Microsoft Excel WorksheetFunction.IRR'; excelVersion = $null; completed = 0; durationMs = 0 }
  comparison = $null
  results = @()
  cleanup = [ordered]@{ isolatedExcelProcessId = 0; isolatedExcelProcessStartTime = $null; isolatedExcelProcessStartTimeTicks = 0; quitRequested = $false; forcedTermination = $false; processExited = $false }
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
  $excelProcessId = [uint32][RoiExcelIrrProbe.NativeMethods]::WindowProcessId([IntPtr](Invoke-ComRetry { $excel.Hwnd }))
  if ($excelProcessId -le 0) { throw '无法取得隔离 Excel PID。' }
  $ownedProcess = Get-Process -Id ([int]$excelProcessId) -ErrorAction Stop
  if (-not [string]::Equals([string]$ownedProcess.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase)) { throw '隔离进程不是 Excel。' }
  $excelStartTicks = $ownedProcess.StartTime.ToUniversalTime().Ticks
  $probe.cleanup.isolatedExcelProcessId = [int]$excelProcessId
  $probe.cleanup.isolatedExcelProcessStartTime = $ownedProcess.StartTime.ToUniversalTime().ToString('o')
  $probe.cleanup.isolatedExcelProcessStartTimeTicks = $excelStartTicks
  $probe.execution.excelVersion = [string](Invoke-ComRetry { $excel.Version })
  $worksheetFunction = Invoke-ComRetry { $excel.WorksheetFunction }

  $exactOracle = 0
  $exactProduct = 0
  $maximumOracleDifference = 0.0
  $firstOracleDifference = $null
  foreach ($sample in $analysis.cashFlowSamples) {
    $flows = [object[]]@($sample.cashFlows | ForEach-Object {
      $number = [double]$_
      if (-not [double]::IsFinite($number)) { throw '公开现金流包含非有限值。' }
      $number
    })
    if ($flows.Count -ne 6) { throw 'ROI IRR 必须包含 6 期现金流。' }
    $excelIrr = [double](Invoke-ComRetry { $worksheetFunction.Irr($flows, 0.1) } $TimeoutSeconds)
    if (-not [double]::IsFinite($excelIrr)) { throw 'Excel IRR 返回非有限值。' }
    $oracle = [double]$sample.oracle
    $product = [double]$analysis.currentFormulaEngine.results[$sample.trialIndex]
    $oracleExact = [object]::Equals($excelIrr, $oracle)
    $productExact = [object]::Equals($excelIrr, $product)
    if ($oracleExact) { $exactOracle += 1 }
    if ($productExact) { $exactProduct += 1 }
    $difference = [Math]::Abs($excelIrr - $oracle)
    $maximumOracleDifference = [Math]::Max($maximumOracleDifference, $difference)
    if ($null -eq $firstOracleDifference -and -not $oracleExact) { $firstOracleDifference = [ordered]@{ trialIndex = [int]$sample.trialIndex; excel = $excelIrr; oracle = $oracle; absoluteDifference = $difference; ulpDistance = Get-UlpDistance $excelIrr $oracle } }
    $probe.results += [ordered]@{ trialIndex = [int]$sample.trialIndex; excelIrr = $excelIrr; oracle = $oracle; product = $product; oracleExact = $oracleExact; productExact = $productExact }
    $probe.execution.completed += 1
  }
  $probe.comparison = [ordered]@{ oracleExactMatchCount = $exactOracle; oracleDifferentCount = 1000 - $exactOracle; productExactMatchCount = $exactProduct; productDifferentCount = 1000 - $exactProduct; maximumOracleAbsoluteDifference = $maximumOracleDifference; firstOracleDifference = $firstOracleDifference }
  $probe.status = 'completed'
  $probe.diagnostics += '仅调用 Microsoft Excel WorksheetFunction.IRR 计算公开现金流；未打开任何 Oracle 工作簿或读取私有载荷。'
} catch {
  $probe.status = 'blocked'
  $probe.diagnostics += $_.Exception.ToString()
} finally {
  Release-ComObject $worksheetFunction
  if ($null -ne $excel) {
    $probe.cleanup.quitRequested = $true
    try { Invoke-ComRetry { $excel.Quit() } 10 } catch { $probe.status = 'blocked'; $probe.diagnostics += "Excel Quit 失败：$($_.Exception.Message)" }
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
      if ($null -eq $remaining) { $exited = $true }
      else {
        $remainingTicks = 0
        try { $remainingTicks = $remaining.StartTime.ToUniversalTime().Ticks } catch { $probe.status = 'blocked'; $probe.diagnostics += "无法复核残留进程身份：$($_.Exception.Message)" }
        if ([string]::Equals([string]$remaining.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase) -and $remainingTicks -eq $excelStartTicks) {
          try { Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop; $probe.cleanup.forcedTermination = $true } catch { $probe.status = 'blocked'; $probe.diagnostics += "精确终止隔离 Excel 失败：$($_.Exception.Message)" }
          $exited = $null -eq (Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue)
        } else { $probe.status = 'blocked'; $probe.diagnostics += '残留进程身份不匹配，拒绝终止。' }
      }
    }
    $probe.cleanup.processExited = [bool]$exited
    if (-not $probe.cleanup.processExited) { $probe.status = 'blocked'; $probe.diagnostics += '隔离 Excel 未确认退出。' }
  }
  $probe.execution.durationMs = [int][Math]::Round(((Get-Date) - $startedAt).TotalMilliseconds)
}

$probe | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $resolvedOutput -Encoding UTF8
Write-Output (($probe | ConvertTo-Json -Depth 4) | ConvertFrom-Json | Select-Object status, execution, comparison, cleanup, diagnostics | ConvertTo-Json -Depth 8)
