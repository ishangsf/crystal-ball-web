import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { exportStandardXlsx } from '../src/io/standardXlsx';
import { migrateVisibleWorkbook, type MigrationReview } from '../src/import/visibleMigration';
import { parseOpenModelDocument } from '../src/model/openModel';
import { createFormulaRuntime, toWorkbookModel } from '../src/platform/application/modelAudit';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';
import { fitDistributions } from '../src/engine/fitting';
import { distributionDensityAt, toDistributionDefinition, fromDistributionDefinition } from '../src/App';

function source(formula = "='输入'!A1+'输入'!B1") {
  const bytes = exportStandardXlsx({
    title: '试迁移', sheets: ['输入', '输出'], activeSheet: '输出',
    sheetCells: { 输入: { A1: { value: 2 }, B1: { value: 1 } }, 输出: { A1: { value: 999, formula } } },
  });
  const review: MigrationReview = {
    sourceSha256: createHash('sha256').update(bytes).digest('hex'), reviewer: '自动化合成用例', inventoryConfirmed: true, correlationsConfirmed: true,
    objects: [
      { confirmed: true, id: 'a', kind: 'assumption', name: '等待', address: 'A1', sheet: '输入', distribution: { type: 'exponential', mean: 2 } },
      { confirmed: true, id: 'b', kind: 'assumption', name: '成本', address: 'B1', sheet: '输入', distribution: { type: 'uniform', minimum: 0, maximum: 2 } },
      { confirmed: true, id: 'f', kind: 'forecast', name: '汇总', address: 'A1', sheet: '输出' },
    ],
    correlations: [{ confirmed: true, assumptionIds: ['a', 'b'], coefficient: 0.4, metric: 'spearman' }],
  };
  return { bytes, review };
}
it('跨表与相关性逐项确认，重算取代旧缓存，指数分布可重开并提交公式执行器', async () => {
  const { bytes, review } = source();
  const { document } = await migrateVisibleWorkbook(bytes, review);
  expect(document.schemaVersion).toBe('1.6.0');
  expect(document.workbook.sheetCells.输出.A1.value).toBe(3);
  expect(document.model.correlations[0].coefficient).toBe(0.4);
  expect(createFormulaRuntime(toWorkbookModel(document), document).evaluate({ a: 3, b: 1 })).toEqual({ f: 4 });
  expect(() => parseOpenModelDocument(JSON.stringify({ ...document, schemaVersion: '1.5.0' }))).toThrow('1.6.0');
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(review.sourceSha256);
});
it('超几何与帕累托模型使用 1.10，拒绝降版或非法总体', async () => {
  const { bytes, review } = source();
  review.correlations = [];
  review.objects[0].distribution = { type: 'hypergeometric', successes: 30, trials: 20, population: 40 };
  review.objects[1].distribution = { type: 'pareto', location: 1, shape: 0.5 };
  const { document } = await migrateVisibleWorkbook(bytes, review);
  expect(document.schemaVersion).toBe('1.10.0');
  const restored = parseOpenModelDocument(JSON.stringify(document));
  expect(restored.model.assumptionDistributions.a).toEqual(review.objects[0].distribution);
  expect(() => parseOpenModelDocument(JSON.stringify({ ...document, schemaVersion: '1.9.0' }))).toThrow('1.10.0');
  document.model.assumptionDistributions.a = { type: 'hypergeometric', successes: 30, trials: 20, population: 20 };
  expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow('总体数量');
});
it('负二项与学生 t 组合使用 1.9，拒绝降版与越界自由度', async () => {
  const { bytes, review } = source();
  review.correlations = [];
  review.objects[0].distribution = { type: 'negative-binomial', probability: 0.4, shape: 2 };
  review.objects[1].distribution = { type: 'student-t', midpoint: 1, scale: 3, degreesOfFreedom: 1 };
  const { document } = await migrateVisibleWorkbook(bytes, review);
  expect(document.schemaVersion).toBe('1.9.0');
  const restored = parseOpenModelDocument(JSON.stringify(document));
  expect(restored.model.assumptionDistributions.b).toEqual(review.objects[1].distribution);
  expect(() => parseOpenModelDocument(JSON.stringify({ ...document, schemaVersion: '1.8.0' }))).toThrow('1.9.0');
  document.model.assumptionDistributions.b = { type: 'student-t', midpoint: 1, scale: 3, degreesOfFreedom: 31 };
  expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow('自由度');
});
it('Gamma 与 BetaPERT 跨表模型重开后保留 1.8 参数，拒绝降版与损坏参数', async () => {
  const { bytes, review } = source();
  review.objects[0].distribution = { type: 'gamma', location: -2, scale: 1, shape: 4 };
  review.objects[1].distribution = { type: 'beta-pert', minimum: 0, likeliest: 1, maximum: 2 };
  const { document } = await migrateVisibleWorkbook(bytes, review);
  expect(document.schemaVersion).toBe('1.8.0');
  const restored = parseOpenModelDocument(JSON.stringify(document));
  expect(restored.model.assumptionDistributions).toEqual({ a: review.objects[0].distribution, b: review.objects[1].distribution });
  expect(() => parseOpenModelDocument(JSON.stringify({ ...document, schemaVersion: '1.7.0' }))).toThrow('1.8.0');
  document.model.assumptionDistributions.a = { type: 'gamma', location: 0, scale: 0, shape: 2 };
  expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow('尺度');
});
it('二项和指数跨表混合模型按 1.7 保存，重开后执行公式且拒绝降版', async () => {
  const { bytes, review } = source();
  const distribution = toDistributionDefinition('binomial', ['10', '0.3'])!;
  expect(fromDistributionDefinition(distribution)).toEqual(['10', '0.3']);
  expect(distributionDensityAt(distribution, 3)).toBeCloseTo(0.266827932, 9);
  expect(toDistributionDefinition('binomial', ['10.5', '0.3'])).toBeUndefined();
  expect(toDistributionDefinition('binomial', ['10', '1.1'])).toBeUndefined();
  review.objects[1].distribution = distribution;
  review.correlations = [];
  const { document } = await migrateVisibleWorkbook(bytes, review);
  expect(document.schemaVersion).toBe('1.7.0');
  const restored = parseOpenModelDocument(JSON.stringify(document));
  expect(restored.model.assumptionDistributions.b).toEqual(distribution);
  expect(createFormulaRuntime(toWorkbookModel(restored), restored).evaluate({ a: 3, b: 4 })).toEqual({ f: 7 });
  expect(() => parseOpenModelDocument(JSON.stringify({ ...document, schemaVersion: '1.6.0' }))).toThrow('1.7.0');
  document.model.assumptionDistributions.b = { type: 'binomial', trials: 0, probability: 0.3 };
  expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow('试验次数');
});
it('拒绝源文件变更、未确认对象、缺失分布、未知分布及重复位置', async () => {
  const { bytes, review } = source();
  await expect(migrateVisibleWorkbook(bytes, { ...review, sourceSha256: '' })).rejects.toThrow('哈希');
  review.correlations[0].confirmed = false;
  await expect(migrateVisibleWorkbook(bytes, review)).rejects.toThrow('逐项确认');
  review.correlations[0].confirmed = true;
  review.objects[0].confirmed = false;
  await expect(migrateVisibleWorkbook(bytes, review)).rejects.toThrow('逐项确认');
  review.objects[0].confirmed = true;
  delete review.objects[0].distribution;
  await expect(migrateVisibleWorkbook(bytes, review)).rejects.toThrow('指定分布');
  review.objects[0].distribution = { type: 'unknown' } as never;
  await expect(migrateVisibleWorkbook(bytes, review)).rejects.toThrow('不支持');
  review.objects[0].distribution = { type: 'exponential', mean: 2 };
  review.objects[1].address = 'A1';
  await expect(migrateVisibleWorkbook(bytes, review)).rejects.toThrow('重复');
});
it('未知函数不能回退到缓存值', async () => {
  const { bytes, review } = source('=UNKNOWN_TEST(A2)');
  await expect(migrateVisibleWorkbook(bytes, review)).rejects.toThrow(/输出!A1/);
});
it('指数分布界面、概率密度、分位、拟合及均值区间', () => {
  const d = toDistributionDefinition('exponential', ['2'])!;
  expect(fromDistributionDefinition(d)).toEqual(['2']);
  expect(toDistributionDefinition('exponential', ['0'])).toBeUndefined();
  expect(distributionDensityAt(d, 0)).toBe(0.5);
  expect(inverseSample(d, 0.9)).toBeCloseTo(2 * Math.log(10), 12);
  const { a } = sampleLatinHypercube([{ id: 'a', name: '等待', address: 'A1', distribution: d }], 10000, 999);
  const fit = fitDistributions(a, ['exponential'])[0];
  expect(fit.parameters[0]).toBeCloseTo(2, 2);
  expect(fit.statistic).toBeLessThan(0.001);
  expect(fit.parameterConfidenceIntervals[0]?.[0]).toBeLessThan(2);
  expect(fit.parameterConfidenceIntervals[0]?.[1]).toBeGreaterThan(2);
  expect(fitDistributions([-1, 0, 1], ['exponential'])).toEqual([]);
});
