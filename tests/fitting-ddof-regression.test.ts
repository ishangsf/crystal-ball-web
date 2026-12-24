import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fitDistributions } from '../src/engine/fitting';
import { fitLogNormalMaximumLikelihood } from '../src/engine/oracleFitting';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';

function sampleStandardDeviation(values: readonly number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

describe('Crystal Ball 分布拟合样本标准差回归', () => {
  it.skipIf(!existsSync('C:/Program Files/Oracle/Crystal Ball/Examples/TESTDATA.txt'))(
    'TESTDATA 与 Magazine Sales 五组官方样本全部对齐样本标准差',
    () => {
      const oracle = JSON.parse(readFileSync('artifacts/examples-live-20261224/oracle/fit.json', 'utf8'))
        .results as Record<string, { params: [number, number] }>;
      const magazine = importXlsxForCompatibilityValidation(
        readFileSync('C:/Program Files/Oracle/Crystal Ball/Examples/Magazine Sales.xlsx'),
      ).sheetCells['Sales Data'];
      const values = [
        readFileSync('C:/Program Files/Oracle/Crystal Ball/Examples/TESTDATA.txt', 'utf8')
          .trim().split(/\s+/).map(Number),
        ...(['B', 'C', 'D', 'E'] as const).map((column) => Array.from(
          { length: 360 }, (_, index) => Number(magazine[`${column}${index + 4}`]?.value),
        )),
      ];
      const names = ['TESTDATA', "Reader's Digest", 'Time', 'People', 'National Geographic'];

      for (const [index, name] of names.entries()) {
        const result = fitDistributions(values[index]!, ['normal'])[0];
        for (const [actual, expected] of result?.parameters.slice(0, 2).map((value, parameterIndex) => [value, oracle[name]!.params[parameterIndex]] as const) ?? []) {
          expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9 + 1e-7 * Math.abs(expected));
        }
      }
    },
  );

  it('正态参数使用 SharedMath StandardDeviation 的 n-1 分母', () => {
    const values = [1, 2, 3, 4];
    const result = fitDistributions(values, ['normal'])[0];

    expect(result?.parameters).toEqual([2.5, sampleStandardDeviation(values)]);
  });

  it('常规对数正态拟合在对数空间使用 n-1 分母', () => {
    const values = [1, 2, 4, 8];
    const logs = values.map(Math.log);
    const logMean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
    const logStandardDeviation = sampleStandardDeviation(logs);
    const expectedMean = Math.exp(logMean + logStandardDeviation ** 2 / 2);
    const expectedStandardDeviation = Math.sqrt(
      (Math.exp(logStandardDeviation ** 2) - 1) * Math.exp(2 * logMean + logStandardDeviation ** 2),
    );
    const result = fitDistributions(values, ['lognormal'])[0];

    expect(result?.parameters).toEqual([0, expectedMean, expectedStandardDeviation]);
  });

  it('oracle 对数正态锁定位置时保留样本对数标准差', () => {
    const values = [1, 2, 4, 8];
    const logs = values.map(Math.log);
    const logMean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
    const logStandardDeviation = sampleStandardDeviation(logs);
    const result = fitLogNormalMaximumLikelihood(values, { location: 0, locks: { location: true } });

    expect(result.location).toBe(0);
    expect(result.logMean).toBeCloseTo(logMean, 14);
    expect(result.logStdDev).toBeCloseTo(logStandardDeviation, 14);
  });
});
