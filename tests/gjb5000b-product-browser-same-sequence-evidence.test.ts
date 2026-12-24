import { readArtifactJson } from './helpers/artifactJson';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseOpenModelDocument } from '../src/model/openModel';

const evidencePath = fileURLToPath(new URL('../artifacts/gjb5000b-product-browser-same-sequence-evidence.json', import.meta.url));
const replayPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json', import.meta.url));
const graphicalPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-graphical-conformance.json', import.meta.url));
const binary64PixelPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-pixel-conformance.json', import.meta.url));
const legacyPixelPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-pixel-conformance.json', import.meta.url));
const binary64RunAPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-a.json', import.meta.url));
const binary64RunBPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-b.json', import.meta.url));

type SvgView = {
  outerHtmlSha256: string;
  outerHtmlByteLength: number;
  viewBox: string;
  chartStyle: string;
  binCount: number;
  displayedTrials: number;
  belowRange: number;
  aboveRange: number;
  plot: { x: number; y: number; width: number; height: number; baseline: number };
  barCount?: number;
  barCountsSha256?: string;
  geometryPointCount: number;
  geometrySha256: string;
};

type BrowserEvidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  source: {
    path: string;
    sha256: string;
    oracleGraphicalConformanceSha256: string;
    oraclePixelConformanceSha256: string;
  };
  capture: {
    applicationUrl: string;
    entry: string;
    sourceResultOrigin: string;
    evidenceProvenance: string;
    geometryContractVersion: string;
    runId: string;
    modelHash: string;
    engineVersion: string;
    resultVersion: string;
    seed: number;
    completedTrials: number;
    calculationErrors: number;
    samplingMethod: string;
    percentileDirection: string;
  };
  views: Record<string, SvgView | {
    outerHtmlSha256: string;
    outerHtmlByteLength: number;
    rowsSha256: string;
    values: Record<string, string | number>;
  }>;
  rasterCapture: {
    entry: string;
    mediaType: string;
    width: number;
    height: number;
    deviceScale: number;
    runsPixelRepeatable: boolean;
    referenceDirectory: string;
    repeatDirectory: string;
    views: Record<string, { sha256: string; byteLength: number; repeatSha256: string }>;
    compatibilityProfile: {
      renderProfile: string;
      valueLabelFormat: string;
      width: number;
      height: number;
      deviceScale: number;
      runsPixelRepeatable: boolean;
      referenceDirectory: string;
      repeatDirectory: string;
      views: Record<string, { sha256: string; byteLength: number; repeatSha256: string }>;
    };
  };
  runtimeDependency: {
    oracleRequiredByProduction: boolean;
    oracleRequiredToReplayCommittedEvidence: boolean;
    oracleRequiredToRegenerateGoldenEvidence: boolean;
  };
  acceptance: Record<string, boolean>;
  diagnostics: string[];
};

type PixelConformance = {
  sources: {
    reference: { path: string; sha256: string };
    repeat: { path: string; sha256: string };
  };
  runConfiguration: { skipForecastTrialValues: boolean };
  comparisons: Array<{ contentBounds: { width: number; height: number } }>;
  acceptance: {
    oraclePixelGoldenAvailable: boolean;
  };
};

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

const evidence = readArtifactJson(evidencePath) as BrowserEvidence;
const replay = parseOpenModelDocument(readFileSync(replayPath, 'utf8')).results.simulation!;
const pixelPath = [binary64PixelPath, legacyPixelPath]
  .find((candidate) => sha256(candidate) === evidence.source.sha256
    || sha256(candidate) === evidence.source.oraclePixelConformanceSha256)
  ?? binary64PixelPath;
