[CmdletBinding()]
param(
  [Parameter(Mandatory)]
  [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
  [string]$WorkbookPath,

  [Parameter()]
  [string]$OutputPath = 'artifacts/gjb5000b-oracle-controlled-sequence-probe.json',

  [Parameter()]
  [ValidateRange(5,1800)]
  [int]$TimeoutSeconds = 30
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) {
  [IO.Path]::GetFullPath($OutputPath)
} else {
  [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath))
}
$outputDirectory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $outputDirectory)) {
  New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null
}

function Release-ComObject {
  param([object]$Value)
  if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) {
    try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value) } catch { }
  }
}

function Invoke-ComRetry {
  param(
    [Parameter(Mandatory)] [scriptblock]$Action,
    [int]$RetrySeconds = 45
  )
  $deadline = (Get-Date).AddSeconds($RetrySeconds)
  do {
    try { return & $Action } catch {
      if ((Get-Date) -ge $deadline) { throw }
      Start-Sleep -Milliseconds 300
    }
  } while ($true)
}

function Invoke-DevKitMacro {
  param(
    [Parameter(Mandatory)] [object]$Excel,
    [Parameter(Mandatory)] [string]$WorkbookName,
    [Parameter(Mandatory)] [string]$Macro,
    [object[]]$Arguments = @(),
    [int]$RetrySeconds = 45
  )
  $qualified = "'$WorkbookName'!$Macro"
  return Invoke-ComRetry {
    switch ($Arguments.Count) {
      0 { $Excel.Run($qualified) }
      1 { $Excel.Run($qualified, $Arguments[0]) }
      2 { $Excel.Run($qualified, $Arguments[0], $Arguments[1]) }
      3 { $Excel.Run($qualified, $Arguments[0], $Arguments[1], $Arguments[2]) }
      4 { $Excel.Run($qualified, $Arguments[0], $Arguments[1], $Arguments[2], $Arguments[3]) }
      5 { $Excel.Run($qualified, $Arguments[0], $Arguments[1], $Arguments[2], $Arguments[3], $Arguments[4]) }
      6 { $Excel.Run($qualified, $Arguments[0], $Arguments[1], $Arguments[2], $Arguments[3], $Arguments[4], $Arguments[5]) }
      7 { $Excel.Run($qualified, $Arguments[0], $Arguments[1], $Arguments[2], $Arguments[3], $Arguments[4], $Arguments[5], $Arguments[6]) }
      8 { $Excel.Run($qualified, $Arguments[0], $Arguments[1], $Arguments[2], $Arguments[3], $Arguments[4], $Arguments[5], $Arguments[6], $Arguments[7]) }
      9 { $Excel.Run($qualified, $Arguments[0], $Arguments[1], $Arguments[2], $Arguments[3], $Arguments[4], $Arguments[5], $Arguments[6], $Arguments[7], $Arguments[8]) }
      default { throw "公开 DevKit 探针参数数量超出范围：$($Arguments.Count)" }
    }
  } -RetrySeconds $RetrySeconds
}

if (-not ([System.Management.Automation.PSTypeName]'OracleControlledSequenceProbe.NativeMethods').Type) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace OracleControlledSequenceProbe {
  public static class NativeMethods {
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  }
}
'@ -Language CSharp
}

