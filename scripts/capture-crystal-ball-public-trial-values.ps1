[CmdletBinding()]
param(
  [Parameter(Mandatory)]
  [string]$WorkbookPath,
  [Parameter(Mandatory)]
  [string]$SheetName,
  [Parameter(Mandatory)]
  [string]$ForecastReference,
  [Parameter(Mandatory)]
  [string[]]$ExpectedReferences,
  [Parameter()]
  [ValidateRange(1,10000000)]
  [int]$Trials = 1000,
  [Parameter()]
  [ValidateRange(1,2147483647)]
  [int]$Seed = 999,
  [Parameter()]
  [ValidateRange(30,1800)]
  [int]$TimeoutSeconds = 300,
  [Parameter(Mandatory)]
  [string]$OutputPath,
  [Parameter()]
  [string]$ExtractionSheetName = 'OraclePublicTrialValues'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$devKitPath = 'C:\Program Files\Oracle\Crystal Ball\CBDevKit.xla'
$cbBinaryPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\CBAddIn.dll'
$devKitManagedPath = 'C:\Program Files\Oracle\Crystal Ball\Bin\DevKit.dll'

function Validate-InputContract {
  if ([string]::IsNullOrWhiteSpace($WorkbookPath) -or [string]::IsNullOrWhiteSpace($SheetName) -or [string]::IsNullOrWhiteSpace($ForecastReference) -or [string]::IsNullOrWhiteSpace($OutputPath) -or [string]::IsNullOrWhiteSpace($ExtractionSheetName)) { throw 'WorkbookPath、SheetName、ForecastReference、OutputPath 和 ExtractionSheetName 不得为空。' }
  if ($null -eq $ExpectedReferences -or $ExpectedReferences.Count -eq 0) { throw 'ExpectedReferences 不得为空。' }
  $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach ($reference in $ExpectedReferences) {
    if ([string]::IsNullOrWhiteSpace($reference) -or $reference -notmatch '^.+![A-Za-z]{1,3}[1-9][0-9]*$' -or -not $seen.Add($reference)) { throw "ExpectedReferences 包含空值、重复值或无效 Sheet!Cell 引用：$reference。" }
    $referenceSheet = $reference.Substring(0, $reference.LastIndexOf('!'))
    if (-not [string]::Equals($referenceSheet, $SheetName, [StringComparison]::OrdinalIgnoreCase)) { throw "ExpectedReferences 必须绑定指定 SheetName '$SheetName'：$reference。" }
  }
  if (-not $seen.Contains($ForecastReference)) { throw 'ExpectedReferences 必须包含 ForecastReference。' }
}

$resolvedWorkbook = $null
$resolvedDevKit = $null
$sourceHashBefore = $null
$resolvedOutput = $null
$evidence=[ordered]@{schemaVersion='1.0.0';evidenceType='crystal-ball-public-trial-values-extraction';status='blocked';generatedAt=(Get-Date).ToUniversalTime().ToString('o');source=[ordered]@{product='Oracle Crystal Ball';workbookPath=$WorkbookPath;workbookSha256=$null;workbookSha256After=$null;sourceWorkbookModified=$false;workbookReadOnly=$false;workbookMacrosDisabled=$true;externalLinksUpdated=$false;sourceWorkbookSaved=$false;sourceWorkbookVbaExecuted=$false;privateOraclePayloadRead=$false;devKitPath=$devKitPath;cbBinaryPath=$cbBinaryPath};request=[ordered]@{sheetName=$SheetName;forecastReference=$ForecastReference;expectedReferences=$ExpectedReferences;extractionSheetName=$ExtractionSheetName};runConfiguration=[ordered]@{trials=$Trials;seed=$Seed;samplingMethod='monte-carlo';useSameRandomNumbers=$true;percentileDirection='below';runUserMacros=$false};diagnostics=@()}
try {
  Validate-InputContract
  $resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath -ErrorAction Stop).Path
  $resolvedDevKit = (Resolve-Path -LiteralPath $devKitPath -ErrorAction Stop).Path
  $sourceHashBefore = (Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash
  $evidence.source.workbookPath=$resolvedWorkbook;$evidence.source.workbookSha256=$sourceHashBefore
  $resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
  $outputDirectory = Split-Path -Parent $resolvedOutput
  if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null }
  if (([IO.Path]::GetFullPath($resolvedWorkbook)).Equals($resolvedOutput,[StringComparison]::OrdinalIgnoreCase) -or ([IO.Path]::GetFullPath($resolvedDevKit)).Equals($resolvedOutput,[StringComparison]::OrdinalIgnoreCase) -or ([IO.Path]::GetFullPath($devKitManagedPath)).Equals($resolvedOutput,[StringComparison]::OrdinalIgnoreCase) -or ([IO.Path]::GetFullPath($cbBinaryPath)).Equals($resolvedOutput,[StringComparison]::OrdinalIgnoreCase)) { throw 'OutputPath 不得覆盖源工作簿、DevKit 或 Crystal Ball 程序文件。' }
  if (-not (Test-Path -LiteralPath $cbBinaryPath -PathType Leaf) -or -not (Test-Path -LiteralPath $devKitManagedPath -PathType Leaf)) { throw '未找到 Crystal Ball 程序文件或公开 DevKit 程序集。' }
} catch {
  $evidence.diagnostics += $_.Exception.ToString()
  if(-not [string]::IsNullOrWhiteSpace($OutputPath)) { try {$candidateOutput=if([IO.Path]::IsPathRooted($OutputPath)){[IO.Path]::GetFullPath($OutputPath)}else{[IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath))};$candidateDirectory=Split-Path -Parent $candidateOutput;if(-not (Test-Path -LiteralPath $candidateDirectory)){New-Item -ItemType Directory -Force -Path $candidateDirectory|Out-Null};$protectedCandidates=@($WorkbookPath,$devKitPath,$devKitManagedPath,$cbBinaryPath)|Where-Object{Test-Path -LiteralPath $_ -PathType Leaf}|ForEach-Object{(Resolve-Path -LiteralPath $_).Path};if($protectedCandidates -notcontains $candidateOutput){$evidence|ConvertTo-Json -Depth 20|Set-Content -LiteralPath $candidateOutput -Encoding UTF8 }}catch{} }
  throw
}