const pixel = readArtifactJson(pixelPath) as PixelConformance;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const svgNames = [
  'frequency-column',
  'frequency-area',
  'frequency-outline',
  'cumulative-outline',
  'reverse-cumulative-outline',
] as const;
const oracleMeanMarkerCompatibilityViews = {
  'frequency-column': { sha256: 'E5991B467CA158EBC61AA1D1B31B383393C35C5A971B5B705F19ECEDAAF28297', byteLength: 22570, repeatSha256: 'E5991B467CA158EBC61AA1D1B31B383393C35C5A971B5B705F19ECEDAAF28297' },
  'frequency-area': { sha256: '28BFF32F4FAFD3E1418A7FBD37BF1BC9556CF77680F112859B0A1B32A04869C8', byteLength: 33346, repeatSha256: '28BFF32F4FAFD3E1418A7FBD37BF1BC9556CF77680F112859B0A1B32A04869C8' },
  'frequency-outline': { sha256: 'CA74A81F3D152FE7A5C1E74EE426C39DC6AFFBB01917B66214395C8947E70F77', byteLength: 38189, repeatSha256: 'CA74A81F3D152FE7A5C1E74EE426C39DC6AFFBB01917B66214395C8947E70F77' },
  'cumulative-outline': { sha256: 'BD934C604046FFF79C335F42D1FF0E9B19B9ECE73E32CF6260FD400501E6959E', byteLength: 32047, repeatSha256: 'BD934C604046FFF79C335F42D1FF0E9B19B9ECE73E32CF6260FD400501E6959E' },
  'reverse-cumulative-outline': { sha256: '915D45987361D57ADF64234265ABBFA514594E52D4464C1958C4BEC2A63838D3', byteLength: 32594, repeatSha256: '915D45987361D57ADF64234265ABBFA514594E52D4464C1958C4BEC2A63838D3' },
};

