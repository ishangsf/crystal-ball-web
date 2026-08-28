import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, cropRgbaImage, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const artifactPath = 'artifacts/critical-path-product-browser-raster-evidence.json';
const evidence = JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const names = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'];
const productHashes: Record<string, string> = {
  'frequency-column': 'EF26E4F5DCA0951C963E973DF401BD8C0485FD12F6E633CB1C70F51EE51761A6',
  'frequency-area': 'A92E85BDC1A4BBCE767F647B693D446F41E523B5EA7F327B58C4ABF1696F3066',
  'frequency-outline': 'C6ED9773F88BDC4158B140C5E566B1D87F1B60D22D9D1B7CAAC2347D2CB507D7',
  'cumulative-outline': '0F9B9A1F850BFB85087BE6164B36891CBB97B07565E82D9E9F2CF597D43477C0',
  'reverse-cumulative-outline': '7C42D1C3DA766A9A6AEC35CA223246517E0B85D50C99FBF710BD6F819B7AFB9E',
};
const exactPixelRatios: Record<string, number> = {
  'frequency-column': 0.6916831755814806,
  'frequency-area': 0.7007594100814439,
  'frequency-outline': 0.8477181011079317,
  'cumulative-outline': 0.8061633281972265,
  'reverse-cumulative-outline': 0.8071098393132291,
};

function audit(candidate: any) {
  if (candidate.status !== 'strict-pixel-parity-different') throw new Error('跨渲染器状态不得升级。');
  if (candidate.rendering.chain !== 'in-app-browser-production-svg-canvas-native-png' || candidate.rendering.productionComponent !== 'src/App.tsx:ChartSvg'
    || !candidate.rendering.browserRuntime || candidate.rendering.browserScreenshot || candidate.rendering.captureApi !== 'DevelopmentAcceptanceRaster canvas.toDataURL') throw new Error('必须绑定生产浏览器 ChartSvg→Canvas 链。');
  if (candidate.rendering.width !== 708 || candidate.rendering.height !== 385 || !candidate.rendering.noScaling || !candidate.rendering.noInterpolation) throw new Error('产品几何必须为原生708×385。');
  if (candidate.renderings.length !== 5) throw new Error('必须包含五类图。');
  for (const rendering of candidate.renderings) {
    const frequency = rendering.name.startsWith('frequency-');
    if (frequency && (rendering.view !== 'Probability' || rendering.showMeanMarker !== true)) throw new Error('频率图配置或均值标记无效。');
    if (!frequency && (rendering.showMeanMarker !== true || !['Cumulative', 'Reverse Cumulative'].includes(rendering.view))) throw new Error('累计图配置无效。');
    if (rendering.oracle.fullWindowWidth !== 708 || rendering.oracle.fullWindowHeight !== 483) throw new Error('Oracle完整窗口尺寸无效。');
    if (JSON.stringify(rendering.oracle.contentCrop) !== JSON.stringify({ left: 0, top: 98, width: 708, height: 385 })) throw new Error('Oracle语义裁剪无效。');
    const metric = rendering.comparison;
    if (metric.status !== 'different' || metric.exactPixelMatch || metric.differingPixels <= 0 || !(metric.exactPixelRatio < 1)
      || ![metric.meanAbsoluteChannelError, metric.rootMeanSquareChannelError].every(Number.isFinite) || metric.maximumChannelError !== 255) throw new Error('RGBA差异指标或状态无效。');
  }
  if (candidate.acceptance.strictCrossRendererPixelParity || candidate.acceptance.browserRgbaPixelParity || candidate.acceptance.autonomousRngParity) throw new Error('不得声明像素或自主RNG parity。');
}

