import { readArtifactJson } from './helpers/artifactJson';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, cropRgbaImage, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const comparisonPath = fileURLToPath(new URL('../artifacts/gjb5000b-product-oracle-pixel-comparison.json', import.meta.url));
const browserEvidencePath = fileURLToPath(new URL('../artifacts/gjb5000b-product-browser-same-sequence-evidence.json', import.meta.url));
const binary64PixelPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-pixel-conformance.json', import.meta.url));
const legacyPixelPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-pixel-conformance.json', import.meta.url));
const oracleWindowPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-a.json', import.meta.url));
const replayPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json', import.meta.url));
const expectedNames = [
  'frequency-column',
  'frequency-area',
  'frequency-outline',
  'cumulative-outline',
  'reverse-cumulative-outline',
] as const;
const oracleMeanMarkerMetrics: Record<string, Partial<PixelMetrics>> = {
  'frequency-column': { differingPixels: 35478, exactPixelRatio: 0.8553901588026217, meanAbsoluteChannelError: 6.009996494603319, rootMeanSquareChannelError: 27.398512065684173, maximumChannelError: 242 },
  'frequency-area': { differingPixels: 19426, exactPixelRatio: 0.9208187954478756, meanAbsoluteChannelError: 4.3739116966119935, rootMeanSquareChannelError: 23.869025491851875, maximumChannelError: 240 },
  'frequency-outline': { differingPixels: 22221, exactPixelRatio: 0.9094262562363452, meanAbsoluteChannelError: 4.729318159585222, rootMeanSquareChannelError: 23.846455300473814, maximumChannelError: 255 },
  'cumulative-outline': { differingPixels: 31876, exactPixelRatio: 0.8700720644340822, meanAbsoluteChannelError: 8.859996086999054, rootMeanSquareChannelError: 36.1124442625075, maximumChannelError: 255 },
  'reverse-cumulative-outline': { differingPixels: 32225, exactPixelRatio: 0.8686495255486354, meanAbsoluteChannelError: 9.249449734242019, rootMeanSquareChannelError: 37.420152216769175, maximumChannelError: 255 },
};

type PixelMetrics = {
  status: string;
  width: number | null;
  height: number | null;
  pixelCount: number;
  differingPixels: number | null;
  exactPixelRatio: number | null;
  meanAbsoluteChannelError: number | null;
  rootMeanSquareChannelError: number | null;
  maximumChannelError: number | null;
  diagnostic: string;
};

type ComparisonArtifact = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  sources: {
    browserEvidence: { path: string; sha256: string };
    oraclePixelEvidence: { path: string; sha256: string };
    oracleWindowEvidence: { path: string; sha256: string };
    replaySha256: string;
    runId: string;
    modelHash: string;
    completedTrials: number;
  };
  comparisons: Array<{
    name: string;
    product: { path: string; sha256: string; byteLength: number; width: number; height: number; deviceScale: number; renderProfile: string; valueLabelFormat: string };
    productRepeat: { path: string; sha256: string; byteLength: number; pixels: PixelMetrics };
    oracle: {
      path: string;
      screenshotSha256: string;
      contentBounds: { left: number; top: number; width: number; height: number };
      width: number;
      height: number;
    };
    strictCrossRendererPixels: PixelMetrics;
  }>;
  diagnosedRenderingDifferences: Array<{
    code: string;
    severity: string;
    oracle: string;
    product: string;
    solution: string;
  }>;
  runtimeDependency: {
    oracleRequiredByProduction: boolean;
    oracleRequiredToReplayCommittedEvidence: boolean;
    oracleRequiredToRegenerateGoldenEvidence: boolean;
  };
  acceptance: Record<string, boolean>;
  diagnostics: string[];
};

type BrowserEvidence = {
  source: { sha256: string };
  capture: { runId: string; modelHash: string; seed: number; completedTrials: number; calculationErrors: number; percentileDirection: string };
  rasterCapture: {
    compatibilityProfile: {
      renderProfile: string;
      valueLabelFormat: string;
      views: Record<string, { sha256: string; byteLength: number; repeatSha256: string }>;
    };
  };
};

type OracleWindowEvidence = {
  graphicalAnalysis: { screenshots: Array<{ name: string; path: string; sha256: string }> };
};

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

const artifact = readArtifactJson(comparisonPath) as ComparisonArtifact;
const browser = readArtifactJson(browserEvidencePath) as BrowserEvidence;
const oracleWindow = readArtifactJson(oracleWindowPath) as OracleWindowEvidence;
const oraclePixelPath = [binary64PixelPath, legacyPixelPath]
  .find((candidate) => sha256(candidate) === artifact.sources.oraclePixelEvidence.sha256)
  ?? binary64PixelPath;

