[CmdletBinding()]
param(
  [Parameter(Mandatory)]
  [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })]
  [string]$WorkbookPath,

  [Parameter()]
  [ValidateRange(1, 10000000)]
  [int]$Trials = 1000,

  [Parameter()]
  [ValidateRange(1, 2147483647)]
  [int]$Seed = 999,

  [Parameter()]
  [ValidateRange(5, 300)]
  [int]$TimeoutSeconds = 180,

  [Parameter()]
  [string]$BackupDirectory = 'artifacts/oracle-private-workbook-backups',

  [Parameter()]
  [string]$OutputPath = 'artifacts/gjb5000b-oracle-persisted-workbook-evidence.json'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedBackupDirectory = if ([IO.Path]::IsPathRooted($BackupDirectory)) {
  [IO.Path]::GetFullPath($BackupDirectory)
} else {
  [IO.Path]::GetFullPath((Join-Path (Get-Location) $BackupDirectory))
}
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) {
  [IO.Path]::GetFullPath($OutputPath)
} else {
  [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath))
}

foreach ($directory in @($resolvedBackupDirectory, (Split-Path -Parent $resolvedOutput))) {
  if (-not (Test-Path -LiteralPath $directory)) {
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
  }
}

function Release-ComObject {
  param([object]$Value)
  if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) {
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value)
  }
}

function Invoke-ComRetry {
  param([scriptblock]$Action, [int]$RetrySeconds = 60)
  $deadline = (Get-Date).AddSeconds($RetrySeconds)
  do {
    try { return & $Action }
    catch {
      if ($_.Exception.HResult -notin @(-2147418111, -2147417846, -2146777998) -or (Get-Date) -ge $deadline) {
        throw
      }
      Start-Sleep -Milliseconds 300
    }
  } while ($true)
}

function Get-SharedFileSha256 {
  param([Parameter(Mandatory)][string]$Path)
  $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
  $sha256 = [Security.Cryptography.SHA256]::Create()
  try {
    $bytes = $sha256.ComputeHash($stream)
    return ([BitConverter]::ToString($bytes)).Replace('-', '')
  } finally {
    $sha256.Dispose()
    $stream.Dispose()
  }
}

function Invoke-DevKitMacro {
  param(
    [Parameter(Mandatory)][object]$Excel,
    [Parameter(Mandatory)][string]$WorkbookName,
    [Parameter(Mandatory)][string]$Macro,
    [object[]]$Arguments = @()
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
      default { throw "DevKit 宏参数数量超出支持范围：$($Arguments.Count)" }
    }
  }
}

