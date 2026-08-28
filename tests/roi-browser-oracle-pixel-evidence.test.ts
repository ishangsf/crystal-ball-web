import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, cropRgbaImage, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const artifactPath = 'artifacts/roi-product-browser-raster-evidence.json';
const evidence = JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const names = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'];
const productHashes = [
  '428DC73DCFAB5F4D6C2BF8634C2A3ADF10D244E943AAC1EF5BF45B10296B378E',
  '9FF91E17299273A3D56F19120A993CA61DFB0CBA44F00E08B7A1057A65A5608B',
  '405AB9703D3B0E61F70FA1B9E6BB0815DEDA80354A753D8C6A0AC31378A2682F',
  'EDB60B3051A0C6B479D605DFD5C8EC88B343D4B08E3A8473839349DC69309E5A',
  'B0C296570BA5D2C293363ADFC9BDEFD7D304DEB04F5C4B092866E2BDA2BBEDA2',
];
const expectedComparisons = [
  { differingPixels: 73788, exactPixelRatio: 0.7292978208232446, meanAbsoluteChannelError: 20.812344082471203, rootMeanSquareChannelError: 61.140966006061575, maximumChannelError: 255 },
  { differingPixels: 55527, exactPixelRatio: 0.7962909971384547, meanAbsoluteChannelError: 17.973007007117175, rootMeanSquareChannelError: 58.027495460978805, maximumChannelError: 255 },
  { differingPixels: 58941, exactPixelRatio: 0.7837662337662338, meanAbsoluteChannelError: 17.724526744442, rootMeanSquareChannelError: 56.176197244389556, maximumChannelError: 255 },
  { differingPixels: 53591, exactPixelRatio: 0.803393499156211, meanAbsoluteChannelError: 16.886586506713627, rootMeanSquareChannelError: 54.63601860612707, maximumChannelError: 255 },
  { differingPixels: 54103, exactPixelRatio: 0.8015151515151515, meanAbsoluteChannelError: 17.142753503558588, rootMeanSquareChannelError: 55.12897070438766, maximumChannelError: 255 },
];

function audit(candidate: any): void {
  if (candidate.status !== 'strict-pixel-parity-different') throw new Error('ROI 跨渲染器像素状态不得升级。');
  if (candidate.rendering.chain !== 'in-app-browser-production-svg-canvas-native-png'
    || candidate.rendering.productionComponent !== 'src/App.tsx:ChartSvg' || !candidate.rendering.browserRuntime
    || candidate.rendering.browserScreenshot || candidate.rendering.width !== 708 || candidate.rendering.height !== 385
    || !candidate.rendering.noScaling || !candidate.rendering.noInterpolation) throw new Error('ROI browser 708×385 原生渲染链无效。');
  if (candidate.renderings.length !== 5) throw new Error('ROI 必须包含五类浏览器图。');
  for (const rendering of candidate.renderings) {
    const frequency = rendering.name.startsWith('frequency-');
    if (frequency && (rendering.view !== 'Probability' || rendering.showMeanMarker !== true)) throw new Error('ROI 频率图必须显示均值。');
    if (!frequency && (!['Cumulative', 'Reverse Cumulative'].includes(rendering.view) || rendering.showMeanMarker !== true)) throw new Error('ROI 累计与反向累计图必须显示 Oracle 均值标记。');
    const metric = rendering.comparison;
    if (metric.status !== 'different' || metric.exactPixelMatch || metric.differingPixels <= 0 || !(metric.exactPixelRatio >= 0 && metric.exactPixelRatio < 1)
      || ![metric.meanAbsoluteChannelError, metric.rootMeanSquareChannelError, metric.maximumChannelError].every(Number.isFinite)) throw new Error('ROI 非零 RGBA 差异不得标为通过。');
  }
  if (candidate.replayContract.executionMode !== 'external-forecast-sequence' || !candidate.replayContract.oracleForecastValuesExact
    || candidate.replayContract.formulaReplayExact || candidate.replayContract.autonomousRngParity
    || candidate.acceptance.autonomousFormulaParity || candidate.acceptance.autonomousRngParity
    || candidate.acceptance.strictCrossRendererPixelParity || candidate.acceptance.browserRgbaPixelParity) throw new Error('ROI 公式/RNG/像素 parity 被错误升级。');
}

