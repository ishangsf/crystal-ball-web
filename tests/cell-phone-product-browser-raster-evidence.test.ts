import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const artifactPath = 'artifacts/cell-phone-product-browser-raster-evidence.json';
const builderPath = 'scripts/build-cell-phone-product-browser-raster-evidence.ts';
const replayPath = 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json';
const goldenPath = 'artifacts/cell-phone-oracle-chart-golden.json';
const rendererPath = 'artifacts/cell-phone-oracle-sequence-renderer-conformance.json';
const names = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'];
const artifactSha = '3A4AA40A901C9A241994066260E1C60AC70C88FCFD85771B5B1217BB8CF6CE11';
const expectedMetrics: Record<string, { differingPixels: number; exactPixelRatio: number }> = {
  'frequency-column': { differingPixels: 58575, exactPixelRatio: 0.7826530612244897 },
  'frequency-area': { differingPixels: 45587, exactPixelRatio: 0.8308460111317254 },
  'frequency-outline': { differingPixels: 45844, exactPixelRatio: 0.8298923933209648 },
  'cumulative-outline': { differingPixels: 53073, exactPixelRatio: 0.8030686456400742 },
  'reverse-cumulative-outline': { differingPixels: 53920, exactPixelRatio: 0.7999257884972171 },
};
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const dependencyReady = existsSync(artifactPath) && existsSync(builderPath);

function loadEvidence() { return JSON.parse(readFileSync(artifactPath, 'utf8')) as any; }

function audit(candidate: any) {
  if (candidate.schemaVersion !== '1.0.0' || candidate.evidenceType !== 'cell-phone-product-browser-raster-evidence') throw new Error('Cell Phone browser raster schema 无效。');
  if (candidate.rendering.width !== 700 || candidate.rendering.height !== 385 || !candidate.rendering.noScaling || !candidate.rendering.noInterpolation) throw new Error('必须原生 700×385 直接比较。');
  if (!candidate.rendering.browserRuntime || candidate.rendering.browserScreenshot
    || candidate.rendering.chain !== 'in-app-browser-production-svg-canvas-native-png') throw new Error('必须绑定真实浏览器 ChartSvg→Canvas 证据链。');
  if (candidate.renderings?.length !== 5 || candidate.renderings.some((item: any, index: number) => item.name !== names[index])) throw new Error('必须按固定顺序包含五类图形。');
  for (const rendering of candidate.renderings) {
    const expectedView = rendering.name.startsWith('frequency-') ? 'Probability'
      : rendering.name === 'cumulative-outline' ? 'Cumulative' : 'Reverse Cumulative';
    if (rendering.view !== expectedView || rendering.showMeanMarker !== true) throw new Error('五图视图/均值标记合同无效。');
    if (rendering.product.width !== 700 || rendering.product.height !== 385 || rendering.product.sha256 !== rendering.product.repeatSha256) throw new Error('产品 A/B PNG 必须原生同尺寸且字节重复。');
    if (rendering.oracle.width !== 700 || rendering.oracle.height !== 385) throw new Error('Oracle golden 必须是 700×385 内容区。');
    const comparison = rendering.comparison;
    if (comparison.status !== 'different' || comparison.exactPixelMatch || comparison.differingPixels <= 0
      || !(comparison.exactPixelRatio >= 0 && comparison.exactPixelRatio < 1)
      || ![comparison.meanAbsoluteChannelError, comparison.rootMeanSquareChannelError].every(Number.isFinite)
      || comparison.maximumChannelError < 0 || comparison.maximumChannelError > 255) throw new Error('非零 RGBA 差异不得升级为 parity。');
  }
  if (candidate.status !== 'strict-pixel-parity-different' || candidate.acceptance.strictCrossRendererPixelParity
    || candidate.acceptance.browserRgbaPixelParity || candidate.acceptance.autonomousRngParity
    || candidate.replayContract.productModelReplay || candidate.replayContract.productRunId !== null
    || candidate.replayContract.autonomousRngParity) throw new Error('external-sequence/browser 证据不得冒充自主 RNG 或 Oracle pixel parity。');
  if (candidate.runtimeDependency.oracleRequiredByProduction || candidate.runtimeDependency.oracleRequiredToReplayCommittedEvidence
    || !candidate.runtimeDependency.oracleRequiredToRegenerateEvidence) throw new Error('生产运行时不得依赖 Oracle。');
}

