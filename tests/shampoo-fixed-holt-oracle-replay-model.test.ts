import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOpenModelDocument } from '../src/model/openModel';
import type { TimeSeriesResult } from '../src/engine/timeSeries';

const replayPath = 'artifacts/shampoo-sales-oracle-fixed-holt-replay.cbw.json';
const evidencePath = 'artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json';
const inputPath = 'artifacts/Shampoo-Sales-visible-input-only.xlsx';
const builderPath = 'scripts/build-shampoo-fixed-holt-oracle-replay-model.ts';
const replayText = readFileSync(replayPath, 'utf8');
const evidenceText = readFileSync(evidencePath, 'utf8');
const evidence = JSON.parse(evidenceText) as {
  source: { sha256: string };
  scope: Record<string, boolean>;
  oracleResult: {
    bestMethod: { rmse: number; parameters: { alpha: number; beta: number } };
    forecasts: Array<{ dateLabel: string; value: number; lower: number; upper: number }>;
  };
};

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex').toUpperCase();
}

function predictor(): TimeSeriesResult {
  return parseOpenModelDocument(replayText).results.predictor as TimeSeriesResult;
}

describe('Shampoo Sales Oracle公开固定Holt参数 replay 开放模型', () => {
  it('解析OpenModel 1.4.0并绑定可见输入、固定参数和确定性谱系', () => {
    const document = parseOpenModelDocument(replayText);
    const result = document.results.predictor as TimeSeriesResult;
    expect(document.schemaVersion).toBe('1.4.0');
    expect(sha256(replayText)).toBe('8588B8ACBA3AB4E5DE4CCF596FC3A0A340DB1BB6923D5A6415D9496F92F6E4B9');
    expect(document.metadata).toMatchObject({
      id: 'shampoo-sales-visible-input-only',
      source: 'native',
      createdAt: '2026-08-26T15:54:00.000Z',
      updatedAt: '2026-08-26T15:54:00.000Z',
    });
    expect(result).toMatchObject({
      runId: 'predictor-a8886396e4467619-fixed1', modelHash: 'fnv1a64:a8886396e4467619',
      resultVersion: '1.0.0', selectedMethod: 'holt', createdAt: '2026-08-26T23:54:00+08:00',
      holtModel: { ...evidence.oracleResult.bestMethod.parameters, parameterSource: 'fixed', estimation: 'fixed-parameters' },
      definition: {
        method: 'holt', horizon: 12, holtParameters: evidence.oracleResult.bestMethod.parameters,
        source: { workbookId: 'shampoo-sales-visible-input-only', sheet: 'Model', range: 'Model!C4:C42', periodLabelRange: 'Model!B4:B42' },
      },
    });
    expect(result.methodComparisons).toHaveLength(1);
    expect(result.methodComparisons?.[0]).toMatchObject({ selected: true, method: 'holt', holtModel: result.holtModel });
  });

  it('Model!C4:C42数值和Model!B4:B42日期序列精确保留，未来周标签与Oracle一致', () => {
    const document = parseOpenModelDocument(replayText);
    const result = document.results.predictor as TimeSeriesResult;
    const cells = document.workbook.sheetCells.Model!;
    const values = Array.from({ length: 39 }, (_, index) => cells[`C${index + 4}`]!.value);
    const serials = Array.from({ length: 39 }, (_, index) => cells[`B${index + 4}`]!.value as number);
    expect(result.definition.values).toEqual(values);
    expect(result.definition.source!.periodLabels).toEqual(serials.map(String));
    expect(serials).toHaveLength(39);
    expect(serials.every((serial, index) => index === 0 || serial - serials[index - 1]! === 7)).toBe(true);
    const futureLabels = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Date.UTC(1899, 11, 30) + (serials.at(-1)! + 7 * (index + 1)) * 86_400_000);
      const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getUTCMonth()];
      return `${date.getUTCDate()}-${month}`;
    });
    expect(futureLabels).toEqual(evidence.oracleResult.forecasts.map(({ dateLabel }) => dateLabel));
  });

  it('RMSE及12期value/lower/upper逐项Object.is Oracle公开证据', () => {
    const result = predictor();
    expect(Object.is(result.metrics.rmse, evidence.oracleResult.bestMethod.rmse)).toBe(true);
    expect(result.forecasts).toHaveLength(12);
    result.forecasts.forEach((actual, index) => {
      const expected = evidence.oracleResult.forecasts[index]!;
      expect(Object.is(actual.value, expected.value), `value ${index}`).toBe(true);
      expect(Object.is(actual.lower, expected.lower), `lower ${index}`).toBe(true);
      expect(Object.is(actual.upper, expected.upper), `upper ${index}`).toBe(true);
    });
  });

  it('parser深拷贝，来源单元格、期间标签、参数与结果篡改均失败闭合', () => {
    const first = parseOpenModelDocument(replayText);
    const second = parseOpenModelDocument(replayText);
    (first.results.predictor as TimeSeriesResult).definition.values[0] = -1;
    expect((second.results.predictor as TimeSeriesResult).definition.values[0]).toBe(15405);

    const mutations: Array<(document: any) => void> = [
      (document) => { document.workbook.sheetCells.Model.C4.value += 1; },
      (document) => { document.results.predictor.definition.source.periodLabels[0] = 'tampered'; },
      (document) => { document.results.predictor.definition.holtParameters.alpha += 0.01; },
      (document) => { document.results.predictor.forecasts[0].value += 1; },
    ];
    for (const mutate of mutations) {
      const tampered = JSON.parse(replayText);
      mutate(tampered);
      expect(() => parseOpenModelDocument(JSON.stringify(tampered))).toThrow(/预测|期间|标签|来源|Holt|参数|工作簿|重算|无效/);
    }
  });

  it('builder绑定可见工作簿和Oracle证据SHA，artifact不引入Oracle运行时、私有载荷或parity过度声明', () => {
    const builder = readFileSync(builderPath, 'utf8');
    expect(sha256(new Uint8Array(readFileSync(inputPath)))).toBe('402CFE30E6575055DA2BA05E78E5B1C29DDE01ACC2C1EAEE45C85E712F0705E1');
    expect(sha256(evidenceText)).toBe('55FDD441F57F6AF7DFD8FBD96DED00DA1F407904844265AEF87EC01B918F1D9D');
    expect(evidence.source.sha256).toBe('3D5ECF001BA6703EB73FCEBE82DA67C07495EE1C1FDEF5772AC938E2F91E1FFD');
    expect(builder).toMatch(/INPUT_SHA256\s*=\s*'402CFE30E6575055DA2BA05E78E5B1C29DDE01ACC2C1EAEE45C85E712F0705E1'/);
    expect(builder).toMatch(/ORACLE_SOURCE_SHA256\s*=\s*'3D5ECF001BA6703EB73FCEBE82DA67C07495EE1C1FDEF5772AC938E2F91E1FFD'/);
    expect(builder).toMatch(/EVIDENCE_PATH.*ana-005-shampoo-oracle-ui-auto-evidence\.json/);
    expect(builder).toMatch(/automaticOptimizerParity:\s*false/);
    expect(builder).toMatch(/rasterPixelParity:\s*false/);
    expect(builder).toMatch(/oracleRuntimeDependency:\s*false/);
    expect(builder).not.toMatch(/Math\.random|Date\.now|CB_DATA_|CBCR_|_XLL\.CB/);
    expect(evidence.scope).toMatchObject({
      sourceWorkbookReadOnly: true, sourceWorkbookWritten: false, sourceWorkbookMacrosExecuted: false,
      oraclePrivatePayloadRead: false, oraclePrivatePayloadInterpreted: false, autonomousRuntimeDependencyOnOracle: false,
    });
    expect(replayText).not.toMatch(/CB_DATA_|CBCR_|_XLL\.CB|Oracle runtime|automaticOptimizerParity\s*:\s*true|rasterPixelParity\s*:\s*true/i);
  });
});
