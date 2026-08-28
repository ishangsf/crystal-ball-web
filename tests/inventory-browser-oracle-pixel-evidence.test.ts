import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const artifactPath = 'artifacts/inventory-product-browser-raster-evidence.json';
const builderPath = 'scripts/build-inventory-product-browser-raster-evidence.ts';
const evidence = JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const names = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'];
const expectedRatios: Record<string, number> = {
  'frequency-column': 0.7789632858566915,
  'frequency-area': 0.8352889992734891,
  'frequency-outline': 0.8282942200145302,
  'cumulative-outline': 0.7933921300285536,
  'reverse-cumulative-outline': 0.7920362579620525,
};
const expectedDifferences: Record<string, number> = {
  'frequency-column': 52330,
  'frequency-area': 38995,
  'frequency-outline': 40651,
  'cumulative-outline': 48914,
  'reverse-cumulative-outline': 49235,
};

function audit(candidate: any): void {
  if (candidate.rendering.width !== 654 || candidate.rendering.height !== 362
    || candidate.rendering.noScaling !== true || candidate.rendering.noInterpolation !== true) {
    throw new Error('产品与 Oracle 必须使用原生 654×362 直接比较。');
  }
  if (!candidate.rendering.browserRuntime || candidate.rendering.browserScreenshot
    || candidate.rendering.chain !== 'in-app-browser-production-svg-canvas-native-png') {
    throw new Error('必须绑定真实浏览器 ChartSvg→Canvas 证据链。');
  }
  if (candidate.renderings.length !== 5) throw new Error('必须包含五类图形。');
  for (const rendering of candidate.renderings) {
    const frequency = rendering.name.startsWith('frequency-');
    if (frequency && (rendering.view !== 'Probability' || rendering.showMeanMarker !== true)) throw new Error('频率图均值合同无效。');
    if (!frequency && (rendering.showMeanMarker !== true || !['Cumulative', 'Reverse Cumulative'].includes(rendering.view))) throw new Error('累计图均值合同无效。');
    if (rendering.oracle.width !== 654 || rendering.oracle.height !== 362
      || JSON.stringify(rendering.oracle.sourceWindowCrop) !== JSON.stringify({ left: 0, top: 95, width: 654, height: 362 })) {
      throw new Error('Oracle 稳定内容区谱系无效。');
    }
    const comparison = rendering.comparison;
    if (![comparison.meanAbsoluteChannelError, comparison.rootMeanSquareChannelError].every(Number.isFinite)
      || comparison.maximumChannelError < 0 || comparison.maximumChannelError > 255) throw new Error('RGBA 指标无效。');
    if (comparison.differingPixels === 0) {
      if (comparison.status !== 'matched' || !comparison.exactPixelMatch || comparison.exactPixelRatio !== 1) throw new Error('像素完全一致状态无效。');
    } else if (comparison.status !== 'different' || comparison.exactPixelMatch || !(comparison.exactPixelRatio < 1)) {
      throw new Error('非零像素差异不得升级为通过。');
    }
  }
  const allExact = candidate.renderings.every(({ comparison }: any) => comparison.differingPixels === 0);
  const expectedStatus = allExact ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-different';
  if (candidate.status !== expectedStatus) throw new Error('顶层像素状态与逐图指标不一致。');
  if (candidate.acceptance.autonomousRngParity || candidate.replayContract.autonomousRngParity
    || candidate.replayContract.productModelReplay || candidate.replayContract.productRunId !== null) {
    throw new Error('external-sequence 证据不得冒充自主 RNG 或完整产品重放 parity。');
  }
}

