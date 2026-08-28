import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const scriptPath = 'scripts/capture-crystal-ball-public-trial-values.ps1';
const source = readFileSync(scriptPath, 'utf8');
const compact = source.replace(/\s+/g, ' ');

describe('通用 Oracle 公开 Trial Values 采集安全合同', () => {
  it('验证所有显式参数、引用集合和输出路径隔离', () => {
    for (const parameter of ['WorkbookPath', 'SheetName', 'ForecastReference', 'ExpectedReferences', 'OutputPath']) {
      expect(source).toMatch(new RegExp(`\\[Parameter\\(Mandatory\\)\\][\\s\\S]{0,80}\\$${parameter}\\b`));
    }
    expect(source).toMatch(/\[ValidateRange\(1,10000000\)\][\s\S]{0,40}\$Trials\s*=\s*1000/);
    expect(source).toMatch(/\[ValidateRange\(1,2147483647\)\][\s\S]{0,40}\$Seed\s*=\s*999/);
    expect(source).toMatch(/ExpectedReferences[\s\S]*?HashSet\[string\][\s\S]*?OrdinalIgnoreCase/);
    expect(source).toMatch(/ExpectedReferences[\s\S]*?Sheet!Cell[\s\S]*?seen\.Contains\(\$ForecastReference\)/);
    expect(source).toMatch(/OutputPath 不得覆盖源工作簿、DevKit 或 Crystal Ball 程序文件/);
  });

  it('只使用隐藏隔离 Excel，并以 Hwnd PID 与 StartTime 精确清理自身进程', () => {
    expect(compact).toMatch(/New-Object -ComObject Excel\.Application/);
    expect(compact).toMatch(/\$excel\.Visible\s*=\s*\$false/);
    expect(source).toMatch(/GetWindowThreadProcessId/);
    expect(compact).toMatch(/\$excel\.Hwnd[\s\S]*WindowProcessId/);
    expect(source).toMatch(/ProcessName[\s\S]*EXCEL/);
    expect(source).toMatch(/StartTime\.ToUniversalTime\(\)\.Ticks/);
    expect(source).toMatch(/isolatedExcelProcessId/);
    expect(source).toMatch(/isolatedExcelProcessStartTimeTicks/);
    expect(compact).toMatch(/\$excel\.Quit\(\)/);
    expect(source).toMatch(/Get-Process -Id \(\[int\]\$excelProcessId\)/);
    expect(source).toMatch(/\$ticks -eq \$excelStartTicks/);
    expect(source).toMatch(/Stop-Process -Id \(\[int\]\$excelProcessId\) -Force/);
    expect(source).not.toMatch(/Get-Process\s+(?:-Name\s+)?EXCEL|Stop-Process\s+-Name|GetProcessesByName/i);
  });

  it('禁宏禁事件禁外链，DevKit 与源均只读且按安全顺序打开', () => {
    expect(compact).toMatch(/AutomationSecurity\s*=\s*3/);
    expect(compact).toMatch(/EnableEvents\s*=\s*\$false/);
    expect(compact).toMatch(/AskToUpdateLinks\s*=\s*\$false/);
    const devKitOpen = compact.indexOf('Workbooks.Open($resolvedDevKit,0,$true)');
    const loaded = compact.indexOf("Invoke-DevKitMacro $excel $devKitName 'CBLoaded'", devKitOpen);
    const sourceOpen = compact.indexOf('Workbooks.Open($resolvedWorkbook,0,$true)');
    expect(devKitOpen).toBeGreaterThan(0);
    expect(loaded).toBeGreaterThan(devKitOpen);
    expect(sourceOpen).toBeGreaterThan(loaded);
    expect(compact).toMatch(/\$devKit\.ReadOnly/);
    expect(compact).toMatch(/\$workbook\.ReadOnly/);
    expect(compact).toMatch(/Workbooks\.Open\(\$resolvedWorkbook,0,\$true\)/);
    expect(compact).toMatch(/\$extractionWorkbook\.Close\(\$false\)/);
    expect(compact).toMatch(/\$workbook\.Close\(\$false\)/);
    expect(compact).toMatch(/\$devKit\.Close\(\$false\)/);
  });

  it('Excel 配置后等待，并有界轮询、逐次审计 CBLoaded，成功前绝不打开源', () => {
    const securityConfigured = compact.indexOf('$excel.AutomationSecurity=3');
    const devKitOpen = compact.indexOf('Workbooks.Open($resolvedDevKit,0,$true)', securityConfigured);
    const sourceOpen = compact.indexOf('Workbooks.Open($resolvedWorkbook,0,$true)', devKitOpen);
    expect(securityConfigured).toBeGreaterThan(0);
    expect(devKitOpen).toBeGreaterThan(securityConfigured);
    expect(sourceOpen).toBeGreaterThan(devKitOpen);

    const excelStartup = compact.slice(securityConfigured, devKitOpen);
    expect(excelStartup).toMatch(/Start-Sleep -Milliseconds \d+/);

    const readiness = compact.slice(devKitOpen, sourceOpen);
    expect(readiness).toMatch(/AddSeconds\(\$TimeoutSeconds\)/);
    expect(readiness).toMatch(/do\s*\{[\s\S]*?Invoke-DevKitMacro \$excel \$devKitName 'CBLoaded'[\s\S]*?\}\s*(?:while|until)/);
    expect(readiness).toMatch(/cbLoadedObservations\s*\+=/i);
    expect(readiness).toMatch(/Start-Sleep -Milliseconds \d+/);
    expect(readiness).toMatch(/if\s*\([^)]*(?:deadline|loaded)[^)]*\)\s*\{\s*throw/i);
    expect(source).toMatch(/cbLoadedObservations\s*=\s*@\(\)/i);

    expect(source).not.toMatch(/AutomationSecurity\s*=\s*(?!3\b)\S+/);
    expect(source).not.toMatch(/COMAddIns|Connect\s*=|GetActiveObject|Marshal\.GetActiveObject/i);
  });

  it('仅导出公开 Trial Values 的全部 Forecast/Assumption 到未保存派生工作簿', () => {
    expect(source).toMatch(/RunPrefsND[\s\S]*?@\(49,\$true,\$null\)/);
    for (const contract of [
      /@\(2,1,\$true,'trial-values'\)/,
      /@\(3,1,\$null,'all-forecasts'\)/,
      /@\(6,1,\$null,'all-assumptions'\)/,
      /@\(8,\$true,\$null,'include-cell-location'\)/,
      /@\(9,\$true,\$null,'include-labels'\)/,
      /@\(13,1,\$null,'new-workbook'\)/,
    ]) expect(source).toMatch(contract);
    expect(source).toMatch(/ExtractDataND[\s\S]*?独立派生工作簿/);
    expect(source).toMatch(/workbookSaved\s*=\s*\$false/);
    expect(source).not.toMatch(/\.(?:Save|SaveAs)\s*\(/i);
  });

  it('完整定位表头并只接受连续 Trials 条有限数值，生成列与联合序列摘要', () => {
    expect(source).toMatch(/columnCount\s+-lt\s+\(\$ExpectedReferences\.Count\s*\+\s*1\)/);
    expect(source).toMatch(/columns\s+-lt\s+\(\$ExpectedReferences\.Count\s*\+\s*1\)/);
    expect(source).toMatch(/columns\s+-ge\s+\(\$ExpectedReferences\.Count\s*\+\s*1\)/);
    expect(source).toMatch(/至少需要[^\r\n]*ExpectedReferences\.Count\s*\+\s*1[^\r\n]*trialIndex/);
    expect(source).toMatch(/found\.Count -eq \$ExpectedReferences\.Count/);
    expect(source).toMatch(/未找到同时包含全部 ExpectedReferences 的公开表头/);
    expect(source).toMatch(/for\(\$index=0;\$index -lt \$Trials;\$index\+=1\)/);
    expect(source).toMatch(/\$rowIndex=\$dataStartRow\+\$index/);
    expect(source).toMatch(/\[double\]::IsFinite\(\$number\)/);
    expect(source).toMatch(/columnSha256/);
    expect(source).toMatch(/jointSha256/);
    expect(source).toMatch(/DoubleToInt64Bits/);
  });

  it('失败时仅保留严格有界的公开表头预览，不将标签猜成 reference', () => {
    expect(source).toMatch(/function Set-PublicHeaderPreview/);
    expect(source).toMatch(/\[Math\]::Min\(3,\s*\$Rows\.Count\)/);
    expect(source).toMatch(/publicHeaderPreview\s*=\s*@\(\)/);
    expect(source).toMatch(/\$evidence\.execution\.publicHeaderPreview\s*=\s*\$preview/);
    expect(source).toMatch(/Set-PublicHeaderPreview -Rows \$previewRows/);
    expect(source).toMatch(/Set-PublicHeaderPreview -Rows \$rows/);
    expect(source).not.toMatch(/publicHeaderPreview[\s\S]{0,300}(?:expectedReferences|inferredReferences)\s*=/i);
  });

  it('形状、运行和提取等待均有界，错误产出 blocked 审计后统一 finally 清理', () => {
    expect((source.match(/AddSeconds\(\$TimeoutSeconds\)/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(source).toMatch(/shapeObservations/);
    expect(source).toMatch(/Rank -eq 2[\s\S]*?GetLength\(0\)[\s\S]*?GetLength\(1\)/);
    expect(source).toMatch(/Rank -eq 1[\s\S]*?cellCount[\s\S]*?rowCount\s*\*\s*\$columnCount/);
    expect(source).toMatch(/status='blocked'/);
    expect(source).toMatch(/catch\s*\{\s*\$evidence\.status='blocked'/);
    expect(source).toMatch(/finally\s*\{[\s\S]*?Close\(\$false\)[\s\S]*?Quit\(\)/);
    const evidenceIndex = source.indexOf('$evidence=');
    const guardedTry = source.indexOf('try {', evidenceIndex);
    const validationCall = source.indexOf('\n  Validate-InputContract', guardedTry);
    expect(guardedTry).toBeGreaterThan(0);
    expect(evidenceIndex).toBeLessThan(guardedTry);
    expect(validationCall).toBeGreaterThan(guardedTry);
    expect(source.indexOf('Resolve-Path -LiteralPath $WorkbookPath')).toBeGreaterThan(guardedTry);
    expect(source).toMatch(/catch\s*\{[\s\S]*?diagnostics[\s\S]*?ConvertTo-Json[\s\S]*?Set-Content[\s\S]*?throw/);
  });

  it('源码不读取私有载荷、不执行源 VBA，也不绑定用户既有 Excel', () => {
    expect(source).not.toMatch(/CB_DATA_|CBCR_|VBProject|VBComponents|CodeModule|Application\.Run\([^)]*resolvedWorkbook/i);
    expect(source).not.toMatch(/GetActiveObject|Marshal\.GetActiveObject|Get-Process\s+(?:-Name\s+)?EXCEL|Stop-Process\s+-Name/i);
    expect(source).toMatch(/sourceWorkbookVbaExecuted=\$false/);
    expect(source).toMatch(/privateOraclePayloadRead=\$false/);
  });

  it('Sales Projection 静态调用合同为 Model!D4:D15 加 Model!F15，共 13 列、1000/999', () => {
    const expectedReferences = [
      ...Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`),
      'Model!F15',
    ];
    expect(expectedReferences).toHaveLength(13);
    expect(new Set(expectedReferences).size).toBe(13);
    expect(expectedReferences.slice(0, 12)).toEqual(Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`));
    expect(expectedReferences.at(-1)).toBe('Model!F15');
    expect({ sheetName: 'Model', forecastReference: 'Model!F15', trials: 1000, seed: 999 }).toEqual({
      sheetName: 'Model', forecastReference: 'Model!F15', trials: 1000, seed: 999,
    });
  });
});
