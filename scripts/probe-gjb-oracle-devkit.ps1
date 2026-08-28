[CmdletBinding()]
param(
  [Parameter(Mandatory)] [ValidateScript({ Test-Path -LiteralPath $_ -PathType Leaf })] [string]$WorkbookPath,
  [Parameter()] [string]$OutputPath = 'artifacts/gjb5000b-oracle-devkit-probe.json'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$resolvedWorkbook = (Resolve-Path -LiteralPath $WorkbookPath).Path
$resolvedOutput = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path (Get-Location) $OutputPath)) }
$outputDirectory = Split-Path -Parent $resolvedOutput
if (-not (Test-Path -LiteralPath $outputDirectory)) { New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null }

function Release-ComObject { param([object]$Value) if ($null -ne $Value -and [Runtime.InteropServices.Marshal]::IsComObject($Value)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($Value) } }
function Invoke-ComRetry { param([scriptblock]$Action, [int]$RetrySeconds = 90) $deadline=(Get-Date).AddSeconds($RetrySeconds); do { try { return & $Action } catch { if ($_.Exception.HResult -notin @(-2147418111,-2147417846) -or (Get-Date) -ge $deadline) { throw }; Start-Sleep -Milliseconds 300 } } while ($true) }

$excel=$null; $workbook=$null; $devKit=$null; $sheet=$null; $setup=$null; $runtime=$null; $managedSetup=$null; $managedRuntime=$null
$startedAt=(Get-Date).ToUniversalTime()
$probe=[ordered]@{
  schemaVersion='1.0.0'; evidenceType='gjb5000b-oracle-public-devkit-probe'; status='blocked';
  capturedAt=$startedAt.ToString('o'); source=[ordered]@{ workbookPath=$resolvedWorkbook; workbookSha256=(Get-FileHash -LiteralPath $resolvedWorkbook -Algorithm SHA256).Hash; disposableDerivedWorkbook=$true; sourceWorkbookModified=$false; sourceWorkbookVbaExecuted=$false; privatePayloadPersisted=$false; automationSecurity=3; externalLinksUpdated=$false };
  definitions=@(); diagnostics=@();
}
try {
  $cbRoot='C:\Program Files\Oracle\Crystal Ball'; $devKitPath=Join-Path $cbRoot 'CBDevKit.xla'; $dll=Join-Path $cbRoot 'Bin\CBCOMDevKit.dll'
  if (-not (Test-Path -LiteralPath $devKitPath -PathType Leaf)) { throw "未找到 DevKit：$devKitPath" }
  if (-not (Test-Path -LiteralPath $dll -PathType Leaf)) { throw "未找到 CBCOMDevKit：$dll" }
  $excel=New-Object -ComObject Excel.Application
  Start-Sleep -Seconds 5
  Invoke-ComRetry { $excel.Visible=$false }; Invoke-ComRetry { $excel.DisplayAlerts=$false }; Invoke-ComRetry { $excel.AskToUpdateLinks=$false }; Invoke-ComRetry { $excel.EnableEvents=$false }; Invoke-ComRetry { $excel.AutomationSecurity=3 }
  $devKit=Invoke-ComRetry { $excel.Workbooks.Open((Resolve-Path -LiteralPath $devKitPath).Path,0,$true) }
  if (-not [bool](Invoke-ComRetry { $devKit.ReadOnly })) { throw 'DevKit 未以只读模式打开。' }
  $devKitName = [string](Invoke-ComRetry { $devKit.Name })
  $loadedRaw = Invoke-ComRetry { $excel.Run("'$devKitName'!CBLoaded") }
  $loaded = [bool]$loadedRaw
  $probe.diagnostics += "DevKitName=$devKitName; CBLoadedRaw=$loadedRaw; CBLoadedBool=$loaded"
  if (-not $loaded) { throw 'Crystal Ball DevKit 未完成加载。' }
  Add-Type -Path $dll
  $managedSetup=[Decisioneering.CB.CBCOMDevKit.Simulation.SimSetup]::new(); $managedSetup.ThrowErrors=$true
  $managedRuntime=[Decisioneering.CB.CBCOMDevKit.Simulation.SimRuntime]::new(); $managedRuntime.ThrowErrors=$true
  $probe.diagnostics += 'CBCOMDevKit SimSetup/SimRuntime 构造成功。'
  $workbook=Invoke-ComRetry { $excel.Workbooks.Open($resolvedWorkbook,0,$false) }
  if ([bool](Invoke-ComRetry { $workbook.ReadOnly })) { throw '临时衍生工作簿未能以可写内存态打开。' }
  $sheet=Invoke-ComRetry { $workbook.Worksheets.Item('项目策划模拟') }; Invoke-ComRetry { $sheet.Activate() }
  foreach($item in @(
    @{Address='C5';Name='需求评审有效缺陷数';Mean=18.0;Sd=3.0},
    @{Address='C6';Name='配置项发现缺陷数';Mean=24.0;Sd=4.8},
    @{Address='C7';Name='三方测试发现缺陷数';Mean=12.0;Sd=2.4}
  )) {
    $range=Invoke-ComRetry { $sheet.Range($item.Address) }; Invoke-ComRetry { $range.Select() }
    $macro = "'$($devKit.Name)'!DefineAssumND"
    $macroResult = Invoke-ComRetry { $excel.Run($macro,0,$item.Mean,$item.Sd,$null,$null,$null,$null,$false) }
    $probe.definitions += [ordered]@{ kind='assumption'; address=$item.Address; name=$item.Name; distribution='Normal'; mean=$item.Mean; standardDeviation=$item.Sd; macroResult=[string]$macroResult }
    Release-ComObject $range
  }
  foreach($item in @(
    @{Address='C13';Name='需求评审缺陷密度'},
    @{Address='C14';Name='配置项缺陷密度'},
    @{Address='C15';Name='三方测试缺陷密度'}
  )) {
    $range=Invoke-ComRetry { $sheet.Range($item.Address) }; Invoke-ComRetry { $range.Select() }
    $macro = "'$($devKit.Name)'!DefineForeND"
    $macroResult = Invoke-ComRetry { $excel.Run($macro,$item.Name,'',$false,$false,0,$null,$null,$null) }
    $probe.definitions += [ordered]@{ kind='forecast'; address=$item.Address; name=$item.Name; macroResult=[string]$macroResult }
    Release-ComObject $range
  }
  $probe.status='defined'; $probe.diagnostics += '公开 SimSetup.DefineAssumption/DefineForecast 在隔离衍生工作簿内存态完成；尚未运行模拟。'
} catch {
  $probe.status='blocked'; $probe.diagnostics += $_.Exception.ToString()
} finally {
  if ($null -ne $workbook) { try { $workbook.Close($false) } catch {} }
  if ($null -ne $devKit) { try { $devKit.Close($false) } catch {} }
  if ($null -ne $excel) { try { $excel.Quit() } catch {} }
  foreach($obj in @($managedRuntime,$managedSetup,$sheet,$workbook,$devKit,$excel)) { Release-ComObject $obj }
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
$probe | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $resolvedOutput -Encoding UTF8
Write-Output ($probe | ConvertTo-Json -Depth 12)
