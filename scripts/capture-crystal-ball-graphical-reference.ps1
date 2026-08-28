[CmdletBinding()]
param(
  [Parameter()]
  [ValidateSet('cell-phone','sales-projection','roi-irr','inventory-weeks','critical-path-start-fs','loan-process')]
  [string]$ExampleKey = 'cell-phone',
  [Parameter()]
  [ValidateSet('cell-phone','sales-projection','roi-irr','inventory-weeks','critical-path-start-fs','loan-process')]
  [string]$EvidenceKey = '',
  [Parameter()]
  [string]$WorkbookPath = '',
  [Parameter()]
  [string]$ForecastReference = '',
  [Parameter()]
  [ValidateRange(1,10000000)]
  [int]$Trials = 1000,
  [Parameter()]
  [ValidateRange(1,2147483647)]
  [int]$Seed = 999,
  [Parameter()]
  [ValidateSet('below','above')]
  [string]$PercentileDirection = 'below',
  [Parameter()]
  [ValidateRange(10,1000)]
  [int]$ChartBins = 50,
  [Parameter()]
  [ValidateRange(30,1800)]
  [int]$TimeoutSeconds = 300,
  [Parameter()]
  [ValidateSet('baseline','repeat')]
  [string]$CaptureRole = 'baseline',
  [Parameter()]
  [string]$RepeatOf = '',
  [Parameter()]
  [string]$BaselinePath = '',
  [Parameter()]
  [string]$OutputPath = '',
  [Parameter()]
  [string]$NativeChartDirectory = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($CaptureRole -eq 'repeat' -and [string]::IsNullOrWhiteSpace($RepeatOf)) {
  throw '重复参考采集必须通过 -RepeatOf 指定基线 evidenceId。'
}
$exampleDefinitions = @{
  'cell-phone' = [ordered]@{
    workbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Cell Phone.xlsx'
    forecastReference = 'Model!D15'
    evidencePrefix = 'EX-CELL-PHONE-GFX'
    artifactSlug = 'cell-phone'
    extractionPrefix = 'CellPhone'
  }
  'sales-projection' = [ordered]@{
    workbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Sales Projection.xlsx'
    forecastReference = 'Model!F15'
    evidencePrefix = 'EX-SALES-PROJECTION-GFX'
    artifactSlug = 'sales-projection'
    extractionPrefix = 'SalesProjection'
  }
  'roi-irr' = [ordered]@{
    workbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Return on Investment.xlsx'
    forecastReference = 'ROI Model!D15'
    evidencePrefix = 'EX-ROI-IRR-GFX'
    artifactSlug = 'roi-irr'
    extractionPrefix = 'RoiIrr'
  }
  'inventory-weeks' = [ordered]@{
    workbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Inventory System.xlsx'
    forecastReference = 'Model!P6'
    evidencePrefix = 'EX-INVENTORY-WEEKS-GFX'
    artifactSlug = 'inventory-weeks'
    extractionPrefix = 'InventoryWeeks'
  }
  'critical-path-start-fs' = [ordered]@{
    workbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Critical Path.xlsx'
    forecastReference = 'Model!U4'
    evidencePrefix = 'EX-CRITICAL-PATH-START-FS-GFX'
    artifactSlug = 'critical-path-start-fs'
    extractionPrefix = 'CriticalPathStartFs'
  }
  'loan-process' = [ordered]@{
    workbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Loan Process.xlsx'
    forecastReference = 'Model!C26'
    evidencePrefix = 'EX-LOAN-PROCESS-GFX'
    artifactSlug = 'loan-process'
    extractionPrefix = 'LoanProcess'
  }
}
if ([string]::IsNullOrWhiteSpace($EvidenceKey)) { $EvidenceKey = $ExampleKey }
if ($EvidenceKey -ne $ExampleKey) { throw 'ExampleKey 与 EvidenceKey 必须一致，拒绝交叉写入不同示例的证据。' }
$exampleDefinition = $exampleDefinitions[$ExampleKey]
if ([string]::IsNullOrWhiteSpace($WorkbookPath)) { $WorkbookPath = $exampleDefinition.workbookPath }
if ([string]::IsNullOrWhiteSpace($ForecastReference)) { $ForecastReference = $exampleDefinition.forecastReference }
if ($WorkbookPath -notmatch '\.(?:xlsx|xlsm|xls)$' -or -not (Test-Path -LiteralPath $WorkbookPath -PathType Leaf)) { throw "未找到示例源工作簿：$WorkbookPath" }
if ($ForecastReference -notmatch '^[^!]+![A-Z]+[1-9][0-9]*$') { throw "ForecastReference 不符合工作表!单元格格式：$ForecastReference" }
$forecastParts = $ForecastReference -split '!', 2
$forecastWorksheetName = $forecastParts[0]
$forecastCellAddress = $forecastParts[1]
$resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath).Path
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  $suffix = if ($CaptureRole -eq 'baseline') { 'a' } else { 'b' }
  $OutputPath = "artifacts/crystal-ball-$($exampleDefinition.artifactSlug)-graphical-reference-$suffix.json"
}
if ([string]::IsNullOrWhiteSpace($NativeChartDirectory)) {
  $runDirectory = if ($CaptureRole -eq 'baseline') { 'run-a' } else { 'run-b' }
  $NativeChartDirectory = "artifacts/crystal-ball-$($exampleDefinition.artifactSlug)-native-charts/$runDirectory"
}
if ([string]::IsNullOrWhiteSpace($BaselinePath)) { $BaselinePath = "artifacts/crystal-ball-$($exampleDefinition.artifactSlug)-graphical-reference-a.json" }
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
$resolvedNativeChartDirectory = if ([IO.Path]::IsPathRooted($NativeChartDirectory)) { [IO.Path]::GetFullPath($NativeChartDirectory) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $NativeChartDirectory)) }
$outputDirectory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null }
if (-not (Test-Path -LiteralPath $resolvedNativeChartDirectory)) { New-Item -ItemType Directory -Force -Path $resolvedNativeChartDirectory | Out-Null }

