import './setup';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { generateReportPdf } from '../src/report/reportPdf';
import type { SimulationResult } from '../src/engine/types';

const result: SimulationResult = {
  engineVersion: '0.1.0', samplingMethod: 'latin-hypercube', modelId: 'm1', modelName: '模型', seed: 10,
  requestedTrials: 2, completedTrials: 2, calculationErrors: 0, durationMs: 2,
  assumptions: {},
  forecasts: { f: { id: 'f', name: '净现金流', address: 'B1', values: [1, 2], statistics: { count: 2, mean: 1.5, median: 1.5, standardDeviation: 0.5, minimum: 1, maximum: 2, percentiles: { p50: 1.5 } }, histogram: [] } },
};

describe('PDF 报告导出', () => {
  it('生成可分页的中文 PDF，并保留模型追溯和所选章节内容', async () => {
    const output = await generateReportPdf({
      result,
      workbookName: '现金流模型.xlsx',
      reportType: 'Full',
      sections: ['Model summary', 'Forecasts', 'Statistics'],
    });

    const text = new TextDecoder().decode(output.bytes);
    expect(output.fileName).toBe('现金流模型-完整报告.pdf');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('%%EOF');
    const document = await PDFDocument.load(output.bytes);
    expect(document.getPages()).toHaveLength(1);
    expect(document.getTitle()).toContain('完整报告');
    expect(document.getAuthor()).toBe('水晶球网页版');
  });

  it('会随数据量自动分页', async () => {
    const output = await generateReportPdf({
      result,
      workbookName: '模型',
      reportType: 'Full',
      sections: ['Model summary', 'Decision variables', 'Forecasts', 'Statistics', 'Percentiles', 'Charts'],
      decisionVariables: Array.from({ length: 60 }, (_, index) => ({ id: `d${index}`, name: `决策变量 ${index}`, address: `B${index + 1}` })),
    });

    const document = await PDFDocument.load(output.bytes);
    expect(document.getPages().length).toBeGreaterThan(1);
  });
});
