[CmdletBinding()]
param(
  [Parameter()]
  [string]$WorkbookPath = 'C:\Program Files\Oracle\Crystal Ball\Examples\Cell Phone.xlsx',
  [Parameter()]
  [ValidateRange(1,10000000)]
  [int]$Trials = 1000,
  [Parameter()]
  [ValidateRange(1,2147483647)]
  [int]$Seed = 999,
  [Parameter()]
  [ValidateRange(30,1800)]
  [int]$TimeoutSeconds = 300,
  [Parameter()]
  [string]$OutputPath = 'artifacts/crystal-ball-public-trial-inputs-cell-phone.json'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$devKitPath = 'C:\Program Files\Oracle\Crystal Ball\CBDevKit.xla'
$cbBinaryPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBAddIn.dll'
$devKitManagedPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\DevKit.dll'
$expectedReferences = @('Model!D11','Model!D12','Model!D15')
$resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
$outputDirectory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null }
if (-not (Test-Path -LiteralPath $devKitPath -PathType Leaf)) { throw "未找到 Crystal Ball DevKit：$devKitPath" }
if (-not (Test-Path -LiteralPath $cbBinaryPath -PathType Leaf)) { throw "未找到 Crystal Ball 程序文件：$cbBinaryPath" }
if (-not (Test-Path -LiteralPath $devKitManagedPath -PathType Leaf)) { throw "未找到公开 DevKit 程序集：$devKitManagedPath" }