describe('Critical Path 产品浏览器五图与 Oracle 708×385 像素证据', () => {
  it('绑定 replay/input/renderer/golden/source 与 external-sequence 配置', () => {
    expect(sha256(artifactPath)).toBe('17C50E72AAE1DA0DB1ED21FF72641DD504D322DD2E530E7B3D808103E3FEA174');
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'critical-path-product-browser-raster-evidence', status: 'strict-pixel-parity-different',
      sources: {
        replay: { sha256: 'F4508C34CDA7C9A545A3E9A08FA32B23DFAE4CDFDCC164356DA6F47D4F9F1AC9', runId: 'run-82a880a3e6472958-0002', modelHash: 'fnv1a64:5fcb1e7cec9c4df0', resultVersion: '1.1.0' },
        publicInputEvidence: { sha256: 'B7893DD9EE6B01C0B0B1B60A3C5B2EB77ACCA03A50FDD5A343905B0F87A61BC6' },
        rendererConformance: { sha256: '70D087BD0997B14412078F7D228FD525EDDAC8E6C41B08AFFD5C9323ED93EAF9' },
        oracleChartGolden: { sha256: '5A29605F84C417413238F3E044B050D3EAF0861256E1501DF5200E18AD03B3D9' },
        workbookSha256: 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04', forecastReference: 'Model!U4',
      },
      replayContract: { executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, productModelReplay: false, productRunId: null, autonomousRngParity: false },
    });
    for (const source of [evidence.sources.replay, evidence.sources.publicInputEvidence, evidence.sources.rendererConformance, evidence.sources.oracleChartGolden]) expect(sha256(source.path)).toBe(source.sha256);
  });

  it('五图产品A/B PNG字节及RGBA一致，且配置准确', () => {
    expect(evidence.renderings.map(({ name }: any) => name)).toEqual(names);
    for (const rendering of evidence.renderings) {
      expect(sha256(rendering.product.runAPath)).toBe(rendering.product.sha256);
      expect(sha256(rendering.product.runBPath)).toBe(rendering.product.repeatSha256);
      expect(sha256(rendering.product.sourceAPath)).toBe(rendering.product.sha256);
      expect(sha256(rendering.product.sourceBPath)).toBe(rendering.product.repeatSha256);
      expect(rendering.product.repeatSha256).toBe(rendering.product.sha256);
      expect(rendering.product.sha256).toBe(productHashes[rendering.name]);
      expect(statSync(rendering.product.runAPath).size).toBe(rendering.product.byteLength);
      const a = decodePngRgba(readFileSync(rendering.product.runAPath));
      const b = decodePngRgba(readFileSync(rendering.product.runBPath));
      expect([a.width, a.height]).toEqual([708, 385]);
      expect(rendering.product.repeat).toMatchObject(compareRgbaPixels(a, b));
      expect(rendering.product.repeat).toMatchObject({ status: 'matched', differingPixels: 0, exactPixelRatio: 1, meanAbsoluteChannelError: 0, rootMeanSquareChannelError: 0, maximumChannelError: 0 });
    }
  });

  it('Oracle 708×483全窗按0,98裁成708×385，逐图RGBA与差异PNG真实可复算', () => {
    audit(evidence);
    for (const rendering of evidence.renderings) {
      expect(sha256(rendering.oracle.fullWindowPath)).toBe(rendering.oracle.fullWindowSha256);
      const full = decodePngRgba(readFileSync(rendering.oracle.fullWindowPath));
      expect([full.width, full.height]).toEqual([708, 483]);
      const crop = cropRgbaImage(full, rendering.oracle.contentCrop);
      expect([crop.width, crop.height]).toEqual([708, 385]);
      expect(rendering.oracle.contentCropSha256).toMatch(/^[0-9A-F]{64}$/);
      expect(rendering.oracle.contentCropByteLength).toBeGreaterThan(0);
      const product = decodePngRgba(readFileSync(rendering.product.runAPath));
      expect(rendering.comparison).toMatchObject(compareRgbaPixels(crop, product));
      expect(rendering.comparison.exactPixelRatio).toBe(exactPixelRatios[rendering.name]);
      expect(sha256(rendering.comparison.differencePath)).toMatch(/^[0-9A-F]{64}$/);
      const difference = decodePngRgba(readFileSync(rendering.comparison.differencePath));
      expect([difference.width, difference.height]).toEqual([708, 385]);
    }
  });

  it('诊断明确均值仅保留竖线/图外读数，且production不依赖Oracle、不升级parity', () => {
    expect(evidence.diagnostics.join('\n')).toMatch(/均值标记.*恢复.*绘图区内.*均值竖线/);
    expect(evidence.diagnostics.join('\n')).toMatch(/白底蓝边方块.*“平均值 = …”文字/);
    expect(evidence.diagnostics.join('\n')).toMatch(/自动选择左右侧.*保持在绘图区内/);
    expect(evidence.acceptance).toEqual({ productPngsAvailable: true, productPngsRepeatable: true, oracleABRepeatable: true, oracleContentCropBound: true, exactExternalSequenceBound: true, strictCrossRendererPixelParity: false, browserRgbaPixelParity: false, autonomousRngParity: false });
    expect(evidence.runtimeDependency).toEqual({ oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true });
    const fake = structuredClone(evidence); fake.status = 'strict-pixel-parity-matched';
    expect(() => audit(fake)).toThrow(/状态/);
    const rng = structuredClone(evidence); rng.acceptance.autonomousRngParity = true;
    expect(() => audit(rng)).toThrow(/parity/);
    const crop = structuredClone(evidence); crop.renderings[0].oracle.contentCrop.top = 0;
    expect(() => audit(crop)).toThrow(/裁剪/);
    const mean = structuredClone(evidence); mean.renderings[3].showMeanMarker = false;
    expect(() => audit(mean)).toThrow(/累计图配置/);
  });
});