describe('Inventory 产品浏览器五图与 Oracle 654×362 像素证据', () => {
  it('绑定 replay/input/renderer/golden/workbook 与 external-sequence 谱系', () => {
    expect(sha256(artifactPath)).toBe('4EAAA62B05791BD985A10E90B1A97E30918A7D429A579F42FA7FD47064A4D3B2');
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'inventory-product-browser-raster-evidence', status: 'strict-pixel-parity-different',
      sources: {
        replay: { sha256: 'E4B2DE90C06D752D56E873DD92685B8C74DC16470B553731AA34BAFE1108864D', runId: 'run-b83bc1ddd4da6cd5-0002', modelHash: 'fnv1a64:f167d2d41d2ba0de', resultVersion: '1.1.0' },
        publicInputEvidence: { sha256: 'F70EA9086BDAFD1F6074631323218C29CC0C748D569425B5C283375F5A5A7A7A' },
        rendererConformance: { sha256: 'E601A6DB5AEA32583F7B54EBA3BF1D8C3752FBA5A6833B3EE932DD6029B595E1' },
        oracleChartGolden: { sha256: '077809585C1F1BB8A6D9128D3158342AD72800F9D90EBF0CA8E059C3676ECC47' },
        workbookSha256: '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83', forecastReference: 'Model!P6',
      },
      replayContract: { executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, productModelReplay: false, productRunId: null, autonomousRngParity: false },
    });
    for (const source of [evidence.sources.replay, evidence.sources.publicInputEvidence, evidence.sources.rendererConformance, evidence.sources.oracleChartGolden]) {
      expect(sha256(source.path)).toBe(source.sha256);
    }
    const replay = JSON.parse(readFileSync(evidence.sources.replay.path, 'utf8')) as any;
    expect(Object.values(replay.model.assumptionDistributions)).toEqual(
      Array.from({ length: 52 }, () => ({ type: 'poisson', lambda: 100 })),
    );
    expect(JSON.stringify(replay.model.assumptionDistributions)).not.toMatch(/triangular|likeliest|minimum|maximum/i);
  });

  it('五图产品 A/B PNG 字节与 RGBA 完全一致，频率/累计均值配置诚实', () => {
    expect(evidence.renderings.map(({ name }: any) => name)).toEqual(names);
    for (const rendering of evidence.renderings) {
      for (const path of [rendering.product.sourceAPath, rendering.product.runAPath]) expect(sha256(path)).toBe(rendering.product.sha256);
      for (const path of [rendering.product.sourceBPath, rendering.product.runBPath]) expect(sha256(path)).toBe(rendering.product.repeatSha256);
      expect(rendering.product.repeatSha256).toBe(rendering.product.sha256);
      expect(statSync(rendering.product.runAPath).size).toBe(rendering.product.byteLength);
      const a = decodePngRgba(readFileSync(rendering.product.runAPath));
      const b = decodePngRgba(readFileSync(rendering.product.runBPath));
      expect([a.width, a.height]).toEqual([654, 362]);
      expect(rendering.product.repeat).toMatchObject(compareRgbaPixels(a, b));
      expect(rendering.product.repeat).toMatchObject({ status: 'matched', differingPixels: 0, exactPixelRatio: 1, maximumChannelError: 0 });
    }
    expect(evidence.diagnostics.join('\n')).toMatch(/均值竖线、白底蓝边方块.*平均值/);
    expect(evidence.diagnostics.join('\n')).toMatch(/五种图形视图.*启用均值标记/);
  });

  it('Oracle golden 与产品均为原生 654×362，逐图直接 RGBA 指标可复算', () => {
    audit(evidence);
    for (const rendering of evidence.renderings) {
      expect(sha256(rendering.oracle.stableContentPath)).toBe(rendering.oracle.stableContentSha256);
      const oracle = decodePngRgba(readFileSync(rendering.oracle.stableContentPath));
      const product = decodePngRgba(readFileSync(rendering.product.runAPath));
      expect([oracle.width, oracle.height, product.width, product.height]).toEqual([654, 362, 654, 362]);
      expect(rendering.comparison).toMatchObject(compareRgbaPixels(oracle, product));
      expect(rendering.comparison.differingPixels).toBe(expectedDifferences[rendering.name]);
      expect(rendering.comparison.exactPixelRatio).toBe(expectedRatios[rendering.name]);
      const difference = decodePngRgba(readFileSync(rendering.comparison.differencePath));
      expect([difference.width, difference.height]).toEqual([654, 362]);
    }
    expect(evidence.diagnostics.join('\n')).toMatch(/直接比较，未缩放、未插值、未二次裁切/);
  });

  it('状态、运行时依赖和 overclaim 篡改均 fail closed，builder 不引入生产 Oracle 依赖', () => {
    expect(evidence.acceptance).toMatchObject({ productPngsAvailable: true, productPngsRepeatable: true, strictCrossRendererPixelParity: false, browserRgbaPixelParity: false, autonomousRngParity: false });
    expect(evidence.runtimeDependency).toEqual({ oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true });
    const builder = readFileSync(builderPath, 'utf8');
    expect(builder).toMatch(/noScaling:\s*true/);
    expect(builder).toMatch(/noInterpolation:\s*true/);
    expect(builder).not.toMatch(/\bcropRgbaImage\b|\.resize\s*\(/);

    const promoted = structuredClone(evidence); promoted.status = 'strict-pixel-parity-matched';
    expect(() => audit(promoted)).toThrow(/状态/);
    const scaled = structuredClone(evidence); scaled.rendering.noScaling = false;
    expect(() => audit(scaled)).toThrow(/直接比较/);
    const rng = structuredClone(evidence); rng.acceptance.autonomousRngParity = true;
    expect(() => audit(rng)).toThrow(/自主 RNG/);
    const fakeExact = structuredClone(evidence); Object.assign(fakeExact.renderings[0].comparison, { status: 'matched', exactPixelMatch: true });
    expect(() => audit(fakeExact)).toThrow(/非零像素差异/);
    const mean = structuredClone(evidence); mean.renderings[4].showMeanMarker = false;
    expect(() => audit(mean)).toThrow(/累计图均值合同/);
  });
});