describe('Cell Phone 产品浏览器五图与 Oracle 700×385 像素证据', () => {
  it('必须先生成独立 browser raster artifact 与 builder', () => {
    expect(existsSync(builderPath), `缺少 ${builderPath}`).toBe(true);
    expect(existsSync(artifactPath), `缺少 ${artifactPath}`).toBe(true);
  });

  it.skipIf(!dependencyReady)('绑定 Cell Phone replay/golden/renderer/source 和 700×385 图形合同', () => {
    const evidence = loadEvidence();
    expect(sha256(artifactPath)).toBe(artifactSha);
    const replay = JSON.parse(readFileSync(replayPath, 'utf8')) as any;
    expect(evidence.sources).toMatchObject({
      replay: { sha256: sha256(replayPath), runId: replay.results.simulation.runId, modelHash: replay.results.simulation.modelHash, resultVersion: '1.1.0' },
      oracleChartGolden: { sha256: sha256(goldenPath) }, rendererConformance: { sha256: sha256(rendererPath) },
      workbookSha256: '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610', forecastReference: 'Model!D15',
    });
    expect(evidence.replayContract).toMatchObject({ executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: false }, productModelReplay: false, productRunId: null, autonomousRngParity: false });
    expect(replay.results.simulation.oracleChartContract).toMatchObject({ version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-700x385-v1', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: false }, nativeContentCrop: { width: 700, height: 385 } });
    for (const source of [evidence.sources.replay, evidence.sources.oracleChartGolden, evidence.sources.rendererConformance]) expect(sha256(source.path)).toBe(source.sha256);
  });

  it.skipIf(!dependencyReady)('产品 A/B 与逐图 RGBA 指标可从真实 PNG 复算', () => {
    const evidence = loadEvidence();
    audit(evidence);
    for (const rendering of evidence.renderings) {
      for (const path of [rendering.product.runAPath, rendering.product.runBPath]) expect(sha256(path)).toBe(rendering.product.sha256);
      expect(statSync(rendering.product.runAPath).size).toBe(rendering.product.byteLength);
      const productA = decodePngRgba(readFileSync(rendering.product.runAPath));
      const productB = decodePngRgba(readFileSync(rendering.product.runBPath));
      const oracle = decodePngRgba(readFileSync(rendering.oracle.stableContentPath));
      expect([productA.width, productA.height, productB.width, productB.height, oracle.width, oracle.height]).toEqual([700, 385, 700, 385, 700, 385]);
      expect(compareRgbaPixels(productA, productB)).toMatchObject({ status: 'matched', differingPixels: 0, exactPixelRatio: 1, maximumChannelError: 0 });
      expect(rendering.comparison).toMatchObject(compareRgbaPixels(oracle, productA));
      expect(rendering.comparison).toMatchObject(expectedMetrics[rendering.name]);
      const difference = decodePngRgba(readFileSync(rendering.comparison.differencePath));
      expect([difference.width, difference.height]).toEqual([700, 385]);
    }
  });

  it.skipIf(!dependencyReady)('状态、均值、缩放和 parity 篡改全部 fail closed', () => {
    const evidence = loadEvidence();
    for (const mutate of [
      (value: any) => { value.status = 'strict-pixel-parity-matched'; },
      (value: any) => { value.rendering.noScaling = false; },
      (value: any) => { value.renderings[3].showMeanMarker = false; },
      (value: any) => { value.acceptance.autonomousRngParity = true; },
      (value: any) => { value.runtimeDependency.oracleRequiredByProduction = true; },
    ]) { const copy = structuredClone(evidence); mutate(copy); expect(() => audit(copy)).toThrow(); }
  });
});