describe('ROI 产品浏览器五图与 Oracle 708×385 像素证据', () => {
  it('绑定 artifact 与 replay/input/renderer/golden/workbook 谱系', () => {
    expect(sha256(artifactPath)).toBe('3DCB6C5C41668C1831E150BC398A18234757E30A49E4DE81021AD5862EA66998');
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'roi-product-browser-raster-evidence', status: 'strict-pixel-parity-different',
      sources: {
        replay: { sha256: '8ECA1CD3B1E64936B97B6453C4A44647723B65A3B67BC98074A116F44BC09956', runId: 'run-0c859a4a79a1e0d4-0002', modelHash: 'fnv1a64:3f676ada656de1d4' },
        publicInputEvidence: { sha256: '32CE8AAAEABA8D9408890577D53B1DA14A98DF553A6C1E1A9F43C8AEF35BA6A6' },
        rendererConformance: { sha256: '7827999EE95C4A7072D9D1381BA2EC1DD165C79C99AC49AAA7057F20A3B29FD0' },
        oracleChartGolden: { sha256: 'CF23232A688F3A94649CCEB48BD0864D9C6D32721514D3BC26CA65F44116A8A8' },
        workbookSha256: 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398', forecastReference: 'ROI Model!D15',
      },
      replayContract: {
        executionMode: 'external-forecast-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true,
        percentileDirection: 'below', bins: 50, valueLabelFormat: 'percentage', automaticDisplay: { standardDeviations: 2.8, includeMaximum: true },
        xAxisTicks: { minimum: 0.32, maximum: 0.68, step: 0.04 }, frequencyAxisTicks: { minimum: 0, maximum: 52, step: 4 },
        oracleForecastValuesExact: true, formulaReplayExact: false, autonomousRngParity: false,
      },
    });
    for (const source of [evidence.sources.replay, evidence.sources.publicInputEvidence, evidence.sources.rendererConformance, evidence.sources.oracleChartGolden]) expect(sha256(source.path)).toBe(source.sha256);
    const replay = JSON.parse(readFileSync(evidence.sources.replay.path, 'utf8')) as any;
    expect(replay.results.simulation.oracleChartContract).toMatchObject({
      xAxisTicks: { minimum: 0.32, maximum: 0.68, step: 0.04 },
      frequencyAxisTicks: { minimum: 0, maximum: 52, step: 4 },
    });
  });

  it('五图产品 A/B PNG 文件和 RGBA 完全一致，所有分布图均绑定 Oracle 均值标记', () => {
    expect(evidence.renderings.map(({ name }: any) => name)).toEqual(names);
    expect(evidence.renderings.map(({ product }: any) => product.sha256)).toEqual(productHashes);
    expect(evidence.renderings.map(({ comparison }: any) => comparison)).toMatchObject(expectedComparisons);
    for (const rendering of evidence.renderings) {
      expect(sha256(rendering.product.sourceAPath)).toBe(rendering.product.sha256);
      expect(sha256(rendering.product.sourceBPath)).toBe(rendering.product.repeatSha256);
      expect(rendering.product.repeatSha256).toBe(rendering.product.sha256);
      expect(statSync(rendering.product.sourceAPath).size).toBeGreaterThan(0);
      const a = decodePngRgba(readFileSync(rendering.product.sourceAPath));
      const b = decodePngRgba(readFileSync(rendering.product.sourceBPath));
      expect([a.width, a.height, b.width, b.height]).toEqual([708, 385, 708, 385]);
      expect(rendering.product.repeat).toMatchObject(compareRgbaPixels(a, b));
      expect(rendering.product.repeat).toMatchObject({ status: 'matched', differingPixels: 0, exactPixelRatio: 1, maximumChannelError: 0 });
    }
  });

  it('逐图 Oracle/product/difference PNG 存在且真实 RGBA 指标可复算', () => {
    audit(evidence);
    for (const rendering of evidence.renderings) {
      expect(sha256(rendering.oracle.fullWindowPath)).toBe(rendering.oracle.fullWindowSha256);
      const fullWindow = decodePngRgba(readFileSync(rendering.oracle.fullWindowPath));
      expect([fullWindow.width, fullWindow.height]).toEqual([708, 483]);
      const oracle = cropRgbaImage(fullWindow, rendering.oracle.contentCrop);
      const product = decodePngRgba(readFileSync(rendering.product.sourceAPath));
      expect([oracle.width, oracle.height, product.width, product.height]).toEqual([708, 385, 708, 385]);
      expect(rendering.comparison).toMatchObject(compareRgbaPixels(oracle, product));
      expect(rendering.comparison).toMatchObject({ status: 'different', exactPixelMatch: false });
      const difference = decodePngRgba(readFileSync(rendering.comparison.differencePath));
      expect([difference.width, difference.height]).toEqual([708, 385]);
    }
  });

  it('生产与 committed replay 无 Oracle 运行时依赖，篡改/overclaim fail closed', () => {
    expect(evidence.runtimeDependency).toEqual({ oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true });
    expect(evidence.acceptance).toMatchObject({ productPngsAvailable: true, productPngsRepeatable: true, exactOracleForecastSequenceBound: true, strictCrossRendererPixelParity: false, browserRgbaPixelParity: false, autonomousFormulaParity: false, autonomousRngParity: false });
    const status = structuredClone(evidence); status.status = 'strict-pixel-parity-matched';
    expect(() => audit(status)).toThrow(/状态/);
    const formula = structuredClone(evidence); formula.replayContract.formulaReplayExact = true;
    expect(() => audit(formula)).toThrow(/parity/);
    const rng = structuredClone(evidence); rng.acceptance.autonomousRngParity = true;
    expect(() => audit(rng)).toThrow(/parity/);
    const fakeExact = structuredClone(evidence); Object.assign(fakeExact.renderings[0].comparison, { status: 'matched', exactPixelMatch: true });
    expect(() => audit(fakeExact)).toThrow(/差异/);
  });
});