function Release-ComObject { param([object]$Value) if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value) } }
function Invoke-CleanupAction { param([scriptblock]$Action,[string]$Description) try { & $Action } catch { $evidence.diagnostics += "清理失败（$Description）：$($_.Exception.Message)" } }
function Invoke-ComRetry {
  param([scriptblock]$Action,[int]$RetrySeconds = 120)
  $deadline = (Get-Date).AddSeconds($RetrySeconds)
  do {
    try { return & $Action }
    catch {
      if ($_.Exception.HResult -notin @(-2147418111,-2147417846,-2146777998) -or (Get-Date) -ge $deadline) { throw }
      Start-Sleep -Milliseconds 300
    }
  } while ($true)
}
function Invoke-DevKitMacro {
  param([object]$Excel,[string]$WorkbookName,[string]$Macro,[object[]]$Arguments=@())
  $qualified = "'$WorkbookName'!$Macro"
  return Invoke-ComRetry {
    switch ($Arguments.Count) {
      0 { $Excel.Run($qualified) }
      1 { $Excel.Run($qualified,$Arguments[0]) }
      2 { $Excel.Run($qualified,$Arguments[0],$Arguments[1]) }
      3 { $Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2]) }
      4 { $Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3]) }
      5 { $Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3],$Arguments[4]) }
      6 { $Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3],$Arguments[4],$Arguments[5]) }
      default { throw "DevKit 宏参数数量超出支持范围：$($Arguments.Count)" }
    }
  }
}
function Convert-ComMatrixRows {
  param([object]$Values,[object]$Formulas,[int]$ExpectedColumnCount=1)
  if ($null -eq $Values) { return }
  if ($Values -is [Array] -and $Values.Rank -eq 1 -and $ExpectedColumnCount -gt 1) {
    $flatValues = [object[]]$Values
    $flatFormulas = if ($Formulas -is [Array]) { [object[]]$Formulas } else { @($Formulas) }
    if ($flatValues.Count % $ExpectedColumnCount -ne 0) { throw 'Oracle ExtractDataND 区域无法按二维预测表合同还原。' }
    for ($rowOffset=0; $rowOffset -lt ($flatValues.Count / $ExpectedColumnCount); $rowOffset+=1) {
      $start=$rowOffset*$ExpectedColumnCount
      [pscustomobject][ordered]@{
        rowOffset=$rowOffset
        values=[object[]]@($flatValues[$start..($start+$ExpectedColumnCount-1)])
        formulas=[object[]]$(if($flatFormulas.Count -eq $flatValues.Count){$flatFormulas[$start..($start+$ExpectedColumnCount-1)]}else{@($null)*$ExpectedColumnCount})
      }
    }
    return
  }
  if ($Values -isnot [Array] -or $Values.Rank -ne 2) {
    [pscustomobject][ordered]@{rowOffset=0;values=@($Values);formulas=@($Formulas)}
    return
  }
  for ($row=$Values.GetLowerBound(0);$row -le $Values.GetUpperBound(0);$row+=1) {
    $rowValues=@();$rowFormulas=@()
    for ($column=$Values.GetLowerBound(1);$column -le $Values.GetUpperBound(1);$column+=1) {
      $rowValues += $Values.GetValue($row,$column)
      $rowFormulas += if($Formulas -is [Array] -and $Formulas.Rank -eq 2){$Formulas.GetValue($row,$column)}else{$Formulas}
    }
    [pscustomobject][ordered]@{rowOffset=$row-$Values.GetLowerBound(0);values=[object[]]$rowValues;formulas=[object[]]$rowFormulas}
  }
}
function Ensure-WindowCaptureType {
  $typeName='CellPhoneGraphicalCapture.NativeMethods'
  if (-not ([System.Management.Automation.PSTypeName]$typeName).Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
namespace CellPhoneGraphicalCapture {
  public static class NativeMethods {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr hWnd, EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd,StringBuilder text,int count);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd,out RECT rect);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd,out uint processId);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd,int command);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd,IntPtr hdcBlt,uint flags);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd,uint message,UIntPtr wParam,IntPtr lParam);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll",EntryPoint="GetDpiForWindow")] public static extern uint GetDpiForWindow(IntPtr hWnd);
    public static string WindowTitle(IntPtr hWnd) { if(hWnd==IntPtr.Zero)return string.Empty; int length=GetWindowTextLength(hWnd); var text=new StringBuilder(Math.Max(length+1,256)); GetWindowText(hWnd,text,text.Capacity); return text.ToString(); }
    public static uint WindowProcessId(IntPtr hWnd) { uint id; return hWnd==IntPtr.Zero || GetWindowThreadProcessId(hWnd,out id)==0 ? 0 : id; }
    public static IntPtr FindCrystalBallDialog(uint expectedProcessId) { if(expectedProcessId==0)return IntPtr.Zero; var found=IntPtr.Zero; EnumWindows((hWnd,lParam)=>{ if(found==IntPtr.Zero && IsWindowVisible(hWnd) && WindowProcessId(hWnd)==expectedProcessId && string.Equals(WindowTitle(hWnd),"Crystal Ball",StringComparison.Ordinal)){found=hWnd;return false;} return true; },IntPtr.Zero); return found; }
    public static bool DialogContainsExactText(IntPtr hWnd,string expectedText) { if(hWnd==IntPtr.Zero || string.IsNullOrEmpty(expectedText))return false; var found=false; EnumChildWindows(hWnd,(child,lParam)=>{ if(string.Equals(WindowTitle(child),expectedText,StringComparison.Ordinal)){found=true;return false;} return true; },IntPtr.Zero); return found; }
    public static bool SendDefaultEnter(IntPtr hWnd) { const uint WM_KEYDOWN=0x0100; const uint WM_KEYUP=0x0101; const uint VK_RETURN=0x000D; return hWnd!=IntPtr.Zero && PostMessage(hWnd,WM_KEYDOWN,(UIntPtr)VK_RETURN,IntPtr.Zero) && PostMessage(hWnd,WM_KEYUP,(UIntPtr)VK_RETURN,IntPtr.Zero); }
    private static readonly object guardLock=new object();
    private static Thread dialogGuardThread;
    private static volatile bool dialogGuardStop;
    private static int dialogGuardAcknowledgements;
    private static string dialogGuardStatus="not-started";
    private static string dialogGuardDiagnostic="";
    private static bool OwnedExcelIdentity(uint expectedProcessId,long expectedStartTimeTicks) { try { using(var process=Process.GetProcessById((int)expectedProcessId)){ return string.Equals(process.ProcessName,"EXCEL",StringComparison.OrdinalIgnoreCase) && process.StartTime.ToUniversalTime().Ticks==expectedStartTimeTicks; } } catch { return false; } }
    public static bool StartCriticalPathDialogGuard(uint expectedProcessId,long expectedStartTimeTicks,int timeoutMilliseconds) { lock(guardLock){ if(dialogGuardThread!=null && dialogGuardThread.IsAlive)return false; dialogGuardStop=false; dialogGuardAcknowledgements=0; dialogGuardDiagnostic=""; dialogGuardStatus="running"; dialogGuardThread=new Thread(()=>{ var stopwatch=Stopwatch.StartNew(); var acknowledgedWindow=IntPtr.Zero; try { while(!dialogGuardStop && stopwatch.ElapsedMilliseconds<timeoutMilliseconds){ if(!OwnedExcelIdentity(expectedProcessId,expectedStartTimeTicks)){ dialogGuardDiagnostic="隔离 Excel PID 或启动时间身份不匹配，守护线程停止。"; dialogGuardStatus="identity-mismatch"; return; } var dialog=FindCrystalBallDialog(expectedProcessId); if(dialog==IntPtr.Zero){ acknowledgedWindow=IntPtr.Zero; Thread.Sleep(100); continue; } if(DialogContainsExactText(dialog,"InvalidParameterValue") && dialog!=acknowledgedWindow){ if(!SendDefaultEnter(dialog)){ dialogGuardDiagnostic="InvalidParameterValue 对话框默认 Enter 发送失败。"; dialogGuardStatus="send-failed"; return; } Interlocked.Increment(ref dialogGuardAcknowledgements); acknowledgedWindow=dialog; } Thread.Sleep(100); } if(dialogGuardStop)dialogGuardStatus="stopped"; else { dialogGuardDiagnostic="Critical Path 对话框守护超时，未终止或触碰 Excel。"; dialogGuardStatus="timeout"; } } catch(Exception exception){ dialogGuardDiagnostic=exception.Message; dialogGuardStatus="error"; } }); dialogGuardThread.IsBackground=true; dialogGuardThread.Start(); return true; } }
    public static int StopCriticalPathDialogGuard() { lock(guardLock){ dialogGuardStop=true; var thread=dialogGuardThread; if(thread!=null && thread.IsAlive && !thread.Join(2000)){ dialogGuardDiagnostic="对话框守护线程未在有界时间内停止。"; dialogGuardStatus="stop-timeout"; return dialogGuardAcknowledgements; } if(dialogGuardStatus=="running")dialogGuardStatus="stopped"; return dialogGuardAcknowledgements; } }
    public static int CriticalPathDialogAcknowledgementCount() { return dialogGuardAcknowledgements; }
    public static string CriticalPathDialogGuardStatus() { return dialogGuardStatus; }
    public static string CriticalPathDialogGuardDiagnostic() { return dialogGuardDiagnostic; }
    private static bool IsForecastTitle(string title) { return !string.IsNullOrWhiteSpace(title) && (title.IndexOf("预测:",StringComparison.Ordinal)>=0 || title.IndexOf("预测：",StringComparison.Ordinal)>=0 || title.IndexOf("Crystal Ball Forecast",StringComparison.OrdinalIgnoreCase)>=0); }
    public static IntPtr FindForecastWindow(uint expectedProcessId) { if(expectedProcessId==0)return IntPtr.Zero; var found=IntPtr.Zero; EnumWindows((hWnd,lParam)=>{ if(found==IntPtr.Zero && IsWindowVisible(hWnd) && WindowProcessId(hWnd)==expectedProcessId && IsForecastTitle(WindowTitle(hWnd))){found=hWnd;return false;} return true; },IntPtr.Zero); return found; }
  }
}
'@ -Language CSharp
  }
}
function Capture-ForecastWindow {
  param([Parameter(Mandatory)][string]$Path,[Parameter(Mandatory)][uint32]$ExpectedProcessId)
  Ensure-WindowCaptureType; Add-Type -AssemblyName System.Drawing
  $native=[CellPhoneGraphicalCapture.NativeMethods]; $handle=$native::FindForecastWindow($ExpectedProcessId)
  if($handle -eq [IntPtr]::Zero){throw "未找到隔离 Excel 进程 $ExpectedProcessId 的 Oracle Forecast 窗口。"}
  [void]$native::ShowWindow($handle,9)
  $processId=$native::WindowProcessId($handle); if($processId -ne $ExpectedProcessId){throw 'Forecast 窗口进程身份不匹配。'}
  $title=$native::WindowTitle($handle); if($title -notmatch '(?i)Crystal\s+Ball\s+Forecast' -and $title -notmatch '预测\s*[:：]'){throw "Forecast 窗口标题不符合白名单：$title"}
  $rect=New-Object 'CellPhoneGraphicalCapture.NativeMethods+RECT'; if(-not $native::GetWindowRect($handle,[ref]$rect)){throw '无法读取 Forecast 窗口边界。'}
  $width=[int64]$rect.Right-[int64]$rect.Left; $height=[int64]$rect.Bottom-[int64]$rect.Top
  $virtualLeft=$native::GetSystemMetrics(76);$virtualTop=$native::GetSystemMetrics(77);$virtualWidth=$native::GetSystemMetrics(78);$virtualHeight=$native::GetSystemMetrics(79)
  if($width -le 0 -or $height -le 0 -or $width -gt 16384 -or $height -gt 16384 -or $virtualWidth -le 0 -or $virtualHeight -le 0 -or $rect.Left -lt $virtualLeft -or $rect.Top -lt $virtualTop -or $rect.Right -gt ($virtualLeft+$virtualWidth) -or $rect.Bottom -gt ($virtualTop+$virtualHeight)){throw 'Forecast 窗口边界或尺寸异常。'}
  $dpi=$null;try{$dpiValue=$native::GetDpiForWindow($handle);if($dpiValue -gt 0){$dpi=[int]$dpiValue}}catch{$dpi=$null}
  $bitmap=[System.Drawing.Bitmap]::new([int]$width,[int]$height);$graphics=[System.Drawing.Graphics]::FromImage($bitmap);$hdc=[IntPtr]::Zero
  try{$hdc=$graphics.GetHdc();if(-not $native::PrintWindow($handle,$hdc,2)){throw 'Forecast PrintWindow/PW_RENDERFULLCONTENT 失败。'};$graphics.ReleaseHdc($hdc);$hdc=[IntPtr]::Zero;$bitmap.Save($Path,[System.Drawing.Imaging.ImageFormat]::Png)}finally{if($hdc -ne [IntPtr]::Zero){$graphics.ReleaseHdc($hdc)};$graphics.Dispose();$bitmap.Dispose()}
  if(-not(Test-Path -LiteralPath $Path -PathType Leaf)){throw 'Forecast 截图未生成。'}
  $image=[System.Drawing.Image]::FromFile($Path);try{if($image.Width -ne $width -or $image.Height -ne $height){throw '截图尺寸与窗口矩形不一致。'};return [ordered]@{captureMode='oracle-forecast-window-print-window';captureApi='PrintWindow/PW_RENDERFULLCONTENT';windowTitle=$title;bounds=[ordered]@{left=$rect.Left;top=$rect.Top;width=$width;height=$height};dpi=$dpi;pixelWidth=$image.Width;pixelHeight=$image.Height;processId=$processId}}finally{$image.Dispose()}
}
function Start-CriticalPathDialogGuard {
  if ($ExampleKey -ne 'critical-path-start-fs') { return }
  $native = [CellPhoneGraphicalCapture.NativeMethods]
  if (-not $native::StartCriticalPathDialogGuard($excelProcessId, $excelProcessStartTimeTicks, [int]($TimeoutSeconds * 1000))) { throw 'Critical Path 对话框守护线程启动失败。' }
  $evidence.execution.runWatchdog.dialogGuardStatus = 'running'
  $evidence.diagnostics += 'Critical Path 已在 RunRun 前启动隔离 PID+StartTime 对话框守护；仅严格 InvalidParameterValue 可确认。'
}
function Stop-CriticalPathDialogGuard {
  if ($ExampleKey -ne 'critical-path-start-fs') { return }
  if ($script:criticalPathDialogGuardStopped) { return }
  $native = [CellPhoneGraphicalCapture.NativeMethods]
  $acknowledgementCount = $native::StopCriticalPathDialogGuard()
  $status = [string]$native::CriticalPathDialogGuardStatus()
  $diagnostic = [string]$native::CriticalPathDialogGuardDiagnostic()
  $evidence.execution.runWatchdog.dialogGuardStatus = $status
  $evidence.execution.runWatchdog.dialogAcknowledgementCount = $acknowledgementCount
  if (-not [string]::IsNullOrWhiteSpace($diagnostic)) { $evidence.execution.runWatchdog.dialogGuardDiagnostic = $diagnostic; $evidence.diagnostics += $diagnostic }
  if ($acknowledgementCount -gt 0) { $evidence.execution.dialogAcknowledgements += [ordered]@{text='InvalidParameterValue';count=$acknowledgementCount;pid=[int]$excelProcessId;action='PostMessage(VK_RETURN)'} }
  $script:criticalPathDialogGuardStopped = $true
}
function New-ChartExtraction {
  param([bool]$EntireRange,[string]$SheetName)
  foreach($command in @(
    [ordered]@{index=2;value=1;value2=$false;name='trial-values-disabled'},
    [ordered]@{index=2;value=2;value2=$true;name='statistics-enabled'},
    [ordered]@{index=2;value=3;value2=$true;name='percentiles-enabled'},
    [ordered]@{index=2;value=4;value2=$true;name='frequencies-enabled'},
    [ordered]@{index=3;value=1;value2=$null;name='all-forecasts'},
    [ordered]@{index=4;value=6;value2=$null;name='percentile-set'},
    [ordered]@{index=7;value=$ChartBins;value2=$null;name='chart-bins'},
    [ordered]@{index=8;value=$true;value2=$null;name='include-cell-location'},
    [ordered]@{index=9;value=$true;value2=$null;name='include-labels'},
    [ordered]@{index=10;value=$false;value2=$null;name='auto-format-disabled'},
    [ordered]@{index=11;value=$SheetName;value2=$null;name='sheet-name'},
    [ordered]@{index=13;value=1;value2=$null;name='new-workbook'},
    [ordered]@{index=28;value=$EntireRange;value2=$null;name=if($EntireRange){'entire-chart-range'}else{'displayed-chart-range'} }
  )) { [void](Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @($command.index,$command.value,$command.value2)); $evidence.execution.extractCommands += [ordered]@{index=$command.index;value=$command.value;value2=$command.value2;name=$command.name} }
  $before=[int](Invoke-ComRetry{$excel.Workbooks.Count}); [void](Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @(1,$null,$null)); $deadline=(Get-Date).AddSeconds($TimeoutSeconds)
  do { Start-Sleep -Milliseconds 300; $after=[int](Invoke-ComRetry{$excel.Workbooks.Count}) } while($after -le $before -and (Get-Date) -lt $deadline)
  if($after -le $before){throw "Oracle ExtractDataND 未创建独立结果工作簿（$SheetName）。"}
  $result=Invoke-ComRetry{$excel.ActiveWorkbook};$name=[string](Invoke-ComRetry{$result.Name})
  if([string]::IsNullOrWhiteSpace($name) -or $name -in @([string](Invoke-ComRetry{$workbook.Name}),$devKitName)){throw "Oracle ExtractDataND 未激活独立结果工作簿（$SheetName）。"}
  return $result
}
function Read-ChartExtraction {
  param([object]$ExtractionWorkbook,[string]$Label)
  $worksheetCount=[int](Invoke-ComRetry{$ExtractionWorkbook.Worksheets.Count});if($worksheetCount -ne 1){throw "Oracle $Label 提取必须只有一个工作表，实际 $worksheetCount。"}
  $sheetRef=Invoke-ComRetry{$ExtractionWorkbook.Worksheets.Item(1)};$used=Invoke-ComRetry{$sheetRef.UsedRange};$values=Invoke-ComRetry{$used.Value2};$formulas=Invoke-ComRetry{$used.Formula}
  $expectedRows=32+$ChartBins
  if($values -is [Array] -and $values.Rank -eq 2){$rowCount=$values.GetLength(0);$columnCount=$values.GetLength(1)}elseif($values -is [Array] -and $values.Rank -eq 1){$cellCount=[int]$values.Count;if($cellCount -le 0 -or $cellCount%$expectedRows -ne 0){throw "Oracle $Label 扁平 COM 数组无法按预期行数 $expectedRows 还原。"};$rowCount=$expectedRows;$columnCount=[int]($cellCount/$expectedRows)}else{throw "Oracle $Label Value2 未返回可验证的二维/扁平矩阵。"}
  if($rowCount -ne $expectedRows -or $columnCount -lt 4 -or (($columnCount-1)%3 -ne 0)){throw "Oracle $Label 提取维度不符合合同：期望行数 $expectedRows、列数为 1+3N 且至少4，实际 ${rowCount}x${columnCount}。"}
  $rows=@(Convert-ComMatrixRows -Values $values -Formulas $formulas -ExpectedColumnCount $columnCount);if($rows.Count -ne $rowCount -or @($rows|?{@($_.values).Count -ne $columnCount}).Count -gt 0){throw "Oracle $Label 数组无法按真实矩阵 ${rowCount}x${columnCount} 还原。"}
  $headerRows=@($rows|Where-Object{$_.rowOffset -eq 29});$binRows=@($rows|Where-Object{$_.rowOffset -ge 32 -and $_.rowOffset -lt (32+$ChartBins)})
  if($headerRows.Count -ne 1 -or $binRows.Count -ne $ChartBins){throw "Oracle $Label 分组表头/分箱行数不符合合同。"}
  $header=[object[]]$headerRows[0].values;$headerColumn=-1
  for($columnOffset=1;$columnOffset -lt $header.Count;$columnOffset+=3){if([string]$header[$columnOffset] -eq $ForecastReference){$headerColumn=$columnOffset+2;break}}
  if($headerColumn -lt 0 -or $headerColumn -ge $columnCount){throw "Oracle $Label 缺少预测频率列：$ForecastReference。"}
  $total=0.0
  foreach($bin in $binRows){$cell=$bin.values[$headerColumn];if($null -eq $cell){throw "Oracle $Label 频率为空。"};$count=[double]$cell;if(-not [double]::IsFinite($count) -or $count -lt 0 -or $count -ne [math]::Floor($count)){throw "Oracle $Label 频率无效。"};$total+=$count}
  if($total -gt $Trials){throw "Oracle $Label 频率总和超过试验数：$total > $Trials。"}
  $result=[ordered]@{status='completed';workbookName=[string](Invoke-ComRetry{$ExtractionWorkbook.Name});sheetName=[string](Invoke-ComRetry{$sheetRef.Name});address="R1C1:R${rowCount}C${columnCount}";rowCount=$rowCount;columnCount=$columnCount;entireChartRange=($Label -eq 'full-range');rows=$rows;frequencyColumn=$headerColumn;frequencyTotal=[int]$total;frequencyWithinTrials=($total -le $Trials);workbookSaved=$false}
  Release-ComObject $used;Release-ComObject $sheetRef;return $result
}
function Get-JsonPropertyValue {
  param([object]$Object,[string]$Name)
  if($null -eq $Object){return $null}
  if($Object -is [Collections.IDictionary] -and $Object.Contains($Name)){return $Object[$Name]}
  $property=$Object.PSObject.Properties[$Name]
  if($null -eq $property){return $null}
  return $property.Value
}
function Compare-WithBaseline {
  param([object]$Baseline,[object]$Current)
  if($null -eq $Baseline){return [ordered]@{status='blocked';diagnostic='重复运行未能读取基线 artifact。'}}
  if([string]$Baseline.status -ne 'completed'){return [ordered]@{status='blocked';diagnostic='基线 artifact 不是 completed，拒绝宣称 A/B 可比。';baselineStatus=[string]$Baseline.status}}
  $sameSource=[string](Get-JsonPropertyValue $Baseline.source 'workbookSha256') -eq [string]$Current.source.workbookSha256
  $sameConfig=(ConvertTo-Json $Baseline.runConfiguration -Depth 8 -Compress) -eq (ConvertTo-Json $Current.runConfiguration -Depth 8 -Compress)
  $baselineForecast=Get-JsonPropertyValue $Baseline.forecasts $ForecastReference
  $currentForecast=Get-JsonPropertyValue $Current.forecasts $ForecastReference
  if($null -eq $baselineForecast -or $null -eq $currentForecast){return [ordered]@{status='blocked';sameSource=$sameSource;sameConfiguration=$sameConfig;diagnostic='A/B 缺少同一预测引用，拒绝比较。'}}
  $baselineTrials=@($baselineForecast.trialValues);$currentTrials=@($currentForecast.trialValues);$trialEqual=$baselineTrials.Count -eq $currentTrials.Count;$maxAbs=0.0
  if($trialEqual){for($index=0;$index -lt $currentTrials.Count;$index+=1){$difference=[math]::Abs([double]$currentTrials[$index]-[double]$baselineTrials[$index]);if($difference -gt $maxAbs){$maxAbs=$difference};if(-not [object]::Equals($currentTrials[$index],$baselineTrials[$index])){$trialEqual=$false}}}
  $statsEqual=(ConvertTo-Json $baselineForecast.statistics -Depth 8 -Compress) -eq (ConvertTo-Json $currentForecast.statistics -Depth 8 -Compress)
  $baselineGraph=Get-JsonPropertyValue $Baseline 'graphicalAnalysis';$currentGraph=$Current.graphicalAnalysis
  $fullEqual=(ConvertTo-Json (Get-JsonPropertyValue $baselineGraph 'fullRangeExtraction') -Depth 18 -Compress) -eq (ConvertTo-Json $currentGraph.fullRangeExtraction -Depth 18 -Compress)
  $displayedEqual=(ConvertTo-Json (Get-JsonPropertyValue $baselineGraph 'displayedRangeExtraction') -Depth 18 -Compress) -eq (ConvertTo-Json $currentGraph.displayedRangeExtraction -Depth 18 -Compress)
  $status=if($sameSource -and $sameConfig -and $trialEqual -and $statsEqual -and $fullEqual -and $displayedEqual){'matched'}else{'different'}
  return [ordered]@{status=$status;sameSource=$sameSource;sameConfiguration=$sameConfig;trialSequenceEqual=$trialEqual;trialCount=$currentTrials.Count;maxTrialAbsoluteDifference=$maxAbs;statisticsEqual=$statsEqual;fullRangeExtractionEqual=$fullEqual;displayedRangeExtractionEqual=$displayedEqual;diagnostic=if($status -eq 'matched'){'A/B 同一公开配置下试验序列、统计和 full/displayed 提取逐字段相同。'}else{'A/B 运行完成但至少一项公开数值或图形提取不同；未宣称 parity。'}}
}

