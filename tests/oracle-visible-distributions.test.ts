import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const examplePath = (name: string) => `${examplesRoot}\\${name}`;

function mappingFor(report: ReturnType<typeof recognizeOracleCbWorkbook>, address: string) {
  const mapping = report.semanticMappings.find((candidate) => candidate.address === address);
  expect(mapping, `应找到 Model!${address} 的 Oracle 对象映射`).toBeDefined();
  return mapping!;
}

describe('Oracle 示例可见分布参数候选', () => {
  it.skipIf(!existsSync(examplePath('Loan Process.xlsx')))('识别 Loan Process 的可见参数列布局并转换两参数对数正态', () => {
    const report = recognizeOracleCbWorkbook(readFileSync(examplePath('Loan Process.xlsx')));
    const lognormal = mappingFor(report, 'C14').distributionCandidate;
    const triangular = mappingFor(report, 'C16').distributionCandidate;
    const uniform = mappingFor(report, 'C20').distributionCandidate;
    const normal = mappingFor(report, 'C24').distributionCandidate;

    expect(lognormal).toMatchObject({
      status: 'resolved', requiresManualConfirmation: true, distributionType: 'lognormal',
      parameterCells: { mean: 'Model!E14', standardDeviation: 'Model!F14' },
      distribution: { location: 0 },
    });
    expect(lognormal.distribution?.type === 'lognormal' && lognormal.distribution.logMean).toBeCloseTo(-0.0303123109, 10);
    expect(lognormal.evidence.join(' ')).toContain('算术空间参数已转换为开放模型对数空间');
    expect(triangular).toMatchObject({
      status: 'resolved', distributionType: 'triangular',
      parameterCells: { minimum: 'Model!E16', likeliest: 'Model!F16', maximum: 'Model!G16' },
      distribution: { minimum: 8, likeliest: 24, maximum: 40 },
    });
    expect(uniform).toMatchObject({ status: 'resolved', parameterCells: { minimum: 'Model!E20', maximum: 'Model!F20' } });
    expect(normal).toMatchObject({ status: 'resolved', parameterCells: { mean: 'Model!E24', standardDeviation: 'Model!F24' } });
    for (const candidate of [lognormal, triangular, uniform, normal]) {
      expect(candidate.requiresManualConfirmation).toBe(true);
      expect(Object.values(candidate.parameterCells).join(' ')).not.toContain('CB_DATA_');
    }
  });

  it.skipIf(!existsSync(examplePath('Toxic Waste Site.xlsx')))('识别三参数对数正态并保留位置参数来源', () => {
    const report = recognizeOracleCbWorkbook(readFileSync(examplePath('Toxic Waste Site.xlsx')));
    const candidate = mappingFor(report, 'C7').distributionCandidate;
    expect(candidate).toMatchObject({
      status: 'resolved', requiresManualConfirmation: true, distributionType: 'lognormal',
      parameterCells: { location: 'Model!G7', mean: 'Model!H7', standardDeviation: 'Model!I7' },
      distribution: { type: 'lognormal', location: 0 },
    });
    expect(candidate.distribution?.type === 'lognormal' && candidate.distribution.logStandardDeviation).toBeCloseTo(0.32459284597, 10);
    expect(candidate.evidence.join(' ')).toContain('Model!I7');
  });
});
