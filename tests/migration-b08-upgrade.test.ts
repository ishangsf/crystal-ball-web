import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { executeMigrationJob } from '../src/import/migrationJob';
import { inspectVisibleWorkbook } from '../src/import/visibleMigration';
import { previewVisibleWorkbook } from '../src/import/migrationPreview';

const EXAMPLES_ROOT = 'C:/Program Files/Oracle/Crystal Ball/Examples';
const hasExamples = existsSync(EXAMPLES_ROOT);

function readExample(relativePath: string) {
  return readFileSync(join(EXAMPLES_ROOT, relativePath));
}

function withinTolerance(actual: number, expected: number) {
  return Math.abs(actual - expected) <= 1e-9 + 1e-7 * Math.abs(expected);
}

describe.skipIf(!hasExamples)('B-08 官方示例工作簿迁移预检回归', () => {
  it('7 本 .xlsm 工作簿全部放行只读导入并明示忽略 VBA 宏，不再硬拒绝', async () => {
    const xlsmFiles = [
      { path: 'CB Predictor Examples/Toledo Gas.xlsm', expectedStatus: 'blocked' as const },
      { path: 'Cost Estimation.xlsm', expectedStatus: 'needs-review' as const },
      { path: 'OptDevKitRuntimeSample.xlsm', expectedStatus: 'blocked' as const },
      { path: 'Product Launch.xlsm', expectedStatus: 'needs-review' as const },
      { path: 'Reliability with Dev Kit.xlsm', expectedStatus: 'needs-review' as const },
      { path: 'Runtime Example.xlsm', expectedStatus: 'needs-review' as const },
      { path: 'Value Stream.xlsm', expectedStatus: 'needs-review' as const },
    ];

    for (const item of xlsmFiles) {
      const bytes = readExample(item.path);
      const name = item.path.split('/').pop()!;
      const result = await executeMigrationJob({ file: new File([bytes], name) });
      expect(result.stage).toBe('preview');
      if (result.stage === 'preview') {
        expect(result.report.hasVbaProject).toBe(true);
        expect(result.report.warnings.some(w => w.includes('VBA'))).toBe(true);
        expect(result.report.status).toBe(item.expectedStatus);
      }
    }
  });

  it('修复 Manufacturing Supply Chain!H35 NORMSINV 与 H36 预检误阻断并将隐藏行转为显式复核项', () => {
    const bytes = readExample('Manufacturing Supply Chain.xlsx');
    const inspected = inspectVisibleWorkbook(bytes);
    const report = previewVisibleWorkbook(inspected);

    expect(report.status).toBe('needs-review');
    expect(report.blockers).toEqual([]);
    expect(report.hiddenContent.cellGroups).toEqual([
      expect.objectContaining({ sheet: 'Model', cellCount: 243 }),
    ]);
    if (report.status === 'needs-review') {
      const h35 = report.formulas.find(cell => cell.sheet === 'Model' && cell.address === 'H35')!;
      const h36 = report.formulas.find(cell => cell.sheet === 'Model' && cell.address === 'H36')!;
      expect(withinTolerance(Number(h35.recalculated), Number(h35.cache))).toBe(true);
      expect(withinTolerance(Number(h36.recalculated), Number(h36.cache))).toBe(true);
    }
  });

  it('识别官方工作簿中的 _XLL.CB.* 函数、隐藏工作表、隐藏行列与迭代计算设置', () => {
    const piston = previewVisibleWorkbook(inspectVisibleWorkbook(readExample('Piston Displacement.xlsx')));
    expect(piston.status).toBe('needs-review');
    expect(piston.cbFunctions).toEqual([
      expect.objectContaining({ name: 'CB.GETFORESTATFN', count: 2, supported: true }),
    ]);

    const productLaunch = previewVisibleWorkbook(inspectVisibleWorkbook(readExample('Product Launch.xlsm')));
    expect(productLaunch.status).toBe('needs-review');
    expect(productLaunch.cbFunctions).toEqual([
      expect.objectContaining({ name: 'CB.BINOMIAL', supported: true }),
      expect.objectContaining({ name: 'CB.TRIANGULAR', supported: true }),
    ]);

    const doe = previewVisibleWorkbook(inspectVisibleWorkbook(readExample('Simulation with DoE.xlsx')));
    expect(doe.status).toBe('needs-review');
    expect(doe.hiddenContent.sheets).toEqual([
      expect.objectContaining({ sheet: 'Calcs', state: 'hidden' }),
    ]);

    for (const file of ['Gasoline Supply Chain.xlsx', 'Project Selection.xlsx', 'Project Selection EVA.xlsx', 'Value Stream.xlsm']) {
      const iterativeReport = previewVisibleWorkbook(inspectVisibleWorkbook(readExample(file)));
      expect(iterativeReport.status).toBe('needs-review');
      expect(iterativeReport.calculation.iterative).toBe(true);
    }
  });
});
