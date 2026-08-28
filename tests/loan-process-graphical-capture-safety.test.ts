import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('scripts/capture-crystal-ball-graphical-reference.ps1', 'utf8');
const compact = source.replace(/\s+/g, ' ');

describe('Loan Process Oracle 图形通用捕获安全合同', () => {
  it('ExampleKey/EvidenceKey 支持 loan-process 且保持 cell-phone 默认不变', () => {
    const validateSets = source.match(/\[ValidateSet\([^)]*\)\]\s*\r?\n\s*\[string\]\$(?:ExampleKey|EvidenceKey)/g) ?? [];
    expect(validateSets).toHaveLength(2);
    validateSets.forEach((contract) => expect(contract).toMatch(/['"]loan-process['"]/));
    expect(source).toMatch(/\$ExampleKey\s*=\s*'cell-phone'/);
    expect(source).toMatch(/if\s*\(\s*\$EvidenceKey\s*-ne\s*\$ExampleKey\s*\)\s*\{\s*throw[^}]*拒绝交叉写入/i);
  });

  it('Loan 定义绑定标准工作簿/C26/独立证据身份与输出目录', () => {
    expect(source).toMatch(/'loan-process'\s*=\s*\[ordered\]@\{[\s\S]*?workbookPath\s*=\s*'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Loan Process\.xlsx'[\s\S]*?forecastReference\s*=\s*'Model!C26'[\s\S]*?evidencePrefix\s*=\s*'EX-LOAN-PROCESS-GFX'[\s\S]*?artifactSlug\s*=\s*'loan-process'[\s\S]*?extractionPrefix\s*=\s*'LoanProcess'/i);
    expect(source).toMatch(/crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-graphical-reference-\$suffix\.json/);
    expect(source).toMatch(/crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-native-charts\/\$runDirectory/);
    expect(source).toMatch(/BaselinePath[^\r\n]*crystal-ball-\$\(\$exampleDefinition\.artifactSlug\)-graphical-reference-a\.json/);
  });

  it('保留1000/999/Monte Carlo/same/below/50 bins 与 baseline/repeat 谱系', () => {
    expect(source).toMatch(/\[int\]\$Trials\s*=\s*1000/);
    expect(source).toMatch(/\[int\]\$Seed\s*=\s*999/);
    expect(source).toMatch(/\[string\]\$PercentileDirection\s*=\s*'below'/);
    expect(source).toMatch(/\[int\]\$ChartBins\s*=\s*50/);
    expect(source).toMatch(/samplingMethod='monte-carlo';percentileDirection=\$PercentileDirection/);
    expect(source).toMatch(/useSameRandomNumbers=\$true/);
    expect(source).toMatch(/\[ValidateSet\('baseline','repeat'\)\]/);
    expect(source).toMatch(/\$CaptureRole -eq 'repeat'[\s\S]*?\$RepeatOf/);
    expect(source).toMatch(/repeatOf=if\(\$CaptureRole -eq 'repeat'\)\{\$RepeatOf\}/);
  });

  it('仅使用隔离 Excel，只读禁宏禁外链，不保存/不读私有载荷并精确清理 PID+StartTime', () => {
    expect(compact).toMatch(/New-Object -ComObject Excel\.Application/);
    expect(compact).toMatch(/AutomationSecurity=3/);
    expect(compact).toMatch(/EnableEvents=\$false/);
    expect(compact).toMatch(/AskToUpdateLinks=\$false/);
    expect(compact).toMatch(/Workbooks\.Open\(\$resolvedWorkbook,0,\$true\)/);
    expect(compact).toMatch(/\$workbook\.ReadOnly/);
    expect(source).toMatch(/GetWindowThreadProcessId/);
    expect(source).toMatch(/StartTime\.ToUniversalTime\(\)\.Ticks/);
    expect(source).toMatch(/\$startTicks -eq \$excelProcessStartTimeTicks/);
    expect(source).toMatch(/Stop-Process -Id \(\[int\]\$excelProcessId\) -Force/);
    expect(source).toMatch(/\$fullExtractionWorkbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$displayedExtractionWorkbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$workbook\.Close\(\$false\)/);
    expect(source).toMatch(/\$devKit\.Close\(\$false\)/);
    expect(source).toMatch(/\$excel\.Quit\(\)/);
    expect(source).not.toMatch(/\$(?:workbook|devKit|fullExtractionWorkbook|displayedExtractionWorkbook)\.Save(?:As)?\s*\(|VBProject|VBComponents|CodeModule|CB_DATA_|CBCR_/i);
    expect(source).not.toMatch(/Get-Process\s+(?:-Name\s+)?EXCEL|Stop-Process\s+-Name|GetActiveObject/i);
  });
});