describe('GJB 5000B 产品浏览器 external-sequence SVG 证据', () => {
  it('绑定 replay、Oracle 图形与 Oracle pixel artifact SHA，并保持同一运行谱系', () => {
    expect(sha256(evidencePath)).toBe('E9D1AE6E38CD952EF20279A2C573C44CC154B52D00773825143B13F514BFF8D8');
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-product-browser-same-sequence-rendering',
      status: 'same-sequence-svg-and-png-browser-evidence-captured',
      source: {
        path: 'artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json',
        sha256: sha256(replayPath),
        oracleGraphicalConformanceSha256: sha256(graphicalPath),
        oraclePixelConformanceSha256: sha256(pixelPath),
      },
      capture: {
        applicationUrl: 'http://127.0.0.1:5173/',
        entry: 'development-only-same-origin-acceptance-open-model',
        sourceResultOrigin: 'simulation',
        evidenceProvenance: 'product-derived',
        geometryContractVersion: 'distribution-svg-1.0.0',
        runId: replay.runId,
        modelHash: replay.modelHash,
        engineVersion: replay.engineVersion,
        resultVersion: replay.resultVersion,
        seed: 999,
        completedTrials: 1000,
        calculationErrors: 0,
        samplingMethod: 'monte-carlo',
        percentileDirection: 'below',
      },
    });
    expect(pixel.sources.reference).toMatchObject({
      path: binary64RunAPath,
      sha256: sha256(binary64RunAPath),
    });
    expect(pixel.sources.repeat).toMatchObject({
      path: binary64RunBPath,
      sha256: sha256(binary64RunBPath),
    });
    expect(pixel.runConfiguration.skipForecastTrialValues).toBe(false);
    expect(replay).toMatchObject({
      runId: 'run-a8252f2452728156-0002',
      modelHash: 'fnv1a64:24ac34d508b5ac92',
      seed: 999,
      requestedTrials: 1000,
      completedTrials: 1000,
      calculationErrors: 0,
      percentileDirection: 'below',
      executionMode: 'external-sequence',
    });
  });

  it('五类 SVG 均锁定 640×290、50 bins、997 displayed、3 below、0 above 与各自图形语义', () => {
    expect(Object.keys(evidence.views)).toEqual([...svgNames, 'statistics-table', 'percentiles-table']);
    for (const name of svgNames) {
      const view = evidence.views[name] as SvgView;
      expect(view).toMatchObject({
        viewBox: '0 0 640 290',
        binCount: 50,
        displayedTrials: 997,
        belowRange: 3,
        aboveRange: 0,
        plot: { x: 65, y: 45, width: 535, height: 190, baseline: 235 },
      });
      expect(view.outerHtmlSha256).toMatch(/^[0-9A-F]{64}$/);
      expect(view.geometrySha256).toMatch(/^[0-9A-F]{64}$/);
      expect(view.outerHtmlByteLength).toBeGreaterThan(0);
    }

    expect(evidence.views['frequency-column']).toMatchObject({
      chartStyle: 'column',
      barCount: 50,
      geometryPointCount: 50,
    });
    expect((evidence.views['frequency-column'] as SvgView).barCountsSha256).toMatch(/^[0-9A-F]{64}$/);
    expect(evidence.views['frequency-area']).toMatchObject({ chartStyle: 'area', geometryPointCount: 50 });
    expect(evidence.views['frequency-outline']).toMatchObject({ chartStyle: 'outline', geometryPointCount: 50 });
    expect(evidence.views['cumulative-outline']).toMatchObject({ chartStyle: 'outline', geometryPointCount: 51 });
    expect(evidence.views['reverse-cumulative-outline']).toMatchObject({ chartStyle: 'outline', geometryPointCount: 51 });
    expect((evidence.views['frequency-column'] as SvgView).geometrySha256)
      .toBe((evidence.views['frequency-area'] as SvgView).geometrySha256);
    expect((evidence.views['frequency-column'] as SvgView).geometrySha256)
      .toBe((evidence.views['frequency-outline'] as SvgView).geometrySha256);
  });

  it('Statistics 与 Percentiles 表绑定捕获值和完整试验分母', () => {
    expect(evidence.views['statistics-table']).toMatchObject({
      values: {
        count: 1000,
        mean: '0.0607',
        median: '0.0611',
        standardDeviation: '0.0103',
        skewness: '-0.1264',
        kurtosis: '2.77',
        minimum: '0.0298',
        maximum: '0.088',
      },
    });
    expect(evidence.views['percentiles-table']).toMatchObject({
      values: { p10: '0.0471', p25: '0.0537', p50: '0.0611', p75: '0.0681', p90: '0.0738' },
    });
    for (const name of ['statistics-table', 'percentiles-table'] as const) {
      const table = evidence.views[name] as { outerHtmlSha256: string; outerHtmlByteLength: number; rowsSha256: string };
      expect(table.outerHtmlSha256).toMatch(/^[0-9A-F]{64}$/);
      expect(table.rowsSha256).toMatch(/^[0-9A-F]{64}$/);
      expect(table.outerHtmlByteLength).toBeGreaterThan(0);
    }
  });

  it('五类产品 PNG 的 reference/repeat 文件、SHA、长度和 640×290 原生栅格尺寸完整绑定', () => {
    expect(evidence.rasterCapture).toMatchObject({
      entry: 'development-only-browser-native-svg-canvas-raster',
      mediaType: 'image/png',
      width: 640,
      height: 290,
      deviceScale: 1,
      runsPixelRepeatable: true,
      referenceDirectory: 'artifacts/gjb5000b-product-browser-charts',
      repeatDirectory: 'artifacts/gjb5000b-product-browser-charts-repeat',
    });
    expect(Object.keys(evidence.rasterCapture.views)).toEqual(svgNames);
    for (const name of svgNames) {
      const metadata = evidence.rasterCapture.views[name]!;
      const referencePath = resolve(evidence.rasterCapture.referenceDirectory, `${name}.png`);
      const repeatPath = resolve(evidence.rasterCapture.repeatDirectory, `${name}.png`);
      expect(existsSync(referencePath), referencePath).toBe(true);
      expect(existsSync(repeatPath), repeatPath).toBe(true);
      const reference = readFileSync(referencePath);
      const repeat = readFileSync(repeatPath);
      expect(reference.subarray(0, pngSignature.length)).toEqual(pngSignature);
      expect(repeat.subarray(0, pngSignature.length)).toEqual(pngSignature);
      expect(reference).toHaveLength(metadata.byteLength);
      expect(sha256(referencePath)).toBe(metadata.sha256);
      expect(sha256(repeatPath)).toBe(metadata.repeatSha256);
      expect(metadata.repeatSha256).toBe(metadata.sha256);
      expect([reference.readUInt32BE(16), reference.readUInt32BE(20)]).toEqual([640, 290]);
      expect([repeat.readUInt32BE(16), repeat.readUInt32BE(20)]).toEqual([640, 290]);
    }
  });

  it('兼容配置五类 PNG 绑定显式 profile/百分比标签、674×364 与逐图 repeat SHA', () => {
    const compatibility = evidence.rasterCapture.compatibilityProfile;
    expect(compatibility).toMatchObject({
      renderProfile: 'oracle-crystal-ball-11.1',
      valueLabelFormat: 'percentage',
      width: 674,
      height: 364,
      deviceScale: 1,
      runsPixelRepeatable: true,
      referenceDirectory: 'artifacts/gjb5000b-product-browser-charts-compatible',
      repeatDirectory: 'artifacts/gjb5000b-product-browser-charts-compatible-repeat',
    });
    expect(Object.keys(compatibility.views)).toEqual(svgNames);
    expect(compatibility.views).toEqual(oracleMeanMarkerCompatibilityViews);
    for (const name of svgNames) {
      const metadata = compatibility.views[name]!;
      const referencePath = resolve(compatibility.referenceDirectory, `${name}.png`);
      const repeatPath = resolve(compatibility.repeatDirectory, `${name}.png`);
      expect(existsSync(referencePath), referencePath).toBe(true);
      expect(existsSync(repeatPath), repeatPath).toBe(true);
      const reference = readFileSync(referencePath);
      const repeat = readFileSync(repeatPath);
      expect(reference.subarray(0, pngSignature.length)).toEqual(pngSignature);
      expect(repeat.subarray(0, pngSignature.length)).toEqual(pngSignature);
      expect(reference).toHaveLength(metadata.byteLength);
      expect(repeat).toHaveLength(metadata.byteLength);
      expect(sha256(referencePath)).toBe(metadata.sha256);
      expect(sha256(repeatPath)).toBe(metadata.repeatSha256);
      expect(metadata.repeatSha256).toBe(metadata.sha256);
      expect([reference.readUInt32BE(16), reference.readUInt32BE(20)]).toEqual([674, 364]);
      expect([repeat.readUInt32BE(16), repeat.readUInt32BE(20)]).toEqual([674, 364]);
    }
  });

  it('产品回放无需 Oracle runtime，且视口一致但仍有像素差异时绝不升级跨渲染器 parity', () => {
    expect(evidence.runtimeDependency).toEqual({
      oracleRequiredByProduction: false,
      oracleRequiredToReplayCommittedEvidence: false,
      oracleRequiredToRegenerateGoldenEvidence: true,
    });
    expect(evidence.acceptance).toEqual({
      openModelRestoredInRealBrowser: true,
      productSameSequenceDataEvidenceAvailable: true,
      productSameSequenceSvgEvidenceAvailable: true,
      productFiveChartViewsCaptured: true,
      productStatisticsAndPercentilesCaptured: true,
      productSameSequencePixelEvidenceAvailable: true,
      productSameSequencePixelsRepeatable: true,
      oracleCompatibleProfilePixelEvidenceAvailable: true,
      oracleCompatibleProfilePixelsRepeatable: true,
      oracleAndProductViewportEqual: true,
      strictCrossRendererPixelParity: false,
    });
    expect(pixel.acceptance).toMatchObject({
      oraclePixelGoldenAvailable: true,
    });
    expect(pixel.comparisons[0]!.contentBounds).toMatchObject({ width: 674, height: 364 });
    expect([evidence.rasterCapture.compatibilityProfile.width, evidence.rasterCapture.compatibilityProfile.height])
      .toEqual([pixel.comparisons[0]!.contentBounds.width, pixel.comparisons[0]!.contentBounds.height]);
    expect(evidence.diagnostics.join('')).toMatch(/兼容配置.*674×364.*兼容配置已绑定.*Oracle.*像素黄金/);
  });
});
