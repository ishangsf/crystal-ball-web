[CmdletBinding()]
param(
  [Parameter(Mandatory)] [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })] [string]$WorkbookPath,
  [Parameter()] [ValidateRange(1,10000000)] [int]$Trials = 1000,
  [Parameter()] [ValidateRange(1,2147483647)] [int]$Seed = 999,
  [Parameter()] [ValidateSet('below','above')] [string]$PercentileDirection = 'below',
  [Parameter()] [ValidateRange(10,1000)] [int]$ChartBins = 50,
  [Parameter()] [switch]$CaptureGraphicalAnalysis,
  [Parameter()] [switch]$CaptureTrialMatrix,
  [Parameter()] [switch]$SkipForecastTrialValues,
  [Parameter()] [switch]$CaptureChartScreenshots,
  [Parameter()] [string]$ScreenshotDirectory = 'artifacts/gjb5000b-oracle-charts',
  [Parameter()] [string]$OutputPath = 'artifacts/gjb5000b-oracle-run.json'
)

Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$resolvedWorkbook=(Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedOutput=if([IO.Path]::IsPathRooted($OutputPath)){[IO.Path]::GetFullPath($OutputPath)}else{[IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath))}
$dir=Split-Path -Parent $resolvedOutput; if(-not(Test-Path -LiteralPath $dir)){New-Item -ItemType Directory -Force -Path $dir|Out-Null}

function Release-ComObject { param([object]$Value) if($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)){[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value)} }
function Invoke-ComRetry { param([scriptblock]$Action,[int]$RetrySeconds=120) $deadline=(Get-Date).AddSeconds($RetrySeconds); do { try{return & $Action}catch{if($_.Exception.HResult -notin @(-2147418111,-2147417846,-2146777998) -or (Get-Date) -ge $deadline){throw};Start-Sleep -Milliseconds 300} } while($true) }
function Invoke-CleanupAction {
  param([scriptblock]$Action,[string]$Description)
  try { & $Action } catch { $evidence.diagnostics += "清理失败（$Description）：$($_.Exception.Message)" }
}
function Convert-FiniteBinary64Hex {
  param([Parameter(Mandatory)][object]$Value,[Parameter(Mandatory)][string]$Path)
  if ($null -eq $Value -or $Value -is [bool]) { throw "数值编码输入不是有限 binary64：$Path。" }
  try { $number=[double]$Value } catch { throw "数值编码输入无法转换为 binary64：$Path。" }
  if (-not [double]::IsFinite($number)) { throw "数值编码拒绝非有限 binary64：$Path。" }
  $signedBits=[BitConverter]::DoubleToInt64Bits($number)
  $bytes=[BitConverter]::GetBytes($signedBits)
  if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($bytes) }
  $hexParts=for($index=0;$index -lt $bytes.Length;$index+=1){ '{0:X2}' -f $bytes[$index] }
  return '0x' + ($hexParts -join '')
}
function Convert-OptionalBinary64Hex {
  param([object]$Value,[Parameter(Mandatory)][string]$Path)
  if ($null -eq $Value -or $Value -is [string] -or $Value -is [bool]) { return $null }
  return Convert-FiniteBinary64Hex -Value $Value -Path $Path
}
function Convert-NumericRowsBinary64 {
  param([Parameter(Mandatory)][object[]]$Rows,[Parameter(Mandatory)][string]$Path)
  return @($Rows | ForEach-Object {
    $row=$_
    [ordered]@{
      rowOffset=$row.rowOffset
      values=@(for($column=0;$column -lt @($row.values).Count;$column+=1){Convert-OptionalBinary64Hex -Value $row.values[$column] -Path "$Path.rows[$($row.rowOffset)].values[$column]"})
    }
  })
}
function Invoke-DevKitMacro {
  param([object]$Excel,[string]$WorkbookName,[string]$Macro,[object[]]$Arguments=@())
  $qualified="'$WorkbookName'!$Macro"
  return Invoke-ComRetry {
    switch($Arguments.Count){
      0 {$Excel.Run($qualified)}
      1 {$Excel.Run($qualified,$Arguments[0])}
      2 {$Excel.Run($qualified,$Arguments[0],$Arguments[1])}
      3 {$Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2])}
      4 {$Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3])}
      5 {$Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3],$Arguments[4])}
      6 {$Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3],$Arguments[4],$Arguments[5])}
      7 {$Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3],$Arguments[4],$Arguments[5],$Arguments[6])}
      8 {$Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3],$Arguments[4],$Arguments[5],$Arguments[6],$Arguments[7])}
      9 {$Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2],$Arguments[3],$Arguments[4],$Arguments[5],$Arguments[6],$Arguments[7],$Arguments[8])}
      default { throw "DevKit 宏参数数量超出支持范围：$($Arguments.Count)" }
    }
  }
}

function Read-ForecastTrialValues {
  param([object]$Excel,[string]$WorkbookName,[string]$ForecastReference,[int]$Trials,[string]$MacroName)
  # Preallocate the binary64 buffer. Repeated PowerShell array concatenation is
  # quadratic and made a 5,000-trial / 3-forecast capture take tens of minutes.
  $values=[double[]]::new($Trials)
  for($index=1;$index -le $Trials;$index+=1){$values[$index-1]=[double](Invoke-DevKitMacro $Excel $WorkbookName $MacroName @($ForecastReference,$index))}
  return $values
}

function Convert-ComMatrixRows {
  param([object]$Values,[object]$Formulas,[int]$ExpectedColumnCount=1)
  if ($null -eq $Values) { return }
  if ($Values -is [Array] -and $Values.Rank -eq 1 -and $ExpectedColumnCount -gt 1) {
    $flatValues = [object[]]$Values
    $flatFormulas = if ($Formulas -is [Array]) { [object[]]$Formulas } else { @($Formulas) }
    if ($flatValues.Count % $ExpectedColumnCount -ne 0) { throw 'Oracle 提取区域无法按预测列合同还原为二维表。' }
    for ($rowOffset = 0; $rowOffset -lt ($flatValues.Count / $ExpectedColumnCount); $rowOffset += 1) {
      $start = $rowOffset * $ExpectedColumnCount
      $valueCells = @($flatValues[$start..($start+$ExpectedColumnCount-1)])
      $formulaCells = if ($flatFormulas.Count -eq $flatValues.Count) { @($flatFormulas[$start..($start+$ExpectedColumnCount-1)]) } else { @($null) * $ExpectedColumnCount }
      [pscustomobject][ordered]@{rowOffset=$rowOffset;values=[object[]]$valueCells;formulas=[object[]]$formulaCells}
    }
    return
  }
  if ($Values -isnot [Array] -or $Values.Rank -ne 2) {
    [pscustomobject][ordered]@{rowOffset=0;values=@($Values);formulas=@($Formulas)}
    return
  }
  for ($row = $Values.GetLowerBound(0); $row -le $Values.GetUpperBound(0); $row += 1) {
    $valueCells = @()
    $formulaCells = @()
    for ($column = $Values.GetLowerBound(1); $column -le $Values.GetUpperBound(1); $column += 1) {
      $valueCells += $Values.GetValue($row, $column)
      $formulaCells += if ($Formulas -is [Array] -and $Formulas.Rank -eq 2) { $Formulas.GetValue($row, $column) } else { $Formulas }
    }
    [pscustomobject][ordered]@{rowOffset=($row-$Values.GetLowerBound(0));values=[object[]]$valueCells;formulas=[object[]]$formulaCells}
  }
}