function auditNoPixelParityUpgrade(candidate: ComparisonArtifact): void {
  if (candidate.status !== 'strict-pixel-parity-blocked' || candidate.acceptance.strictCrossRendererPixelParity) throw new Error('非零跨渲染器差异不得升级 parity。');
  if (candidate.comparisons.map(({ name }) => name).join('|') !== expectedNames.join('|')) throw new Error('五类图形集合无效。');
  for (const comparison of candidate.comparisons) {
    if (comparison.product.sha256 !== browser.rasterCapture.compatibilityProfile.views[comparison.name]?.sha256) throw new Error('均值标记兼容 PNG 谱系无效。');
    if (comparison.strictCrossRendererPixels.status !== 'different' || comparison.strictCrossRendererPixels.differingPixels === 0) throw new Error('跨渲染器差异状态无效。');
  }
}

describe('GJB 5000B 产品与 Oracle 同序列像素比较证据', () => {
  it('绑定 browser、Oracle pixel/window 与 normalized replay SHA 和同一 1000 次运行谱系', () => {
    expect(sha256(comparisonPath)).toBe('5A9411083F0888FBE65E6687AE9E7E29B834D94402DC079552630F0295B9FF84');
    expect(artifact).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-product-oracle-same-sequence-pixel-comparison',
      status: 'strict-pixel-parity-blocked',
      sources: {
        browserEvidence: { path: browserEvidencePath, sha256: sha256(browserEvidencePath) },
        oraclePixelEvidence: { path: oraclePixelPath, sha256: sha256(oraclePixelPath) },
        oracleWindowEvidence: { path: oracleWindowPath, sha256: sha256(oracleWindowPath) },
        replaySha256: sha256(replayPath),
        runId: browser.capture.runId,
        modelHash: browser.capture.modelHash,
        completedTrials: 1000,
      },
    });
    expect(browser.capture).toMatchObject({
      runId: 'run-a8252f2452728156-0002',
      modelHash: 'fnv1a64:24ac34d508b5ac92',
      seed: 999,
      completedTrials: 1000,
      calculationErrors: 0,
      percentileDirection: 'below',
    });
    expect(browser.source.sha256).toBe(artifact.sources.replaySha256);
  });

  it('五类兼容配置 reference/repeat PNG 绑定文件 SHA/长度/674×364，实际 RGBA 均逐像素重复', () => {
    expect(artifact.comparisons.map((item) => item.name)).toEqual(expectedNames);
    for (const comparison of artifact.comparisons) {
      const raster = browser.rasterCapture.compatibilityProfile.views[comparison.name]!;
      expect(comparison.product).toMatchObject({
        sha256: raster.sha256,
        byteLength: raster.byteLength,
        width: 674,
        height: 364,
        deviceScale: 1,
        renderProfile: 'oracle-crystal-ball-11.1',
        valueLabelFormat: 'percentage',
      });
      expect(comparison.productRepeat.sha256).toBe(raster.repeatSha256);
      expect(comparison.productRepeat.byteLength).toBe(raster.byteLength);
      expect(comparison.productRepeat.pixels).toEqual({
        status: 'matched',
        width: 674,
        height: 364,
        pixelCount: 674 * 364,
        differingPixels: 0,
        exactPixelRatio: 1,
        meanAbsoluteChannelError: 0,
        rootMeanSquareChannelError: 0,
        maximumChannelError: 0,
        diagnostic: 'RGBA 像素逐值一致。',
      });
      expect(existsSync(comparison.product.path), comparison.product.path).toBe(true);
      expect(existsSync(comparison.productRepeat.path), comparison.productRepeat.path).toBe(true);
      const referenceBytes = readFileSync(comparison.product.path);
      const repeatBytes = readFileSync(comparison.productRepeat.path);
      expect(referenceBytes).toHaveLength(comparison.product.byteLength);
      expect(repeatBytes).toHaveLength(comparison.product.byteLength);
      expect(sha256(comparison.product.path)).toBe(comparison.product.sha256);
      expect(sha256(comparison.productRepeat.path)).toBe(comparison.productRepeat.sha256);
      const reference = decodePngRgba(referenceBytes);
      const repeat = decodePngRgba(repeatBytes);
      expect(reference).toMatchObject({ width: 674, height: 364 });
      expect(repeat).toMatchObject({ width: 674, height: 364 });
      expect(compareRgbaPixels(reference, repeat)).toMatchObject(comparison.productRepeat.pixels);
    }
  });

  it('每类 Oracle 来源 PNG/SHA/crop 均绑定，同尺寸比较必须为 different 且有限指标与实际 RGBA 一致', () => {
    for (const comparison of artifact.comparisons) {
      const oracle = oracleWindow.graphicalAnalysis.screenshots.find((item) => item.name === comparison.name)!;
      expect(comparison.oracle).toEqual({
        path: oracle.path,
        screenshotSha256: oracle.sha256,
        contentBounds: { left: 16, top: 79, width: 674, height: 364 },
        width: 674,
        height: 364,
      });
      expect(sha256(comparison.oracle.path)).toBe(comparison.oracle.screenshotSha256);
      const product = decodePngRgba(readFileSync(comparison.product.path));
      const oracleContent = cropRgbaImage(
        decodePngRgba(readFileSync(comparison.oracle.path)),
        comparison.oracle.contentBounds,
      );
      expect(compareRgbaPixels(oracleContent, product)).toEqual(comparison.strictCrossRendererPixels);
      expect(comparison.strictCrossRendererPixels).toMatchObject(oracleMeanMarkerMetrics[comparison.name]!);
      expect(comparison.strictCrossRendererPixels).toMatchObject({
        status: 'different',
        width: 674,
        height: 364,
        pixelCount: 674 * 364,
      });
      expect(comparison.strictCrossRendererPixels.differingPixels).toBeGreaterThan(0);
      expect(comparison.strictCrossRendererPixels.exactPixelRatio).toBeLessThan(1);
      expect([
        comparison.strictCrossRendererPixels.exactPixelRatio,
        comparison.strictCrossRendererPixels.meanAbsoluteChannelError,
        comparison.strictCrossRendererPixels.rootMeanSquareChannelError,
        comparison.strictCrossRendererPixels.maximumChannelError,
      ].every((value) => value !== null && Number.isFinite(value))).toBe(true);
    }
  });

  it('视口/轴/标签/色板/内层数据区/累计双轴已解决，仅排版仍阻塞，生产回放不依赖 Oracle runtime', () => {
    expect(artifact.diagnosedRenderingDifferences.map((item) => [item.code, item.severity])).toEqual([
      ['GFX-VIEWPORT-001', 'resolved'],
      ['GFX-AXIS-Y-001', 'resolved'],
      ['GFX-AXIS-X-001', 'resolved'],
      ['GFX-LABEL-001', 'resolved'],
      ['GFX-BACKGROUND-COLOR-002', 'resolved'],
      ['GFX-INNER-PLOT-003', 'resolved'],
      ['GFX-CUMULATIVE-AXIS-004', 'resolved'],
      ['GFX-TYPOGRAPHY-LAYOUT-002', 'blocking'],
    ]);
    expect(artifact.diagnosedRenderingDifferences.map((item) => item.code)).toEqual([
      'GFX-VIEWPORT-001',
      'GFX-AXIS-Y-001',
      'GFX-AXIS-X-001',
      'GFX-LABEL-001',
      'GFX-BACKGROUND-COLOR-002',
      'GFX-INNER-PLOT-003',
      'GFX-CUMULATIVE-AXIS-004',
      'GFX-TYPOGRAPHY-LAYOUT-002',
    ]);
    expect(artifact.diagnosedRenderingDifferences.map((item) => item.oracle).join('')).toMatch(/674×364.*nice ceiling 48.*按 4.*4\.00%\/5\.00%\/6\.00%\/7\.00%\/8\.00%.*平均值 = 6\.07%.*不透明浅灰.*数据区为 72\/41\/540\/291.*0\.00–1\.00.*0–1000.*Oracle Forecast 窗口字体/);
    expect(artifact.diagnosedRenderingDifferences.filter((item) => item.severity === 'blocking'))
      .toEqual([expect.objectContaining({ code: 'GFX-TYPOGRAPHY-LAYOUT-002' })]);
    expect(artifact.runtimeDependency).toEqual({
      oracleRequiredByProduction: false,
      oracleRequiredToReplayCommittedEvidence: false,
      oracleRequiredToRegenerateGoldenEvidence: true,
    });
    expect(artifact.acceptance).toEqual({
      productSameSequencePixelEvidenceAvailable: true,
      productPixelsRepeatable: true,
      oraclePixelGoldenAvailable: true,
      sameTrialSequenceBound: true,
      sameBinCountsBound: true,
      viewportComparable: true,
      strictCrossRendererPixelParity: false,
    });
    expect(artifact.diagnostics.join('')).toMatch(/同一 1000 条 external-sequence.*50 个柱箱.*674×364.*逐像素 different.*不得通过缩放、插值或截图裁剪伪造/);
  });

  it('产品重复捕获与 Oracle 内容区重复性分别成立，不能由任一 repeatability 证据推出跨渲染器一致', () => {
    auditNoPixelParityUpgrade(artifact);
    expect(artifact.acceptance.productPixelsRepeatable).toBe(true);
    expect(artifact.acceptance.oraclePixelGoldenAvailable).toBe(true);
    expect(artifact.acceptance.strictCrossRendererPixelParity).toBe(false);
    expect(artifact.comparisons.every((comparison) => comparison.productRepeat.pixels.status === 'matched'
      && comparison.strictCrossRendererPixels.status === 'different'
      && comparison.strictCrossRendererPixels.exactPixelRatio !== null
      && comparison.strictCrossRendererPixels.exactPixelRatio < 1)).toBe(true);
    const promoted = structuredClone(artifact); promoted.acceptance.strictCrossRendererPixelParity = true;
    expect(() => auditNoPixelParityUpgrade(promoted)).toThrow(/parity/);
    const staleCumulative = structuredClone(artifact); staleCumulative.comparisons[3]!.product.sha256 = '0'.repeat(64);
    expect(() => auditNoPixelParityUpgrade(staleCumulative)).toThrow(/均值标记兼容 PNG/);
  });
});