function Ensure-NativeType {
  if (-not ([System.Management.Automation.PSTypeName]'CellPhoneTrialExtract.NativeMethods').Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace CellPhoneTrialExtract {
  public static class NativeMethods {
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    public static uint WindowProcessId(IntPtr hWnd) { uint processId; return hWnd == IntPtr.Zero || GetWindowThreadProcessId(hWnd, out processId) == 0 ? 0 : processId; }
  }
}
'@ -Language CSharp
  }
}
function Invoke-ComRetry {
  param([Parameter(Mandatory)][scriptblock]$Action,[int]$RetrySeconds = 120)
  $deadline = (Get-Date).AddSeconds($RetrySeconds)
  do {
    try { return & $Action }
    catch {
      if ($_.Exception.HResult -notin @(-2147418111,-2147417846,-2146777998) -or (Get-Date) -ge $deadline) { throw }
      Start-Sleep -Milliseconds 300
    }
  } while ($true)
}
function Invoke-ComRetryNoEnumerate {
  param([Parameter(Mandatory)][scriptblock]$Action,[int]$RetrySeconds = 120)
  $deadline=(Get-Date).AddSeconds($RetrySeconds)
  do {
    try { $result=$Action.InvokeReturnAsIs();return ,$result }
    catch {
      if ($_.Exception.HResult -notin @(-2147418111,-2147417846,-2146777998) -or (Get-Date) -ge $deadline) { throw }
      Start-Sleep -Milliseconds 300
    }
  } while ($true)
}
function Release-ComObject { param([object]$Value) if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value) } }
function Invoke-DevKitMacro {
  param([Parameter(Mandatory)][object]$Excel,[Parameter(Mandatory)][string]$WorkbookName,[Parameter(Mandatory)][string]$Macro,[object[]]$Arguments=@())
  $qualified = "'$WorkbookName'!$Macro"
  return Invoke-ComRetry {
    switch ($Arguments.Count) {
      0 { $Excel.Run($qualified) }
      1 { $Excel.Run($qualified,$Arguments[0]) }
      2 { $Excel.Run($qualified,$Arguments[0],$Arguments[1]) }
      3 { $Excel.Run($qualified,$Arguments[0],$Arguments[1],$Arguments[2]) }
      default { throw "DevKit 宏参数数量超出支持范围：$($Arguments.Count)" }
    }
  }
}
function Convert-MatrixRows {
  param([Parameter(Mandatory)][object]$Values,[object]$Formulas,[int]$ExpectedColumnCount=1)
  if ($Values -is [Array] -and $Values.Rank -eq 2) {
    $rows=@(); for($row=$Values.GetLowerBound(0);$row -le $Values.GetUpperBound(0);$row+=1){$rowValues=@();$rowFormulas=@();for($column=$Values.GetLowerBound(1);$column -le $Values.GetUpperBound(1);$column+=1){$rowValues+=$Values.GetValue($row,$column);$rowFormulas+=if($Formulas -is [Array] -and $Formulas.Rank -eq 2){$Formulas.GetValue($row,$column)}else{$null}};$rows+=[pscustomobject][ordered]@{rowOffset=$row-$Values.GetLowerBound(0);values=[object[]]$rowValues;formulas=[object[]]$rowFormulas}};return $rows
  }
  if ($Values -is [Array] -and $Values.Rank -eq 1 -and $ExpectedColumnCount -gt 1) { $flat=[object[]]$Values;if($flat.Count%$ExpectedColumnCount -ne 0){throw 'Trial Values 扁平数组无法按二维矩阵还原。'};$rows=@();for($row=0;$row -lt $flat.Count/$ExpectedColumnCount;$row+=1){$start=$row*$ExpectedColumnCount;$rows+=[pscustomobject][ordered]@{rowOffset=$row;values=[object[]]$flat[$start..($start+$ExpectedColumnCount-1)];formulas=@()}};return $rows }
  throw 'Trial Values Value2 未返回可验证的二维矩阵。'
}
function Find-TrialTable {
  param([Parameter(Mandatory)][object]$Sheet)
  $used=Invoke-ComRetryNoEnumerate{,$Sheet.UsedRange};$rowCollection=$null;$columnCollection=$null
  try {
    $rowCount=[int](Invoke-ComRetry{$used.Rows.Count});$columnCount=[int](Invoke-ComRetry{$used.Columns.Count});$values=Invoke-ComRetryNoEnumerate{,$used.Value2};$formulas=Invoke-ComRetryNoEnumerate{,$used.Formula};if($values -isnot [Array]){throw 'Trial Values UsedRange 不是数组。'}
    $cellCount=[int64]$values.Count;if($rowCount -lt ($Trials+1) -or $columnCount -lt $expectedReferences.Count){throw "Trial Values 矩阵尺寸不足：${rowCount}x${columnCount}。"};if($values.Rank -eq 2){if($values.GetLength(0) -ne $rowCount -or $values.GetLength(1) -ne $columnCount){throw "Trial Values 二维数组与 UsedRange 尺寸不一致：${rowCount}x${columnCount}。"}}elseif($values.Rank -eq 1){if($cellCount -ne ([int64]$rowCount*$columnCount)){throw "Trial Values 扁平数组元素数 $cellCount 与 UsedRange ${rowCount}x${columnCount} 不一致。"}}else{throw "Trial Values 数组秩无效：$($values.Rank)。"}
    $rows=@(Convert-MatrixRows -Values $values -Formulas $formulas -ExpectedColumnCount $columnCount);$headerIndex=-1;$columns=@{}
  for($row=0;$row -lt $rows.Count;$row+=1){$candidate=$rows[$row].values;$found=@{};for($column=0;$column -lt $candidate.Count;$column+=1){$text=[string]$candidate[$column];if($expectedReferences -contains $text){$found[$text]=$column}};if($found.Count -eq $expectedReferences.Count){$headerIndex=$row;$columns=$found;break}}
    if($headerIndex -lt 0){throw 'Trial Values 未找到同时包含 Model!D11、Model!D12、Model!D15 的公开表头。'}
    $dataStartRow=-1
    for($candidateIndex=$headerIndex+1;$candidateIndex -lt $rows.Count;$candidateIndex+=1){
      $candidateRow=$rows[$candidateIndex];$candidateIsNumeric=$null -ne $candidateRow
      if($candidateIsNumeric){foreach($reference in $expectedReferences){$candidateValue=$candidateRow.values[$columns[$reference]];if($candidateValue -isnot [ValueType] -or $candidateValue -is [bool]){$candidateIsNumeric=$false;break};try{$candidateNumber=[double]$candidateValue}catch{$candidateIsNumeric=$false;break};if(-not [double]::IsFinite($candidateNumber)){$candidateIsNumeric=$false;break}}}
      if($candidateIsNumeric){$dataStartRow=$candidateIndex;break}
    }
    if($dataStartRow -lt 0){throw 'Trial Values 表头后未找到三列均为有限数值的数据起点。'}
    $headerRowCount=$dataStartRow-$headerIndex;$headerPreview=@();$previewEnd=[Math]::Min($dataStartRow-1,$headerIndex+2);for($previewIndex=$headerIndex;$previewIndex -le $previewEnd;$previewIndex+=1){$headerPreview += [ordered]@{rowOffset=$rows[$previewIndex].rowOffset;values=[object[]]$rows[$previewIndex].values}}
    $trialRows=@();for($index=0;$index -lt $Trials;$index+=1){$rowIndex=$dataStartRow+$index;$row=$rows[$rowIndex];if($null -eq $row){throw "Trial Values 从数据起点起连续数据不足：第 $($index+1) 条缺失。"};$item=[ordered]@{trialIndex=$index};foreach($reference in $expectedReferences){$value=$row.values[$columns[$reference]];if($value -isnot [ValueType] -or $value -is [bool]){throw "Trial Values $reference 第 $($index+1) 条不是连续数值。"};try{$number=[double]$value}catch{throw "Trial Values $reference 第 $($index+1) 条无法转换为数值。"};if(-not [double]::IsFinite($number)){throw "Trial Values $reference 第 $($index+1) 条非有限。"};$item[$reference]=$number};$trialRows+=$item}
    return [ordered]@{status='completed';worksheet=[string](Invoke-ComRetry{$Sheet.Name});rowCount=$rowCount;columnCount=$columnCount;headerRowOffset=$headerIndex;dataStartRowOffset=$rows[$dataStartRow].rowOffset;headerRowCount=$headerRowCount;headerPreview=$headerPreview;columns=$columns;trials=$trialRows}
  } finally { Release-ComObject $columnCollection;Release-ComObject $rowCollection;Release-ComObject $used }
}
function Wait-TrialTableReady {
  param([Parameter(Mandatory)][object]$Workbook)
  $deadline=(Get-Date).AddSeconds($TimeoutSeconds);$lastShape='none'
  do {
    $probeSheet=$null;$probeUsed=$null
    $probeRows=$null;$probeColumns=$null
    try {
      $probeSheet=Invoke-ComRetry{$Workbook.Worksheets.Item(1)};$probeUsed=Invoke-ComRetryNoEnumerate{,$probeSheet.UsedRange};$rows=[int](Invoke-ComRetry{$probeUsed.Rows.Count});$columns=[int](Invoke-ComRetry{$probeUsed.Columns.Count});$probeValues=Invoke-ComRetryNoEnumerate{,$probeUsed.Value2};$cellCount=if($probeValues -is [Array]){[int64]$probeValues.Count}else{0};$rank=if($probeValues -is [Array]){[int]$probeValues.Rank}else{-1};$lastShape="rank=$rank rows=$rows columns=$columns cellCount=$cellCount";$evidence.execution.shapeObservations += [ordered]@{state='observed';rank=$rank;rows=$rows;columns=$columns;cellCount=$cellCount;shape=$lastShape};$dimensionMatches=($rank -eq 2 -and $probeValues.GetLength(0) -eq $rows -and $probeValues.GetLength(1) -eq $columns) -or ($rank -eq 1 -and $cellCount -eq ([int64]$rows*$columns));if($dimensionMatches -and $rows -ge ($Trials+1) -and $columns -ge $expectedReferences.Count){return}
    } catch {$evidence.execution.shapeObservations += [ordered]@{state='probe-error';shape=$lastShape;diagnostic=$_.Exception.Message}}
    finally {Release-ComObject $probeColumns;Release-ComObject $probeRows;Release-ComObject $probeUsed;Release-ComObject $probeSheet}
    Start-Sleep -Milliseconds 300
  } while((Get-Date)-lt $deadline)
  throw "Trial Values 提取矩阵在 ${TimeoutSeconds} 秒内未就绪；最后观测形状：$lastShape。"
}