# Assert-InputContract validation is executed inside the guarded setup above.
function Ensure-NativeType {
  if (-not ([System.Management.Automation.PSTypeName]'PublicTrialValuesCapture.NativeMethods').Type) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace PublicTrialValuesCapture {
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
  $deadline = (Get-Date).AddSeconds($RetrySeconds)
  do {
    try { $result = $Action.InvokeReturnAsIs(); return ,$result }
    catch {
      if ($_.Exception.HResult -notin @(-2147418111,-2147417846,-2146777998) -or (Get-Date) -ge $deadline) { throw }
      Start-Sleep -Milliseconds 300
    }
  } while ($true)
}
function Release-ComObject { param([object]$Value) if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value) } }
function Invoke-DevKitMacro {
  param([Parameter(Mandatory)][object]$Excel,[Parameter(Mandatory)][string]$WorkbookName,[Parameter(Mandatory)][string]$Macro,[object[]]$Arguments=@(),[int]$RetrySeconds=120)
  $qualified = "'$WorkbookName'!$Macro"
  return Invoke-ComRetry -RetrySeconds $RetrySeconds {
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
function Set-PublicHeaderPreview {
  param([Parameter(Mandatory)][object[]]$Rows)
  $previewCount = [Math]::Min(3, $Rows.Count)
  $preview = @()
  for ($previewIndex = 0; $previewIndex -lt $previewCount; $previewIndex += 1) {
    $previewRow = $Rows[$previewIndex]
    $preview += [ordered]@{
      rowOffset = $previewRow.rowOffset
      values = [object[]]$previewRow.values
      formulas = [object[]]$previewRow.formulas
    }
  }
  $evidence.execution.publicHeaderPreview = $preview
}
function Get-SequenceSha256 {
  param([Parameter(Mandatory)][double[]]$Values)
  $builder=[Text.StringBuilder]::new(); foreach($number in $Values){if(-not [double]::IsFinite($number)){throw 'Trial Values 序列包含非有限值，拒绝计算摘要。'};[void]$builder.Append(([BitConverter]::DoubleToInt64Bits($number)).ToString('x16',[Globalization.CultureInfo]::InvariantCulture));[void]$builder.Append("`n")}
  $bytes=[Text.Encoding]::UTF8.GetBytes($builder.ToString());$hash=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($hash.ComputeHash($bytes))).Replace('-','')}finally{$hash.Dispose()}
}
function Find-TrialTable {
  param([Parameter(Mandatory)][object]$Sheet)
  $used=$null
  try {
    $used=Invoke-ComRetryNoEnumerate { ,$Sheet.UsedRange };$rowCount=[int](Invoke-ComRetry{$used.Rows.Count});$columnCount=[int](Invoke-ComRetry{$used.Columns.Count});$values=Invoke-ComRetryNoEnumerate { ,$used.Value2 };$formulas=Invoke-ComRetryNoEnumerate { ,$used.Formula }
    if($values -isnot [Array]){throw 'Trial Values UsedRange 不是数组。'}
    $cellCount=[int64]$values.Count;if($values.Rank -eq 2){if($values.GetLength(0) -ne $rowCount -or $values.GetLength(1) -ne $columnCount){throw "Trial Values 二维数组与 UsedRange 尺寸不一致：${rowCount}x${columnCount}。"}}elseif($values.Rank -eq 1){if($cellCount -ne ([int64]$rowCount*$columnCount)){throw "Trial Values 扁平数组元素数 $cellCount 与 UsedRange ${rowCount}x${columnCount} 不一致。"}}else{throw "Trial Values 数组秩无效：$($values.Rank)。"}
    if($rowCount -lt ($Trials+1) -or $columnCount -lt ($ExpectedReferences.Count + 1)){throw "Trial Values 矩阵尺寸不足：${rowCount}x${columnCount}，至少需要 $($ExpectedReferences.Count + 1) 列（含 trialIndex）。"}
    $rows=@(Convert-MatrixRows -Values $values -Formulas $formulas -ExpectedColumnCount $columnCount);Set-PublicHeaderPreview -Rows $rows;$headerIndex=-1;$columns=@{}
    for($row=0;$row -lt $rows.Count;$row+=1){$candidate=$rows[$row].values;$found=@{};for($column=0;$column -lt $candidate.Count;$column+=1){$text=[string]$candidate[$column];if($ExpectedReferences -contains $text){$found[$text]=$column}};if($found.Count -eq $ExpectedReferences.Count){$headerIndex=$row;$columns=$found;break}}
    if($headerIndex -lt 0){throw "Trial Values 未找到同时包含全部 ExpectedReferences 的公开表头。"}
    $dataStartRow=-1
    for($candidateIndex=$headerIndex+1;$candidateIndex -lt $rows.Count;$candidateIndex+=1){$candidateRow=$rows[$candidateIndex];$candidateIsNumeric=$true;foreach($reference in $ExpectedReferences){$candidateValue=$candidateRow.values[$columns[$reference]];if($candidateValue -isnot [ValueType] -or $candidateValue -is [bool]){$candidateIsNumeric=$false;break};try{$candidateNumber=[double]$candidateValue}catch{$candidateIsNumeric=$false;break};if(-not [double]::IsFinite($candidateNumber)){$candidateIsNumeric=$false;break}};if($candidateIsNumeric){$dataStartRow=$candidateIndex;break}}
    if($dataStartRow -lt 0){throw 'Trial Values 表头后未找到全部引用均为有限数值的数据起点。'}
    $headerRowCount=$dataStartRow-$headerIndex;$headerPreview=@();$previewEnd=[Math]::Min($dataStartRow-1,$headerIndex+2);for($previewIndex=$headerIndex;$previewIndex -le $previewEnd;$previewIndex+=1){$headerPreview += [ordered]@{rowOffset=$rows[$previewIndex].rowOffset;values=[object[]]$rows[$previewIndex].values}}
    $trialRows=@();$columnsSha256=[ordered]@{}
    foreach($reference in $ExpectedReferences){$columnValues=[double[]]@();for($index=0;$index -lt $Trials;$index+=1){$rowIndex=$dataStartRow+$index;$row=$rows[$rowIndex];if($null -eq $row){throw "Trial Values 从数据起点起连续数据不足：第 $($index+1) 条缺失。"};$value=$row.values[$columns[$reference]];if($value -isnot [ValueType] -or $value -is [bool]){throw "Trial Values $reference 第 $($index+1) 条不是数值。"};try{$number=[double]$value}catch{throw "Trial Values $reference 第 $($index+1) 条无法转换为数值。"};if(-not [double]::IsFinite($number)){throw "Trial Values $reference 第 $($index+1) 条非有限。"};$columnValues += $number};$columnsSha256[$reference]=Get-SequenceSha256 -Values $columnValues}
    for($index=0;$index -lt $Trials;$index+=1){$row=$rows[$dataStartRow+$index];$item=[ordered]@{trialIndex=$index};foreach($reference in $ExpectedReferences){$value=$row.values[$columns[$reference]];try{$number=[double]$value}catch{throw "Trial Values $reference 第 $($index+1) 条无法转换为数值。"};if(-not [double]::IsFinite($number)){throw "Trial Values $reference 第 $($index+1) 条非有限。"};$item[$reference]=$number};$trialRows += $item}
    $jointValues=[double[]]@();foreach($item in $trialRows){foreach($reference in $ExpectedReferences){$jointValues += [double]$item[$reference]}}
    return [ordered]@{status='completed';worksheet=[string](Invoke-ComRetry{$Sheet.Name});rowCount=$rowCount;columnCount=$columnCount;headerRowOffset=$headerIndex;dataStartRowOffset=$rows[$dataStartRow].rowOffset;headerRowCount=$headerRowCount;headerPreview=$headerPreview;columns=$columns;columnSha256=$columnsSha256;jointSha256=(Get-SequenceSha256 -Values $jointValues);trials=$trialRows}
  } finally { Release-ComObject $used }
}
function Wait-TrialTableReady {
  param([Parameter(Mandatory)][object]$Workbook)
  $deadline=(Get-Date).AddSeconds($TimeoutSeconds);$lastShape='none'
  do {
    $probeSheet=$null;$probeUsed=$null
    try {$probeSheet=Invoke-ComRetry{$Workbook.Worksheets.Item(1)};$probeUsed=Invoke-ComRetryNoEnumerate { ,$probeSheet.UsedRange };$rows=[int](Invoke-ComRetry{$probeUsed.Rows.Count});$columns=[int](Invoke-ComRetry{$probeUsed.Columns.Count});$probeValues=Invoke-ComRetryNoEnumerate { ,$probeUsed.Value2 };$probeFormulas=Invoke-ComRetryNoEnumerate { ,$probeUsed.Formula };$cellCount=if($probeValues -is [Array]){[int64]$probeValues.Count}else{0};$rank=if($probeValues -is [Array]){[int]$probeValues.Rank}else{-1};$lastShape="rank=$rank rows=$rows columns=$columns cellCount=$cellCount";$evidence.execution.shapeObservations += [ordered]@{rank=$rank;rows=$rows;columns=$columns;cellCount=$cellCount;shape=$lastShape};$dimensionMatches=($rank -eq 2 -and $probeValues.GetLength(0) -eq $rows -and $probeValues.GetLength(1) -eq $columns) -or ($rank -eq 1 -and $cellCount -eq ([int64]$rows*$columns));if($dimensionMatches){$previewRows=@(Convert-MatrixRows -Values $probeValues -Formulas $probeFormulas -ExpectedColumnCount $columns);Set-PublicHeaderPreview -Rows $previewRows;if($rows -ge ($Trials+1) -and $columns -lt ($ExpectedReferences.Count + 1)){throw "Trial Values 矩阵列数不足：${rows}x${columns}，ExpectedReferences 含 $($ExpectedReferences.Count) 列且必须保留 trialIndex。"};if($rows -ge ($Trials+1) -and $columns -ge ($ExpectedReferences.Count + 1)){return}}}catch{$evidence.execution.shapeObservations += [ordered]@{state='probe-error';shape=$lastShape;diagnostic=$_.Exception.Message};if($lastShape -match 'rows=\d+ columns=\d+' -and $evidence.execution.publicHeaderPreview.Count -gt 0 -and $lastShape -match 'columns=(\d+)' -and [int]$Matches[1] -lt ($ExpectedReferences.Count + 1)){throw}}finally{Release-ComObject $probeUsed;Release-ComObject $probeSheet};Start-Sleep -Milliseconds 300
  } while((Get-Date)-lt $deadline)
  throw "Trial Values 提取矩阵在 ${TimeoutSeconds} 秒内未就绪；最后观测形状：$lastShape。"
}