Ensure-WindowCaptureType
$script:criticalPathOtherDialogLogged = $false
$script:criticalPathDialogGuardStopped = $false
$excel=$null;$workbook=$null;$devKit=$null;$sheet=$null;$fullExtractionWorkbook=$null;$displayedExtractionWorkbook=$null
$excelProcessId=[uint32]0;$excelProcessStartTimeTicks=[int64]0;$excelProcessStartTimeUtc=$null
$evidence=[ordered]@{
  schemaVersion='1.0.0';evidenceType="crystal-ball-$($exampleDefinition.artifactSlug)-public-graphical-reference";status='blocked';evidenceId="$($exampleDefinition.evidencePrefix)-$($CaptureRole.ToUpperInvariant())-$($forecastWorksheetName.ToUpperInvariant())-$($forecastCellAddress.ToUpperInvariant())-$Trials-SEED-$Seed-$($PercentileDirection.ToUpperInvariant())";captureRole=$CaptureRole;repeatOf=if($CaptureRole -eq 'repeat'){$RepeatOf}else{$null};capturedAt=(Get-Date).ToUniversalTime().ToString('o');exampleKey=$ExampleKey;evidenceKey=$EvidenceKey;comparison=[ordered]@{status=if($CaptureRole -eq 'repeat'){'pending'}else{'not-requested'}};
  source=[ordered]@{product='Oracle Crystal Ball';crystalBallVersion=$null;excelVersion=$null;officeVersion=$null;workbookPath=$resolvedWorkbook;workbookSha256=(Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash;workbookReadOnly=$false;workbookMacrosDisabled=$true;sourceWorkbookModified=$false;sourceWorkbookSaved=$false;sourceWorkbookVbaExecuted=$false;externalLinksUpdated=$false;privatePayloadPersisted=$false;automationSecurity=3};
  forecast=[ordered]@{reference=$ForecastReference;worksheet=$forecastWorksheetName;cell=$forecastCellAddress;name=$null;units=$null};
  runConfiguration=[ordered]@{trials=$Trials;seed=$Seed;useSameRandomNumbers=$true;samplingMethod='monte-carlo';percentileDirection=$PercentileDirection;runUserMacros=$false;precisionControl=$false};
  forecasts=@{};graphicalAnalysis=[ordered]@{status='pending';chartBins=$ChartBins;entireChartRange=$true;fullRangeExtraction=[ordered]@{status='pending';worksheets=@();frequencyTotal=$null};displayedRangeExtraction=[ordered]@{status='pending';entireChartRange=$false;worksheets=@();frequencyTotal=$null};screenshots=@();sourceWorkbookSaved=$false;extractionWorkbookSaved=$false};
  execution=[ordered]@{mode='public-devkit';commands=@('CBLoaded','RunPrefsND','ResetND','RunRun','ChartPrefsND','ExtractDataND','OpenFore','SetView','GetForeStat','GetForePercent','GetForeData');extractCommands=@();dialogAcknowledgements=@();runWatchdog=[ordered]@{enabled=($ExampleKey -eq 'critical-path-start-fs');stage='not-started';status='not-started';timeoutSeconds=$TimeoutSeconds;startedAt=$null;completedAt=$null;runRunSeconds=0;completedTrials=0;lastObservedTrials=0;dialogGuardStatus='not-started';dialogAcknowledgementCount=0;dialogGuardDiagnostic=$null}};
  cleanup=[ordered]@{isolatedExcelProcessId=$null;isolatedExcelProcessStartTime=$null;isolatedExcelProcessStartTimeTicks=$null;quitRequested=$false;forcedTermination=$false;processExited=$null};diagnostics=@()
}
try {
  $cbRoot='C:\Program Files\Oracle\Crystal Ball';$devKitPath=Join-Path $cbRoot 'CBDevKit.xla';$cbBinaryPath=Join-Path $cbRoot 'Bin\CBAddIn.dll'
  if(-not(Test-Path -LiteralPath $devKitPath -PathType Leaf)){throw "未找到 DevKit：$devKitPath"};if(-not(Test-Path -LiteralPath $cbBinaryPath -PathType Leaf)){throw "未找到 Crystal Ball：$cbBinaryPath"}
  $evidence.source.crystalBallVersion=(Get-Item -LiteralPath $cbBinaryPath).VersionInfo.FileVersion
  $excel=New-Object -ComObject Excel.Application;Start-Sleep -Seconds 5;Invoke-ComRetry{$excel.Visible=$false};Invoke-ComRetry{$excel.DisplayAlerts=$false};Invoke-ComRetry{$excel.AskToUpdateLinks=$false};Invoke-ComRetry{$excel.EnableEvents=$false};Invoke-ComRetry{$excel.AutomationSecurity=3}
  $excelHwnd=[IntPtr](Invoke-ComRetry{$excel.Hwnd});$excelProcessId=[CellPhoneGraphicalCapture.NativeMethods]::WindowProcessId($excelHwnd);if($excelProcessId -eq 0){throw '无法获取隔离 Excel 进程身份。'}
  $owned=Get-Process -Id ([int]$excelProcessId) -ErrorAction Stop;if(-not [string]::Equals([string]$owned.ProcessName,'EXCEL',[StringComparison]::OrdinalIgnoreCase)){throw '隔离 Excel 进程名不符合合同。'}
  $excelProcessStartTimeUtc=$owned.StartTime.ToUniversalTime();$excelProcessStartTimeTicks=$excelProcessStartTimeUtc.Ticks;$evidence.cleanup.isolatedExcelProcessId=[int]$excelProcessId;$evidence.cleanup.isolatedExcelProcessStartTime=$excelProcessStartTimeUtc.ToString('o');$evidence.cleanup.isolatedExcelProcessStartTimeTicks=$excelProcessStartTimeTicks
  $devKit=Invoke-ComRetry{$excel.Workbooks.Open((Resolve-Path -LiteralPath $devKitPath).Path,0,$true)};if(-not [bool](Invoke-ComRetry{$devKit.ReadOnly})){throw 'DevKit 未以只读模式打开。'};$devKitName=[string](Invoke-ComRetry{$devKit.Name});if(-not [bool](Invoke-DevKitMacro $excel $devKitName 'CBLoaded')){throw 'Crystal Ball DevKit 未完成加载。'}
  $workbook=Invoke-ComRetry{$excel.Workbooks.Open($resolvedWorkbook,0,$true)};if(-not [bool](Invoke-ComRetry{$workbook.ReadOnly})){throw '源工作簿未以只读模式打开。'};$evidence.source.workbookReadOnly=$true;$evidence.source.excelVersion=[string](Invoke-ComRetry{$excel.Version});$officeConfig=Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction SilentlyContinue;$officeVersionProperty=if($null -ne $officeConfig){$officeConfig.PSObject.Properties['ClientVersion']}else{$null};$evidence.source.officeVersion=if($null -ne $officeVersionProperty){[string]$officeVersionProperty.Value}else{$null}
  $sheet=Invoke-ComRetry{$workbook.Worksheets.Item($forecastWorksheetName)};Invoke-ComRetry{$sheet.Activate()};$forecastName=Invoke-DevKitMacro $excel $devKitName 'GetFore' @($ForecastReference,1);$forecastUnits=Invoke-DevKitMacro $excel $devKitName 'GetFore' @($ForecastReference,2);$evidence.forecast.name=[string]$forecastName;$evidence.forecast.units=[string]$forecastUnits
  foreach($pref in @(@(1,$Trials,$null),@(4,$true,$null),@(7,2,$null),@(8,500,$null),@(28,$true,$null),@(31,$Seed,$null),@(40,$false,$null),@(47,($PercentileDirection -eq 'above'),$null),@(51,$false,$null))){[void](Invoke-DevKitMacro $excel $devKitName 'RunPrefsND' $pref)}
  [void](Invoke-DevKitMacro $excel $devKitName 'ResetND');$evidence.execution.runWatchdog.stage='RunRun';$evidence.execution.runWatchdog.status='running';$evidence.execution.runWatchdog.startedAt=(Get-Date).ToUniversalTime().ToString('o');Start-CriticalPathDialogGuard;$runStarted=(Get-Date);[void](Invoke-DevKitMacro $excel $devKitName 'RunRun');$runElapsed=((Get-Date)-$runStarted).TotalSeconds;$evidence.execution.runWatchdog.stage='awaiting-completion';$evidence.execution.runWatchdog.runRunSeconds=$runElapsed;$runDeadline=(Get-Date).AddSeconds($TimeoutSeconds);$completed=0
  # The C# background Thread is already independent of this synchronous COM call.
  do{Start-Sleep -Milliseconds 500;$completed=[int](Invoke-DevKitMacro $excel $devKitName 'GetForeStat' @($ForecastReference,1));$evidence.execution.runWatchdog.lastObservedTrials=$completed}while($completed -lt $Trials -and (Get-Date) -lt $runDeadline)
  Stop-CriticalPathDialogGuard
  if($completed -ne $Trials){$evidence.execution.runWatchdog.status='timeout';$evidence.execution.runWatchdog.stage='blocked';$evidence.execution.runWatchdog.completedTrials=$completed;throw "Crystal Ball 未在 ${TimeoutSeconds} 秒内完成 $Trials 次试验；当前完成：$completed；RunRun watchdog 已 fail-closed。"}
  if($ExampleKey -eq 'critical-path-start-fs' -and $evidence.execution.runWatchdog.dialogGuardStatus -ne 'stopped'){throw "Critical Path 对话框守护状态异常：$($evidence.execution.runWatchdog.dialogGuardStatus)；拒绝生成成功证据。"}
  $evidence.execution.runWatchdog.status='completed';$evidence.execution.runWatchdog.stage='completed';$evidence.execution.runWatchdog.completedTrials=$completed;$evidence.execution.runWatchdog.completedAt=(Get-Date).ToUniversalTime().ToString('o')
  $statNames=[ordered]@{trials=1;mean=2;median=3;mode=4;standardDeviation=5;variance=6;skewness=7;kurtosis=8;coefficientOfVariation=9;minimum=10;maximum=11;range=12;meanStandardError=13;baseCase=14};$stats=[ordered]@{};foreach($entry in $statNames.GetEnumerator()){$stats[$entry.Key]=Invoke-DevKitMacro $excel $devKitName 'GetForeStat' @($ForecastReference,$entry.Value)}
  $levels=@(0,1,5,10,25,50,75,90,95,99,100);$percentiles=@(foreach($level in $levels){[ordered]@{level=$level;value=Invoke-DevKitMacro $excel $devKitName 'GetForePercent' @($ForecastReference,$level)}})
  $trialValues=[double[]]::new($Trials);$trialDeadline=(Get-Date).AddSeconds($TimeoutSeconds);for($index=1;$index -le $Trials;$index+=1){if((Get-Date)-gt $trialDeadline){throw "GetForeData 超过 ${TimeoutSeconds} 秒截止。"};$trialValues[$index-1]=[double](Invoke-DevKitMacro $excel $devKitName 'GetForeData' @($ForecastReference,$index));if(-not [double]::IsFinite($trialValues[$index-1])){throw "GetForeData 返回非有限值：$index。"}}
  $evidence.forecasts[$ForecastReference]=[ordered]@{reference=$ForecastReference;name=$evidence.forecast.name;units=$evidence.forecast.units;statistics=$stats;percentiles=$percentiles;trialValuesStatus='completed';trialValues=@($trialValues);finiteCount=$Trials;sampleCount=$Trials;trialValueSha256=(Get-FileHash -InputStream ([IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes(($trialValues -join ',')))) -Algorithm SHA256).Hash}
  $selected=Invoke-ComRetry{$sheet.Range($forecastCellAddress)};Invoke-ComRetry{$selected.Select()};Release-ComObject $selected
  foreach($pref in @(@(1,3,$false,$null,$null,$null),@(2,1,$false,$null,$null,$null),@(3,$ChartBins,$false,$null,$null,$null),@(5,$true,$false,$null,$null,$null),@(6,$true,$false,$null,$null,$null))){[void](Invoke-DevKitMacro $excel $devKitName 'ChartPrefsND' $pref)}
  $fullExtractionWorkbook=New-ChartExtraction -EntireRange $true -SheetName "$($exampleDefinition.extractionPrefix)FullRange";$fullRead=Read-ChartExtraction -ExtractionWorkbook $fullExtractionWorkbook -Label 'full-range';$evidence.graphicalAnalysis.fullRangeExtraction=$fullRead;$evidence.graphicalAnalysis.fullRangeExtraction.workbookName=$fullRead.workbookName;[void](Invoke-ComRetry{$fullExtractionWorkbook.Close($false)});Release-ComObject $fullExtractionWorkbook;$fullExtractionWorkbook=$null
  $displayedExtractionWorkbook=New-ChartExtraction -EntireRange $false -SheetName "$($exampleDefinition.extractionPrefix)DisplayedRange";$displayedRead=Read-ChartExtraction -ExtractionWorkbook $displayedExtractionWorkbook -Label 'displayed-range';$evidence.graphicalAnalysis.displayedRangeExtraction=$displayedRead;[void](Invoke-ComRetry{$displayedExtractionWorkbook.Close($false)});Release-ComObject $displayedExtractionWorkbook;$displayedExtractionWorkbook=$null
  if($CaptureRole -eq 'repeat'){
    $resolvedBaseline=if([IO.Path]::IsPathRooted($BaselinePath)){[IO.Path]::GetFullPath($BaselinePath)}else{[IO.Path]::GetFullPath((Join-Path (Get-Location) $BaselinePath))}
    if(Test-Path -LiteralPath $resolvedBaseline -PathType Leaf){$baseline=Get-Content -LiteralPath $resolvedBaseline -Raw | ConvertFrom-Json;$evidence.comparison=Compare-WithBaseline -Baseline $baseline -Current $evidence}else{$evidence.comparison=[ordered]@{status='blocked';diagnostic="基线 artifact 不存在：$resolvedBaseline。"}}
  }
  Invoke-ComRetry{$excel.Visible=$true};Invoke-ComRetry{$excel.WindowState=-4137};Invoke-ComRetry{$workbook.Activate()};Invoke-ComRetry{$sheet.Activate()};$chartForecast=Invoke-ComRetry{$sheet.Range($forecastCellAddress)}
  foreach($view in @([ordered]@{name='frequency-column';chartType=3;distributionType=1},[ordered]@{name='frequency-area';chartType=1;distributionType=1},[ordered]@{name='frequency-outline';chartType=2;distributionType=1},[ordered]@{name='cumulative-outline';chartType=2;distributionType=2},[ordered]@{name='reverse-cumulative-outline';chartType=2;distributionType=3})){$null=$chartForecast.Select();[void](Invoke-DevKitMacro $excel $devKitName 'ChartPrefsND' @((1),$view.chartType,$false,$null,$null,$null));[void](Invoke-DevKitMacro $excel $devKitName 'ChartPrefsND' @((2),$view.distributionType,$false,$null,$null,$null));[void](Invoke-DevKitMacro $excel $devKitName 'OpenFore');Start-Sleep -Seconds 2;$path=Join-Path $resolvedNativeChartDirectory "$($view.name).png";$capture=Capture-ForecastWindow -Path $path -ExpectedProcessId $excelProcessId;$evidence.graphicalAnalysis.screenshots += [ordered]@{name=$view.name;chartType=$view.chartType;distributionType=$view.distributionType;path=$path;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash;byteLength=(Get-Item -LiteralPath $path).Length;captureMode=$capture.captureMode;captureApi=$capture.captureApi;windowTitle=$capture.windowTitle;bounds=$capture.bounds;dpi=$capture.dpi;pixelWidth=$capture.pixelWidth;pixelHeight=$capture.pixelHeight;processId=$capture.processId}}
  foreach($table in @([ordered]@{name='statistics-table';view=1},[ordered]@{name='percentiles-table';view=2})){$null=$chartForecast.Select();[void](Invoke-DevKitMacro $excel $devKitName 'SetView' @($table.view,$false));[void](Invoke-DevKitMacro $excel $devKitName 'OpenFore');Start-Sleep -Seconds 2;$path=Join-Path $resolvedNativeChartDirectory "$($table.name).png";$capture=Capture-ForecastWindow -Path $path -ExpectedProcessId $excelProcessId;$evidence.graphicalAnalysis.screenshots += [ordered]@{name=$table.name;setView=$table.view;path=$path;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash;byteLength=(Get-Item -LiteralPath $path).Length;captureMode=$capture.captureMode;captureApi=$capture.captureApi;windowTitle=$capture.windowTitle;bounds=$capture.bounds;dpi=$capture.dpi;pixelWidth=$capture.pixelWidth;pixelHeight=$capture.pixelHeight;processId=$capture.processId}}
  Release-ComObject $chartForecast;[void](Invoke-DevKitMacro $excel $devKitName 'CloseAllCharts');$evidence.graphicalAnalysis.status='completed';$evidence.status='completed';$evidence.diagnostics+='Oracle public DevKit run completed in an isolated read-only source session; all derived extraction workbooks and source were closed without saving.'
} catch { $evidence.status='blocked';$evidence.diagnostics += $_.Exception.ToString();if($evidence.graphicalAnalysis.status -eq 'pending'){$evidence.graphicalAnalysis.status='blocked'};if($evidence.graphicalAnalysis.fullRangeExtraction.status -eq 'pending'){$evidence.graphicalAnalysis.fullRangeExtraction.status='blocked'};if($evidence.graphicalAnalysis.displayedRangeExtraction.status -eq 'pending'){$evidence.graphicalAnalysis.displayedRangeExtraction.status='blocked'} }
finally {
  if($ExampleKey -eq 'critical-path-start-fs'){Invoke-CleanupAction{Stop-CriticalPathDialogGuard}'critical path dialog guard stop'}
  if($null -ne $fullExtractionWorkbook){Invoke-CleanupAction{$fullExtractionWorkbook.Close($false)}'full extraction Close(false)'}
  if($null -ne $displayedExtractionWorkbook){Invoke-CleanupAction{$displayedExtractionWorkbook.Close($false)}'displayed extraction Close(false)'}
  if($null -ne $workbook){Invoke-CleanupAction{$workbook.Close($false)}'source Close(false)'}
  if($null -ne $devKit){Invoke-CleanupAction{$devKit.Close($false)}'DevKit Close(false)'}
  if($null -ne $excel){$evidence.cleanup.quitRequested=$true;Invoke-CleanupAction{$excel.Quit()}'isolated Excel Quit()'}
  foreach($obj in @($sheet,$fullExtractionWorkbook,$displayedExtractionWorkbook,$workbook,$devKit,$excel)){Invoke-CleanupAction{Release-ComObject $obj}'COM release'}
  [GC]::Collect();[GC]::WaitForPendingFinalizers()
  if($excelProcessId -gt 0 -and $excelProcessStartTimeTicks -gt 0){$exited=$false;$waitDeadline=(Get-Date).AddSeconds(10);do{$remaining=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue;if($null -eq $remaining){$exited=$true;break};Start-Sleep -Milliseconds 250}while((Get-Date)-lt $waitDeadline);if(-not $exited){$remaining=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue;if($null -eq $remaining){$exited=$true}else{$startTicks=0;try{$startTicks=$remaining.StartTime.ToUniversalTime().Ticks}catch{$evidence.diagnostics += "无法读取残留进程启动时间，拒绝终止：$($_.Exception.Message)"};if([string]::Equals([string]$remaining.ProcessName,'EXCEL',[StringComparison]::OrdinalIgnoreCase) -and $startTicks -eq $excelProcessStartTimeTicks){try{Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop;$evidence.cleanup.forcedTermination=$true}catch{$evidence.diagnostics += "精确隔离进程终止失败：$($_.Exception.Message)"};$exited=$null -eq (Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue)}else{$evidence.diagnostics += "残留进程身份不匹配，拒绝终止：PID $excelProcessId。"}}};$evidence.cleanup.processExited=[bool]$exited}
}
$evidence | ConvertTo-Json -Depth 16 | Set-Content -LiteralPath $resolvedOutput -Encoding UTF8
Write-Output ($evidence | ConvertTo-Json -Depth 4)
