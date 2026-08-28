import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const scriptPaths = [
  'capture-crystal-ball-reference.ps1',
  'query-crystal-ball-objects.ps1',
  'query-crystal-ball-public-assumptions.ps1',
] as const;
const gjbOracleComparisonScript = 'run-gjb5000b-oracle-comparison.ps1';
const graphicalReferenceScript = 'capture-crystal-ball-graphical-reference.ps1';
const publicCorrelationScript = 'query-crystal-ball-public-correlations.ps1';

function readScript(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../scripts/${name}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
}

function stripPowerShellComments(source: string): string {
  return source
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/g, '$1'))
    .join('\n');
}

function stripPowerShellStrings(source: string): string {
  return source
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:`.|[^"])*"/g, '""');
}

function displayedRangeCapture(source: string, entireChartRange: boolean) {
  const markerPattern = new RegExp(`\\[ordered\\]@\\{index=28;value=\\$${entireChartRange};value2=\\$null;name='[^']+'\\}`);
  const marker = markerPattern.exec(source);
  expect(marker, `ExtractDataND index 28=${entireChartRange}`).not.toBeNull();
  const commandBlockStart = source.lastIndexOf('foreach ($command in @(', marker!.index);
  expect(commandBlockStart).toBeGreaterThanOrEqual(0);
  const beforeMarker = source.slice(commandBlockStart, marker!.index);
  const sheetName = /\[ordered\]@\{index=11;value='([^']+)';value2=\$null;name='sheet-name'\}/.exec(beforeMarker)?.[1];
  expect(sheetName, `ExtractDataND index 28=${entireChartRange} sheet`).toBeDefined();

  const afterMarker = source.slice(marker!.index);
  const workbookMatch = /\$([A-Za-z][A-Za-z0-9]*Workbook)\s*=\s*Invoke-ComRetry\s*\{\s*\$excel\.ActiveWorkbook\s*\}/.exec(afterMarker);
  expect(workbookMatch, `ExtractDataND index 28=${entireChartRange} workbook`).not.toBeNull();
  const workbookVariable = workbookMatch![1]!;
  const assignmentOffset = marker!.index + workbookMatch!.index;
  const closeOffset = source.indexOf(`$${workbookVariable}.Close($false)`, assignmentOffset);
  expect(closeOffset, `$${workbookVariable} closes without save`).toBeGreaterThan(assignmentOffset);
  return { markerOffset: marker!.index, sheetName, workbookVariable, assignmentOffset, closeOffset };
}

