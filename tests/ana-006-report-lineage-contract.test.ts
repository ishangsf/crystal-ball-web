import './setup';
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import type { SimulationResult } from '../src/engine/types';
import { generateReport } from '../src/report/reportGenerator';
import { generateReportPdf } from '../src/report/reportPdf';
import { generateReportXlsx } from '../src/report/reportXlsx';

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    resultVersion: '1.1.0',
    runId: 'run-ana006-0001',
    modelHash: 'fnv1a64:0123456789abcdef',
    createdAt: '2026-08-20T12:00:00.000Z',
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    runConfiguration: {
      requestedTrials: 3,
      seed: 7,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    },
    percentileDirection: 'below',
    modelId: 'ana006-model',
    modelName: 'ANA-006 模型',
    seed: 7,
    requestedTrials: 3,
    completedTrials: 3,
    calculationErrors: 0,
    durationMs: 12,
    assumptions: {},
    forecasts: {
      output: {
        id: 'output',
        name: '输出',
        address: 'B1',
        values: [10, 20, 30],
        trialIndexes: [0, 1, 2],
        statistics: {
          count: 3,
          mean: 20,
          median: 20,
          standardDeviation: 10,
          minimum: 10,
          maximum: 30,
          percentiles: { p50: 20 },
        },
        histogram: [],
      },
    },
    ...overrides,
  };
}

describe('ANA-006 报告追溯消费合同', () => {
  it('HTML/CSV 绑定当前真实运行的完整谱系和运行配置', () => {
    const report = generateReport({ result: result(), workbookName: '模型', reportType: 'Full', sections: ['Forecasts'] });

    expect(report.html).toContain('run-ana006-0001');
    expect(report.html).toContain('fnv1a64:0123456789abcdef');
    expect(report.html).toContain('1.1.0');
    expect(report.html).toContain('2026-08-20T12:00:00.000Z');
    expect(report.html).toContain('&quot;requestedTrials&quot;:3');
    expect(report.csv).toContain('运行谱系,当前结果,lineageStatus,当前运行（谱系完整）');
    expect(report.csv).toContain('run-ana006-0001');
    expect(report.csv).toContain('fnv1a64:0123456789abcdef');
    expect(report.csv).toContain('runConfiguration');
    expect(report.csv).toContain('全局试验索引,3 个（0-based，0 至 2）；每个值同时保留 trialIndex 与 retainedPosition');
  });

  it('XLSX/PDF 复用相同谱系字段，不丢失 runId、模型哈希或结果版本', async () => {
    const input = { result: result(), workbookName: '模型', reportType: 'Full', sections: ['Forecasts'] as const };
    const xlsx = generateReportXlsx(input);
    const sheet = strFromU8(unzipSync(xlsx.bytes)['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('run-ana006-0001');
    expect(sheet).toContain('fnv1a64:0123456789abcdef');
    expect(sheet).toContain('1.1.0');
    expect(sheet).toContain('runConfiguration');

    const pdf = await generateReportPdf(input);
    const document = await PDFDocument.load(pdf.bytes);
    expect(document.getSubject()).toContain('runId=run-ana006-0001');
    expect(document.getSubject()).toContain('modelHash=fnv1a64:0123456789abcdef');
    expect(document.getSubject()).toContain('resultVersion=1.1.0');
  });

  it('越界或 legacy 映射只输出中文诊断，不伪造全局编号', () => {
    const invalid = result({
      forecasts: {
        output: {
          ...result().forecasts.output!,
          trialIndexes: [0, 1, 3],
        },
      },
    });
    const invalidReport = generateReport({ result: invalid, workbookName: '错位模型', reportType: 'Full', sections: ['Forecasts'] });
    expect(invalidReport.csv).toContain('越界映射');
    expect(invalidReport.csv).not.toContain('每个值同时保留 trialIndex 与 retainedPosition');

    const legacy = result({
      resultVersion: undefined,
      runId: undefined,
      modelHash: undefined,
      createdAt: undefined,
      runConfiguration: undefined,
      forecasts: {
        output: {
          ...result().forecasts.output!,
          trialIndexes: undefined,
        },
      },
    });
    const legacyReport = generateReport({ result: legacy, workbookName: '旧模型', reportType: 'Full', sections: ['Forecasts'] });
    expect(legacyReport.csv).toContain('兼容 legacy 结果');
    expect(legacyReport.csv).toContain('未提供（仅可解释为保留序列位置）');
    expect(legacyReport.csv).not.toContain('0 至 2）；每个值同时保留');
  });

  it.each([
    ['长度不一致', [0, 1]],
    ['重复位置', [0, 0, 2]],
    ['非递增位置', [1, 0, 2]],
    ['非整数位置', [0, 1.5, 2]],
  ] as const)('HTML/CSV 对 %s trialIndexes 保持同一失败诊断且不伪造全局映射', (label, trialIndexes) => {
    const invalid = result({
      forecasts: {
        output: {
          ...result().forecasts.output!,
          trialIndexes: [...trialIndexes],
        },
      },
    });
    const report = generateReport({ result: invalid, workbookName: `错位-${label}`, reportType: 'Full', sections: ['Forecasts'] });
    expect(report.csv).toContain('无效映射');
    expect(report.html).toContain('无效映射');
    expect(report.csv).not.toContain('每个值同时保留 trialIndex 与 retainedPosition');
    expect(report.html).not.toContain('每个值同时保留 trialIndex 与 retainedPosition');
  });

  it('无效 runConfiguration 在 HTML/CSV/XLSX/PDF 均标记 legacy 诊断并保留身份字段', async () => {
    const invalid = result({
      runConfiguration: {
        ...result().runConfiguration!,
        seed: 999,
      },
    });
    const input = { result: invalid, workbookName: '配置错位', reportType: 'Full', sections: ['Model summary', 'Forecasts'] as const };
    const report = generateReport(input);
    expect(report.csv).toContain('兼容 legacy 结果');
    expect(report.html).toContain('兼容 legacy 结果');

    const xlsx = generateReportXlsx(input);
    const sheet = strFromU8(unzipSync(xlsx.bytes)['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('兼容 legacy 结果：runConfiguration.seed 与结果不一致。');
    expect(sheet).toContain('run-ana006-0001');

    const pdf = await generateReportPdf(input);
    const document = await PDFDocument.load(pdf.bytes);
    expect(document.getSubject()).toContain('runId=run-ana006-0001');
    expect(document.getSubject()).toContain('resultVersion=1.1.0');
  });
});