Ensure-NativeType
$assemblyVersion=$null;try{$assemblyVersion=[Reflection.AssemblyName]::GetAssemblyName($devKitManagedPath).Version.ToString()}catch{$assemblyVersion=$null}
$excel=$null;$workbook=$null;$devKit=$null;$extractionWorkbook=$null;$sourceSheet=$null;$extractionSheet=$null;$excelProcessId=0;$excelStartTicks=0
$evidence=[ordered]@{schemaVersion='1.0.0';evidenceType='crystal-ball-public-trial-values-extraction';status='blocked';generatedAt=(Get-Date).ToUniversalTime().ToString('o');source=[ordered]@{product='Oracle Crystal Ball';workbookPath=$resolvedWorkbook;workbookSha256=$sourceHashBefore;workbookSha256After=$null;sourceWorkbookModified=$false;workbookReadOnly=$false;workbookMacrosDisabled=$true;externalLinksUpdated=$false;sourceWorkbookSaved=$false;sourceWorkbookVbaExecuted=$false;privateOraclePayloadRead=$false;devKitPath=$resolvedDevKit;cbBinaryPath=$cbBinaryPath};request=[ordered]@{sheetName=$SheetName;forecastReference=$ForecastReference;expectedReferences=[string[]]$ExpectedReferences;extractionSheetName=$ExtractionSheetName};runConfiguration=[ordered]@{trials=$Trials;seed=$Seed;samplingMethod='monte-carlo';useSameRandomNumbers=$true;percentileDirection='below';runUserMacros=$false};publicApi=[ordered]@{reflection=[ordered]@{assembly='Decisioneering.CB.CBDevKit.CBDevKit';assemblyPath=$devKitManagedPath;assemblyVersion=$assemblyVersion;runPreference='RunPrefsNDTypes.cbRunSaveAssumptionValues=49';extractDataTypes=@('cbDatValues=1','cbExtChooseFore=3','cbExtChooseAsm=6','cbExtIncludeCellLoc=8','cbExtIncludeLabels=9','cbExtAutoFormat=10','cbExtSheetName=11','cbExtStartSheet=13','cbExtOK=1');documentedSources=@('extract_data_dialog.htm: Trial Values exports generated assumption and forecast values.','rp_options_tab.htm: Store assumption values enables export.')}};execution=[ordered]@{commands=@('CBLoaded','RunPrefsND','ResetND','RunRun','GetForeStat','ExtractDataND');extractCommands=@();shapeObservations=@();publicHeaderPreview=@();cbLoadedObservations=@();completedTrials=0;durationMs=0};cleanup=[ordered]@{isolatedExcelProcessId=0;isolatedExcelProcessStartTime=$null;isolatedExcelProcessStartTimeTicks=0;quitRequested=$false;forcedTermination=$false;processExited=$false};diagnostics=@()}
$startedAt=Get-Date
try {
  $excel=New-Object -ComObject Excel.Application;Invoke-ComRetry{$excel.Visible=$false};Invoke-ComRetry{$excel.DisplayAlerts=$false};Invoke-ComRetry{$excel.AskToUpdateLinks=$false};Invoke-ComRetry{$excel.EnableEvents=$false};Invoke-ComRetry{$excel.AutomationSecurity=3};Start-Sleep -Milliseconds 2000
  $hwnd=[IntPtr]$excel.Hwnd;$excelProcessId=[uint32][PublicTrialValuesCapture.NativeMethods]::WindowProcessId($hwnd);if($excelProcessId -le 0){throw '无法从隔离 Excel Hwnd 获取进程身份。'};$owned=Get-Process -Id ([int]$excelProcessId) -ErrorAction Stop;if(-not [string]::Equals([string]$owned.ProcessName,'EXCEL',[StringComparison]::OrdinalIgnoreCase)){throw '隔离 Excel 进程名不符合合同。'};$excelStartTicks=$owned.StartTime.ToUniversalTime().Ticks;$evidence.cleanup.isolatedExcelProcessId=[int]$excelProcessId;$evidence.cleanup.isolatedExcelProcessStartTime=$owned.StartTime.ToUniversalTime().ToString('o');$evidence.cleanup.isolatedExcelProcessStartTimeTicks=$excelStartTicks
  $devKit=Invoke-ComRetry{$excel.Workbooks.Open($resolvedDevKit,0,$true)};$devKitName=[string](Invoke-ComRetry{$devKit.Name});if(-not [bool](Invoke-ComRetry{$devKit.ReadOnly})){throw 'DevKit 未以只读模式打开。'}
  $overallDeadline=(Get-Date).AddSeconds($TimeoutSeconds);$cbReadyDeadline=(Get-Date).AddSeconds([Math]::Min(30,$TimeoutSeconds));$cbLoaded=$false;do{$cbDiagnostic=$null;try{$cbLoaded=[bool](Invoke-DevKitMacro $excel $devKitName 'CBLoaded' @() 1)}catch{$cbLoaded=$false;$cbDiagnostic=$_.Exception.Message};$cbObservation=[ordered]@{at=(Get-Date).ToUniversalTime().ToString('o');loaded=$cbLoaded};if($null -ne $cbDiagnostic){$cbObservation.diagnostic=$cbDiagnostic};$evidence.execution.cbLoadedObservations += $cbObservation;if($cbLoaded){break};if((Get-Date)-lt $cbReadyDeadline -and (Get-Date)-lt $overallDeadline){Start-Sleep -Milliseconds 500}}while((Get-Date)-lt $cbReadyDeadline -and (Get-Date)-lt $overallDeadline);if(-not $cbLoaded){throw "Crystal Ball DevKit 在 readiness deadline 内未完成加载：$($evidence.execution.cbLoadedObservations.Count) 次返回 false。"}
  $workbook=Invoke-ComRetry{$excel.Workbooks.Open($resolvedWorkbook,0,$true)};if(-not [bool](Invoke-ComRetry{$workbook.ReadOnly})){throw '源工作簿未以只读模式打开。'};$evidence.source.workbookReadOnly=$true;$sourceSheet=Invoke-ComRetry{$workbook.Worksheets.Item($SheetName)};Invoke-ComRetry{$sourceSheet.Activate()}
  foreach($pref in @(@(1,$Trials,$null),@(4,$true,$null),@(7,2,$null),@(8,500,$null),@(28,$true,$null),@(31,$Seed,$null),@(40,$false,$null),@(47,$false,$null),@(49,$true,$null),@(51,$false,$null))){[void](Invoke-DevKitMacro $excel $devKitName 'RunPrefsND' $pref)};$evidence.execution.extractCommands += [ordered]@{name='store-assumption-values';index=49;value=$true};[void](Invoke-DevKitMacro $excel $devKitName 'ResetND');[void](Invoke-DevKitMacro $excel $devKitName 'RunRun')
  $deadline=(Get-Date).AddSeconds($TimeoutSeconds);$completed=0;do{Start-Sleep -Milliseconds 500;$completed=[int](Invoke-DevKitMacro $excel $devKitName 'GetForeStat' @($ForecastReference,1))}while($completed -lt $Trials -and (Get-Date) -lt $deadline);$evidence.execution.completedTrials=$completed;if($completed -ne $Trials){throw "Oracle 试验未在 ${TimeoutSeconds} 秒内完成：$completed/$Trials。"}
  foreach($command in @(@(2,1,$true,'trial-values'),@(2,2,$false,'statistics-disabled'),@(2,3,$false,'percentiles-disabled'),@(2,4,$false,'chart-bins-disabled'),@(3,1,$null,'all-forecasts'),@(6,1,$null,'all-assumptions'),@(8,$true,$null,'include-cell-location'),@(9,$true,$null,'include-labels'),@(10,$false,$null,'auto-format-disabled'),@(11,$ExtractionSheetName,$null,'sheet-name'),@(13,1,$null,'new-workbook'))){[void](Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @($command[0],$command[1],$command[2]));$evidence.execution.extractCommands += [ordered]@{index=$command[0];value=$command[1];value2=$command[2];name=$command[3]}}
  $before=[int](Invoke-ComRetry{$excel.Workbooks.Count});[void](Invoke-DevKitMacro $excel $devKitName 'ExtractDataND' @(1,$null,$null));$extractDeadline=(Get-Date).AddSeconds($TimeoutSeconds);do{Start-Sleep -Milliseconds 300;$after=[int](Invoke-ComRetry{$excel.Workbooks.Count})}while($after -le $before -and (Get-Date) -lt $extractDeadline);if($after -le $before){throw '公开 ExtractDataND 未创建独立派生工作簿。'};$extractionWorkbook=Invoke-ComRetry{$excel.ActiveWorkbook};$extractionName=[string](Invoke-ComRetry{$extractionWorkbook.Name});if([string]::IsNullOrWhiteSpace($extractionName) -or $extractionName -in @([string](Invoke-ComRetry{$workbook.Name}),$devKitName)){throw 'ExtractDataND 激活的工作簿不是独立派生工作簿。'};Wait-TrialTableReady -Workbook $extractionWorkbook;$extractionSheet=Invoke-ComRetry{$extractionWorkbook.Worksheets.Item(1)};$table=Find-TrialTable -Sheet $extractionSheet
  $evidence.status='completed';$evidence.extraction=[ordered]@{workbookName=$extractionName;worksheet=$ExtractionSheetName;workbookSaved=$false;publicDataType='Trial Values';table=$table};$evidence.diagnostics += '仅使用公开 Trial Values 提取；未读取或解释任何私有 Oracle payload。'
} catch { $evidence.status='blocked';$evidence.diagnostics += $_.Exception.ToString() } finally {
  if($null -ne $extractionWorkbook){try{Invoke-ComRetry{$extractionWorkbook.Close($false)} 10}catch{$evidence.status='blocked';$evidence.diagnostics += "派生工作簿关闭失败：$($_.Exception.Message)"}}
  if($null -ne $workbook){try{Invoke-ComRetry{$workbook.Close($false)} 10}catch{$evidence.status='blocked';$evidence.diagnostics += "源工作簿关闭失败：$($_.Exception.Message)"}}
  try {$sourceHashAfter=(Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash;$evidence.source.workbookSha256After=$sourceHashAfter;$evidence.source.sourceWorkbookModified=-not [string]::Equals($sourceHashBefore,$sourceHashAfter,[StringComparison]::OrdinalIgnoreCase);if($evidence.source.sourceWorkbookModified){$evidence.status='blocked';$evidence.diagnostics += '源工作簿关闭后 SHA-256 发生变化，拒绝该证据。'}}catch{$evidence.status='blocked';$evidence.diagnostics += "源工作簿关闭后无法复核 SHA-256：$($_.Exception.Message)"}
  if($null -ne $devKit){try{Invoke-ComRetry{$devKit.Close($false)} 10}catch{$evidence.status='blocked';$evidence.diagnostics += "DevKit 关闭失败：$($_.Exception.Message)"}}
  if($null -ne $excel){$evidence.cleanup.quitRequested=$true;try{Invoke-ComRetry{$excel.Quit()} 10}catch{$evidence.status='blocked';$evidence.diagnostics += "Excel Quit 失败：$($_.Exception.Message)"}}
  foreach($object in @($sourceSheet,$extractionSheet,$extractionWorkbook,$workbook,$devKit,$excel)){try{Release-ComObject $object}catch{$evidence.diagnostics += "COM 释放失败：$($_.Exception.Message)"}};[GC]::Collect();[GC]::WaitForPendingFinalizers()
  if($excelProcessId -gt 0 -and $excelStartTicks -gt 0){$exited=$false;$waitDeadline=(Get-Date).AddSeconds(10);do{$remaining=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue;if($null -eq $remaining){$exited=$true;break};Start-Sleep -Milliseconds 250}while((Get-Date)-lt $waitDeadline);if(-not $exited){$remaining=Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue;if($null -eq $remaining){$exited=$true}else{$ticks=0;try{$ticks=$remaining.StartTime.ToUniversalTime().Ticks}catch{$evidence.status='blocked';$evidence.diagnostics += "无法读取残留进程身份，拒绝终止：$($_.Exception.Message)"};if([string]::Equals([string]$remaining.ProcessName,'EXCEL',[StringComparison]::OrdinalIgnoreCase) -and $ticks -eq $excelStartTicks){try{Stop-Process -Id ([int]$excelProcessId) -Force -ErrorAction Stop;$evidence.cleanup.forcedTermination=$true}catch{$evidence.status='blocked';$evidence.diagnostics += "精确隔离进程终止失败：$($_.Exception.Message)"};$exited=$null -eq (Get-Process -Id ([int]$excelProcessId) -ErrorAction SilentlyContinue)}else{$evidence.status='blocked';$evidence.diagnostics += "残留进程身份不匹配，拒绝终止：PID $excelProcessId。"}}};$evidence.cleanup.processExited=[bool]$exited;if(-not $evidence.cleanup.processExited){$evidence.status='blocked';$evidence.diagnostics += '隔离 Excel 进程未确认退出，拒绝完成证据。'}}
  $evidence.execution.durationMs=[int][Math]::Round(((Get-Date)-$startedAt).TotalMilliseconds)
}
$evidence | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath $resolvedOutput -Encoding UTF8
Write-Output ($evidence | ConvertTo-Json -Depth 6)