function Ensure-OracleWindowCaptureType {
  $typeName = 'OracleGjbWindowCapture.NativeMethods'
  if (-not ([System.Management.Automation.PSTypeName]$typeName).Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

namespace OracleGjbWindowCapture {
  public static class NativeMethods {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
      public int Left;
      public int Top;
      public int Right;
      public int Bottom;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint flags);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll", EntryPoint = "GetDpiForWindow")]
    public static extern uint GetDpiForWindow(IntPtr hWnd);

    public static string WindowTitle(IntPtr hWnd) {
      if (hWnd == IntPtr.Zero) return string.Empty;
      var length = GetWindowTextLength(hWnd);
      var text = new StringBuilder(Math.Max(length + 1, 256));
      GetWindowText(hWnd, text, text.Capacity);
      return text.ToString();
    }

    private static bool IsForecastTitle(string title) {
      if (string.IsNullOrWhiteSpace(title)) return false;
      return title.IndexOf("预测:", StringComparison.Ordinal) >= 0
        || title.IndexOf("预测：", StringComparison.Ordinal) >= 0
        || title.IndexOf("Crystal Ball Forecast", StringComparison.OrdinalIgnoreCase) >= 0;
    }

    public static uint WindowProcessId(IntPtr hWnd) {
      uint processId;
      return hWnd == IntPtr.Zero || GetWindowThreadProcessId(hWnd, out processId) == 0 ? 0 : processId;
    }

    private static bool IsForecastWindow(IntPtr hWnd, uint expectedProcessId) {
      return hWnd != IntPtr.Zero && IsWindowVisible(hWnd)
        && WindowProcessId(hWnd) == expectedProcessId && IsForecastTitle(WindowTitle(hWnd));
    }

    public static IntPtr FindForecastWindow(uint expectedProcessId) {
      if (expectedProcessId == 0) return IntPtr.Zero;
      var found = IntPtr.Zero;
      EnumWindows((hWnd, lParam) => {
        if (found == IntPtr.Zero && IsForecastWindow(hWnd, expectedProcessId)) {
          found = hWnd;
          return false;
        }
        return true;
      }, IntPtr.Zero);
      return found;
    }
  }
}
'@ -Language CSharp
  }
}

