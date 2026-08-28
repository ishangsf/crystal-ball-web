import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { generateReportXlsx } from '../src/report/reportXlsx';
import type { SimulationResult } from '../src/engine/types';

const result: SimulationResult = {
  percentileDirection: 'above',
  engineVersion: '0.1.0', samplingMethod: 'monte-carlo', modelId: 'm1', modelName: '模型', seed: 10,
  requestedTrials: 2, completedTrials: 2, calculationErrors: 0, durationMs: 2,
  assumptions: {},
  forecasts: { f: { id: 'f', name: '预测', address: 'B1', values: [1, 2], statistics: { count: 2, mean: 1.5, median: 1.5, standardDeviation: 0.5, minimum: 1, maximum: 2, percentiles: { p50: 1.5 } }, histogram: [] } },
};

describe('XLSX 报告导出', () => {
  it('生成可读取的报告工作表并保留追溯字段', () => {
    const output = generateReportXlsx({ result, workbookName: '模型.xlsx', reportType: 'Full', sections: ['Model summary', 'Forecasts', 'Statistics'] });
    expect(output.fileName).toBe('模型-完整报告.xlsx');
    const entries = unzipSync(output.bytes);
    const sheet = strFromU8(entries['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('模型名称');
    expect(sheet).toContain('随机种子');
    expect(sheet).toContain('高于某个值');
    expect(sheet).toContain('预测');
    expect(sheet).toContain('均值');
  });
});
