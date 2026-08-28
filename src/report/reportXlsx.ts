import { exportStandardXlsx } from '../io/standardXlsx';
import type { SheetCellMap } from '../types';
import { generateReport, inspectReportLineage, type ReportInput } from './reportGenerator';

function columnName(index: number): string {
  let value = index + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

export function generateReportXlsx(input: ReportInput): { fileName: string; bytes: Uint8Array } {
  const report = generateReport(input);
  const lineage = inspectReportLineage(input.result);
  const rows: SheetCellMap['报告'] = {
    A1: { value: '模型名称' },
    B1: { value: input.result.modelName },
    A2: { value: '模型标识' },
    B2: { value: input.result.modelId },
    A3: { value: '引擎版本' },
    B3: { value: input.result.engineVersion },
    A4: { value: '随机种子' },
    B4: { value: input.result.seed },
    A5: { value: '抽样方法' },
    B5: { value: input.result.samplingMethod === 'latin-hypercube' ? '拉丁超立方' : '蒙特卡洛' },
    A6: { value: '百分位方向' },
    B6: { value: input.result.percentileDirection === 'above' ? '高于某个值' : '低于某个值' },
    A7: { value: '请求试验数' },
    B7: { value: input.result.requestedTrials },
    A8: { value: '完成试验数' },
    B8: { value: input.result.completedTrials },
    A9: { value: '计算错误数' },
    B9: { value: input.result.calculationErrors },
    A10: { value: '运行标识' },
    B10: { value: lineage.runId ?? '缺失或无效（兼容 legacy 结果）' },
    A11: { value: '模型哈希' },
    B11: { value: lineage.modelHash ?? '缺失或无效（兼容 legacy 结果）' },
    A12: { value: '结果版本' },
    B12: { value: lineage.resultVersion ?? '缺失或无效（兼容 legacy 结果）' },
    A13: { value: '生成时间' },
    B13: { value: lineage.createdAt ?? '缺失或无效（兼容 legacy 结果）' },
    A14: { value: '运行配置' },
    B14: { value: lineage.runConfiguration ? JSON.stringify(lineage.runConfiguration) : '缺失（兼容 legacy 结果）' },
    A15: { value: '谱系状态' },
    B15: { value: report.rows.find((row) => row[2] === 'lineageStatus')?.[3] ?? '未提供' },
  };
  const headerRow = 17;
  ['章节', '对象', '字段', '值'].forEach((value, index) => {
    rows[`${columnName(index)}${headerRow}`] = { value };
  });
  report.rows.forEach((row, rowIndex) => row.forEach((value, columnIndex) => {
    rows[`${columnName(columnIndex)}${headerRow + rowIndex + 1}`] = { value };
  }));
  const bytes = exportStandardXlsx({
    title: `${input.workbookName}-报告`,
    sheets: ['报告'],
    activeSheet: '报告',
    sheetCells: { 报告: rows },
  }, new Date(0));
  return { fileName: `${report.baseName}.xlsx`, bytes };
}