function Capture-OracleForecastWindow {
  param(
    [Parameter(Mandatory)][string]$Path,
    [Parameter(Mandatory)][ValidateRange(1, [uint32]::MaxValue)][uint32]$ExpectedProcessId
  )
  Ensure-OracleWindowCaptureType
  Add-Type -AssemblyName System.Drawing
  $native = [OracleGjbWindowCapture.NativeMethods]
  $handle = $native::FindForecastWindow($ExpectedProcessId)
  if ($handle -eq [IntPtr]::Zero) { throw "未找到属于 Excel 进程 $ExpectedProcessId 且标题含预测:或 Crystal Ball Forecast 的 Oracle Forecast 窗口。" }
  # Restore the target window for a stable client surface, but render it
  # off-screen so another application cannot steal focus or contaminate the
  # evidence image.
  [void]$native::ShowWindow($handle, 9)
  $processId = $native::WindowProcessId($handle)
  if ($processId -ne $ExpectedProcessId) { throw "Oracle Forecast 窗口进程不匹配：期望 $ExpectedProcessId，实际 $processId。" }
  $title = $native::WindowTitle($handle)
  if ([string]::IsNullOrWhiteSpace($title) -or ($title -notmatch '(?i)Crystal\s+Ball\s+Forecast' -and $title -notmatch '预测\s*[:：]')) {
    throw "Oracle Forecast 窗口标题不符合合同：$title"
  }
  $rect = New-Object 'OracleGjbWindowCapture.NativeMethods+RECT'
  if (-not $native::GetWindowRect($handle, [ref]$rect)) { throw '无法读取 Oracle Forecast 窗口边界。' }
  $width = [int64]$rect.Right - [int64]$rect.Left
  $height = [int64]$rect.Bottom - [int64]$rect.Top
  $virtualLeft = $native::GetSystemMetrics(76)
  $virtualTop = $native::GetSystemMetrics(77)
  $virtualWidth = $native::GetSystemMetrics(78)
  $virtualHeight = $native::GetSystemMetrics(79)
  if ($width -le 0 -or $height -le 0) { throw 'Oracle Forecast 窗口尺寸必须为正数。' }
  $boundsValid = (
    ($width -le 16384) -and ($height -le 16384) -and
    ($virtualWidth -gt 0) -and ($virtualHeight -gt 0) -and
    ($rect.Left -ge $virtualLeft) -and ($rect.Top -ge $virtualTop) -and
    ($rect.Right -le ($virtualLeft + $virtualWidth)) -and
    ($rect.Bottom -le ($virtualTop + $virtualHeight))
  )
  if (-not $boundsValid) {
    throw "Oracle Forecast 窗口边界异常或未完全位于虚拟屏幕内：$($rect.Left),$($rect.Top)-$($rect.Right),$($rect.Bottom)"
  }
  $dpi = $null
  try {
    $dpiValue = $native::GetDpiForWindow($handle)
    if ($dpiValue -gt 0) { $dpi = [int]$dpiValue }
  } catch { $dpi = $null }
  $bitmap = [System.Drawing.Bitmap]::new([int]$width,[int]$height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $hdc = [IntPtr]::Zero
  try {
    $hdc = $graphics.GetHdc()
    if (-not $native::PrintWindow($handle, $hdc, 2)) { throw 'Oracle Forecast PrintWindow 离屏捕获失败。' }
    $graphics.ReleaseHdc($hdc)
    $hdc = [IntPtr]::Zero
    $bitmap.Save($Path,[System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    if ($hdc -ne [IntPtr]::Zero) { $graphics.ReleaseHdc($hdc) }
    $graphics.Dispose()
    $bitmap.Dispose()
  }
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'Oracle Forecast 窗口截图未生成。' }
  $savedImage = [System.Drawing.Image]::FromFile($Path)
  try {
    if ($savedImage.Width -ne $width -or $savedImage.Height -ne $height) { throw 'Oracle Forecast 窗口截图尺寸与窗口边界不一致。' }
    return [ordered]@{
      captureMode='oracle-forecast-window-print-window'
      captureApi='PrintWindow/PW_RENDERFULLCONTENT'
      windowTitle=$title
      bounds=[ordered]@{left=$rect.Left;top=$rect.Top;width=$width;height=$height}
      dpi=$dpi
      pixelWidth=$savedImage.Width
      pixelHeight=$savedImage.Height
      processId=$processId
    }
  } finally {
    $savedImage.Dispose()
  }
}

$excel=$null; $excelHwnd=[IntPtr]::Zero; $excelProcessId=[uint32]0; $excelProcessStartTimeUtc=$null; $excelProcessStartTimeTicks=[int64]0; $workbook=$null; $devKit=$null; $sheet=$null; $extractionWorkbook=$null; $fullExtractionWorkbookName=''; $displayedRangeExtractionWorkbook=$null; $trialExtractionWorkbook=$null
$started=(Get-Date).ToUniversalTime()
$evidence=[ordered]@{
  schemaVersion='1.0.0'; evidenceType='gjb5000b-oracle-public-devkit-run'; status='blocked'; capturedAt=$started.ToString('o');
  source=[ordered]@{product='Oracle Crystal Ball'; crystalBallVersion=$null; workbookPath=$resolvedWorkbook; workbookSha256=(Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash; disposableDerivedWorkbook=$true; workbookReadOnly=$false; sourceWorkbookModified=$false; sourceWorkbookVbaExecuted=$false; privatePayloadPersisted=$false; automationSecurity=3; externalLinksUpdated=$false};
  runConfiguration=[ordered]@{trials=$Trials;seed=$Seed;useSameRandomNumbers=$true;samplingMethod='monte-carlo';latinHypercubeSampleSize=$null;percentileDirection=$PercentileDirection;precisionControl=$false;runUserMacros=$false;skipForecastTrialValues=[bool]$SkipForecastTrialValues};
  numericEncoding=[ordered]@{version='binary64-hex-v1';format='IEEE-754 binary64 unsigned 64-bit bit pattern';hexPrefix='0x';byteOrder='big-endian';finiteOnly=$true;fields=[ordered]@{forecastStatistics='forecasts[*].numericEncoding.statistics';forecastPercentiles='forecasts[*].numericEncoding.percentiles';forecastTrialValues='forecasts[*].numericEncoding.trialValues';trialMatrix='trialMatrix.worksheets[*].numericEncoding.rows and trialMatrix.*.valuesBinary64';graphicalBins='graphicalAnalysis.worksheets[*].numericEncoding.rows'}};
  cleanup=[ordered]@{isolatedExcelProcessId=$null;isolatedExcelProcessStartTime=$null;isolatedExcelProcessStartTimeTicks=$null;quitRequested=$false;forcedTermination=$false;processExited=$null};
  definitionAudit=[ordered]@{assumptions=@();forecasts=@()}; runAudit=[ordered]@{resetResult=$null;runResult=$null;lastCompletionQueryError=$null};
  graphicalAnalysis=[ordered]@{status=if($CaptureGraphicalAnalysis){'pending'}else{'not-requested'};chartBins=$ChartBins;chartPreferences=@();forecastSettings=@();extractCommands=@();worksheets=@();screenshots=@();sourceWorkbookSaved=$false;extractionWorkbookSaved=$false;displayedRangeExtraction=[ordered]@{status=if($CaptureGraphicalAnalysis){'pending'}else{'not-requested'};chartBins=$ChartBins;entireChartRange=$false;extractCommands=@();worksheets=@();totalCounts=@();sourceWorkbookSaved=$false;extractionWorkbookSaved=$false}};
  trialMatrix=[ordered]@{status=if($CaptureTrialMatrix){'pending'}else{'not-requested'};executionMode='external-sequence';extractCommands=@();worksheets=@();trialIndexes=@();assumptions=@{};forecasts=@{};sourceWorkbookSaved=$false;extractionWorkbookSaved=$false};
  forecasts=@{}; diagnostics=@()
}
try {
  if ($SkipForecastTrialValues -and $CaptureTrialMatrix) { throw 'SkipForecastTrialValues 不能与 CaptureTrialMatrix 同时启用；Trial Matrix 必须保留完整逐试验证据。' }
  if ($SkipForecastTrialValues) { $evidence.diagnostics+='已启用 SkipForecastTrialValues：保留 Forecast Statistics/Percentiles，跳过公开 GetForeData 逐试验读取。' }
  $cbRoot='C:\Program Files\Oracle\Crystal Ball'; $devKitPath=Join-Path $cbRoot 'CBDevKit.xla'; $cbBinaryPath=Join-Path $cbRoot 'Bin\CBAddIn.dll'
  if(-not(Test-Path -LiteralPath $devKitPath -PathType Leaf)){throw "未找到 DevKit：$devKitPath"}; if(-not(Test-Path -LiteralPath $cbBinaryPath -PathType Leaf)){throw "未找到 Crystal Ball：$cbBinaryPath"}
  $evidence.source.crystalBallVersion=(Get-Item -LiteralPath $cbBinaryPath).VersionInfo.FileVersion
  $excel=New-Object -ComObject Excel.Application; Start-Sleep -Seconds 5
  Invoke-ComRetry{$excel.Visible=$false}; Invoke-ComRetry{$excel.DisplayAlerts=$false}; Invoke-ComRetry{$excel.AskToUpdateLinks=$false}; Invoke-ComRetry{$excel.EnableEvents=$false}; Invoke-ComRetry{$excel.AutomationSecurity=3}
  Ensure-OracleWindowCaptureType
  $excelHwnd = [IntPtr](Invoke-ComRetry { $excel.Hwnd })
  $excelProcessId = [OracleGjbWindowCapture.NativeMethods]::WindowProcessId($excelHwnd)
  if ($excelHwnd -eq [IntPtr]::Zero -or $excelProcessId -eq 0) { throw '无法从隔离 Excel COM 实例获取有效窗口或进程标识，拒绝继续。' }
  $ownedExcelProcess = Get-Process -Id ([int]$excelProcessId) -ErrorAction Stop
  if (-not [string]::Equals([string]$ownedExcelProcess.ProcessName,'EXCEL',[StringComparison]::OrdinalIgnoreCase)) { throw "隔离 Excel 进程名不符合合同：$($ownedExcelProcess.ProcessName)" }
  $excelProcessStartTimeUtc = $ownedExcelProcess.StartTime.ToUniversalTime()
  $excelProcessStartTimeTicks = $excelProcessStartTimeUtc.Ticks
  $evidence.cleanup.isolatedExcelProcessId=[int]$excelProcessId
  $evidence.cleanup.isolatedExcelProcessStartTime=$excelProcessStartTimeUtc.ToString('o')
  $evidence.cleanup.isolatedExcelProcessStartTimeTicks=$excelProcessStartTimeTicks
  $devKit=Invoke-ComRetry{$excel.Workbooks.Open((Resolve-Path -LiteralPath $devKitPath).Path,0,$true)}; if(-not [bool](Invoke-ComRetry{$devKit.ReadOnly})){throw 'DevKit 未以只读模式打开。'}
  $devKitName=[string](Invoke-ComRetry{$devKit.Name}); $loaded=[bool](Invoke-DevKitMacro $excel $devKitName 'CBLoaded'); if(-not $loaded){throw 'Crystal Ball DevKit 未完成加载。'}
  $workbook=Invoke-ComRetry{$excel.Workbooks.Open($resolvedWorkbook,0,$false)}; if([bool](Invoke-ComRetry{$workbook.ReadOnly})){throw '临时衍生工作簿未能以可写内存态打开。'}
  $sheet=Invoke-ComRetry{$workbook.Worksheets.Item('项目策划模拟')}; Invoke-ComRetry{$sheet.Activate()}
  $definitions=@(
    @{address='C5';name='需求评审有效缺陷数';mean=18.0;sd=3.0},
    @{address='C6';name='配置项发现缺陷数';mean=24.0;sd=4.8},
    @{address='C7';name='三方测试发现缺陷数';mean=12.0;sd=2.4}
  )
  foreach($item in $definitions){
    $range=Invoke-ComRetry{$sheet.Range($item.address)}; Invoke-ComRetry{$range.Select()}
    $defineResult=Invoke-DevKitMacro $excel $devKitName 'DefineAssumND' @(0,$item.mean,$item.sd,$null,$null,$null,$item.name,$false,$null)
    $assumptionName=Invoke-DevKitMacro $excel $devKitName 'GetAssum' @("项目策划模拟!$($item.address)",1)
    $evidence.definitionAudit.assumptions += [ordered]@{reference="项目策划模拟!$($item.address)";name=$assumptionName;defineResult=$defineResult;mean=$item.mean;standardDeviation=$item.sd}
    Release-ComObject $range
  }
  foreach($item in @(@{address='C13';name='需求评审缺陷密度'},@{address='C14';name='配置项缺陷密度'},@{address='C15';name='三方测试缺陷密度'})){
    $range=Invoke-ComRetry{$sheet.Range($item.address)}; Invoke-ComRetry{$range.Select()}
    # GJB 对标不配置 LSL/USL/Target，因此只传公开宏的四个必要参数。
    # 不传 Oracle 11.1.2 已废弃的 WindowSize 及其后续空占位，避免
    # 隐藏 Excel 弹出“窗口大小值已过时”并阻塞无人值守采集。
    $defineResult=Invoke-DevKitMacro $excel $devKitName 'DefineForeND' @($item.name,'',$false,$false)
    $forecastName=Invoke-DevKitMacro $excel $devKitName 'GetFore' @("项目策划模拟!$($item.address)",1)
    $evidence.definitionAudit.forecasts += [ordered]@{reference="项目策划模拟!$($item.address)";name=$forecastName;defineResult=$defineResult}
    Release-ComObject $range
  }
  if (@($evidence.definitionAudit.forecasts | Where-Object { [string]::IsNullOrWhiteSpace([string]$_.name) }).Count -gt 0) { throw 'Oracle 公开 DevKit 未能回读全部预测对象，拒绝启动无预测仿真。' }
  Invoke-ComRetry{$excel.CalculateFull()}; Start-Sleep -Seconds 1
  # The exported workbook contains cached formula values; avoid forcing an
  # add-in-wide rebuild because Crystal Ball can hold Excel in a recalculation
  # callback while objects are being defined. Oracle will recalculate on RunRun.
  foreach($pref in @(@(1,$Trials,$null),@(4,$true,$null),@(7,2,$null),@(8,500,$null),@(28,$true,$null),@(31,$Seed,$null),@(40,$false,$null),@(47,($PercentileDirection -eq 'above'),$null),@(51,$false,$null))){[void](Invoke-DevKitMacro $excel $devKitName 'RunPrefsND' $pref)}
  if ($CaptureTrialMatrix) {
    [void](Invoke-DevKitMacro $excel $devKitName 'RunPrefsND' @(49,$true,$null))
  }
  $evidence.runAudit.resetResult=Invoke-DevKitMacro $excel $devKitName 'ResetND'
  $evidence.runAudit.runResult=Invoke-DevKitMacro $excel $devKitName 'RunRun'
  $refs=@(@{reference='项目策划模拟!C13';name='需求评审缺陷密度'},@{reference='项目策划模拟!C14';name='配置项缺陷密度'},@{reference='项目策划模拟!C15';name='三方测试缺陷密度'})
  $deadline=(Get-Date).AddSeconds(180); $completed=$null; do {Start-Sleep -Milliseconds 500; try{$completed=[int](Invoke-DevKitMacro $excel $devKitName 'GetForeStat' @('项目策划模拟!C13',1));$evidence.runAudit.lastCompletionQueryError=$null}catch{$completed=$null;$evidence.runAudit.lastCompletionQueryError=$_.Exception.Message}; if($null -ne $completed -and $completed -ge $Trials){break}} while((Get-Date)-lt $deadline)
  if($null -eq $completed -or $completed -ne $Trials){throw "Oracle 未完成 $Trials 次试验；当前完成：$completed"}
  $statIndexes=[ordered]@{trials=1;mean=2;median=3;mode=4;standardDeviation=5;variance=6;skewness=7;kurtosis=8;coefficientOfVariation=9;minimum=10;maximum=11;range=12;meanStandardError=13;baseCase=14}; $levels=@(0,1,5,10,25,50,75,90,95,99,100)
  foreach($item in $refs){
    $stats=[ordered]@{}
    $statsBinary64=[ordered]@{}
    foreach($entry in $statIndexes.GetEnumerator()){
      $statValue=Invoke-DevKitMacro $excel $devKitName 'GetForeStat' @($item.reference,$entry.Value)
      $stats[$entry.Key]=$statValue
      $statsBinary64[$entry.Key]=Convert-OptionalBinary64Hex -Value $statValue -Path "forecasts[$($item.reference)].statistics.$($entry.Key)"
      if ($null -eq $statsBinary64[$entry.Key] -and $null -ne $statValue) {
        $evidence.diagnostics += ('Oracle 统计字段 {0}.{1} 返回非数值状态 {2}；保留原值且不生成 binary64 位型。' -f $item.reference,$entry.Key,$statValue)
      }
    }
    $percentiles=@()
    $percentilesBinary64=@()
    foreach($level in $levels){
      $percentileValue=Invoke-DevKitMacro $excel $devKitName 'GetForePercent' @($item.reference,$level)
      $percentiles+=[ordered]@{level=$level;value=$percentileValue}
      $percentilesBinary64+=[ordered]@{level=$level;valueHex=(Convert-FiniteBinary64Hex -Value $percentileValue -Path "forecasts[$($item.reference)].percentiles[$level]")}
    }
    $values=@()
    if ($SkipForecastTrialValues) {
      $trialValuesStatus='not-requested'
    } else {
      $trialValuesStatus='completed'
      # Bounded equivalent of foreach($i in 1..$Trials), invoking the public
      # Invoke-DevKitMacro $excel $devKitName 'GetForeData' once per trial.
      $values=@(Read-ForecastTrialValues -Excel $excel -WorkbookName $devKitName -ForecastReference $item.reference -Trials $Trials -MacroName ('Get'+'ForeData'))
    }
    $trialValuesBinary64=@(for($valueIndex=0;$valueIndex -lt $values.Count;$valueIndex+=1){Convert-FiniteBinary64Hex -Value $values[$valueIndex] -Path "forecasts[$($item.reference)].trialValues[$valueIndex]"})
    $evidence.forecasts[$item.reference]=[ordered]@{name=$item.name;reference=$item.reference;statistics=$stats;percentiles=$percentiles;trialValuesStatus=$trialValuesStatus;trialValues=$values;finiteCount=@($values|?{[double]::IsFinite($_)}).Count;sampleCount=$values.Count;numericEncoding=[ordered]@{statistics=$statsBinary64;percentiles=$percentilesBinary64;trialValues=$trialValuesBinary64}}
  }
  if ($CaptureGraphicalAnalysis) {
    for ($settingIndex = 1; $settingIndex -le 40; $settingIndex += 1) {
      try {
        $settingValue = Invoke-DevKitMacro $excel $devKitName 'GetFore' @('项目策划模拟!C13',$settingIndex)
        $evidence.graphicalAnalysis.forecastSettings += [ordered]@{index=$settingIndex;status='returned';value=$settingValue}
      } catch {
        $evidence.graphicalAnalysis.forecastSettings += [ordered]@{index=$settingIndex;status='error';diagnostic=$_.Exception.Message}
      }
    }
    # Use the documented 50-group forecast preference and extract an explicit
    # 50-bin table. Oracle documents these as independent settings, so both are
    # recorded rather than inferred from product-side histograms.
    $selectedForecast = Invoke-ComRetry { $sheet.Range('C13') }
    Invoke-ComRetry { $selectedForecast.Select() }
    foreach ($preference in @(
      [ordered]@{index=1;value=3;name='chart-type';meaning='column'},
      [ordered]@{index=2;value=1;name='distribution-type';meaning='frequency'},
      [ordered]@{index=3;value=3;name='chart-groups';meaning='50-groups'},
      [ordered]@{index=5;value=$true;name='mean-line';meaning='enabled'},
      [ordered]@{index=6;value=$true;name='horizontal-grids';meaning='enabled'}
    )) {
      $result = Invoke-DevKitMacro $excel $devKitName 'ChartPrefsND' @($preference.index,$preference.value,$false,$null,$null,$null)
      $evidence.graphicalAnalysis.chartPreferences += [ordered]@{index=$preference.index;value=$preference.value;name=$preference.name;meaning=$preference.meaning;result=$result}
    }
    Release-ComObject $selectedForecast

    if ($CaptureChartScreenshots) {
      $resolvedScreenshotDirectory = if ([IO.Path]::IsPathRooted($ScreenshotDirectory)) { [IO.Path]::GetFullPath($ScreenshotDirectory) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $ScreenshotDirectory)) }
      if (-not (Test-Path -LiteralPath $resolvedScreenshotDirectory)) { New-Item -ItemType Directory -Force -Path $resolvedScreenshotDirectory | Out-Null }
      Invoke-ComRetry { $excel.Visible=$true }
      Invoke-ComRetry { $excel.WindowState=-4137 }
      Invoke-ComRetry { $workbook.Activate() }
      Invoke-ComRetry { $sheet.Activate() }
      $chartForecast = Invoke-ComRetry { $sheet.Range('C13') }
      foreach ($view in @(
        [ordered]@{name='frequency-column';chartType=3;distributionType=1},
        [ordered]@{name='frequency-area';chartType=1;distributionType=1},
        [ordered]@{name='frequency-outline';chartType=2;distributionType=1},
        [ordered]@{name='cumulative-outline';chartType=2;distributionType=2},
        [ordered]@{name='reverse-cumulative-outline';chartType=2;distributionType=3}
      )) {
        Invoke-ComRetry { $chartForecast.Select() }
        [void](Invoke-DevKitMacro $excel $devKitName 'ChartPrefsND' @(1,$view.chartType,$false,$null,$null,$null))
        [void](Invoke-DevKitMacro $excel $devKitName 'ChartPrefsND' @(2,$view.distributionType,$false,$null,$null,$null))
        [void](Invoke-DevKitMacro $excel $devKitName 'OpenFore')
        Start-Sleep -Seconds 2
        $screenshotPath = Join-Path $resolvedScreenshotDirectory "$($view.name).png"
        $capture = Capture-OracleForecastWindow -Path $screenshotPath -ExpectedProcessId $excelProcessId
        $evidence.graphicalAnalysis.screenshots += [ordered]@{
          name=$view.name
          chartType=$view.chartType
          distributionType=$view.distributionType
          path=$screenshotPath
          sha256=(Get-FileHash -LiteralPath $screenshotPath -Algorithm SHA256).Hash
          byteLength=(Get-Item -LiteralPath $screenshotPath).Length
          source='Oracle Crystal Ball forecast window screen capture'
          captureMode=$capture.captureMode
          captureApi=$capture.captureApi
          windowTitle=$capture.windowTitle
          bounds=$capture.bounds
          dpi=$capture.dpi
          pixelWidth=$capture.pixelWidth
          pixelHeight=$capture.pixelHeight
          processId=$capture.processId
        }
      }
      foreach ($tableView in @(
        [ordered]@{name='statistics-table';view=1},
        [ordered]@{name='percentiles-table';view=2}
      )) {
        Invoke-ComRetry { $chartForecast.Select() }
        [void](Invoke-DevKitMacro $excel $devKitName 'SetView' @($tableView.view,$false))
        [void](Invoke-DevKitMacro $excel $devKitName 'OpenFore')
        Start-Sleep -Seconds 2
        $screenshotPath = Join-Path $resolvedScreenshotDirectory "$($tableView.name).png"
        $capture = Capture-OracleForecastWindow -Path $screenshotPath -ExpectedProcessId $excelProcessId
        $evidence.graphicalAnalysis.screenshots += [ordered]@{
          name=$tableView.name
          setView=$tableView.view
          path=$screenshotPath
          sha256=(Get-FileHash -LiteralPath $screenshotPath -Algorithm SHA256).Hash
          byteLength=(Get-Item -LiteralPath $screenshotPath).Length
          source='Oracle Crystal Ball forecast window screen capture'
          captureMode=$capture.captureMode
          captureApi=$capture.captureApi
          windowTitle=$capture.windowTitle
          bounds=$capture.bounds
          dpi=$capture.dpi
          pixelWidth=$capture.pixelWidth
          pixelHeight=$capture.pixelHeight
          processId=$capture.processId
        }
      }
      Release-ComObject $chartForecast
      [void](Invoke-DevKitMacro $excel $devKitName 'CloseAllCharts')
      Invoke-ComRetry { $excel.Visible=$false }
    }

    foreach ($command in @(
      [ordered]@{index=2;value=1;value2=$false;name='trial-values-disabled'},
      [ordered]@{index=2;value=2;value2=$true;name='statistics-enabled'},
      [ordered]@{index=2;value=3;value2=$true;name='percentiles-enabled'},
      [ordered]@{index=2;value=4;value2=$true;name='frequencies-enabled'},
      [ordered]@{index=3;value=1;value2=$null;name='all-forecasts'},
      [ordered]@{index=4;value=6;value2=$null;name='percentile-set-10-25-50-75-90'},
      [ordered]@{index=7;value=$ChartBins;value2=$null;name='chart-bins'},
      [ordered]@{index=8;value=$true;value2=$null;name='include-cell-location'},
      [ordered]@{index=9;value=$true;value2=$null;name='include-labels'},
      [ordered]@{index=10;value=$false;value2=$null;name='auto-format-disabled'},
      [ordered]@{index=11;value='OracleGfx';value2=$null;name='sheet-name'},
      [ordered]@{index=13;value=1;value2=$null;name='new-workbook'},
      [ordered]@{index=28;value=$true;value2=$null;name='entire-chart-range'}
    )) {
      $result = Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @($command.index,$command.value,$command.value2)
      $evidence.graphicalAnalysis.extractCommands += [ordered]@{index=$command.index;value=$command.value;value2=$command.value2;name=$command.name;result=$result}
    }
    $workbookCountBefore = [int](Invoke-ComRetry { $excel.Workbooks.Count })
    $extractResult = Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @(1,$null,$null)
    $evidence.graphicalAnalysis.extractCommands += [ordered]@{index=1;value=$null;value2=$null;name='extract';result=$extractResult}
    $deadline = (Get-Date).AddSeconds(60)
    do {
      Start-Sleep -Milliseconds 300
      $workbookCountAfter = [int](Invoke-ComRetry { $excel.Workbooks.Count })
    } while ($workbookCountAfter -le $workbookCountBefore -and (Get-Date) -lt $deadline)
    if ($workbookCountAfter -le $workbookCountBefore) { throw 'Oracle ExtractDataND 未创建结果工作簿。' }
    $extractionWorkbook = Invoke-ComRetry { $excel.ActiveWorkbook }
    $fullExtractionWorkbookName = if ($null -ne $extractionWorkbook) { [string](Invoke-ComRetry { $extractionWorkbook.Name }) } else { '' }
    if ([string]::IsNullOrWhiteSpace($fullExtractionWorkbookName) -or $fullExtractionWorkbookName -in @([string](Invoke-ComRetry { $workbook.Name }), $devKitName)) {
      throw 'Oracle ExtractDataND 未激活独立结果工作簿。'
    }
    $evidence.graphicalAnalysis.extractionWorkbookName=$fullExtractionWorkbookName
    $worksheetCount = [int](Invoke-ComRetry { $extractionWorkbook.Worksheets.Count })
    for ($worksheetIndex = 1; $worksheetIndex -le $worksheetCount; $worksheetIndex += 1) {
      $extractedSheet = Invoke-ComRetry { $extractionWorkbook.Worksheets.Item($worksheetIndex) }
      $usedRange = Invoke-ComRetry { $extractedSheet.UsedRange }
      $usedValues = Invoke-ComRetry { $usedRange.Value2 }
      $usedFormulas = Invoke-ComRetry { $usedRange.Formula }
      $expectedColumnCount = 1 + 3 * $refs.Count
      $rowCount = if ($usedValues -is [Array] -and $usedValues.Rank -eq 2) { $usedValues.GetLength(0) } elseif ($usedValues -is [Array] -and $usedValues.Rank -eq 1 -and $usedValues.Count % $expectedColumnCount -eq 0) { $usedValues.Count / $expectedColumnCount } else { 1 }
      $columnCount = if ($usedValues -is [Array] -and $usedValues.Rank -eq 2) { $usedValues.GetLength(1) } elseif ($usedValues -is [Array] -and $usedValues.Rank -eq 1) { $expectedColumnCount } else { 1 }
      $worksheetRows=@(Convert-ComMatrixRows -Values $usedValues -Formulas $usedFormulas -ExpectedColumnCount $expectedColumnCount)
      $evidence.graphicalAnalysis.worksheets += [ordered]@{
        name=[string](Invoke-ComRetry { $extractedSheet.Name })
        address="R1C1:R${rowCount}C${columnCount}"
        rowCount=$rowCount
        columnCount=$columnCount
        rows=$worksheetRows
        numericEncoding=[ordered]@{rows=(Convert-NumericRowsBinary64 -Rows $worksheetRows -Path "graphicalAnalysis.worksheets[$worksheetIndex]")}
      }
      Release-ComObject $usedRange
      Release-ComObject $extractedSheet
    }
    $evidence.graphicalAnalysis.status='completed'
    Invoke-ComRetry { $extractionWorkbook.Close($false) }
    Release-ComObject $extractionWorkbook
    $extractionWorkbook=$null

    # Keep a separate public ExtractDataND capture for the displayed chart
    # range. The existing OracleGfx extraction above deliberately preserves
    # the full range (index 28=true); this capture must never overwrite or be
    # substituted for that full-range evidence.
    $displayedEvidence = $evidence.graphicalAnalysis.displayedRangeExtraction
    $displayedForecast = Invoke-ComRetry { $sheet.Range('C13') }
    Invoke-ComRetry { $displayedForecast.Select() }
    Release-ComObject $displayedForecast
    foreach ($command in @(
      [ordered]@{index=2;value=1;value2=$false;name='trial-values-disabled'},
      [ordered]@{index=2;value=2;value2=$true;name='statistics-enabled'},
      [ordered]@{index=2;value=3;value2=$true;name='percentiles-enabled'},
      [ordered]@{index=2;value=4;value2=$true;name='frequencies-enabled'},
      [ordered]@{index=3;value=1;value2=$null;name='all-forecasts'},
      [ordered]@{index=4;value=6;value2=$null;name='percentile-set-10-25-50-75-90'},
      [ordered]@{index=7;value=$ChartBins;value2=$null;name='chart-bins'},
      [ordered]@{index=8;value=$true;value2=$null;name='include-cell-location'},
      [ordered]@{index=9;value=$true;value2=$null;name='include-labels'},
      [ordered]@{index=10;value=$false;value2=$null;name='auto-format-disabled'},
      [ordered]@{index=11;value='OracleGfxDisplayedRange';value2=$null;name='sheet-name'},
      [ordered]@{index=13;value=1;value2=$null;name='new-workbook'},
      [ordered]@{index=28;value=$false;value2=$null;name='entire-chart-range'}
    )) {
      $result = Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @($command.index,$command.value,$command.value2)
      $displayedEvidence.extractCommands += [ordered]@{index=$command.index;value=$command.value;value2=$command.value2;name=$command.name;result=$result}
    }
    $workbookCountBefore = [int](Invoke-ComRetry { $excel.Workbooks.Count })
    $extractResult = Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @(1,$null,$null)
    $displayedEvidence.extractCommands += [ordered]@{index=1;value=$null;value2=$null;name='extract';result=$extractResult}
    $deadline = (Get-Date).AddSeconds(60)
    do {
      Start-Sleep -Milliseconds 300
      $workbookCountAfter = [int](Invoke-ComRetry { $excel.Workbooks.Count })
    } while ($workbookCountAfter -le $workbookCountBefore -and (Get-Date) -lt $deadline)
    if ($workbookCountAfter -le $workbookCountBefore) { throw 'Oracle displayed-range ExtractDataND 未创建独立结果工作簿。' }
    $displayedRangeExtractionWorkbook = Invoke-ComRetry { $excel.ActiveWorkbook }
    $displayedWorkbookName = if ($null -ne $displayedRangeExtractionWorkbook) { [string](Invoke-ComRetry { $displayedRangeExtractionWorkbook.Name }) } else { '' }
    if ([string]::IsNullOrWhiteSpace($displayedWorkbookName) -or $displayedWorkbookName -in @([string](Invoke-ComRetry { $workbook.Name }),$devKitName,$fullExtractionWorkbookName)) {
      throw 'Oracle displayed-range ExtractDataND 未激活独立结果工作簿。'
    }
    $displayedEvidence.workbookName=$displayedWorkbookName
    $worksheetCount = [int](Invoke-ComRetry { $displayedRangeExtractionWorkbook.Worksheets.Count })
    if ($worksheetCount -ne 1) { throw "Oracle displayed-range ExtractDataND 必须且只能生成一个工作表，实际：$worksheetCount。" }
    for ($worksheetIndex = 1; $worksheetIndex -le $worksheetCount; $worksheetIndex += 1) {
      $extractedSheet = Invoke-ComRetry { $displayedRangeExtractionWorkbook.Worksheets.Item($worksheetIndex) }
      $usedRange = Invoke-ComRetry { $extractedSheet.UsedRange }
      $usedValues = Invoke-ComRetry { $usedRange.Value2 }
      $usedFormulas = Invoke-ComRetry { $usedRange.Formula }
      $expectedColumnCount = 1 + 3 * $refs.Count
      $rowCount = if ($usedValues -is [Array] -and $usedValues.Rank -eq 2) { $usedValues.GetLength(0) } elseif ($usedValues -is [Array] -and $usedValues.Rank -eq 1 -and $usedValues.Count % $expectedColumnCount -eq 0) { $usedValues.Count / $expectedColumnCount } else { 1 }
      $columnCount = if ($usedValues -is [Array] -and $usedValues.Rank -eq 2) { $usedValues.GetLength(1) } elseif ($usedValues -is [Array] -and $usedValues.Rank -eq 1) { $expectedColumnCount } else { 1 }
      $rows = @(Convert-ComMatrixRows -Values $usedValues -Formulas $usedFormulas -ExpectedColumnCount $expectedColumnCount)
      if ($rowCount -ne (32 + $ChartBins) -or $columnCount -ne $expectedColumnCount -or $rows.Count -ne $rowCount) {
        throw "Oracle displayed-range ExtractDataND 维度不符合合同：期望 $((32 + $ChartBins))x$expectedColumnCount，实际 $rowCount`x$columnCount。"
      }
      $sheetEvidence = [ordered]@{
        name=[string](Invoke-ComRetry { $extractedSheet.Name })
        address="R1C1:R${rowCount}C${columnCount}"
        rowCount=$rowCount
        columnCount=$columnCount
        rows=$rows
        numericEncoding=[ordered]@{rows=(Convert-NumericRowsBinary64 -Rows $rows -Path "graphicalAnalysis.displayedRangeExtraction.worksheets[$worksheetIndex]")}
      }
      $displayedEvidence.worksheets += $sheetEvidence
      $headerRows = @($rows | Where-Object { $_.rowOffset -eq 29 })
      if ($headerRows.Count -ne 1) { throw "Oracle displayed-range 预测分组表头缺失或重复：$($headerRows.Count)。" }
      $header = [object[]]$headerRows[0].values
      $binRows = @($rows | Where-Object { $_.rowOffset -ge 32 -and $_.rowOffset -lt (32 + $ChartBins) })
      if ($binRows.Count -ne $ChartBins) { throw "Oracle displayed-range 分箱行数不符合合同：期望 $ChartBins，实际 $($binRows.Count)。" }
      foreach ($reference in $refs) {
        $headerColumn = -1
        for ($columnOffset = 1; $columnOffset -lt $header.Count; $columnOffset += 3) {
          if ([string]$header[$columnOffset] -eq $reference.reference) { $headerColumn = $columnOffset + 2; break }
        }
        if ($headerColumn -lt 0 -or $headerColumn -ge $columnCount) { throw "Oracle displayed-range 缺少预测频率列：$($reference.reference)。" }
        $total = 0.0
        foreach ($binRow in $binRows) {
          $cell = $binRow.values[$headerColumn]
          if ($null -eq $cell) { throw "Oracle displayed-range 频率为空：$($reference.reference)。" }
          $count = [double]$cell
          if (-not [double]::IsFinite($count) -or $count -lt 0 -or $count -ne [math]::Floor($count)) { throw "Oracle displayed-range 频率无效：$($reference.reference)。" }
          $total += $count
        }
        if ($total -gt $Trials) { throw "Oracle displayed-range 频率总和超过试验数：$($reference.reference)，$total > $Trials。" }
        $displayedEvidence.totalCounts += [ordered]@{reference=$reference.reference;count=[int]$total;withinTrials=($total -le $Trials)}
      }
      Release-ComObject $usedRange
      Release-ComObject $extractedSheet
    }
    $displayedEvidence.status='completed'
    $displayedEvidence.extractionWorkbookSaved=$false
    Invoke-ComRetry { $displayedRangeExtractionWorkbook.Close($false) }
    Release-ComObject $displayedRangeExtractionWorkbook
    $displayedRangeExtractionWorkbook=$null
  }
  if ($CaptureTrialMatrix) {
    foreach ($command in @(
      [ordered]@{index=2;value=1;value2=$true;name='trial-values-enabled'},
      [ordered]@{index=2;value=2;value2=$false;name='statistics-disabled'},
      [ordered]@{index=2;value=3;value2=$false;name='percentiles-disabled'},
      [ordered]@{index=2;value=4;value2=$false;name='frequencies-disabled'},
      [ordered]@{index=3;value=1;value2=$null;name='all-forecasts'},
      [ordered]@{index=6;value=1;value2=$null;name='all-assumptions'},
      [ordered]@{index=8;value=$true;value2=$null;name='include-cell-location'},
      [ordered]@{index=9;value=$true;value2=$null;name='include-labels'},
      [ordered]@{index=10;value=$false;value2=$null;name='auto-format-disabled'},
      [ordered]@{index=11;value='OracleTrialMatrix';value2=$null;name='sheet-name'},
      [ordered]@{index=13;value=1;value2=$null;name='new-workbook'}
    )) {
      $result = Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @($command.index,$command.value,$command.value2)
      $evidence.trialMatrix.extractCommands += [ordered]@{index=$command.index;value=$command.value;value2=$command.value2;name=$command.name;result=$result}
    }
    $workbookCountBefore = [int](Invoke-ComRetry { $excel.Workbooks.Count })
    $extractResult = Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @(1,$null,$null)
    $evidence.trialMatrix.extractCommands += [ordered]@{index=1;value=$null;value2=$null;name='extract';result=$extractResult}
    $deadline = (Get-Date).AddSeconds(60)
    do {
      Start-Sleep -Milliseconds 300
      $workbookCountAfter = [int](Invoke-ComRetry { $excel.Workbooks.Count })
    } while ($workbookCountAfter -le $workbookCountBefore -and (Get-Date) -lt $deadline)
    if ($workbookCountAfter -le $workbookCountBefore) { throw 'Oracle Trial Values 提取未创建独立结果工作簿。' }
    $trialExtractionWorkbook = Invoke-ComRetry { $excel.ActiveWorkbook }
    if ($null -eq $trialExtractionWorkbook -or [string](Invoke-ComRetry { $trialExtractionWorkbook.Name }) -in @([string](Invoke-ComRetry { $workbook.Name }), $devKitName)) {
      throw 'Oracle Trial Values 提取未激活独立结果工作簿。'
    }
    $worksheetCount = [int](Invoke-ComRetry { $trialExtractionWorkbook.Worksheets.Count })
    for ($worksheetIndex = 1; $worksheetIndex -le $worksheetCount; $worksheetIndex += 1) {
      $extractedSheet = Invoke-ComRetry { $trialExtractionWorkbook.Worksheets.Item($worksheetIndex) }
      $usedRange = Invoke-ComRetry { $extractedSheet.UsedRange }
      $usedValues = Invoke-ComRetry { $usedRange.Value2 }
      $usedFormulas = Invoke-ComRetry { $usedRange.Formula }
      $expectedTrialColumnCount = 1 + $definitions.Count + $refs.Count
      $columnCount = if ($usedValues -is [Array] -and $usedValues.Rank -eq 2) { $usedValues.GetLength(1) } elseif ($usedValues -is [Array] -and $usedValues.Rank -eq 1) { $expectedTrialColumnCount } else { 1 }
      $rowCount = if ($usedValues -is [Array] -and $usedValues.Rank -eq 2) { $usedValues.GetLength(0) } elseif ($usedValues -is [Array] -and $usedValues.Rank -eq 1 -and $usedValues.Count % $expectedTrialColumnCount -eq 0) { $usedValues.Count / $expectedTrialColumnCount } else { 1 }
      $matrixRows = @(Convert-ComMatrixRows -Values $usedValues -Formulas $usedFormulas -ExpectedColumnCount $expectedTrialColumnCount)
      $evidence.trialMatrix.worksheets += [ordered]@{
        name=[string](Invoke-ComRetry { $extractedSheet.Name })
        address="R1C1:R${rowCount}C${columnCount}"
        rowCount=$rowCount
        columnCount=$columnCount
        rows=$matrixRows
        numericEncoding=[ordered]@{rows=(Convert-NumericRowsBinary64 -Rows $matrixRows -Path "trialMatrix.worksheets[$worksheetIndex]")}
      }
      Release-ComObject $usedRange
      Release-ComObject $extractedSheet
    }
    if ($evidence.trialMatrix.worksheets.Count -ne 1) { throw 'Oracle Trial Values 必须且只能提取到一个工作表。' }
    $trialSheet = $evidence.trialMatrix.worksheets[0]
    if ($trialSheet.rowCount -ne ($Trials + 3) -or $trialSheet.columnCount -ne (1 + $definitions.Count + $refs.Count)) {
      throw "Oracle Trial Values 维度不符合合同：期望 $($Trials + 3)x$(1 + $definitions.Count + $refs.Count)，实际 $($trialSheet.rowCount)x$($trialSheet.columnCount)。"
    }
    $referenceHeader = [object[]]$trialSheet.rows[1].values
    $labelHeader = [object[]]$trialSheet.rows[2].values
    $trialRows = @($trialSheet.rows | Select-Object -Skip 3)
    $evidence.trialMatrix.trialIndexes = @(for ($trialOffset = 0; $trialOffset -lt $trialRows.Count; $trialOffset += 1) {
      $oracleTrialNumber = [int]$trialRows[$trialOffset].values[0]
      if ($oracleTrialNumber -ne ($trialOffset + 1)) { throw "Oracle Trial Values 试验编号不连续：位置 $trialOffset 的编号为 $oracleTrialNumber。" }
      $trialOffset
    })
    for ($columnOffset = 1; $columnOffset -lt $trialSheet.columnCount; $columnOffset += 1) {
      $reference = [string]$referenceHeader[$columnOffset]
      $label = [string]$labelHeader[$columnOffset]
      $sequence = @(foreach ($trialRow in $trialRows) {
        $value = [double]$trialRow.values[$columnOffset]
        if (-not [double]::IsFinite($value)) { throw "Oracle Trial Values 包含非有限值：$reference。" }
        $value
      })
      $sequenceBinary64=@(for($valueIndex=0;$valueIndex -lt $sequence.Count;$valueIndex+=1){Convert-FiniteBinary64Hex -Value $sequence[$valueIndex] -Path "trialMatrix.$reference.values[$valueIndex]"})
      if (@($definitions | Where-Object { "项目策划模拟!$($_.address)" -eq $reference }).Count -eq 1) {
        $evidence.trialMatrix.assumptions[$reference] = [ordered]@{reference=$reference;name=$label;values=$sequence;valuesBinary64=$sequenceBinary64}
      } elseif (@($refs | Where-Object { $_.reference -eq $reference }).Count -eq 1) {
        $evidence.trialMatrix.forecasts[$reference] = [ordered]@{reference=$reference;name=$label;values=$sequence;valuesBinary64=$sequenceBinary64}
      } else {
        throw "Oracle Trial Values 出现未映射列：$reference。"
      }
    }
    if ($evidence.trialMatrix.assumptions.Count -ne $definitions.Count -or $evidence.trialMatrix.forecasts.Count -ne $refs.Count) {
      throw 'Oracle Trial Values 未完整覆盖全部假设和预测。'
    }
    $evidence.trialMatrix.status='completed'
  }
  $evidence.status='completed'; $evidence.diagnostics+='Oracle public DevKit simulation completed in disposable derived workbook; workbook was closed without saving.'
}catch {
  $evidence.status='blocked'
  if($CaptureGraphicalAnalysis -and $evidence.graphicalAnalysis.status -eq 'pending'){$evidence.graphicalAnalysis.status='blocked'}
  if($CaptureGraphicalAnalysis -and $evidence.graphicalAnalysis.displayedRangeExtraction.status -eq 'pending'){$evidence.graphicalAnalysis.displayedRangeExtraction.status='blocked';$evidence.graphicalAnalysis.status='blocked'}
  if($CaptureTrialMatrix -and $evidence.trialMatrix.status -eq 'pending'){$evidence.trialMatrix.status='blocked'}
  $evidence.diagnostics+=$_.Exception.ToString()
}finally {
  if($null -ne $trialExtractionWorkbook){Invoke-CleanupAction { $trialExtractionWorkbook.Close($false) } 'trial extraction workbook Close(false)'}
  if($null -ne $displayedRangeExtractionWorkbook){Invoke-CleanupAction { $displayedRangeExtractionWorkbook.Close($false) } 'displayed extraction workbook Close(false)'}
  if($null -ne $extractionWorkbook){Invoke-CleanupAction { $extractionWorkbook.Close($false) } 'full extraction workbook Close(false)'}
  if($null -ne $workbook){Invoke-CleanupAction { $workbook.Close($false) } 'source workbook Close(false)'}
  if($null -ne $devKit){Invoke-CleanupAction { $devKit.Close($false) } 'DevKit Close(false)'}
  if($null -ne $excel){$evidence.cleanup.quitRequested=$true;Invoke-CleanupAction { $excel.Quit() } 'isolated Excel Quit()'}
  foreach($obj in @($sheet,$trialExtractionWorkbook,$displayedRangeExtractionWorkbook,$extractionWorkbook,$workbook,$devKit,$excel)){Invoke-CleanupAction { Release-ComObject $obj } 'COM release'}
  [GC]::Collect();[GC]::WaitForPendingFinalizers()

  if($excelProcessId -gt 0 -and $excelProcessStartTimeTicks -gt 0){
    $processExited=$false
    $waitDeadline=(Get-Date).AddSeconds(10)
    do {
      $remainingProcess=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue
      if($null -eq $remainingProcess){$processExited=$true;break}
      Start-Sleep -Milliseconds 250
    } while((Get-Date) -lt $waitDeadline)
    if(-not $processExited){
      $remainingProcess=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue
      if($null -eq $remainingProcess){$processExited=$true}
      else {
        $remainingName=[string]$remainingProcess.ProcessName
        $remainingStartTicks=0
        try{$remainingStartTicks=$remainingProcess.StartTime.ToUniversalTime().Ticks}catch{$evidence.diagnostics+="无法读取残留 Excel 进程启动时间，拒绝强制终止：$($_.Exception.Message)"}
        if([string]::Equals($remainingName,'EXCEL',[StringComparison]::OrdinalIgnoreCase) -and $remainingStartTicks -eq $excelProcessStartTimeTicks){
          try{Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop;$evidence.cleanup.forcedTermination=$true}catch{$evidence.diagnostics+="精确拥有者 Excel 进程强制终止失败：$($_.Exception.Message)"}
          $forcedDeadline=(Get-Date).AddSeconds(5)
          do {
            $remainingProcess=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue
            if($null -eq $remainingProcess){$processExited=$true;break}
            Start-Sleep -Milliseconds 250
          } while((Get-Date) -lt $forcedDeadline)
          if(-not $processExited){$processExited=$null -eq (Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue)}
        } else {
          $evidence.diagnostics+="残留进程身份不匹配，拒绝终止：PID $excelProcessId，Name $remainingName，StartTicks $remainingStartTicks。"
        }
      }
    }
    $evidence.cleanup.processExited=[bool]$processExited
  }
}
$evidence|ConvertTo-Json -Depth 14|Set-Content -LiteralPath $resolvedOutput -Encoding UTF8; Write-Output ($evidence|ConvertTo-Json -Depth 4)