Ensure-NativeType
$devKitAssemblyVersion=$null;try{$devKitAssemblyVersion=[Reflection.AssemblyName]::GetAssemblyName($devKitManagedPath).Version.ToString()}catch{$devKitAssemblyVersion=$null}
$devKitAssemblyHash=(Get-FileHash -LiteralPath $devKitManagedPath -Algorithm SHA256).Hash
$excel=$null;$workbook=$null;$devKit=$null;$extractionWorkbook=$null;$sourceSheet=$null;$extractionSheet=$null;$excelProcessId=0;$excelStartTicks=0;$evidence=[ordered]@{schemaVersion='1.0.0';evidenceType='crystal-ball-public-trial-input-extraction';status='blocked';generatedAt=(Get-Date).ToUniversalTime().ToString('o');source=[ordered]@{product='Oracle Crystal Ball';workbookPath=$resolvedWorkbook;workbookSha256=(Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash;workbookReadOnly=$false;workbookMacrosDisabled=$true;externalLinksUpdated=$false;sourceWorkbookSaved=$false;sourceWorkbookVbaExecuted=$false;privateOraclePayloadRead=$false;devKitPath=$devKitPath;cbBinaryPath=$cbBinaryPath};runConfiguration=[ordered]@{trials=$Trials;seed=$Seed;samplingMethod='monte-carlo';useSameRandomNumbers=$true;percentileDirection='below';runUserMacros=$false};publicApi=[ordered]@{reflection=[ordered]@{assembly='Decisioneering.CB.CBDevKit.CBDevKit';assemblyPath=$devKitManagedPath;assemblyVersion=$devKitAssemblyVersion;assemblySha256=$devKitAssemblyHash;runPreference='RunPrefsNDTypes.cbRunSaveAssumptionValues=49';extractDataTypes=@('cbDatValues=1','cbExtChooseFore=3','cbExtChooseAsm=6','cbExtIncludeCellLoc=8','cbExtIncludeLabels=9','cbExtAutoFormat=10','cbExtSheetName=11','cbExtStartSheet=13','cbExtOK=1');documentedSources=@('extract_data_dialog.htm: Trial Values exports generated assumption and forecast values.','rp_options_tab.htm: Store assumption values enables export.')}};execution=[ordered]@{commands=@('CBLoaded','RunPrefsND','ResetND','RunRun','ExtractDataND','GetForeStat');extractCommands=@();shapeObservations=@();completedTrials=0;durationMs=0};cleanup=[ordered]@{isolatedExcelProcessId=0;isolatedExcelProcessStartTime=$null;isolatedExcelProcessStartTimeTicks=0;quitRequested=$false;forcedTermination=$false;processExited=$false};diagnostics=@()}
$startedAt=Get-Date
$evidence.publicApi.reflection.extractLocation='cbExtNewWorkbook=1 via cbExtStartSheet=13'
try {
  $excel=New-Object -ComObject Excel.Application;Invoke-ComRetry{$excel.Visible=$false};Invoke-ComRetry{$excel.DisplayAlerts=$false};Invoke-ComRetry{$excel.AskToUpdateLinks=$false};Invoke-ComRetry{$excel.EnableEvents=$false};Invoke-ComRetry{$excel.AutomationSecurity=3};Start-Sleep -Seconds 2
  $hwnd=[IntPtr]$excel.Hwnd;$excelProcessId=[uint32][CellPhoneTrialExtract.NativeMethods]::WindowProcessId($hwnd);if($excelProcessId -le 0){throw '无法从隔离 Excel Hwnd 获取进程身份。'};$owned=Get-Process -Id ([int]$excelProcessId) -ErrorAction Stop;if(-not [string]::Equals([string]$owned.ProcessName,'EXCEL',[StringComparison]::OrdinalIgnoreCase)){throw '隔离 Excel 进程名不符合合同。'};$excelStartTicks=$owned.StartTime.ToUniversalTime().Ticks;$evidence.cleanup.isolatedExcelProcessId=[int]$excelProcessId;$evidence.cleanup.isolatedExcelProcessStartTime=$owned.StartTime.ToUniversalTime().ToString('o');$evidence.cleanup.isolatedExcelProcessStartTimeTicks=$excelStartTicks
  $devKit=Invoke-ComRetry{$excel.Workbooks.Open((Resolve-Path -LiteralPath $devKitPath).Path,0,$true)};$devKitName=[string](Invoke-ComRetry{$devKit.Name});if(-not [bool](Invoke-ComRetry{$devKit.ReadOnly})){throw 'DevKit 未以只读模式打开。'};if(-not [bool](Invoke-DevKitMacro $excel $devKitName 'CBLoaded')){throw 'Crystal Ball DevKit 未完成加载。'}
  $workbook=Invoke-ComRetry{$excel.Workbooks.Open($resolvedWorkbook,0,$true)};if(-not [bool](Invoke-ComRetry{$workbook.ReadOnly})){throw '源工作簿未以只读模式打开。'};$evidence.source.workbookReadOnly=$true;$sourceSheet=Invoke-ComRetry{$workbook.Worksheets.Item('Model')};Invoke-ComRetry{$sourceSheet.Activate()}
  foreach($pref in @(@(1,$Trials,$null),@(4,$true,$null),@(7,2,$null),@(8,500,$null),@(28,$true,$null),@(31,$Seed,$null),@(40,$false,$null),@(47,$false,$null),@(49,$true,$null),@(51,$false,$null))){[void](Invoke-DevKitMacro $excel $devKitName 'RunPrefsND' $pref)};$evidence.execution.extractCommands += [ordered]@{name='store-assumption-values';index=49;value=$true};[void](Invoke-DevKitMacro $excel $devKitName 'ResetND');[void](Invoke-DevKitMacro $excel $devKitName 'RunRun')
  $deadline=(Get-Date).AddSeconds($TimeoutSeconds);$completed=0;do{Start-Sleep -Milliseconds 500;$completed=[int](Invoke-DevKitMacro $excel $devKitName 'GetForeStat' @('Model!D15',1))}while($completed -lt $Trials -and (Get-Date) -lt $deadline);$evidence.execution.completedTrials=$completed;if($completed -ne $Trials){throw "Oracle 试验未在 ${TimeoutSeconds} 秒内完成：$completed/$Trials。"}
  foreach($command in @(@(2,1,$true,'trial-values'),@(2,2,$false,'statistics-disabled'),@(2,3,$false,'percentiles-disabled'),@(2,4,$false,'chart-bins-disabled'),@(3,1,$null,'all-forecasts'),@(6,1,$null,'all-assumptions'),@(8,$true,$null,'include-cell-location'),@(9,$true,$null,'include-labels'),@(10,$false,$null,'auto-format-disabled'),@(11,'CellPhonePublicTrialValues',$null,'sheet-name'),@(13,1,$null,'new-workbook'))){[void](Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @($command[0],$command[1],$command[2]));$evidence.execution.extractCommands += [ordered]@{index=$command[0];value=$command[1];value2=$command[2];name=$command[3]}}
  $before=[int](Invoke-ComRetry{$excel.Workbooks.Count});[void](Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @(1,$null,$null));$extractDeadline=(Get-Date).AddSeconds($TimeoutSeconds);do{Start-Sleep -Milliseconds 300;$after=[int](Invoke-ComRetry{$excel.Workbooks.Count})}while($after -le $before -and (Get-Date) -lt $extractDeadline);if($after -le $before){throw '公开 ExtractDataND 未创建独立派生工作簿。'};$extractionWorkbook=Invoke-ComRetry{$excel.ActiveWorkbook};$extractionName=[string](Invoke-ComRetry{$extractionWorkbook.Name});if([string]::IsNullOrWhiteSpace($extractionName) -or $extractionName -in @([string](Invoke-ComRetry{$workbook.Name}),$devKitName)){throw 'ExtractDataND 激活的工作簿不是独立派生工作簿。'};if([bool](Invoke-ComRetry{$extractionWorkbook.ReadOnly})){throw '派生提取工作簿不应作为源只读工作簿复用。'};Wait-TrialTableReady -Workbook $extractionWorkbook;$extractionSheet=Invoke-ComRetry{$extractionWorkbook.Worksheets.Item(1)};$table=Find-TrialTable -Sheet $extractionSheet
  $evidence.status='completed';$evidence.extraction=[ordered]@{workbookName=$extractionName;workbookSaved=$false;publicDataType='Trial Values';table=$table};$evidence.diagnostics += '仅使用公开 Trial Values 提取；未读取或解释 CB_DATA_/CB_* 私有载荷。'
} catch { $evidence.status='blocked';$evidence.diagnostics += $_.Exception.ToString() } finally {
  if($null -ne $extractionWorkbook){try{Invoke-ComRetry{$extractionWorkbook.Close($false)} 10}catch{$evidence.diagnostics += "派生工作簿关闭失败：$($_.Exception.Message)"}}
  if($null -ne $workbook){try{Invoke-ComRetry{$workbook.Close($false)} 10}catch{$evidence.diagnostics += "源工作簿关闭失败：$($_.Exception.Message)"}}
  if($null -ne $devKit){try{Invoke-ComRetry{$devKit.Close($false)} 10}catch{$evidence.diagnostics += "DevKit 关闭失败：$($_.Exception.Message)"}}
  if($null -ne $excel){$evidence.cleanup.quitRequested=$true;try{Invoke-ComRetry{$excel.Quit()} 10}catch{$evidence.diagnostics += "Excel Quit 失败：$($_.Exception.Message)"}}
  foreach($object in @($sourceSheet,$extractionSheet,$extractionWorkbook,$workbook,$devKit,$excel)){try{Release-ComObject $object}catch{$evidence.diagnostics += "COM 释放失败：$($_.Exception.Message)"}};[GC]::Collect();[GC]::WaitForPendingFinalizers()
  if($excelProcessId -gt 0 -and $excelStartTicks -gt 0){$exited=$false;$waitDeadline=(Get-Date).AddSeconds(10);do{$remaining=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue;if($null -eq $remaining){$exited=$true;break};Start-Sleep -Milliseconds 250}while((Get-Date)-lt $waitDeadline);if(-not $exited){$remaining=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue;if($null -eq $remaining){$exited=$true}else{$ticks=0;try{$ticks=$remaining.StartTime.ToUniversalTime().Ticks}catch{$evidence.diagnostics += "无法读取残留进程身份，拒绝终止：$($_.Exception.Message)"};if([string]::Equals([string]$remaining.ProcessName,'EXCEL',[StringComparison]::OrdinalIgnoreCase) -and $ticks -eq $excelStartTicks){try{Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop;$evidence.cleanup.forcedTermination=$true}catch{$evidence.diagnostics += "精确隔离进程终止失败：$($_.Exception.Message)"};$exited=$null -eq (Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue)}else{$evidence.diagnostics += "残留进程身份不匹配，拒绝终止：PID $excelProcessId。"}}};$evidence.cleanup.processExited=[bool]$exited}
  $evidence.execution.durationMs=[int][Math]::Round(((Get-Date)-$startedAt).TotalMilliseconds)
}
$evidence | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $resolvedOutput -Encoding UTF8
Write-Output ($evidence | ConvertTo-Json -Depth 5)
