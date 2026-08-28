import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const artifactPath = resolve(process.cwd(), 'artifacts/ana-005-bakery-fixed-native-raster-comparison.json');

type Raster = {
  path: string;
  sha256: string;
  byteLength: number;
  width: number;
  height: number;
  productDerived: boolean;
  oracleRasterGold: boolean;
};

type Evidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  safety: Record<string, boolean | string>;
  contract: Record<string, boolean | number | string>;
  series: Array<{
    name: string;
    parameterSource: string;
    resultLineage: { runId: string; modelHash: string; resultVersion: string; engineVersion: string };
    oracle: Raster & { entry: string };
    product: {
      svgPath: string; pngPath: string; pngSha256: string; repeatPngSha256: string; byteLength: number;
      width: number; height: number; presentation: string; renderProfile: string; productDerived: boolean; oracleGoldenResult: boolean;
    };
    comparison: {
      status: string; width: number; height: number; pixelCount: number; differingPixels: number; exactPixelRatio: number;
      meanAbsoluteChannelError: number; rootMeanSquareChannelError: number; maximumChannelError: number;
      diagnostic: string; differencePath: string; exactPixelMatch: boolean;
    };
  }>;
  releaseGate: Record<string, string>;
};

function loadEvidence() {
  return JSON.parse(readFileSync(artifactPath, 'utf8')) as Evidence;
}

function bytes(path: string) {
  return readFileSync(resolve(process.cwd(), path));
}

function sha256(path: string) {
  return createHash('sha256').update(bytes(path)).digest('hex').toUpperCase();
}

function expectPng(path: string) {
  const content = bytes(path);
  expect(content.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
}

describe('ANA-005/GFX-004 Bakery 固定参数立体原生图离线证据', () => {
  it('锁定证据类型、安全边界和诚实的非像素一致状态', () => {
    const evidence = loadEvidence();
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'ana-005-bakery-fixed-parameter-native-raster-comparison',
      status: 'different-not-pixel-identical',
      safety: {
        productRuntimeDependencyOnOracle: false,
        oracleRuntimeLoadedByProduct: false,
        oraclePrivatePayloadRead: false,
        rasterizerIncludedInBrowserProductionBundle: false,
      },
      contract: {
        parameterMode: 'fixed-public-parameters', numericReplayTolerance: 1e-9,
        presentation: 'native-3d', width: 546, height: 326,
        repeatProductRasterRequired: true, automaticParameterEstimationParity: false, pixelParityClaimed: false,
      },
      releaseGate: {
        fixedParameterNumericReplay: 'matched-within-1e-9', productRasterRepeatability: 'matched',
        productVsOraclePixelParity: 'different',
        automaticParameterEstimation: 'blocked-different-objective-trajectory-or-stopping-contract',
      },
    });
    expect(evidence.series.map(({ name }) => name)).toEqual(['French Bread', 'Italian Bread', 'Pizza']);
  });

  it('绑定 Oracle 输入图与产品两次可重复 PNG 的真实 SHA-256、字节和 546×326 尺寸', () => {
    const evidence = loadEvidence();
    expect(evidence.series.map(({ oracle }) => oracle.sha256)).toEqual([
      'CD7673A6A233B62145C0AFF421EB6BC4F2C0B71FC0DAF7F34C2B85181981B4FB',
      '87CE302507E38EC4DB2EA50E22D137098774D6C5407697C33CD6AA4AEB3CF159',
      'B25C7416EB620E4EFF5CEE564BC6F0C9EAAE5B6F05C322642D12F6D602CE3181',
    ]);
    for (const series of evidence.series) {
      expect(series.oracle).toMatchObject({ width: 546, height: 326, productDerived: false, oracleRasterGold: true });
      expect(sha256(series.oracle.path)).toBe(series.oracle.sha256);
      expect(statSync(resolve(process.cwd(), series.oracle.path)).size).toBe(series.oracle.byteLength);
      expectPng(series.oracle.path);

      expect(series.product).toMatchObject({
        width: 546, height: 326, presentation: 'native-3d', renderProfile: 'oracle-predictor-native-3d-autonomous',
        productDerived: true, oracleGoldenResult: false,
      });
      expect(series.product.repeatPngSha256).toBe(series.product.pngSha256);
      expect(sha256(series.product.pngPath)).toBe(series.product.pngSha256);
      expect(statSync(resolve(process.cwd(), series.product.pngPath)).size).toBe(series.product.byteLength);
      expectPng(series.product.pngPath);
      expect(existsSync(resolve(process.cwd(), series.product.svgPath))).toBe(true);
    }
  });

  it('谱系完整且产品不冒充 Oracle gold，差异图存在且比较指标有限合法', () => {
    const evidence = loadEvidence();
    const runIds = new Set<string>();
    const modelHashes = new Set<string>();
    for (const series of evidence.series) {
      expect(series.parameterSource).toBe('fixed');
      expect(series.resultLineage).toMatchObject({ resultVersion: '1.0.0', engineVersion: '0.2.0' });
      expect(series.resultLineage.runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4}$/);
      expect(series.resultLineage.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
      runIds.add(series.resultLineage.runId);
      modelHashes.add(series.resultLineage.modelHash);

      const comparison = series.comparison;
      expect(comparison).toMatchObject({ status: 'different', width: 546, height: 326, exactPixelMatch: false });
      expect(comparison.pixelCount).toBe(546 * 326);
      expect(Number.isSafeInteger(comparison.differingPixels)).toBe(true);
      expect(comparison.differingPixels).toBeGreaterThan(0);
      expect(comparison.differingPixels).toBeLessThanOrEqual(comparison.pixelCount);
      expect(comparison.exactPixelRatio).toBeCloseTo(1 - comparison.differingPixels / comparison.pixelCount, 15);
      expect(comparison.exactPixelRatio).toBeGreaterThanOrEqual(0);
      expect(comparison.exactPixelRatio).toBeLessThan(1);
      for (const value of [comparison.meanAbsoluteChannelError, comparison.rootMeanSquareChannelError, comparison.maximumChannelError]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(255);
      }
      expect(comparison.rootMeanSquareChannelError).toBeGreaterThanOrEqual(comparison.meanAbsoluteChannelError);
      expect(existsSync(resolve(process.cwd(), comparison.differencePath))).toBe(true);
      expectPng(comparison.differencePath);
      expect(comparison.diagnostic).toMatch(/RGBA 差异/);
    }
    expect(runIds.size).toBe(3);
    expect(modelHashes.size).toBe(3);
    expect(evidence.contract.pixelParityClaimed).toBe(false);
    expect(evidence.safety.productRuntimeDependencyOnOracle).toBe(false);
  });
});
