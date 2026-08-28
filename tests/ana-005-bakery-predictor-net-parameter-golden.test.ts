import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const evidencePath = fileURLToPath(new URL('../artifacts/ana-005-bakery-predictor-net-parameter-golden.json', import.meta.url));

type Coefficient = { coefficient: number };
type Capture = {
  name: string;
  order: Record<string, number | boolean>;
  first: {
    source: Record<string, unknown>;
    configuration: {
      bestMethod: string;
      arimaModel: {
        includeConstant: boolean;
        nonSeasonalARCoefficients: Coefficient | Coefficient[];
        nonSeasonalMACoefficients: Coefficient | Coefficient[];
        seasonalARCoefficients: Coefficient | Coefficient[];
        seasonalMACoefficients: Coefficient | Coefficient[];
        advancedProperties: { sigmaSquared: number; unconditionalSumSquared: number };
      };
    };
    result: { metrics: { rmse: number; aic: number; aicc: number; bic: number }; forecasts: unknown[] };
  };
  second: unknown;
  repeat: { exactConfigurationAndResultMatch: boolean; firstSha256: string; secondSha256: string };
};
type Evidence = {
  status: string;
  parityStatus: string;
  source: {
    workbook: { path: string; sha256: string; sourceReadOnly: boolean; workbookWritten: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean };
    publicApi: { assemblyPath: string; assemblySha256: string; executionMode: string };
  };
  captures: Capture[];
  automaticArimaCandidateCaptures: Capture[];
  restrictions: Record<string, boolean>;
};

function loadEvidence(): Evidence {
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function coefficients(value: Coefficient | Coefficient[]): number[] {
  return (Array.isArray(value) ? value : Object.keys(value).length === 0 ? [] : [value]).map((item) => item.coefficient);
}

function orderLabel(capture: Capture): string {
  const order = capture.order;
  return order.seasonalP === undefined
    ? `ARIMA(${order.p},${order.d},${order.q})`
    : `SARIMA(${order.p},${order.d},${order.q})(${order.seasonalP},${order.seasonalD},${order.seasonalQ})[${order.seasonLength}]`;
}

describe('ANA-005 Bakery Predictor.Net 参数与 BIC 黄金', () => {
  it('只读绑定公开程序集并对三条固定模型做两次逐字段复验', () => {
    const evidence = loadEvidence();
    expect(evidence).toMatchObject({
      status: 'captured',
      parityStatus: 'oracle-fixed-model-numeric-and-parameter-golden-captured-ui-method-selection-and-raster-separate',
      source: {
        workbook: { sourceReadOnly: true, workbookWritten: false, privatePayloadRead: false, privatePayloadInterpreted: false },
        publicApi: { executionMode: 'isolated in-memory ForecastEngine; workbook not opened' },
      },
      restrictions: { automaticUiMethodSelectionCapturedHere: false, oracleUiRasterCapturedHere: false, productMayLoadOracleAtRuntime: false },
    });
    expect(sha256(evidence.source.workbook.path)).toBe(evidence.source.workbook.sha256);
    expect(sha256(evidence.source.publicApi.assemblyPath)).toBe(evidence.source.publicApi.assemblySha256);
    expect(evidence.captures).toHaveLength(3);
    for (const capture of [...evidence.captures, ...evidence.automaticArimaCandidateCaptures]) {
      expect(capture.repeat).toMatchObject({ exactConfigurationAndResultMatch: true });
      expect(capture.repeat.firstSha256).toMatch(/^[0-9A-F]{64}$/);
      expect(capture.repeat.firstSha256).toBe(capture.repeat.secondSha256);
      expect(capture.first.result.forecasts).toHaveLength(12);
    }
  });

  it('锁定 Oracle 三个最终模型的系数、RMSE 和信息准则', () => {
    const captures = loadEvidence().captures;
    expect(captures.map((capture) => ({
      name: capture.name,
      method: capture.first.configuration.bestMethod,
      ar: coefficients(capture.first.configuration.arimaModel.nonSeasonalARCoefficients),
      ma: coefficients(capture.first.configuration.arimaModel.nonSeasonalMACoefficients),
      seasonalAr: coefficients(capture.first.configuration.arimaModel.seasonalARCoefficients),
      seasonalMa: coefficients(capture.first.configuration.arimaModel.seasonalMACoefficients),
      rmse: capture.first.result.metrics.rmse,
      bic: capture.first.result.metrics.bic,
    }))).toEqual([
      { name: 'French Bread', method: 'ARIMA(2,1,1)', ar: [1.3307062575099375, -0.3333585110943368], ma: [0.9736191930397093], seasonalAr: [], seasonalMa: [], rmse: 175.13719384051635, bic: 10.420921143582683 },
      { name: 'Italian Bread', method: 'SARIMA(0,1,1)(1,0,0)', ar: [], ma: [0.6284420153524577], seasonalAr: [0.7796934435756296], seasonalMa: [], rmse: 356.02216052837963, bic: 11.809840542119463 },
      { name: 'Pizza', method: 'SARIMA(1,1,1)(1,0,1)', ar: [0.2148113382545615], ma: [-0.4647024673337558], seasonalAr: [0.8999444605825462], seasonalMa: [-0.4099806091000874], rmse: 1.7762867477127189, bic: 1.2687593510446669 },
    ]);
    for (const capture of captures) {
      const { metrics } = capture.first.result;
      const { advancedProperties } = capture.first.configuration.arimaModel;
      expect(capture.first.configuration.arimaModel.includeConstant).toBe(false);
      expect([metrics.aic, metrics.aicc, metrics.bic, advancedProperties.sigmaSquared, advancedProperties.unconditionalSumSquared].every(Number.isFinite)).toBe(true);
      expect(advancedProperties.sigmaSquared).toBeCloseTo(metrics.rmse ** 2, 8);
    }
  });

  it('Oracle 公共 API 的候选 BIC 严格选出与 UI 相同的三个模型', () => {
    const groups = loadEvidence().automaticArimaCandidateCaptures.reduce((result, capture) => {
      const captures = result.get(capture.name) ?? [];
      captures.push(capture);
      result.set(capture.name, captures);
      return result;
    }, new Map<string, Capture[]>());
    expect([...groups.values()].map((captures) => captures.reduce((best, current) => current.first.result.metrics.bic < best.first.result.metrics.bic ? current : best)).map((capture) => ({
      name: capture.name,
      method: orderLabel(capture),
    }))).toEqual([
      { name: 'French Bread', method: 'ARIMA(2,1,1)' },
      { name: 'Italian Bread', method: 'SARIMA(0,1,1)(1,0,0)[52]' },
      { name: 'Pizza', method: 'SARIMA(1,1,1)(1,0,1)[52]' },
    ]);
  });
});
