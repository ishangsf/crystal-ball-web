import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const scriptPath = 'scripts/capture-cell-phone-public-trial-inputs.ps1';
const artifactPath = 'artifacts/crystal-ball-public-trial-inputs-cell-phone.json';
const script = readFileSync(scriptPath, 'utf8');

describe('Cell Phone 公开 Trial Values 捕获脚本安全合同', () => {
  it('仅通过公开 RunPrefsND/ExtractDataND 配置保存并提取假设与预测逐试验值', () => {
    expect(script).toContain("$expectedReferences = @('Model!D11','Model!D12','Model!D15')");
    expect(script).toContain("runPreference='RunPrefsNDTypes.cbRunSaveAssumptionValues=49'");
    expect(script).toMatch(/foreach\(\$pref in @\([^\n]+@\(49,\$true,\$null\)[^\n]+\)\)\{\[void\]\(Invoke-DevKitMacro \$excel \$devKitName 'RunPrefsND' \$pref\)\}/);
    for (const contract of [
      /@\(2,1,\$true,'trial-values'\)/,
      /@\(2,2,\$false,'statistics-disabled'\)/,
      /@\(2,3,\$false,'percentiles-disabled'\)/,
      /@\(2,4,\$false,'chart-bins-disabled'\)/,
      /@\(3,1,\$null,'all-forecasts'\)/,
      /@\(6,1,\$null,'all-assumptions'\)/,
      /@\(8,\$true,\$null,'include-cell-location'\)/,
      /@\(9,\$true,\$null,'include-labels'\)/,
      /@\(10,\$false,\$null,'auto-format-disabled'\)/,
      /@\(11,'CellPhonePublicTrialValues',\$null,'sheet-name'\)/,
      /@\(13,1,\$null,'new-workbook'\)/,
      /ExtractDataND' @\(1,\$null,\$null\)/,
    ]) expect(script).toMatch(contract);
    expect(script).not.toMatch(/GetAssumData|SaveAs\s*\(/i);
    expect(script.match(/CB_DATA_/g)).toHaveLength(1);
    expect(script).toMatch(/未读取或解释 CB_DATA_\/CB_\* 私有载荷/);
  });

  it('源与 DevKit 只读、禁宏禁外链且源和派生工作簿均不保存', () => {
    expect(script).toMatch(/AutomationSecurity=3/);
    expect(script).toMatch(/DisplayAlerts=\$false/);
    expect(script).toMatch(/AskToUpdateLinks=\$false/);
    expect(script).toMatch(/EnableEvents=\$false/);
    expect(script).toMatch(/Workbooks\.Open\([^\n]+,0,\$true\)/g);
    expect(script).toMatch(/if\(-not \[bool\]\(Invoke-ComRetry\{\$workbook\.ReadOnly\}\)\)\{throw '源工作簿未以只读模式打开。'\}/);
    expect(script).toMatch(/\$extractionWorkbook\.Close\(\$false\)/);
    expect(script).toMatch(/\$workbook\.Close\(\$false\)/);
    expect(script).toMatch(/\$devKit\.Close\(\$false\)/);
    expect(script).toContain('sourceWorkbookSaved=$false');
    expect(script).toContain('sourceWorkbookVbaExecuted=$false');
    expect(script).toContain('privateOraclePayloadRead=$false');
  });

  it('运行与提取均有截止时间，1000 行必须是 D11/D12/D15 有限数值', () => {
    expect(script).toMatch(/\[ValidateRange\(30,1800\)\]/);
    expect(script.match(/AddSeconds\(\$TimeoutSeconds\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(script).toMatch(/\$completed -lt \$Trials -and \(Get-Date\) -lt \$deadline/);
    expect(script).toMatch(/\$after -le \$before -and \(Get-Date\) -lt \$extractDeadline/);
    expect(script).toMatch(/\$dataStartRow=-1/);
    expect(script).toMatch(/candidateIsNumeric/);
    expect(script).toMatch(/for\(\$index=0;\$index -lt \$Trials;\$index\+=1\)/);
    expect(script).toMatch(/\$rowIndex=\$dataStartRow\+\$index/);
    expect(script).toMatch(/\[double\]::IsFinite\(\$number\)/);
    expect(script).toMatch(/trialIndex=\$index/);
    expect(script).toMatch(/连续数据不足|不是连续数值|无法转换为数值/);
    expect(script).toContain('Trial Values 未找到同时包含 Model!D11、Model!D12、Model!D15 的公开表头。');
  });

  it('ExtractDataND 后有界等待工作表二维矩阵就绪并审计最后观测状态', () => {
    expect(script).toMatch(/function Wait-TrialTableReady/);
    expect(script).toMatch(/AddSeconds\(\$TimeoutSeconds\)/);
    expect(script).toMatch(/\.Rank -eq 2/);
    expect(script).toMatch(/\$last(?:Observed)?Shape/i);
    expect(script).toMatch(/Release-ComObject \$probeUsed;Release-ComObject \$probeSheet/);
    expect(script).toMatch(/while\([^\n]+\(Get-Date\)[^\n]+\$deadline/);
    expect(script).toMatch(/TimeoutSeconds[^\n]+(?:最后观测|last observed)/i);
  });

  it('仅在 UsedRange 形状与元素总数一致时安全接受 rank1 扁平矩阵', () => {
    const readinessStart = script.indexOf('function Wait-TrialTableReady');
    const readiness = script.slice(readinessStart, script.indexOf('\nEnsure-NativeType', readinessStart));
    const parserStart = script.indexOf('function Find-TrialTable');
    const parser = script.slice(parserStart, script.indexOf('function Wait-TrialTableReady', parserStart));

    const noEnumerateStart = script.indexOf('function Invoke-ComRetryNoEnumerate');
    const noEnumerate = script.slice(noEnumerateStart, script.indexOf('function Release-ComObject', noEnumerateStart));
    expect(noEnumerate).toMatch(/\.InvokeReturnAsIs\(\)/);
    expect(noEnumerate).toMatch(/return ,\$[A-Za-z]+/);

    expect(readiness).toMatch(/\.Rows\.Count\}/);
    expect(readiness).toMatch(/\.Columns\.Count\}/);
    expect(readiness).toMatch(/Invoke-ComRetryNoEnumerate\{,\$[^}]+\.Value2\}/);
    expect(readiness).toMatch(/rank -eq 2[^\n]+GetLength\(0\) -eq [^\n]+GetLength\(1\) -eq/i);
    expect(readiness).toMatch(/rank -eq 1[^\n]+cellCount -eq \(\[int64\][^\n]+\*[^\n]+\)/i);
    expect(readiness).toMatch(/rank=.*rows=.*columns=.*cellCount=/i);
    expect(readiness.match(/Release-ComObject/g)?.length).toBeGreaterThanOrEqual(2);

    expect(parser).toMatch(/\.Rows\.Count\}/);
    expect(parser).toMatch(/\.Columns\.Count\}/);
    expect(parser).toMatch(/Invoke-ComRetryNoEnumerate\{,\$[^}]+\.Value2\}/);
    expect(parser).toMatch(/Invoke-ComRetryNoEnumerate\{,\$[^}]+\.Formula\}/);
    expect(parser).toMatch(/Rank -eq 2[^\n]+GetLength\(0\) -ne [^\n]+GetLength\(1\) -ne/i);
    expect(parser).toMatch(/Rank -eq 1[^\n]+cellCount -ne \(\[int64\][^\n]+\*[^\n]+\)/i);
    expect(parser).toMatch(/Convert-MatrixRows[^\n]+ExpectedColumnCount/);
    expect(parser).toMatch(/扁平数组无法按二维矩阵还原|扁平数组元素数[^\n]+不一致/);
    expect(parser.match(/Release-ComObject/g)?.length).toBeGreaterThanOrEqual(1);
  });

  it('只清理由 Excel Hwnd 绑定且 StartTime 复核一致的精确隔离 PID', () => {
    expect(script).toMatch(/GetWindowThreadProcessId/);
    expect(script).toMatch(/\$excelProcessId=\[uint32\]\[CellPhoneTrialExtract\.NativeMethods\]::WindowProcessId\(\$hwnd\)/);
    expect(script).toMatch(/\$excelStartTicks=\$owned\.StartTime\.ToUniversalTime\(\)\.Ticks/);
    expect(script).toMatch(/\$ticks -eq \$excelStartTicks/);
    expect(script).toMatch(/Stop-Process -Id \(\[int\]\$excelProcessId\) -Force/);
    expect(script).not.toMatch(/Stop-Process\s+-Name|Get-Process\s+EXCEL/i);
    expect(script).toMatch(/残留进程身份不匹配，拒绝终止/);
  });
});

