import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildDisplayDistributionView } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const paths = {
  cell: 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json',
  gjb1000: 'artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json',
  gjb5000: 'artifacts/gjb5000b-oracle-external-sequence-replay-5000.cbw.json',
  sales: 'artifacts/sales-projection-oracle-external-sequence-replay.cbw.json',
  roi: 'artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json',
};
const load = (path: string) => parseOpenModelDocument(readFileSync(path, 'utf8'));
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

describe('external-sequence oracleChartContract open-model 合同', () => {
  it('Cell Phone 与 GJB 1000/5000 精确绑定版本、证据、50箱、自动范围和 native crop', () => {
    expect(sha256(paths.cell)).toBe('DA7D1BE201D37F69E6AC88AE15E6578A3904605395E95449CEF8EF4B5A2CAAAF');
    expect(sha256(paths.gjb1000)).toBe('44AF552DECE8BAA0A9E0D03C6BCB126DDF2E3DBAF41D399DA3F20FED06F177F6');
    expect(sha256(paths.gjb5000)).toBe('92D488DEA1E77B5A010B8E6D2D1F7EBC4E64A65481B05F57A430F4B2FC2C559A');
    expect(sha256(paths.sales)).toBe('F748C4D01860E694577BC969ECFA0492BB9838280EBFB4F0CB503556B9674D78');
    expect(load(paths.cell).results.simulation!.oracleChartContract).toEqual({
      version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-700x385-v1', sourceEvidenceId: 'EX-CELL-PHONE-GFX-BASELINE-MODEL-D15-1000-SEED-999-BELOW', bins: 50,
      automaticDisplay: { standardDeviations: 2.8, includeMaximum: false }, nativeContentCrop: { width: 700, height: 385 },
    });
    expect(load(paths.sales).results.simulation!.oracleChartContract).toEqual({
      version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1', sourceEvidenceId: 'EX-SALES-PROJECTION-GFX-BASELINE-MODEL-F15-1000-SEED-999-BELOW', bins: 50,
      automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 708, height: 385 },
    });
    expect(load(paths.roi).results.simulation!.oracleChartContract).toEqual({
      version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1', sourceEvidenceId: 'EX-ROI-IRR-GFX-BASELINE-ROI MODEL-D15-1000-SEED-999-BELOW', bins: 50, valueLabelFormat: 'percentage',
      xAxisTicks: { minimum: 0.32, maximum: 0.68, step: 0.04 }, frequencyAxisTicks: { minimum: 0, maximum: 52, step: 4 },
      automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 708, height: 385 },
    });
    for (const [path, id, trials] of [
      [paths.gjb1000, 'gjb5000b-oracle-graphical-conformance-1000', 1000],
      [paths.gjb5000, 'gjb5000b-oracle-graphical-conformance-5000', 5000],
    ] as const) {
      const simulation = load(path).results.simulation!;
      expect(simulation.completedTrials).toBe(trials);
      expect(simulation.oracleChartContract).toEqual({ version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-674x364-v1', sourceEvidenceId: id, bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 674, height: 364 } });
      const display = buildDisplayDistributionView(simulation.forecasts['gjb-dd-f1']!.values, 'frequency', 50, 2.8, true);
      expect(display.totalCount).toBe(trials);
      expect(display.bins).toHaveLength(50);
      expect(display.displayedCount + display.belowRangeCount + display.aboveRangeCount).toBe(trials);
      expect([display.displayedCount, display.belowRangeCount, display.aboveRangeCount]).toEqual(trials === 1000 ? [997, 3, 0] : [4981, 12, 7]);
    }
  });

  it('oracleSource 与 mapping 篡改必须由 parser 拒绝，builder 真实走 create/parse', () => {
    const original = JSON.parse(readFileSync(paths.gjb1000, 'utf8'));
    const sourceTamper = structuredClone(original);
    sourceTamper.metadata.oracleSource.workbookSha256 = '0'.repeat(64);
    expect(() => parseOpenModelDocument(JSON.stringify(sourceTamper))).toThrow(/oracleSource|source/);
    const mappingTamper = structuredClone(original);
    mappingTamper.results.simulation.mapping.forecasts['gjb-dd-f1'] = '阶段评审模拟!C14';
    expect(() => parseOpenModelDocument(JSON.stringify(mappingTamper))).toThrow(/mapping.*gjb-dd-f1|必须绑定/);

    for (const path of ['scripts/build-cell-phone-oracle-replay-model.ts', 'scripts/build-gjb5000b-oracle-replay-model.ts']) {
      const builder = readFileSync(path, 'utf8');
      expect(builder).toMatch(/createOpenModelDocument/);
      expect(builder).toMatch(/parseOpenModelDocument/);
    }
  });

  it('create/parse 返回深拷贝，合同缺失或任一字段非法均失败闭合', () => {
    const original = JSON.parse(readFileSync(paths.cell, 'utf8'));
    const first = parseOpenModelDocument(JSON.stringify(original));
    const second = parseOpenModelDocument(JSON.stringify(original));
    first.results.simulation!.oracleChartContract!.automaticDisplay.standardDeviations = 9;
    expect(second.results.simulation!.oracleChartContract!.automaticDisplay.standardDeviations).toBe(2.8);

    const mutations: Array<(copy: any) => void> = [
      (copy) => { delete copy.results.simulation.oracleChartContract; },
      (copy) => { copy.results.simulation.oracleChartContract.version = '2.0.0'; },
      (copy) => { delete copy.results.simulation.oracleChartContract.layoutProfileId; },
      (copy) => { copy.results.simulation.oracleChartContract.layoutProfileId = 'unknown-profile'; },
      (copy) => { copy.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-674x364-v1'; },
      (copy) => { copy.results.simulation.oracleChartContract.sourceEvidenceId = ' '; },
      (copy) => { copy.results.simulation.oracleChartContract.bins = 49; },
      (copy) => { copy.results.simulation.oracleChartContract.automaticDisplay.standardDeviations = 0; },
      (copy) => { copy.results.simulation.oracleChartContract.automaticDisplay.includeMaximum = 'false'; },
      (copy) => { copy.results.simulation.oracleChartContract.nativeContentCrop.width = 0; },
      (copy) => { copy.results.simulation.oracleChartContract.nativeContentCrop.height = 10001; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(original);
      mutate(copy);
      expect(() => parseOpenModelDocument(JSON.stringify(copy))).toThrow(/oracleChartContract/);
    }

    const roi = JSON.parse(readFileSync(paths.roi, 'utf8'));
    roi.results.simulation.oracleChartContract.valueLabelFormat = 'currency';
    expect(() => parseOpenModelDocument(JSON.stringify(roi))).toThrow(/oracleChartContract|valueLabelFormat/);
  });

  it('可选证据轴刻度合同可解析且深拷贝，旧合同继续使用自动刻度', () => {
    const original = JSON.parse(readFileSync(paths.roi, 'utf8'));
    original.results.simulation.oracleChartContract.xAxisTicks = { minimum: 0.32, maximum: 0.68, step: 0.04 };
    original.results.simulation.oracleChartContract.frequencyAxisTicks = { minimum: 0, maximum: 52, step: 4 };
    const first = parseOpenModelDocument(JSON.stringify(original));
    const second = parseOpenModelDocument(JSON.stringify(original));
    expect(first.results.simulation!.oracleChartContract).toMatchObject({
      xAxisTicks: { minimum: 0.32, maximum: 0.68, step: 0.04 },
      frequencyAxisTicks: { minimum: 0, maximum: 52, step: 4 },
    });
    first.results.simulation!.oracleChartContract!.xAxisTicks!.minimum = 0;
    expect(second.results.simulation!.oracleChartContract!.xAxisTicks).toEqual({ minimum: 0.32, maximum: 0.68, step: 0.04 });
    expect(load(paths.cell).results.simulation!.oracleChartContract).not.toHaveProperty('xAxisTicks');
    expect(load(paths.cell).results.simulation!.oracleChartContract).not.toHaveProperty('frequencyAxisTicks');
  });

  it('轴刻度 unknown key、非有限、反向、零步长、不整除端点和过多刻度均失败闭合', () => {
    const source = JSON.parse(readFileSync(paths.roi, 'utf8'));
    const mutations: Array<(contract: any) => void> = [
      (contract) => { contract.xAxisTicks = { minimum: 0.32, maximum: 0.68, step: 0.04, label: 'ROI' }; },
      (contract) => { contract.xAxisTicks = { minimum: null, maximum: 0.68, step: 0.04 }; },
      (contract) => { contract.xAxisTicks = { minimum: 0.68, maximum: 0.32, step: 0.04 }; },
      (contract) => { contract.xAxisTicks = { minimum: 0.32, maximum: 0.68, step: 0 }; },
      (contract) => { contract.xAxisTicks = { minimum: 0.32, maximum: 0.68, step: 0.03 }; },
      (contract) => { contract.xAxisTicks = { minimum: 0, maximum: 100, step: 0.0001 }; },
      (contract) => { contract.frequencyAxisTicks = { minimum: 1, maximum: 52, step: 4 }; },
      (contract) => { contract.frequencyAxisTicks = { minimum: 0, maximum: 51, step: 4 }; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(source);
      mutate(copy.results.simulation.oracleChartContract);
      expect(() => parseOpenModelDocument(JSON.stringify(copy))).toThrow(/oracleChartContract|AxisTicks|刻度/);
    }
    const nonFinite = JSON.stringify(source).replace('"nativeContentCrop":', '"xAxisTicks":{"minimum":1e309,"maximum":2,"step":1},"nativeContentCrop":');
    expect(() => parseOpenModelDocument(nonFinite)).toThrow(/oracleChartContract|AxisTicks|刻度/);
  });

  it('v1.0 继续可解析但禁止携带 layoutProfileId；v1.1 profile 与 crop 必须精确配对', () => {
    const original = JSON.parse(readFileSync(paths.cell, 'utf8'));
    const legacy = structuredClone(original);
    legacy.results.simulation.oracleChartContract.version = '1.0.0';
    delete legacy.results.simulation.oracleChartContract.layoutProfileId;
    expect(parseOpenModelDocument(JSON.stringify(legacy)).results.simulation!.oracleChartContract).toEqual({
      version: '1.0.0', sourceEvidenceId: 'EX-CELL-PHONE-GFX-BASELINE-MODEL-D15-1000-SEED-999-BELOW', bins: 50,
      automaticDisplay: { standardDeviations: 2.8, includeMaximum: false }, nativeContentCrop: { width: 700, height: 385 },
    });
    legacy.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-700x385-v1';
    expect(() => parseOpenModelDocument(JSON.stringify(legacy))).toThrow(/oracleChartContract/);

    for (const mutate of [
      (copy: any) => { copy.results.simulation.oracleChartContract.nativeContentCrop.width = 674; copy.results.simulation.oracleChartContract.nativeContentCrop.height = 364; },
      (copy: any) => { copy.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-674x364-v1'; },
    ]) {
      const copy = structuredClone(original);
      mutate(copy);
      expect(() => parseOpenModelDocument(JSON.stringify(copy))).toThrow(/oracleChartContract/);
    }

    const sales = JSON.parse(readFileSync(paths.sales, 'utf8'));
    for (const mutate of [
      (copy: any) => { copy.results.simulation.oracleChartContract.nativeContentCrop.width = 700; },
      (copy: any) => { copy.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-700x385-v1'; },
    ]) {
      const copy = structuredClone(sales);
      mutate(copy);
      expect(() => parseOpenModelDocument(JSON.stringify(copy))).toThrow(/oracleChartContract/);
    }
  });

  it('普通 simulation 禁止夹带图形证据合同，产品默认分箱仍 includeMaximum=true', () => {
    const ordinary = JSON.parse(readFileSync(paths.cell, 'utf8'));
    ordinary.metadata.source = 'native';
    delete ordinary.metadata.oracleSource;
    delete ordinary.results.simulation.executionMode;
    delete ordinary.results.simulation.source;
    delete ordinary.results.simulation.mapping;
    expect(() => parseOpenModelDocument(JSON.stringify(ordinary))).toThrow(/普通仿真结果不得夹带.*oracleChartContract/);

    const values = ordinary.results.simulation.forecasts['cell-phone-forecast-Model-D15'].values as number[];
    const implicit = buildDisplayDistributionView(values, 'frequency', 50, 2.8);
    const explicit = buildDisplayDistributionView(values, 'frequency', 50, 2.8, true);
    expect(implicit).toEqual(explicit);
  });
});
