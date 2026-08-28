import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(new URL('../scripts/run-gjb5000b-oracle-comparison.ps1', import.meta.url));
const runAPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-a.json', import.meta.url));
const runBPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-b.json', import.meta.url));
const script = readFileSync(scriptPath, 'utf8').replace(/\r\n/g, '\n');

type OracleCapture = {
  status: string;
  source: {
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
    externalLinksUpdated: boolean;
  };
  runConfiguration: Record<string, unknown>;
  numericEncoding: {
    version: string;
    format: string;
    hexPrefix: string;
    byteOrder: string;
    finiteOnly: boolean;
    fields: Record<string, string>;
  };
  forecasts: Record<string, {
    trialValues: number[];
    numericEncoding: {
      statistics: Record<string, string | null>;
      percentiles: Array<{ level: number; valueHex: string }>;
      trialValues: string[];
    };
  }>;
};

const runA = JSON.parse(readFileSync(runAPath, 'utf8')) as OracleCapture;
const runB = JSON.parse(readFileSync(runBPath, 'utf8')) as OracleCapture;

function functionSource(name: string): string {
  const start = script.indexOf(`function ${name}`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const end = script.indexOf('\nfunction ', start + 1);
  expect(end, name).toBeGreaterThan(start);
  return script.slice(start, end);
}

function stripPowerShellCommentsAndStrings(source: string): string {
  return source
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/g, '$1'))
    .join('\n')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:`.|[^"])*"/g, '""');
}

describe('GJB 5000B Oracle binary64 数值捕获合同', () => {
  it('编码器拒绝非有限/非数值输入，并固定输出 big-endian 0x + 16 位十六进制', () => {
    const encoder = functionSource('Convert-FiniteBinary64Hex');
    expect(encoder).toMatch(/\$null\s+-eq\s+\$Value\s+-or\s+\$Value\s+-is\s+\[bool\][^\n]*throw/);
    expect(encoder).toMatch(/\$number\s*=\s*\[double\]\$Value[^\n]*catch\s*\{\s*throw/);
    expect(encoder).toMatch(/-not\s+\[double\]::IsFinite\(\$number\)[^\n]*throw/);
    expect(encoder).toMatch(/\[BitConverter\]::DoubleToInt64Bits\(\$number\)/);
    expect(encoder).toMatch(/\[BitConverter\]::GetBytes\(\$signedBits\)/);
    expect(encoder).toMatch(/if\s*\(\[BitConverter\]::IsLittleEndian\)\s*\{\s*\[Array\]::Reverse\(\$bytes\)\s*\}/);
    expect(encoder).toMatch(/'\{0:X2\}'\s+-f\s+\$bytes\[\$index\]/);
    expect(encoder).toMatch(/return\s+'0x'\s*\+\s*\(\$hexParts\s+-join\s+''\)/);
  });

  it('Statistics、Percentiles、Forecast trials、Trial Matrix 与两类图形 bins 均发布 binary64 companion 字段', () => {
    expect(script).toMatch(/numericEncoding=\[ordered\]@\{version='binary64-hex-v1';format='IEEE-754 binary64 unsigned 64-bit bit pattern';hexPrefix='0x';byteOrder='big-endian';finiteOnly=\$true/);
    expect(script).toMatch(/forecastStatistics='forecasts\[\*\]\.numericEncoding\.statistics'/);
    expect(script).toMatch(/forecastPercentiles='forecasts\[\*\]\.numericEncoding\.percentiles'/);
    expect(script).toMatch(/forecastTrialValues='forecasts\[\*\]\.numericEncoding\.trialValues'/);
    expect(script).toMatch(/trialMatrix='trialMatrix\.worksheets\[\*\]\.numericEncoding\.rows and trialMatrix\.\*\.valuesBinary64'/);
    expect(script).toMatch(/graphicalBins='graphicalAnalysis\.worksheets\[\*\]\.numericEncoding\.rows'/);

    expect(script).toMatch(/\$statsBinary64\[\$entry\.Key\]=Convert-OptionalBinary64Hex[^\n]*forecasts\[\$\(\$item\.reference\)\]\.statistics/);
    expect(script).toContain('返回非数值状态');
    expect(script).toMatch(/\$percentilesBinary64\+=\[ordered\]@\{level=\$level;valueHex=\(Convert-FiniteBinary64Hex[^\n]*percentiles\[\$level\]/);
    expect(script).toMatch(/\$trialValuesBinary64=@\(for\([^\n]*Convert-FiniteBinary64Hex[^\n]*trialValues\[\$valueIndex\]/);
    expect(script).toMatch(/numericEncoding=\[ordered\]@\{statistics=\$statsBinary64;percentiles=\$percentilesBinary64;trialValues=\$trialValuesBinary64\}/);

    const rowEncoderCalls = script.match(/Convert-NumericRowsBinary64\s+-Rows/g) ?? [];
    expect(rowEncoderCalls).toHaveLength(3);
    expect(script).toMatch(/Convert-NumericRowsBinary64 -Rows \$worksheetRows -Path "graphicalAnalysis\.worksheets\[\$worksheetIndex\]"/);
    expect(script).toMatch(/Convert-NumericRowsBinary64 -Rows \$rows -Path "graphicalAnalysis\.displayedRangeExtraction\.worksheets\[\$worksheetIndex\]"/);
    expect(script).toMatch(/Convert-NumericRowsBinary64 -Rows \$matrixRows -Path "trialMatrix\.worksheets\[\$worksheetIndex\]"/);
    expect(script).toMatch(/\$sequenceBinary64=@\(for\([^\n]*Convert-FiniteBinary64Hex[^\n]*trialMatrix\.\$reference\.values\[\$valueIndex\]/);
    expect(script.match(/valuesBinary64=\$sequenceBinary64/g) ?? []).toHaveLength(2);

    expect(runA.numericEncoding).toEqual({
      version: 'binary64-hex-v1',
      format: 'IEEE-754 binary64 unsigned 64-bit bit pattern',
      hexPrefix: '0x',
      byteOrder: 'big-endian',
      finiteOnly: true,
      fields: {
        forecastStatistics: 'forecasts[*].numericEncoding.statistics',
        forecastPercentiles: 'forecasts[*].numericEncoding.percentiles',
        forecastTrialValues: 'forecasts[*].numericEncoding.trialValues',
        trialMatrix: 'trialMatrix.worksheets[*].numericEncoding.rows and trialMatrix.*.valuesBinary64',
        graphicalBins: 'graphicalAnalysis.worksheets[*].numericEncoding.rows',
      },
    });
    expect(runB.numericEncoding).toEqual(runA.numericEncoding);
    for (const capture of [runA, runB]) {
      for (const forecast of Object.values(capture.forecasts)) {
        expect(forecast.trialValues).toHaveLength(1000);
        expect(forecast.trialValues.every(Number.isFinite)).toBe(true);
        expect(forecast.numericEncoding.trialValues).toHaveLength(1000);
        expect(forecast.numericEncoding.trialValues.every((value) => /^0x[0-9A-F]{16}$/.test(value))).toBe(true);
        expect(forecast.numericEncoding.percentiles.length).toBeGreaterThanOrEqual(5);
        expect(Object.values(forecast.numericEncoding.statistics)
          .filter((value): value is string => value !== null)
          .every((value) => /^0x[0-9A-F]{16}$/.test(value))).toBe(true);
      }
    }
  });

  it('新增编码通道保留源工作簿、VBA、外链和私有载荷的 fail-closed 边界，并允许 mode 等非数值状态显式为空', () => {
    const executable = stripPowerShellCommentsAndStrings(script);
    expect(script).toMatch(/EnableEvents=\$false/);
    expect(script).toMatch(/AutomationSecurity=3/);
    expect(script).toMatch(/runUserMacros=\$false/);
    expect(script).toMatch(/sourceWorkbookModified=\$false/);
    expect(script).toMatch(/sourceWorkbookVbaExecuted=\$false/);
    expect(script).toMatch(/privatePayloadPersisted=\$false/);
    expect(script).toMatch(/externalLinksUpdated=\$false/);
    expect(script).toMatch(/\$workbook\.Close\(\$false\)/);
    expect(script).not.toMatch(/\$workbook\.(?:Save|SaveAs)\s*\(/i);
    expect(executable).not.toMatch(/EnableEvents\s*=\s*\$true/i);
    expect(executable).not.toMatch(/AutomationSecurity\s*=\s*(?:0|1|2)\b/i);
    expect(executable).not.toMatch(/VBProject|VBComponents|CB_DATA_|CBCR_|_XLL\.CB\./i);

    for (const capture of [runA, runB]) {
      expect(capture.status).toBe('completed');
      expect(capture.source).toMatchObject({
        sourceWorkbookModified: false,
        sourceWorkbookVbaExecuted: false,
        privatePayloadPersisted: false,
        automationSecurity: 3,
        externalLinksUpdated: false,
      });
      const modeHex = Object.values(capture.forecasts)[0]?.numericEncoding.statistics.mode;
      expect(modeHex === null || /^0x[0-9A-F]{16}$/.test(modeHex)).toBe(true);
    }
  });
});