if (-not ('RotExcelAttach.NativeMethods' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace RotExcelAttach {
  public static class NativeMethods {
    [DllImport("oleaut32.dll", PreserveSig = false)]
    private static extern void GetActiveObject(
      ref Guid rclsid,
      IntPtr reserved,
      [MarshalAs(UnmanagedType.IUnknown)] out object instance);

    public static object GetExcelApplication() {
      var clsid = new Guid("00024500-0000-0000-C000-000000000046");
      object instance;
      GetActiveObject(ref clsid, IntPtr.Zero, out instance);
      return instance;
    }
  }
}
'@
}

$devKitPath = 'C:\Program Files\Oracle\Crystal Ball\CBDevKit.xla'
$cbBinaryPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBAddIn.dll'
if (-not (Test-Path -LiteralPath $devKitPath -PathType Leaf)) { throw "未找到 Crystal Ball DevKit：$devKitPath" }
if (-not (Test-Path -LiteralPath $cbBinaryPath -PathType Leaf)) { throw "未找到 Crystal Ball：$cbBinaryPath" }

$timestamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ')
$baseName = [IO.Path]::GetFileNameWithoutExtension($resolvedWorkbook)
$extension = [IO.Path]::GetExtension($resolvedWorkbook)
$backupPath = Join-Path $resolvedBackupDirectory "$baseName.before-oracle-$timestamp$extension"
$verificationCopyPath = Join-Path $resolvedBackupDirectory "$baseName.oracle-persisted-$timestamp$extension"

$excel = $null
$workbook = $null
$sheet = $null
$devKit = $null
$openedDevKit = $false
$originalDisplayAlerts = $null
$originalAskToUpdateLinks = $null
$originalEnableEvents = $null
$originalAutomationSecurity = $null

$evidence = [ordered]@{
  schemaVersion = '1.0.0'
  evidenceType = 'gjb5000b-oracle-public-devkit-persisted-workbook'
  status = 'blocked'
  capturedAt = (Get-Date).ToUniversalTime().ToString('o')
  source = [ordered]@{
    workbookPath = $resolvedWorkbook
    workbookSha256Before = Get-SharedFileSha256 -Path $resolvedWorkbook
    workbookBytesBefore = (Get-Item -LiteralPath $resolvedWorkbook).Length
    workbookReadOnly = $null
    workbookSavedBefore = $null
    sourceWorkbookVbaExecuted = $false
    externalLinksUpdated = $false
  }
  safety = [ordered]@{
    publicOracleDevKitOnly = $true
    sourceWorkbookMacroExecutionDisabled = $true
    backupPath = $backupPath
    backupSha256 = $null
    verificationCopyPath = $verificationCopyPath
    recovery = '关闭当前工作簿且不保存，然后打开 backupPath；或将 backupPath 复制回 workbookPath。'
  }
  oracle = [ordered]@{
    crystalBallVersion = (Get-Item -LiteralPath $cbBinaryPath).VersionInfo.FileVersion
    devKitPath = $devKitPath
    privateObjectsRequested = $true
    privatePayloadPersisted = $false
    assumptions = @()
    forecasts = @()
  }
  runConfiguration = [ordered]@{
    trials = $Trials
    seed = $Seed
    samplingMethod = 'monte-carlo'
    useSameRandomNumbers = $true
    percentileDirection = 'below'
    precisionControl = $false
    runUserMacros = $false
  }
  run = [ordered]@{
    status = 'pending'
    completedTrials = $null
    statistics = @{}
  }
  persistence = [ordered]@{
    workbookSavedAfter = $null
    workbookSha256After = $null
    workbookBytesAfter = $null
    sha256Changed = $null
    bytesChanged = $null
    verificationCopySha256 = $null
    verificationCopyBytes = $null
  }
  diagnostics = @()
}

try {
  $excel = [RotExcelAttach.NativeMethods]::GetExcelApplication()
  $workbook = Invoke-ComRetry { $excel.ActiveWorkbook }
  if ($null -eq $workbook) { throw '当前 Excel 没有活动工作簿。' }
  $activeFullName = [string](Invoke-ComRetry { $workbook.FullName })
  if (-not [string]::Equals($activeFullName, $resolvedWorkbook, [StringComparison]::OrdinalIgnoreCase)) {
    throw "当前活动工作簿不是目标文件：期望 $resolvedWorkbook，实际 $activeFullName。"
  }
  $evidence.source.workbookReadOnly = [bool](Invoke-ComRetry { $workbook.ReadOnly })
  $evidence.source.workbookSavedBefore = [bool](Invoke-ComRetry { $workbook.Saved })
  if ($evidence.source.workbookReadOnly) { throw '当前目标工作簿为只读，拒绝写入 Oracle 私有对象。' }

  $originalDisplayAlerts = [bool](Invoke-ComRetry { $excel.DisplayAlerts })
  $originalAskToUpdateLinks = [bool](Invoke-ComRetry { $excel.AskToUpdateLinks })
  $originalEnableEvents = [bool](Invoke-ComRetry { $excel.EnableEvents })
  $originalAutomationSecurity = [int](Invoke-ComRetry { $excel.AutomationSecurity })
  if (-not [string]::Equals([IO.Path]::GetExtension($resolvedWorkbook), '.xlsx', [StringComparison]::OrdinalIgnoreCase)) {
    throw '持久化脚本仅接受不包含 VBA 工程的 .xlsx 工作簿。'
  }

  # SaveCopyAs captures the complete current in-memory workbook before the
  # first Oracle object is defined, including unrelated unsaved cell edits.
  [void](Invoke-ComRetry { $workbook.SaveCopyAs($backupPath) })
  if (-not (Test-Path -LiteralPath $backupPath -PathType Leaf)) { throw 'Oracle 写入前备份未生成。' }
  $evidence.safety.backupSha256 = (Get-FileHash -LiteralPath $backupPath -Algorithm SHA256).Hash

  [void](Invoke-ComRetry { $excel.DisplayAlerts = $false })
  [void](Invoke-ComRetry { $excel.AskToUpdateLinks = $false })
  # The source is already open and is an XLSX, so it cannot contain source
  # VBA. Keep the user's original macro-security level while opening Oracle's
  # installed public DevKit; forcing level 3 in an existing Excel session
  # prevents the trusted DevKit macros themselves from loading.
  [void](Invoke-ComRetry { $excel.AutomationSecurity = $originalAutomationSecurity })

  $workbookCount = [int](Invoke-ComRetry { $excel.Workbooks.Count })
  for ($index = 1; $index -le $workbookCount; $index += 1) {
    $candidate = Invoke-ComRetry { $excel.Workbooks.Item($index) }
    if ([string]::Equals([string](Invoke-ComRetry { $candidate.Name }), 'CBDevKit.xla', [StringComparison]::OrdinalIgnoreCase)) {
      $devKit = $candidate
      break
    }
    # Do not release an enumerated workbook alias here. Excel can return the
    # same RCW instance as $workbook; FinalReleaseComObject would invalidate
    # the live target reference before definitions are applied.
  }
  if ($null -eq $devKit) {
    $devKit = Invoke-ComRetry { $excel.Workbooks.Open($devKitPath, 0, $true) }
    $openedDevKit = $true
  }
  if (-not [bool](Invoke-ComRetry { $devKit.ReadOnly })) { throw 'Crystal Ball DevKit 未以只读模式打开。' }
  $devKitName = [string](Invoke-ComRetry { $devKit.Name })
  if (-not [bool](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'CBLoaded')) {
    throw 'Crystal Ball DevKit 未完成加载。'
  }

  $sheet = Invoke-ComRetry { $workbook.Worksheets.Item('项目策划模拟') }
  [void](Invoke-ComRetry { $workbook.Activate() })
  [void](Invoke-ComRetry { $sheet.Activate() })

  $expectedFormulas = [ordered]@{
    C13 = '=C5*(1-C8)/C9'
    C14 = '=C6*(1-C8)/C10'
    C15 = '=C7*(1-C8)/C11'
  }
  foreach ($entry in $expectedFormulas.GetEnumerator()) {
    $actualFormula = [string](Invoke-ComRetry { $sheet.Range($entry.Key).Formula })
    if (-not [string]::Equals($actualFormula, $entry.Value, [StringComparison]::OrdinalIgnoreCase)) {
      throw "预测公式不符合 GJB5000B 合同：项目策划模拟!$($entry.Key) 期望 $($entry.Value)，实际 $actualFormula。"
    }
  }

  $assumptions = @(
    [ordered]@{ address = 'C5'; name = '需求评审有效缺陷数'; mean = 18.0; standardDeviation = 3.0 },
    [ordered]@{ address = 'C6'; name = '配置项发现缺陷数'; mean = 24.0; standardDeviation = 4.8 },
    [ordered]@{ address = 'C7'; name = '三方测试发现缺陷数'; mean = 12.0; standardDeviation = 2.4 }
  )
  foreach ($item in $assumptions) {
    $range = Invoke-ComRetry { $sheet.Range($item.address) }
    try {
      [void](Invoke-ComRetry { $range.Select() })
      $defineResult = Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'DefineAssumND' -Arguments @(0, $item.mean, $item.standardDeviation, $null, $null, $null, $item.name, $false, $null)
      $reference = "项目策划模拟!$($item.address)"
      $actualName = Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetAssum' -Arguments @($reference, 1)
      if ([string]::IsNullOrWhiteSpace([string]$actualName)) { throw "Oracle 未能回读假设对象：$reference。" }
      $evidence.oracle.assumptions += [ordered]@{
        reference = $reference
        name = [string]$actualName
        distribution = 'normal'
        mean = $item.mean
        standardDeviation = $item.standardDeviation
        defineResult = $defineResult
      }
    } finally { Release-ComObject $range }
  }

  $forecasts = @(
    [ordered]@{ address = 'C13'; name = '需求评审缺陷密度' },
    [ordered]@{ address = 'C14'; name = '配置项缺陷密度' },
    [ordered]@{ address = 'C15'; name = '三方测试缺陷密度' }
  )
  foreach ($item in $forecasts) {
    $range = Invoke-ComRetry { $sheet.Range($item.address) }
    try {
      [void](Invoke-ComRetry { $range.Select() })
      $defineResult = Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'DefineForeND' -Arguments @($item.name, '', $false, $false)
      $reference = "项目策划模拟!$($item.address)"
      $actualName = Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetFore' -Arguments @($reference, 1)
      if ([string]::IsNullOrWhiteSpace([string]$actualName)) { throw "Oracle 未能回读预测对象：$reference。" }
      $evidence.oracle.forecasts += [ordered]@{ reference = $reference; name = [string]$actualName; defineResult = $defineResult }
    } finally { Release-ComObject $range }
  }

  [void](Invoke-ComRetry { $excel.CalculateFull() })
  foreach ($preference in @(
    @(1, $Trials, $null),
    @(4, $true, $null),
    @(7, 2, $null),
    @(8, 500, $null),
    @(28, $true, $null),
    @(31, $Seed, $null),
    @(40, $false, $null),
    @(47, $false, $null),
    @(51, $false, $null)
  )) {
    [void](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'RunPrefsND' -Arguments $preference)
  }
  [void](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'ResetND')
  [void](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'RunRun')

  $completedTrials = $null
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    Start-Sleep -Milliseconds 500
    try {
      $completedTrials = [int](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForeStat' -Arguments @('项目策划模拟!C13', 1))
    } catch { $completedTrials = $null }
    if ($completedTrials -ge $Trials) { break }
  } while ((Get-Date) -lt $deadline)
  if ($null -eq $completedTrials -or $completedTrials -ne $Trials) {
    throw "Oracle 未完成 $Trials 次试验；当前完成：$completedTrials。"
  }
  $evidence.run.completedTrials = $completedTrials
  foreach ($item in $forecasts) {
    $reference = "项目策划模拟!$($item.address)"
    $evidence.run.statistics[$reference] = [ordered]@{
      trials = [int](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForeStat' -Arguments @($reference, 1))
      mean = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForeStat' -Arguments @($reference, 2))
      median = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForeStat' -Arguments @($reference, 3))
      standardDeviation = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForeStat' -Arguments @($reference, 5))
      minimum = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForeStat' -Arguments @($reference, 10))
      maximum = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForeStat' -Arguments @($reference, 11))
      percentile05 = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForePercent' -Arguments @($reference, 5))
      percentile50 = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForePercent' -Arguments @($reference, 50))
      percentile95 = [double](Invoke-DevKitMacro -Excel $excel -WorkbookName $devKitName -Macro 'GetForePercent' -Arguments @($reference, 95))
    }
  }
  $evidence.run.status = 'completed'

  # Oracle's save event is responsible for serializing its private workbook
  # objects. The source is XLSX, so it cannot contain source VBA.
  [void](Invoke-ComRetry { $excel.EnableEvents = $true })
  [void](Invoke-ComRetry { $workbook.Save() } $TimeoutSeconds)
  Start-Sleep -Seconds 2
  $evidence.persistence.workbookSavedAfter = [bool](Invoke-ComRetry { $workbook.Saved })
  if (-not $evidence.persistence.workbookSavedAfter) { throw 'Excel 未报告工作簿保存完成。' }

  $evidence.persistence.workbookSha256After = Get-SharedFileSha256 -Path $resolvedWorkbook
  $evidence.persistence.workbookBytesAfter = (Get-Item -LiteralPath $resolvedWorkbook).Length
  $evidence.persistence.sha256Changed = $evidence.persistence.workbookSha256After -ne $evidence.source.workbookSha256Before
  $evidence.persistence.bytesChanged = $evidence.persistence.workbookBytesAfter -ne $evidence.source.workbookBytesBefore
  if (-not $evidence.persistence.sha256Changed -or -not $evidence.persistence.bytesChanged) {
    throw '保存后工作簿字节或 SHA-256 未发生变化，无法证明 Oracle 私有对象已序列化。'
  }

  [void](Invoke-ComRetry { $workbook.SaveCopyAs($verificationCopyPath) } $TimeoutSeconds)
  if (-not (Test-Path -LiteralPath $verificationCopyPath -PathType Leaf)) { throw 'Oracle 持久化验证副本未生成。' }
  $evidence.persistence.verificationCopySha256 = (Get-FileHash -LiteralPath $verificationCopyPath -Algorithm SHA256).Hash
  $evidence.persistence.verificationCopyBytes = (Get-Item -LiteralPath $verificationCopyPath).Length
  $evidence.oracle.privatePayloadPersisted = $true
  $evidence.status = 'completed'
  $evidence.diagnostics += '已通过 Oracle 公共 DevKit 在当前工作簿定义 3 个正态假设和 3 个预测，完成同配置仿真并保存私有对象；源工作簿 VBA 未执行。'
} catch {
  $evidence.status = 'blocked'
  $evidence.run.status = if ($evidence.run.status -eq 'completed') { 'completed' } else { 'blocked' }
  $evidence.diagnostics += $_.Exception.ToString()
} finally {
  try {
    if ($null -ne $excel -and $null -ne $originalDisplayAlerts) { $excel.DisplayAlerts = $originalDisplayAlerts }
    if ($null -ne $excel -and $null -ne $originalAskToUpdateLinks) { $excel.AskToUpdateLinks = $originalAskToUpdateLinks }
    if ($null -ne $excel -and $null -ne $originalEnableEvents) { $excel.EnableEvents = $originalEnableEvents }
    if ($null -ne $excel -and $null -ne $originalAutomationSecurity) { $excel.AutomationSecurity = $originalAutomationSecurity }
  } catch { $evidence.diagnostics += "恢复 Excel 会话设置失败：$($_.Exception.Message)" }

  if ($openedDevKit -and $null -ne $devKit) {
    try { $devKit.Close($false) } catch { $evidence.diagnostics += "关闭只读 DevKit 失败：$($_.Exception.Message)" }
  }
  foreach ($value in @($sheet, $devKit, $workbook, $excel)) { Release-ComObject $value }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()

  $evidence | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $resolvedOutput -Encoding utf8
}

if ($evidence.status -ne 'completed') {
  throw ($evidence.diagnostics -join [Environment]::NewLine)
}

Write-Output "Oracle private objects persisted: $resolvedWorkbook"
Write-Output "Backup: $backupPath"
Write-Output "Verification copy: $verificationCopyPath"
Write-Output "Evidence: $resolvedOutput"