describe('Oracle DevKit 只读脚本安全边界', () => {
  it('Sales Projection 公开 correlation probe 在隔离隐藏 Excel 中只读执行并于任何失败后闭合清理', () => {
    const source = readScript(publicCorrelationScript);
    const executable = stripPowerShellStrings(stripPowerShellComments(source));
    expect(source).toMatch(/\$ErrorActionPreference\s*=\s*'Stop'/);
    expect(source).toMatch(/New-Object\s+-ComObject\s+Excel\.Application/i);
    expect(source).toMatch(/\$excel\.Visible\s*=\s*\$false/);
    expect(source).toMatch(/\$excel\.DisplayAlerts\s*=\s*\$false/);
    expect(source).toMatch(/\$excel\.AskToUpdateLinks\s*=\s*\$false/);
    expect(source).toMatch(/\$excel\.EnableEvents\s*=\s*\$false/);
    expect(source).toMatch(/\$excel\.AutomationSecurity\s*=\s*3/);
    expect(source).toMatch(/Workbooks\.Open\(\$resolvedDevKitWorkbookPath,\s*0,\s*\$true\)/);
    expect(source).toMatch(/Workbooks\.Open\(\$resolvedWorkbookPath,\s*0,\s*\$true\)/);
    expect(source).toMatch(/\$devKitWorkbook\.ReadOnly/);
    expect(source).toMatch(/\$sourceWorkbook\.ReadOnly/);
    expect(source).toMatch(/if\s*\(-not\s+\$loaded\)\s*\{\s*throw/);
    expect(source).toMatch(/if\s*\(\$null\s+-eq\s+\$method\)\s*\{\s*throw/);
    expect(source).toMatch(/if\s*\(\$null\s+-eq\s+\$enumMethod\)\s*\{\s*throw/);
    expect(source).toMatch(/finally\s*\{/);
    expect(source).toMatch(/\$sourceWorkbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$devKitWorkbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$excel\.Quit\(\)/);
    expect(source).not.toMatch(/\$(?:sourceWorkbook|devKitWorkbook)\.(?:Save|SaveAs)\s*\(/i);
    expect(executable).not.toMatch(/EnableEvents\s*=\s*\$true/i);
    expect(executable).not.toMatch(/AutomationSecurity\s*=\s*(?:0|1|2)\b/i);
    expect(executable).not.toMatch(/VBProject|VBComponents|CB_DATA_|CBCR_|_XLL\.CB\./i);
    expect(source).toMatch(/sourceWorkbookWritten\s*=\s*\$false/);
    expect(source).toMatch(/privatePayloadRead\s*=\s*\$false/);
    expect(source).toMatch(/privatePayloadInterpreted\s*=\s*\$false/);
  });

  it('COM busy 仅对三种已知 HRESULT 做有界重试，未知错误或 120 秒截止后立即抛出', () => {
    const source = readScript(gjbOracleComparisonScript);
    const start = source.indexOf('function Invoke-ComRetry');
    const end = source.indexOf('\nfunction ', start + 1);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const retry = source.slice(start, end);

    expect(retry).toMatch(/\[int\]\$RetrySeconds\s*=\s*120/i);
    expect(retry).toMatch(/\$deadline\s*=\s*\(Get-Date\)\.AddSeconds\(\$RetrySeconds\)/i);
    expect(retry.match(/\.AddSeconds\s*\(/gi) ?? []).toHaveLength(1);

    const busyValues = /\.HResult\s+-notin\s+@\(([^)]*)\)/i.exec(retry)?.[1]
      ?.split(',')
      .map((value) => Number(value.trim()));
    expect(busyValues).toEqual([-2147418111, -2147417846, -2146777998]);
    expect(retry).toMatch(/if\s*\(\s*\$_\.Exception\.HResult\s+-notin\s+@\([^)]*\)\s+-or\s+\(Get-Date\)\s+-ge\s+\$deadline\s*\)\s*\{\s*throw\s*\}/i);
    expect(retry).toMatch(/Start-Sleep\s+-Milliseconds\s+[1-9]\d*/i);
    expect(retry.indexOf('$deadline=')).toBeLessThan(retry.indexOf('do {'));
  });

  it('清理只允许在 Quit、COM 释放和有界等待后终止 PID 与 StartTime 均匹配的隔离 Excel 进程', () => {
    const source = readScript(gjbOracleComparisonScript);
    const executable = stripPowerShellStrings(stripPowerShellComments(source));

    expect(executable).not.toMatch(/Get-Process\s+(?:-Name\s+)?(?:EXCEL|Excel)(?:\s|$)/i);
    expect(executable).not.toMatch(/Stop-Process\s+-Name\b/i);
    expect(source).not.toMatch(/Stop-Process\s+(?:-Name\s+)?['"]?EXCEL['"]?(?:\s|$)/i);
    expect(executable.match(/Stop-Process\s+-Id\s+\(\[int\]\$excelProcessId\)/gi) ?? []).toHaveLength(1);

    expect(source).toMatch(/\$excelHwnd\s*=\s*\[IntPtr\]\s*\(Invoke-ComRetry\s*\{\s*\$excel\.(?:Hwnd|HWND)\s*\}\s*\)/i);
    expect(source).toMatch(/\$excelProcessId\s*=\s*\[[^\]]+\]::WindowProcessId\(\$excelHwnd\)/i);
    expect(source).toMatch(/Get-Process\s+-Id\s+\(\[int\]\$excelProcessId\)\s+-ErrorAction\s+Stop/i);
    expect(source).toMatch(/\$excelProcessStartTimeUtc\s*=\s*\$ownedExcelProcess\.StartTime\.ToUniversalTime\(\)/i);
    expect(source).toMatch(/\$excelProcessStartTimeTicks\s*=\s*\$excelProcessStartTimeUtc\.Ticks/i);

    for (const field of [
      'isolatedExcelProcessId',
      'isolatedExcelProcessStartTime',
      'quitRequested',
      'forcedTermination',
      'processExited',
    ]) {
      expect(source).toMatch(new RegExp(`cleanup[^\\r\\n]*${field}|cleanup\\.${field}`, 'i'));
    }
    expect(source).toMatch(/cleanup\.isolatedExcelProcessId\s*=\s*\[int\]\$excelProcessId/i);
    expect(source).toMatch(/cleanup\.isolatedExcelProcessStartTime\s*=\s*\$excelProcessStartTimeUtc\.ToString\('o'\)/i);

    const finallyStart = source.lastIndexOf('}finally {');
    const quit = source.indexOf('$excel.Quit()', finallyStart);
    const release = source.indexOf('Release-ComObject $obj', finallyStart);
    const collect = source.indexOf('[GC]::Collect()', finallyStart);
    const waitDeadline = source.indexOf('$waitDeadline=', finallyStart);
    const stop = source.indexOf('Stop-Process -Id ([int]$excelProcessId)', finallyStart);
    expect(finallyStart).toBeGreaterThanOrEqual(0);
    expect(quit).toBeGreaterThan(finallyStart);
    expect(release).toBeGreaterThan(quit);
    expect(collect).toBeGreaterThan(release);
    expect(waitDeadline).toBeGreaterThan(collect);
    expect(stop).toBeGreaterThan(waitDeadline);

    const cleanup = source.slice(finallyStart);
    expect(cleanup).toMatch(/\$waitDeadline\s*=\s*\(Get-Date\)\.AddSeconds\([1-9]\d*\)/i);
    expect(cleanup).toMatch(/while\s*\(\s*\(Get-Date\)\s+-lt\s+\$waitDeadline\s*\)/i);
    expect(cleanup).toMatch(/\$remainingProcess\s*=\s*Get-Process\s+-Id\s+\(\[int\]\$excelProcessId\)/i);
    expect(cleanup).toMatch(/\$remainingStartTicks\s*=\s*\$remainingProcess\.StartTime\.ToUniversalTime\(\)\.Ticks/i);
    expect(cleanup).toMatch(/if\s*\(\s*\[string\]::Equals\(\$remainingName\s*,\s*'EXCEL'[^)]*\)\s+-and\s+\$remainingStartTicks\s+-eq\s+\$excelProcessStartTimeTicks\s*\)\s*\{[\s\S]*?Stop-Process\s+-Id\s+\(\[int\]\$excelProcessId\)[\s\S]*?cleanup\.forcedTermination\s*=\s*\$true[\s\S]*?\}\s*else\s*\{[\s\S]*?拒绝终止/i);
    expect(cleanup).toMatch(/cleanup\.quitRequested\s*=\s*\$true[\s\S]*?\$excel\.Quit\(\)/i);
    expect(cleanup).toMatch(/cleanup\.processExited\s*=\s*\[bool\]\$processExited/i);
  });

  it('所有采集脚本禁用源工作簿事件和 VBA，并以只读方式加载', () => {
    for (const name of scriptPaths) {
      const source = readScript(name);
      expect(source).toMatch(/EnableEvents\s*=\s*\$false/);
      expect(source).toMatch(/AutomationSecurity\s*=\s*3/);
      expect(source).toMatch(/Workbooks\.Open\(\$resolvedDevKitPath,\s*0,\s*\$true\)/);
      expect(source).toMatch(/\.ReadOnly\s*\}\)/);
      expect(source).toMatch(/\$script:DevKitWorkbookName\s*=\s*\[string\]/);
      expect(source).toMatch(/Workbooks\.Open\(\$resolvedWorkbookPath,\s*0,\s*\$true\)/);
      expect(source).toMatch(/\$workbook\.ReadOnly/);
    }
  });

  it('CBLoaded 及公开宏调用均发生在 DevKit 只读打开之后、源工作簿打开之前', () => {
    for (const name of scriptPaths) {
      const source = readScript(name);
      const devKitOpen = source.indexOf('Workbooks.Open($resolvedDevKitPath, 0, $true)');
      const loaded = source.indexOf("-Macro 'CBLoaded'");
      const sourceOpen = source.indexOf('Workbooks.Open($resolvedWorkbookPath, 0, $true)');
      expect(devKitOpen).toBeGreaterThanOrEqual(0);
      expect(loaded).toBeGreaterThan(devKitOpen);
      expect(sourceOpen).toBeGreaterThan(loaded);
    }
  });

  it('脚本不包含私有载荷读取或解释代码', () => {
    for (const name of scriptPaths) {
      const executable = stripPowerShellStrings(stripPowerShellComments(readScript(name)));
      expect(executable).not.toMatch(/CB_DATA_|CBCR_|_XLL\.CB\./i);
      expect(executable).not.toMatch(/(?:GetName|Worksheet|Range|Cells|ZipFile|XmlDocument).*?(?:CB_DATA_|CBCR_)/is);
      expect(executable).not.toMatch(/(?:CB_DATA_|CBCR_).*?(?:GetName|Worksheet|Range|Cells|ZipFile|XmlDocument)/is);
      expect(executable).not.toMatch(/EnableEvents\s*=\s*\$true/i);
      expect(executable).not.toMatch(/AutomationSecurity\s*=\s*(?:0|1|2)\b/i);
    }
  });

  it('GJB Trial Matrix 只在 CaptureTrialMatrix 分支启用 RunPrefsND 49，并提取到新工作簿后不保存', () => {
    const source = readScript(gjbOracleComparisonScript);
    const captureMarker = 'if ($CaptureTrialMatrix) {';
    const captureStart = source.indexOf(captureMarker);
    expect(captureStart).toBeGreaterThanOrEqual(0);
    const setup = source.slice(0, captureStart);
    const captureBranch = source.slice(captureStart);

    const runPrefs49 = /(?:RunPrefsND[\s\S]{0,240}@\(49\s*,|@\(49\s*,[\s\S]{0,240}RunPrefsND)/i;
    expect(setup).not.toMatch(runPrefs49);
    expect(captureBranch).toMatch(runPrefs49);
    expect(captureBranch).toMatch(/@\(49\s*,\s*(?:\$true|\[bool\]\$CaptureTrialMatrix)/i);
    expect(captureBranch).toMatch(/index=2;value=1;value2=\$true;name='trial-values-enabled'/);
    expect(captureBranch).toMatch(/index=3;value=1;value2=\$null;name='all-forecasts'/);
    expect(captureBranch).toMatch(/index=6;value=1;value2=\$null;name='all-assumptions'/);
    expect(captureBranch).toMatch(/index=13;value=1;value2=\$null;name='new-workbook'/);
    expect(captureBranch).toMatch(/ExtractDataND/);
    expect(captureBranch).toMatch(/trialExtractionWorkbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$workbook\.Close\(\$false\)/);
  });

  it('GJB 图形采集将 full-range 与 displayed-range 提取到不同工作簿/工作表，全部关闭且不保存', () => {
    const source = readScript(gjbOracleComparisonScript);
    const fullRange = displayedRangeCapture(source, true);
    const displayedRange = displayedRangeCapture(source, false);

    expect(fullRange.sheetName).not.toBe(displayedRange.sheetName);
    expect(fullRange.workbookVariable).not.toBe(displayedRange.workbookVariable);
    expect(fullRange.assignmentOffset).not.toBe(displayedRange.assignmentOffset);
    expect(fullRange.closeOffset).toBeGreaterThan(fullRange.assignmentOffset);
    expect(displayedRange.closeOffset).toBeGreaterThan(displayedRange.assignmentOffset);
    for (const workbookVariable of [fullRange.workbookVariable, displayedRange.workbookVariable]) {
      const closeWithoutSave = source.match(new RegExp(`\\$${workbookVariable}\\.Close\\(\\$false\\)`, 'g')) ?? [];
      expect(closeWithoutSave, `$${workbookVariable} normal/finally close`).toHaveLength(2);
      expect(source).not.toMatch(new RegExp(`\\$${workbookVariable}\\.(?:Save|SaveAs)\\s*\\(`, 'i'));
    }

    expect(source).toMatch(/index=28;value=\$true;value2=\$null;name='entire-chart-range'/);
    expect(source).toMatch(/index=28;value=\$false;value2=\$null;name='[^']+'/);
    expect(source).toMatch(/disposableDerivedWorkbook=\$true/);
    expect(source).toMatch(/sourceWorkbookModified=\$false/);
    expect(source).toMatch(/sourceWorkbookVbaExecuted=\$false/);
    expect(source).toMatch(/sourceWorkbookSaved=\$false/);
    expect(source).toMatch(/\$workbook\.Close\(\$false\)/);
    expect(source).not.toMatch(/\$workbook\.(?:Save|SaveAs)\s*\(/i);
  });

  it('GJB 双图形采集继续禁用事件、VBA 与低安全级别，不接触私有载荷', () => {
    const source = readScript(gjbOracleComparisonScript);
    const executable = stripPowerShellStrings(stripPowerShellComments(source));
    expect(source).toMatch(/EnableEvents=\$false/);
    expect(source).toMatch(/AutomationSecurity=3/);
    expect(source).toMatch(/runUserMacros=\$false/);
    expect(source).toMatch(/sourceWorkbookVbaExecuted=\$false/);
    expect(executable).not.toMatch(/EnableEvents\s*=\s*\$true/i);
    expect(executable).not.toMatch(/AutomationSecurity\s*=\s*(?:0|1|2)\b/i);
    expect(executable).not.toMatch(/VBProject|VBComponents|CB_DATA_|CBCR_|_XLL\.CB\./i);
  });

  it('GJB Forecast 定义只传 Oracle 11.1 支持的四个必需参数', () => {
    const source = readScript(gjbOracleComparisonScript);
    expect(source).toContain("'DefineForeND' @($item.name,'',$false,$false)");
    expect(source).not.toMatch(/'DefineForeND'\s+@\([^\r\n]*\$null/);
  });

  it('GJB graphical-only skip 保持默认逐试验兼容，仅跳过 GetForeData 且与 Trial Matrix 明确互斥', () => {
    const source = readScript(gjbOracleComparisonScript);
    expect(source).toMatch(/\[Parameter\(\)\]\s*\[switch\]\$SkipForecastTrialValues(?:\s*=\s*\$false)?\s*[,\r\n]/);
    expect(source).not.toMatch(/\[switch\]\$SkipForecastTrialValues\s*=\s*\$true/);

    expect(source).toMatch(/skipForecastTrialValues=\[bool\]\$SkipForecastTrialValues/);
    const getForeDataPattern = /Invoke-DevKitMacro\s+\$excel\s+\$devKitName\s+'GetForeData'/g;
    const getForeDataCalls = [...source.matchAll(getForeDataPattern)];
    expect(getForeDataCalls).toHaveLength(1);
    const getForeDataOffset = getForeDataCalls[0]!.index;
    const loopOffset = source.lastIndexOf('foreach($i in 1..$Trials)', getForeDataOffset);
    expect(loopOffset).toBeGreaterThanOrEqual(0);
    const negativeGuardOffset = source.lastIndexOf('if (-not $SkipForecastTrialValues) {', getForeDataOffset);
    const positiveGuardOffset = source.lastIndexOf('if ($SkipForecastTrialValues) {', getForeDataOffset);
    if (negativeGuardOffset >= 0 && negativeGuardOffset > positiveGuardOffset) {
      expect(negativeGuardOffset).toBeLessThan(loopOffset);
    } else {
      expect(positiveGuardOffset).toBeGreaterThanOrEqual(0);
      const defaultElseOffset = source.indexOf('} else {', positiveGuardOffset);
      expect(defaultElseOffset).toBeGreaterThan(positiveGuardOffset);
      expect(defaultElseOffset).toBeLessThan(loopOffset);
    }
    const withoutTrialValueLoop = source.slice(0, getForeDataOffset)
      + source.slice(getForeDataOffset + getForeDataCalls[0]![0].length);
    expect(withoutTrialValueLoop).not.toMatch(/Invoke-DevKitMacro\s+\$excel\s+\$devKitName\s+'GetForeData'/);

    // Graphical-only fast capture must still wait through Statistics, retain
    // public Statistics/Percentiles, and execute both independent range exports.
    expect(withoutTrialValueLoop).toMatch(/Invoke-DevKitMacro\s+\$excel\s+\$devKitName\s+'GetForeStat'/);
    expect(withoutTrialValueLoop).toMatch(/Invoke-DevKitMacro\s+\$excel\s+\$devKitName\s+'GetForePercent'/);
    displayedRangeCapture(withoutTrialValueLoop, true);
    displayedRangeCapture(withoutTrialValueLoop, false);

    const incompatibleGuard = /if\s*\(\s*(?:\$SkipForecastTrialValues\s+-and\s+\$CaptureTrialMatrix|\$CaptureTrialMatrix\s+-and\s+\$SkipForecastTrialValues)\s*\)\s*\{([\s\S]*?)\}/i.exec(source);
    expect(incompatibleGuard, 'SkipForecastTrialValues + CaptureTrialMatrix guard').not.toBeNull();
    expect(incompatibleGuard![1]).toMatch(/throw|\$SkipForecastTrialValues\s*=\s*\$false/i);
  });

  it('GJB 截图只允许隔离进程的真实 Forecast 窗口经 PrintWindow 离屏捕获，失败时闭合且绝不回退整屏', () => {
    const source = readScript(gjbOracleComparisonScript);
    expect(source).not.toMatch(/Capture-PrimaryScreen|PrimaryScreen|Screen\]::AllScreens|CopyFromScreen|SetForegroundWindow|GetForegroundWindow/i);
    expect(source).toMatch(/EnumWindows|FindWindow/i);
    expect(source).toMatch(/GetWindowText(?:Length)?/i);
    expect(source).toMatch(/GetWindowRect/i);
    expect(source).toMatch(/GetWindowThreadProcessId/i);
    expect(source).toMatch(/DllImport\("user32\.dll"\)[^\r\n]*PrintWindow/i);
    expect(source).toMatch(/\.GetHdc\s*\(\s*\)/i);
    expect(source).toMatch(/PrintWindow\(\s*\$handle\s*,\s*\$hdc\s*,\s*2\s*\)/i);
    expect(source).toMatch(/if\s*\(\s*-not\s+\$[A-Za-z][A-Za-z0-9_.]*::PrintWindow\([^)]*\)\s*\)\s*\{\s*throw/i);
    expect(source).toMatch(/finally\s*\{[^}]*ReleaseHdc/is);
    expect(source).toMatch(/Forecast|预测/i);
    expect(source).toMatch(/windowTitle|WindowTitle/i);
    expect(source).toMatch(/(?:width|pixelWidth)\s*=\s*[^\r\n]*(?:Right[^\r\n]*Left|Width)/i);
    expect(source).toMatch(/(?:height|pixelHeight)\s*=\s*[^\r\n]*(?:Bottom[^\r\n]*Top|Height)/i);
    expect(source).toMatch(/if\s*\([^)]*(?:width|pixelWidth)[^)]*-le\s*0[^)]*\)|if\s*\([^)]*(?:height|pixelHeight)[^)]*-le\s*0[^)]*\)/i);
    expect(source).toMatch(/savedImage\.Width\s+-ne\s+\$width\s+-or\s+\$savedImage\.Height\s+-ne\s+\$height[^\r\n]*throw/i);
    expect(source).toMatch(/throw[^\r\n]*(?:Forecast|预测|窗口)/i);

    expect(source.match(/\$capture\s*=\s*Capture-OracleForecastWindow\s+-Path\s+\$screenshotPath/g) ?? [])
      .toHaveLength(2);
    for (const field of ['captureMode', 'captureApi', 'windowTitle', 'bounds', 'dpi', 'pixelWidth', 'pixelHeight']) {
      expect(source.match(new RegExp(`${field}=\\$capture\\.${field}`, 'gi')) ?? [], `screenshot evidence.${field}`)
        .toHaveLength(2);
    }
    expect(source).toMatch(/captureMode\s*=\s*'oracle-forecast-window-print-window'/i);
    expect(source).toMatch(/captureApi\s*=\s*'PrintWindow\/PW_RENDERFULLCONTENT'/i);

    // A title match is insufficient: the window must belong to the isolated
    // Excel COM instance created by this capture run.
    expect(source).toMatch(/\$excel\.(?:Hwnd|HWND)/i);
    expect(source).toMatch(/\$excelHwnd\s*=\s*\[IntPtr\][^\r\n]*\$excel\.(?:Hwnd|HWND)/i);
    expect(source).toMatch(/\$excelProcessId\s*=\s*\[[^\]]+\]::WindowProcessId\(\$excelHwnd\)/i);
    expect(source).toMatch(/Capture-OracleForecastWindow\s*\{[\s\S]{0,500}ExpectedProcessId/i);
    expect(source).toMatch(/FindForecastWindow\([^)]*ExpectedProcessId[^)]*\)/i);
    expect(source).toMatch(/(?:processId|windowProcessId)[^\r\n]*(?:-ne|!=)[^\r\n]*ExpectedProcessId/i);
    expect(source.match(/Capture-OracleForecastWindow\s+-Path\s+\$screenshotPath\s+-ExpectedProcessId\s+\$[A-Za-z][A-Za-z0-9]*/gi) ?? [])
      .toHaveLength(2);
    expect(source.match(/processId=\$capture\.processId/gi) ?? []).toHaveLength(2);
  });

  it('图形采集按 ExampleKey 隔离五个 Oracle 示例的预测、证据 ID 和输出路径', () => {
    const source = readScript(graphicalReferenceScript);
    const executable = stripPowerShellStrings(stripPowerShellComments(source));

    expect(source).toMatch(/\[string\]\$ExampleKey/);
    expect(source.match(/ValidateSet\([^)]*cell-phone[^)]*sales-projection[^)]*roi-irr[^)]*inventory-weeks[^)]*critical-path-start-fs[^)]*\)/gi) ?? []).toHaveLength(2);
    expect(source).toMatch(/\$ExampleKey\s*=\s*'cell-phone'/i);
    expect(source).toMatch(/\[string\]\$ForecastReference/);
    expect(source).toMatch(/cell-phone[\s\S]*?Model!D15/i);
    expect(source).toMatch(/sales-projection[\s\S]*?Model!F15/i);
    expect(source).toMatch(/roi-irr[\s\S]*?Return on Investment\.xlsx[\s\S]*?ROI Model!D15/i);
    expect(source).toMatch(/inventory-weeks[\s\S]*?Inventory System\.xlsx[\s\S]*?Model!P6/i);
    expect(source).toMatch(/critical-path-start-fs[\s\S]*?Critical Path\.xlsx[\s\S]*?Model!U4/i);
    expect(source).toMatch(/if\s*\(\s*\[string\]::IsNullOrWhiteSpace\(\$ForecastReference\)\s*\)[\s\S]*?ForecastReference/i);

    // Example identity must drive every artifact namespace. A Sales capture
    // may never silently reuse Cell Phone evidence IDs, extraction sheets,
    // screenshot directories, or output defaults.
    expect(source).toMatch(/evidenceId="\$\(\$exampleDefinition\.evidencePrefix\)-/i);
    expect(source).toMatch(/NativeChartDirectory\s*=\s*"artifacts\/crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-native-charts/i);
    expect(source).toMatch(/SheetName\s+"\$\(\$exampleDefinition\.extractionPrefix\)(?:FullRange|DisplayedRange)"/i);
    expect(source).toMatch(/OutputPath\s*=\s*"artifacts\/crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-graphical-reference-/i);
    expect(source).toMatch(/'sales-projection'\s*=\s*\[ordered\]@\{[\s\S]*?forecastReference\s*=\s*'Model!F15'[\s\S]*?artifactSlug\s*=\s*'sales-projection'[\s\S]*?extractionPrefix\s*=\s*'SalesProjection'/i);
    expect(source).toMatch(/'roi-irr'\s*=\s*\[ordered\]@\{[\s\S]*?workbookPath\s*=\s*'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Return on Investment\.xlsx'[\s\S]*?forecastReference\s*=\s*'ROI Model!D15'[\s\S]*?evidencePrefix\s*=\s*'EX-ROI-IRR-GFX'[\s\S]*?artifactSlug\s*=\s*'roi-irr'[\s\S]*?extractionPrefix\s*=\s*'RoiIrr'/i);
    expect(source).toMatch(/'inventory-weeks'\s*=\s*\[ordered\]@\{[\s\S]*?workbookPath\s*=\s*'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Inventory System\.xlsx'[\s\S]*?forecastReference\s*=\s*'Model!P6'[\s\S]*?evidencePrefix\s*=\s*'EX-INVENTORY-WEEKS-GFX'[\s\S]*?artifactSlug\s*=\s*'inventory-weeks'[\s\S]*?extractionPrefix\s*=\s*'InventoryWeeks'/i);
    expect(source).toMatch(/'critical-path-start-fs'\s*=\s*\[ordered\]@\{[\s\S]*?workbookPath\s*=\s*'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Critical Path\.xlsx'[\s\S]*?forecastReference\s*=\s*'Model!U4'[\s\S]*?evidencePrefix\s*=\s*'EX-CRITICAL-PATH-START-FS-GFX'[\s\S]*?artifactSlug\s*=\s*'critical-path-start-fs'[\s\S]*?extractionPrefix\s*=\s*'CriticalPathStartFs'/i);

    // Defaults stay derived from the selected identity, so ROI output/native
    // paths cannot overwrite any other example namespace.
    expect(source).toMatch(/OutputPath\s*=\s*"artifacts\/crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-graphical-reference-\$suffix\.json"/i);
    expect(source).toMatch(/NativeChartDirectory\s*=\s*"artifacts\/crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-native-charts\/\$runDirectory"/i);
    expect(source).toMatch(/BaselinePath\s*=\s*"artifacts\/crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-graphical-reference-a\.json"/i);
    expect(source).toMatch(/if\s*\(\s*\$EvidenceKey\s*-ne\s*\$ExampleKey\s*\)\s*\{\s*throw/i);

    expect(source).toMatch(/Workbooks\.Open\(\$resolvedWorkbook,\s*0,\s*\$true\)/);
    expect(source).toMatch(/if\s*\(\s*-not\s+\[bool\]\(Invoke-ComRetry\{\$workbook\.ReadOnly\}\)\s*\)\s*\{\s*throw/i);
    expect(source).toMatch(/AutomationSecurity\s*=\s*3/);
    expect(source).toMatch(/AskToUpdateLinks\s*=\s*\$false/);
    expect(source).toMatch(/EnableEvents\s*=\s*\$false/);
    expect(source).toMatch(/sourceWorkbookSaved\s*=\s*\$false/);
    expect(source).toMatch(/extractionWorkbookSaved\s*=\s*\$false/);
    expect(source).toMatch(/\$workbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$fullExtractionWorkbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$displayedExtractionWorkbook\.Close\(\$false\)/);
    expect(executable).not.toMatch(/VBProject|VBComponents|CB_DATA_|CBCR_|_XLL\.CB\.|privatePayload(?:Read|Interpreted)\s*=\s*\$true/i);

    // Existing exact-PID/StartTime cleanup remains mandatory after
    // generalization; no ExampleKey may select a broader Excel cleanup path.
    expect(source).toMatch(/\$excelProcessId\s*=\s*\[[^\]]+\]::WindowProcessId\(\$excelHwnd\)/i);
    expect(source).toMatch(/\$(?:remainingStartTicks|startTicks)\s*=\s*\$(?:remainingProcess|remaining)\.StartTime\.ToUniversalTime\(\)\.Ticks/i);
    expect(executable).not.toMatch(/Stop-Process\s+-Name|Get-Process\s+(?:-Name\s+)?EXCEL/i);
  });

  it('泛化图形提取以 Value2 Rank/shape 为权威解析多 Forecast，拒绝 COM wrapper 聚合计数', () => {
    const source = readScript(graphicalReferenceScript);
    const start = source.indexOf('function Read-ChartExtraction');
    const end = source.indexOf('\nfunction ', start + 1);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const extraction = source.slice(start, end);

    expect(extraction).not.toMatch(/\$used\.(?:Rows|Columns)\.Count/i);
    expect(extraction).toMatch(/\$expectedRows\s*=\s*32\s*\+\s*\$ChartBins/i);
    expect(extraction).toMatch(/\$values\s+-is\s+\[Array\]\s+-and\s+\$values\.Rank\s+-eq\s*2[\s\S]*?\$rowCount\s*=\s*\$values\.GetLength\(0\)[\s\S]*?\$columnCount\s*=\s*\$values\.GetLength\(1\)/i);
    expect(extraction).toMatch(/\$values\s+-is\s+\[Array\]\s+-and\s+\$values\.Rank\s+-eq\s*1[\s\S]*?\$cellCount\s*=\s*\[int\]\$values\.Count/i);
    expect(extraction).toMatch(/\$cellCount\s*%\s*\$expectedRows\s+-ne\s*0[\s\S]*?throw/i);
    expect(extraction).toMatch(/\$rowCount\s*=\s*\$expectedRows[\s\S]*?\$columnCount\s*=\s*\[int\]\(\$cellCount\s*\/\s*\$expectedRows\)/i);
    expect(extraction).toMatch(/else\s*\{\s*throw[^\r\n]*(?:二维|扁平)矩阵/i);
    expect(extraction).toMatch(/Convert-ComMatrixRows\s+-Values\s+\$values\s+-Formulas\s+\$formulas\s+-ExpectedColumnCount\s+\$columnCount/i);
    expect(extraction).toMatch(/\$rowCount\s+-ne\s*\$expectedRows/i);
    expect(extraction).toMatch(/\$columnCount\s+-lt\s*4/i);
    expect(extraction).toMatch(/\(\$columnCount\s*-\s*1\)\s*%\s*3\s*-ne\s*0/i);

    // Row offset 29 contains one reference cell followed by three columns per
    // forecast. Cell Phone remains 1+3*1=4; Sales may contain 1+3*N.
    expect(extraction).toMatch(/rowOffset\s+-eq\s*29/i);
    expect(extraction).toMatch(/for\s*\(\s*\$columnOffset\s*=\s*1;[\s\S]*?\$columnOffset\s*\+=\s*3\s*\)/i);
    expect(extraction).toMatch(/\[string\]\$header\[\$columnOffset\]\s+-eq\s+\$ForecastReference/i);
    expect(extraction).toMatch(/\$headerColumn\s*=\s*\$columnOffset\s*\+\s*2/i);
    expect(extraction).toMatch(/\$headerColumn\s+-lt\s*0\s+-or\s+\$headerColumn\s+-ge\s+\$columnCount/i);

    expect(extraction).toMatch(/\$null\s+-eq\s+\$cell[^\r\n]*throw/i);
    expect(extraction).toMatch(/-not\s+\[double\]::IsFinite\(\$count\)[\s\S]*?\$count\s+-lt\s*0[\s\S]*?\$count\s+-ne\s+\[math\]::Floor\(\$count\)/i);
    expect(extraction).toMatch(/\$total\s+-gt\s+\$Trials[^\r\n]*throw/i);
    expect(extraction).not.toMatch(/ExpectedColumnCount\s+4|\$columnCount\s+-ne\s*4|x4，实际/i);
    expect(3034 % 82).toBe(0);
    expect(3034 / 82).toBe(37);
    expect((37 - 1) % 3).toBe(0);
  });

  it('Critical Path InvalidParameterValue guard 仅操作隔离进程的精确对话框，并以有界 RunRun watchdog 失败闭合', () => {
    const source = readScript(graphicalReferenceScript);
    const executable = stripPowerShellStrings(stripPowerShellComments(source));
    const start = source.indexOf('function Start-CriticalPathDialogGuard');
    const end = source.indexOf('\nfunction ', start + 1);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const guard = source.slice(start, end);

    expect(guard).toMatch(/if\s*\(\s*\$ExampleKey\s*-ne\s*'critical-path-start-fs'\s*\)\s*\{\s*return/i);
    expect(source).toMatch(/FindCrystalBallDialog\(uint expectedProcessId\)[\s\S]*?WindowProcessId\(hWnd\)==expectedProcessId[\s\S]*?string\.Equals\(WindowTitle\(hWnd\),"Crystal Ball",StringComparison\.Ordinal\)/i);
    expect(source).toMatch(/DialogContainsExactText\(IntPtr hWnd,string expectedText\)[\s\S]*?string\.Equals\(WindowTitle\(child\),expectedText,StringComparison\.Ordinal\)/i);
    expect(source).toMatch(/OwnedExcelIdentity\(uint expectedProcessId,long expectedStartTimeTicks\)[\s\S]*?ProcessName,"EXCEL"[\s\S]*?StartTime\.ToUniversalTime\(\)\.Ticks==expectedStartTimeTicks/i);
    expect(source).toMatch(/if\(!OwnedExcelIdentity\(expectedProcessId,expectedStartTimeTicks\)\)[\s\S]*?identity-mismatch/i);
    expect(source).toMatch(/DialogContainsExactText\(dialog,"InvalidParameterValue"\)[\s\S]*?SendDefaultEnter\(dialog\)/i);
    expect(source).toMatch(/StartCriticalPathDialogGuard\(\$excelProcessId,\s*\$excelProcessStartTimeTicks,\s*\[int\]\(\$TimeoutSeconds \* 1000\)\)/i);
    expect(source).toMatch(/dialogAcknowledgements\s*\+=\s*\[ordered\]@\{text='InvalidParameterValue';count=\$acknowledgementCount;pid=\[int\]\$excelProcessId;action='PostMessage\(VK_RETURN\)'\}/i);
    expect(source).not.toMatch(/\bOK\b|CloseWindow|WM_CLOSE|DestroyWindow|FindWindow\s*\(/i);
    expect(executable).not.toMatch(/Get-Process\s+(?:-Name\s+)?EXCEL|Stop-Process\s+-Name/i);

    // The dialog PID is accepted only after the isolated Excel PID and its
    // StartTime have been captured and rechecked as the same owned process.
    const startTimeCapture = source.indexOf('$excelProcessStartTimeTicks=$excelProcessStartTimeUtc.Ticks');
    const dialogCall = source.indexOf('Start-CriticalPathDialogGuard', startTimeCapture);
    expect(startTimeCapture).toBeGreaterThanOrEqual(0);
    expect(dialogCall).toBeGreaterThan(startTimeCapture);
    expect(source.slice(startTimeCapture, dialogCall)).toMatch(/isolatedExcelProcessStartTimeTicks=\$excelProcessStartTimeTicks/i);

    expect(source).toMatch(/runWatchdog=\[ordered\]@\{enabled=\(\$ExampleKey -eq 'critical-path-start-fs'\)[\s\S]*?timeoutSeconds=\$TimeoutSeconds/i);
    expect(source).toMatch(/Start-CriticalPathDialogGuard[\s\S]*?Invoke-DevKitMacro \$excel \$devKitName 'RunRun'[\s\S]*?Stop-CriticalPathDialogGuard/i);
    expect(source).toMatch(/new Thread\(\(\)=>\{[\s\S]*?stopwatch\.ElapsedMilliseconds<timeoutMilliseconds[\s\S]*?dialogGuardStatus="timeout"/i);
    expect(source).toMatch(/do\{Start-Sleep[\s\S]*?GetForeStat[\s\S]*?\}while\(\$completed -lt \$Trials -and \(Get-Date\) -lt \$runDeadline\)/i);
    expect(source).toMatch(/if\(\$completed -ne \$Trials\)[\s\S]*?runWatchdog\.status='timeout'[\s\S]*?throw/i);
  });
});
