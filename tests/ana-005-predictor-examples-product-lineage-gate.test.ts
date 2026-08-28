import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const productBaselinePath = fileURLToPath(new URL('../artifacts/predictor-examples-input-contract.json', import.meta.url));
const oracleGatePath = fileURLToPath(new URL('../artifacts/ana-005-oracle-predictor-evidence-gate.json', import.meta.url));

type JsonObject = Record<string, unknown>;

type ProductBaselineEvidence = {
  status: string;
  scope: {
    productResultsAreCurrentAutonomousEngineBaselines: boolean;
    productResultsAreOracleGoldenResults: boolean;
    productRunIdAssigned: boolean;
  };
  examples: JsonObject;
};

type OracleGateEvidence = {
  status: string;
  parityStatus: string;
  scope: { productResultsAreOracleGoldenResults: boolean };
  productReplayPolicy: { autonomousPredictorAllowed: boolean; oracleParityAllowed: boolean };
};

function loadJson<T>(path: string): T {
  expect(existsSync(path)).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function isObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isProductBaselineResult(value: unknown): value is JsonObject {
  if (!isObject(value) || !isObject(value.metrics) || !Array.isArray(value.forecasts)) return false;
  return typeof value.selectedMethod === 'string' || typeof value.rSquared === 'number';
}

function collectProductBaselineResults(value: unknown, path: string, results: Array<{ path: string; result: JsonObject }>) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectProductBaselineResults(item, `${path}[${index}]`, results));
    return;
  }
  if (!isObject(value)) return;
  if (isProductBaselineResult(value)) results.push({ path, result: value });
  Object.entries(value).forEach(([key, child]) => collectProductBaselineResults(child, `${path}.${key}`, results));
}

function exampleName(path: string) {
  const match = /^examples\.([^.]+)/.exec(path);
  return match?.[1] ?? 'unknown';
}

describe('ANA-005 Predictor Examples 自主产品 baseline 谱系门禁', () => {
  it('每个自主 baseline 必须携带产品 runId、模型/引擎版本、定义和公开输入 source 标识', () => {
    const evidence = loadJson<ProductBaselineEvidence>(productBaselinePath);
    const results: Array<{ path: string; result: JsonObject }> = [];
    collectProductBaselineResults(evidence.examples, 'examples', results);

    // Current scope has 3 Bakery weekly method families, cash-flow and labor
    // regression, 2 Shampoo baselines, and 1 Toledo regression baseline.
    expect(results).toHaveLength(14);
    const expectedWorkbookIds: Record<string, string> = {
      bakery: 'C81DA7B73E9D70EDB73E8AB05DD02101A0A2CD1C111376770792677A42F4EDB2',
      shampooSales: '3D5ECF001BA6703EB73FCEBE82DA67C07495EE1C1FDEF5772AC938E2F91E1FFD',
      toledoGas: '55A46E4E0350EE2C52CA3DAFC2973F77F0FD51D32977FAD79516B3B43B55962A',
    };

    for (const { path, result } of results) {
      const source = isObject(result.source) ? result.source : undefined;
      const definition = isObject(result.definition) ? result.definition : undefined;
      expect(result.runId, path).toEqual(expect.stringMatching(/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/));
      expect(result.modelHash, path).toEqual(expect.stringMatching(/^fnv1a64:[0-9a-f]{16}$/));
      expect(result.resultVersion, path).toBe('1.0.0');
      expect(result.engineVersion, path).toBe('0.2.0');
      expect(typeof result.createdAt, path).toBe('string');
      expect(Number.isNaN(Date.parse(result.createdAt as string)), path).toBe(false);
      expect(definition?.id, path).toEqual(expect.any(String));
      expect((definition?.id as string | undefined)?.trim(), path).not.toBe('');
      expect(definition?.name, path).toEqual(expect.any(String));
      expect((definition?.name as string | undefined)?.trim(), path).not.toBe('');
      expect(definition?.horizon, path).toEqual(expect.any(Number));
      expect(Number.isSafeInteger(definition?.horizon), path).toBe(true);
      expect(source?.workbookId, path).toBe(expectedWorkbookIds[exampleName(path)]);
      expect(source?.sheet, path).toEqual(expect.any(String));
      expect((source?.sheet as string | undefined)?.trim(), path).not.toBe('');
      expect(source?.range, path).toEqual(expect.stringMatching(/!/));
      expect(source?.seriesId, path).toEqual(expect.any(String));
      expect((source?.seriesId as string | undefined)?.trim(), path).not.toBe('');
      expect(result.seriesId, path).toBe(source?.seriesId);
    }
  });

  it('产品基线明确不是 Oracle 黄金，产品 runId 赋值门禁独立于 parity 门禁', () => {
    const evidence = loadJson<ProductBaselineEvidence>(productBaselinePath);
    expect(evidence).toMatchObject({
      status: 'partial-not-oracle-parity',
      scope: {
        productResultsAreCurrentAutonomousEngineBaselines: true,
        productResultsAreOracleGoldenResults: false,
        productRunIdAssigned: true,
      },
    });
  });

  it('自主输出逐期连续且区间有限有序，但该产品趋势序列不构成 Oracle 图形黄金', () => {
    const evidence = loadJson<ProductBaselineEvidence>(productBaselinePath);
    const results: Array<{ path: string; result: JsonObject }> = [];
    collectProductBaselineResults(evidence.examples, 'examples', results);

    expect(results).toHaveLength(14);
    for (const { path, result } of results) {
      const definition = isObject(result.definition) ? result.definition : undefined;
      const forecasts = result.forecasts as Array<Record<string, unknown>>;
      expect(forecasts, `${path}.forecasts`).toHaveLength(definition?.horizon as number);
      forecasts.forEach((point, index) => {
        expect([point.period, point.value, point.lower, point.upper].every(Number.isFinite), `${path}.forecasts[${index}] finite`).toBe(true);
        expect(point.lower as number, `${path}.forecasts[${index}] lower`).toBeLessThanOrEqual(point.value as number);
        expect(point.value as number, `${path}.forecasts[${index}] value`).toBeLessThanOrEqual(point.upper as number);
        if (index > 0) expect(point.period, `${path}.forecasts[${index}] period`).toBe((forecasts[index - 1]!.period as number) + 1);
      });
    }
    expect(evidence.scope).toMatchObject({
      productResultsAreCurrentAutonomousEngineBaselines: true,
      productResultsAreOracleGoldenResults: false,
    });
  });

  it('Oracle Predictor parity 仍保持 blocked，即使产品 baseline 补齐独立谱系', () => {
    const oracle = loadJson<OracleGateEvidence>(oracleGatePath);
    expect(oracle).toMatchObject({
      status: 'blocked',
      parityStatus: 'oracle-predictor-output-golden-missing',
      scope: { productResultsAreOracleGoldenResults: false },
      productReplayPolicy: { autonomousPredictorAllowed: true, oracleParityAllowed: false },
    });
  });
});