$devKitPath = 'C:\Program Files\Oracle\Crystal Ball\CBDevKit.xla'
$cbBinaryPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBAddIn.dll'
$startedAt = (Get-Date).ToUniversalTime()
$evidence = [ordered]@{
  schemaVersion = '1.0.0'
  evidenceType = 'gjb5000b-oracle-controlled-sequence-probe'
  status = 'blocked'
  capturedAt = $startedAt.ToString('o')
  source = [ordered]@{
    product = 'Oracle Crystal Ball'
    crystalBallVersion = if (Test-Path -LiteralPath $cbBinaryPath) { (Get-Item -LiteralPath $cbBinaryPath).VersionInfo.FileVersion } else { $null }
    workbookPath = $resolvedWorkbook
    workbookSha256 = (Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash
    disposableDerivedWorkbook = $true
    sourceWorkbookSha256After = $null
    sourceWorkbookModified = $false
    sourceWorkbookVbaExecuted = $false
    privatePayloadPersisted = $false
    automationSecurity = 3
    externalLinksUpdated = $false
  }
  controlledSequence = [ordered]@{
    requested = @(
      [ordered]@{ reference = '项目策划模拟!C5'; values = @(10.0, 11.0, 12.0, 13.0, 14.0) }
      [ordered]@{ reference = '项目策划模拟!C6'; values = @(20.0, 21.0, 22.0, 23.0, 24.0) }
      [ordered]@{ reference = '项目策划模拟!C7'; values = @(5.0, 6.0, 7.0, 8.0, 9.0) }
    )
    permutationPlan = @('original', 'reverse', 'middle-out')
    applicationMethod = 'public-DevKit-SetAssum-or-SetForeData-only'
    status = 'not-attempted'
  }
  publicApi = [ordered]@{
    requiredMethods = @('DefineAssumND', 'DefineForeND', 'SetAssum', 'SetForeData', 'GetForeStat', 'GetForeData')
    privatePayloadRead = $false
    sourceVbaExecuted = $false
  }
  execution = [ordered]@{
    overallTimeoutSeconds = $TimeoutSeconds
    cbLoadedObservations = @()
  }
  cleanup = [ordered]@{
    isolatedExcelProcessId = $null
    quitRequested = $false
    forcedTermination = $false
    processExited = $null
  }
  diagnostics = @()
}

$excel = $null
$devKit = $null
$workbook = $null
$derivedWorkbook = $null
$sheet = $null
$excelProcessId = 0
$excelStartTicks = 0L
$overallDeadline = (Get-Date).AddSeconds($TimeoutSeconds)
try {
  if (-not (Test-Path -LiteralPath $devKitPath -PathType Leaf)) { throw "未找到 DevKit：$devKitPath" }
  if (-not (Test-Path -LiteralPath $cbBinaryPath -PathType Leaf)) { throw "未找到 Crystal Ball：$cbBinaryPath" }

  $excel = New-Object -ComObject Excel.Application
  Start-Sleep -Seconds 5
  Invoke-ComRetry { $excel.Visible = $false }
  Invoke-ComRetry { $excel.DisplayAlerts = $false }
  Invoke-ComRetry { $excel.AskToUpdateLinks = $false }
  Invoke-ComRetry { $excel.EnableEvents = $false }
  Invoke-ComRetry { $excel.AutomationSecurity = 3 }
  $evidence.diagnostics += 'AutomationSecurity=3；未尝试降低宏安全级别。'

  $excelHwnd = [IntPtr](Invoke-ComRetry { $excel.Hwnd })
  $nativeProcessId = [uint32]0
  if ($excelHwnd -ne [IntPtr]::Zero) {
    [void][OracleControlledSequenceProbe.NativeMethods]::GetWindowThreadProcessId($excelHwnd, [ref]$nativeProcessId)
  }
  $excelProcessId = [int]$nativeProcessId
  $evidence.cleanup.isolatedExcelProcessId = $excelProcessId
  if ($excelProcessId -le 0) { $evidence.diagnostics += '无法可靠记录隔离 Excel 进程标识；仍拒绝操作用户前台工作簿。' }
  if ($excelProcessId -gt 0) {
    $ownedProcess = Get-Process -Id $excelProcessId -ErrorAction Stop
    if (-not [string]::Equals([string]$ownedProcess.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase)) { throw '隔离 Excel 进程名不符合合同。' }
    $excelStartTicks = $ownedProcess.StartTime.ToUniversalTime().Ticks
    $evidence.cleanup.isolatedExcelProcessStartTime = $ownedProcess.StartTime.ToUniversalTime().ToString('o')
    $evidence.cleanup.isolatedExcelProcessStartTimeTicks = $excelStartTicks
  }

  $devKit = Invoke-ComRetry { $excel.Workbooks.Open((Resolve-Path -LiteralPath $devKitPath).Path, 0, $true) }
  if (-not [bool](Invoke-ComRetry { $devKit.ReadOnly })) { throw 'DevKit 未以只读模式打开。' }
  $devKitName = [string](Invoke-ComRetry { $devKit.Name })

  $cbLoadedDeadline = (Get-Date).AddSeconds([Math]::Min(30, $TimeoutSeconds))
  $loaded = $false
  do {
    $observedAt = (Get-Date).ToUniversalTime().ToString('o')
    try {
      $loaded = [bool](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'CBLoaded' -RetrySeconds 1)
      $evidence.execution.cbLoadedObservations += [ordered]@{ utc = $observedAt; loaded = $loaded; diagnostic = if ($loaded) { 'CBLoaded=true' } else { 'CBLoaded=false' } }
      $evidence.diagnostics += "CBLoaded=$loaded; DevKit=$devKitName; utc=$observedAt"
    } catch {
      $evidence.execution.cbLoadedObservations += [ordered]@{ utc = $observedAt; loaded = $false; diagnostic = $_.Exception.Message }
      $evidence.diagnostics += "CBLoaded 调用失败（继续有界重试）：$($_.Exception.Message)"
    }
    if ($loaded -or (Get-Date) -ge $cbLoadedDeadline -or (Get-Date) -ge $overallDeadline) { break }
    Start-Sleep -Milliseconds 500
  } while ($true)
  if (-not $loaded) {
    $evidence.controlledSequence.status = 'blocked-before-definition'
    throw '公开 CBLoaded 在有界 readiness 窗口内未确认；保持 AutomationSecurity=3，未打开源工作簿、未定义对象、未注入序列。'
  }

  $workbook = Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbook, 0, $true) }
  if (-not [bool](Invoke-ComRetry { $workbook.ReadOnly })) { throw '源工作簿未能以只读模式打开。' }
  $evidence.source.workbookReadOnly = $true
  # SetAssum/SetForeData are not a documented, versioned public DevKit
  # injection contract in this environment.  Stop before defining objects or
  # running a sequence rather than guessing a macro signature or persisting a
  # misleading Statistics result.
  $evidence.controlledSequence.status = 'blocked-before-definition'
  $evidence.diagnostics += 'CBLoaded 已成功，但 SetAssum/SetForeData 的公开签名与受控序列合同未确认；未定义对象、未注入序列、未读取统计结果。'
  throw '受控序列探针因缺少可确认的公开 SetAssum/SetForeData 合同而 fail-closed。'

} catch {
  $evidence.diagnostics += $_.Exception.ToString()
} finally {
  if ($null -ne $derivedWorkbook) { try { Invoke-ComRetry { $derivedWorkbook.Close($false) } 10 } catch { $evidence.diagnostics += "派生工作簿关闭失败：$($_.Exception.Message)" } }
  if ($null -ne $workbook) { try { Invoke-ComRetry { $workbook.Close($false) } 10 } catch { $evidence.diagnostics += "源工作簿关闭失败：$($_.Exception.Message)" } }
  if ($null -ne $devKit) { try { Invoke-ComRetry { $devKit.Close($false) } 10 } catch { $evidence.diagnostics += "DevKit 关闭失败：$($_.Exception.Message)" } }
  if ($null -ne $excel) {
    $evidence.cleanup.quitRequested = $true
    try { Invoke-ComRetry { $excel.Quit() } 10 } catch { $evidence.diagnostics += "Excel Quit 失败：$($_.Exception.Message)" }
  }
  foreach ($object in @($sheet, $derivedWorkbook, $workbook, $devKit, $excel)) { Release-ComObject $object }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
  if ($excelProcessId -gt 0 -and $excelStartTicks -gt 0) {
    $processExitDeadline = (Get-Date).AddSeconds(10)
    $exited = $false
    do {
      $remainingProcess = Get-Process -Id $excelProcessId -ErrorAction SilentlyContinue
      if ($null -eq $remainingProcess) { $exited = $true; break }
      Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $processExitDeadline)
    if (-not $exited) {
      $remainingProcess = Get-Process -Id $excelProcessId -ErrorAction SilentlyContinue
      if ($null -eq $remainingProcess) { $exited = $true }
      else {
        $remainingTicks = 0L
        try { $remainingTicks = $remainingProcess.StartTime.ToUniversalTime().Ticks } catch { $evidence.diagnostics += "无法读取残留进程启动时间，拒绝终止：$($_.Exception.Message)" }
        if ([string]::Equals([string]$remainingProcess.ProcessName, 'EXCEL', [StringComparison]::OrdinalIgnoreCase) -and $remainingTicks -eq $excelStartTicks) {
          try { Stop-Process -Id $excelProcessId -Force -ErrorAction Stop; $evidence.cleanup.forcedTermination = $true } catch { $evidence.diagnostics += "精确隔离进程终止失败：$($_.Exception.Message)" }
          $exited = $null -eq (Get-Process -Id $excelProcessId -ErrorAction SilentlyContinue)
        } else { $evidence.diagnostics += "残留进程身份不匹配，拒绝终止：PID $excelProcessId。" }
      }
    }
    $evidence.cleanup.processExited = [bool]$exited
  }
  try {
    $afterHash = (Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash
    $evidence.source.sourceWorkbookSha256After = $afterHash
    $evidence.source.sourceWorkbookModified = $afterHash -ne $evidence.source.workbookSha256
    if ($evidence.source.sourceWorkbookModified) { $evidence.status = 'blocked'; $evidence.diagnostics += '源工作簿关闭后 SHA-256 发生变化，拒绝保留任何受控序列结论。' }
  } catch { $evidence.status = 'blocked'; $evidence.diagnostics += "源工作簿关闭后 SHA-256 复核失败：$($_.Exception.Message)" }
}

[IO.File]::WriteAllText($resolvedOutput, ($evidence | ConvertTo-Json -Depth 16), [Text.UTF8Encoding]::new($false))
$evidence | ConvertTo-Json -Depth 5