describe.skipIf(!existsSync(artifactPath))('Cell Phone 公开 Trial Values artifact', () => {
  it('完成证据必须包含精确来源、1000 个有限 D11/D12/D15 行及安全清理', () => {
    const evidence = JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
    expect(evidence).toMatchObject({
      status: 'completed',
      source: { workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false, sourceWorkbookSaved: false, sourceWorkbookVbaExecuted: false, privateOraclePayloadRead: false },
      runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true },
      cleanup: { quitRequested: true, processExited: true },
      extraction: { workbookSaved: false, publicDataType: 'Trial Values', table: { status: 'completed' } },
    });
    const trials = evidence.extraction.table.trials as Array<Record<string, number>>;
    expect(evidence.extraction.table).toMatchObject({
      rowCount: 1003,
      columnCount: 4,
      headerRowOffset: 1,
      dataStartRowOffset: 3,
      headerRowCount: 2,
    });
    expect(evidence.extraction.table.headerPreview.length).toBeLessThanOrEqual(3);
    expect(trials).toHaveLength(1000);
    trials.forEach((row, index) => {
      expect(row.trialIndex).toBe(index);
      expect(['Model!D11', 'Model!D12', 'Model!D15'].every((reference) => Number.isFinite(row[reference]))).toBe(true);
    });
  });

  it('公开输入逐行公式重放与既有 Oracle D15 序列 1000/1000 精确一致', () => {
    const evidence = JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
    const reference = JSON.parse(readFileSync('artifacts/crystal-ball-reference-cell-phone.json', 'utf8')) as { trialValues: number[] };
    const trials = evidence.extraction.table.trials as Array<Record<string, number>>;
    expect(reference.trialValues).toHaveLength(1000);
    trials.forEach((row, index) => {
      const minutes = row['Model!D11']!;
      const rate = row['Model!D12']!;
      const replayed = minutes <= 400
        ? 35 + minutes * rate * 0.08 - 39.99
        : 35 + minutes * rate * 0.08 - (39.99 + 0.4 * (minutes - 400));
      expect(Object.is(replayed, row['Model!D15']), `trial ${index} 公开公式重放`).toBe(true);
      expect(Object.is(row['Model!D15'], reference.trialValues[index]), `trial ${index} Oracle D15 reference`).toBe(true);
    });
  });
});
