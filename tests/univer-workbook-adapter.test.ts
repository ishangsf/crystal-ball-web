import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildUniverMergeData, buildUniverWorkbookData, gridAddressFromPosition, rawUniverCellValue } from '../src/components/univerWorkbookAdapter';
import type { CellData } from '../src/types';

const columns = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index));

describe('Univer OSS 工作表适配器', () => {
  it('保留应用单元格值、公式、对象语义和合并区域', () => {
    const cells: Record<string, CellData> = {
      A1: { value: 'GJB 5000B 质量目标与缺陷密度量化' },
      C5: { value: 18, kind: 'assumption' },
      C8: { value: 0.2, kind: 'decision' },
      C13: { value: 0.06, formula: '=C5*(1-C8)/C9', kind: 'forecast' },
    };
    const document = buildUniverWorkbookData({ workbookName: 'GJB5000B 模型', sheetName: '项目策划模拟', cells, mergedRanges: ['A1:C1'], columns });
    const sheet = document.sheets[document.sheetOrder[0]];

    expect(document.id).toMatch(/^workbook-[0-9a-f]{8}$/);
    expect(sheet.name).toBe('项目策划模拟');
    expect(sheet.rowCount).toBe(1000);
    expect(sheet.columnCount).toBe(26);
    expect(sheet.cellData?.[4]?.[2]).toMatchObject({ v: 18, s: { bg: { rgb: '#e7f1fd' } } });
    expect(sheet.cellData?.[7]?.[2]).toMatchObject({ v: 0.2, s: { bg: { rgb: '#fff0dc' } } });
    expect(sheet.cellData?.[12]?.[2]).toMatchObject({ v: 0.06, f: '=C5*(1-C8)/C9', s: { bg: { rgb: '#e8f8ed' } } });
    expect(sheet.mergeData).toEqual([{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 2 }]);
  });

  it('忽略越界列合并区域并支持 1000 行地址边界', () => {
    expect(buildUniverMergeData(['A1:C2', 'AA1:AB2', 'bad'], columns)).toEqual([{ startRow: 0, endRow: 1, startColumn: 0, endColumn: 2 }]);
    expect(gridAddressFromPosition(0, 0, columns)).toBe('A1');
    expect(gridAddressFromPosition(99, 25, columns)).toBe('Z100');
    expect(gridAddressFromPosition(100, 25, columns)).toBe('Z101');
    expect(gridAddressFromPosition(999, 25, columns)).toBe('Z1000');
    expect(gridAddressFromPosition(1000, 25, columns)).toBeNull();
  });

  it('公式优先作为提交原值', () => {
    expect(rawUniverCellValue({ v: 3, f: '=1+2' })).toBe('=1+2');
    expect(rawUniverCellValue({ v: 3 })).toBe('3');
    expect(rawUniverCellValue(null)).toBe('');
  });

  it('只固定 Apache-2.0 OSS 包，不引入 Univer Pro 或 Glide 预发布依赖', () => {
    const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { dependencies: Record<string, string> };
    const lockfile = readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8');
    expect(packageJson.dependencies['@univerjs/core']).toBe('0.25.1');
    expect(packageJson.dependencies['@univerjs/preset-sheets-core']).toBe('0.25.1');
    expect(packageJson.dependencies['@univerjs/presets']).toBeUndefined();
    expect(packageJson.dependencies['@glideapps/glide-data-grid']).toBeUndefined();
    expect(Object.keys(packageJson.dependencies).some((name) => name.startsWith('@univerjs-pro/'))).toBe(false);
    expect(lockfile).not.toContain('@univerjs-pro/');
  });
});
