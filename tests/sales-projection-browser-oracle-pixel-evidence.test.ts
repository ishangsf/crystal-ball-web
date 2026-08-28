import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const artifactPath = 'artifacts/sales-projection-product-browser-raster-evidence.json';
const evidence = JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
const oracleGolden = JSON.parse(readFileSync('artifacts/sales-projection-oracle-chart-golden.json', 'utf8')) as any;
const oracleA = JSON.parse(readFileSync('artifacts/crystal-ball-sales-projection-graphical-reference-a.json', 'utf8')) as any;
const oracleB = JSON.parse(readFileSync('artifacts/crystal-ball-sales-projection-graphical-reference-b.json', 'utf8')) as any;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const differenceHashes: Record<string, string> = {
  'frequency-column': '18FD6DDF24952E3B666587DAEFC148EF69C6D97FE2FE73F76599763983FE159B',
  'frequency-area': '4E4A139CC2D4EEE7737E64AE51037874E09845023A5E3EF12F3F7932D91788AD',
  'frequency-outline': 'FC4F5D72D497418A3AEE2B43AA9A9E01203053BCFB57549A71E247E89864B8F0',
  'cumulative-outline': '66F8611B574F1A74C04C3F44CB7DF0413D564A54E6A92731F1F6E57C10A335FC',
  'reverse-cumulative-outline': '9B1EB3B8F4EF695E6D8163F6E368722BF681AC69095F6D3B29831ACB3EE924E5',
};
const comparisonBaseline: Record<string, { differingPixels: number; exactPixelRatio: number }> = {
  'frequency-column': { differingPixels: 57132, exactPixelRatio: 0.7904028175214616 },
  'frequency-area': { differingPixels: 41528, exactPixelRatio: 0.8476483968009392 },
  'frequency-outline': { differingPixels: 42135, exactPixelRatio: 0.8454215276249174 },
  'cumulative-outline': { differingPixels: 52868, exactPixelRatio: 0.8060459314696603 },
  'reverse-cumulative-outline': { differingPixels: 53004, exactPixelRatio: 0.8055469953775038 },
};

function audit(candidate: any) {
  if (candidate.rendering.chain !== 'in-app-browser-production-svg-canvas-native-png' || !candidate.rendering.browserRuntime
    || candidate.rendering.browserScreenshot || candidate.rendering.captureApi !== 'DevelopmentAcceptanceRaster canvas.toDataURL') throw new Error('必须绑定真实浏览器Canvas导出链。');
  if (candidate.rendering.width !== 708 || candidate.rendering.height !== 385 || !candidate.rendering.noScaling || !candidate.rendering.noInterpolation) throw new Error('产品栅格必须保持708×385原始几何。');
  if (candidate.renderings.length !== 5) throw new Error('必须提供五类产品图。');
  for (const rendering of candidate.renderings) {
    const frequency = rendering.name.startsWith('frequency-');
    if (frequency && (rendering.view !== 'Probability' || rendering.showMeanMarker !== true)) throw new Error('频率图必须使用Probability并显示均值标记。');
    if (!frequency && (!['Cumulative', 'Reverse Cumulative'].includes(rendering.view) || rendering.showMeanMarker !== true)) throw new Error('累计图必须保留 Oracle 均值标记。');
    if (rendering.product.width !== 708 || rendering.product.height !== 385 || rendering.oracle.width !== 708 || rendering.oracle.height !== 385) throw new Error('产品与Oracle尺寸必须一致。');
    if (rendering.oracle.crop.left !== 0 || rendering.oracle.crop.top !== 98 || rendering.oracle.crop.width !== 708 || rendering.oracle.crop.height !== 385) throw new Error('Oracle内容裁剪谱系错误。');
    const comparison = rendering.comparison;
    const exact = comparison.differingPixels === 0 && comparison.exactPixelRatio === 1 && comparison.meanAbsoluteChannelError === 0 && comparison.rootMeanSquareChannelError === 0 && comparison.maximumChannelError === 0;
    if (comparison.exactPixelMatch !== exact || comparison.status === 'matched' !== exact) throw new Error('pixel parity状态与RGBA指标矛盾。');
  }
  if (candidate.acceptance.strictCrossRendererPixelParity !== candidate.renderings.every(({ comparison }: any) => comparison.exactPixelMatch)) throw new Error('聚合pixel parity声明不真实。');
}

describe('Sales Projection 产品浏览器五图与Oracle 708×385严格像素证据', () => {
  it('绑定external-sequence replay、运行配置和708×385 Oracle profile', () => {
    expect(sha256(artifactPath)).toBe('AA2B17B1817E35BD78D4C763E8A0EEB6106FC4F01B3D7463AD1FEB7AC79D9996');
    expect(evidence).toMatchObject({
      schemaVersion: '1.1.0', evidenceType: 'sales-projection-product-browser-raster-evidence', status: 'strict-pixel-parity-different',
      sources: { replay: { sha256: 'F748C4D01860E694577BC969ECFA0492BB9838280EBFB4F0CB503556B9674D78', runId: 'run-821a4fc4d9f9d45c-0002', modelHash: 'fnv1a64:0e3a9f53a1c4f5d8', resultVersion: '1.1.0' }, workbookSha256: 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E', forecastReference: 'Model!F15' },
      rendering: { chain: 'in-app-browser-production-svg-canvas-native-png', browserRuntime: true, browserScreenshot: false, captureApi: 'DevelopmentAcceptanceRaster canvas.toDataURL', width: 708, height: 385, noScaling: true, noInterpolation: true },
      replayContract: { executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, productModelReplay: false, productRunId: null, autonomousRngParity: false },
    });
    expect(sha256(evidence.sources.replay.path)).toBe(evidence.sources.replay.sha256);
    expect(sha256(evidence.sources.rendererConformance.path)).toBe(evidence.sources.rendererConformance.sha256);
    expect(sha256(evidence.sources.oracleChartGolden.path)).toBe(evidence.sources.oracleChartGolden.sha256);
  });

  it('五类真实browser-live PNG存在、708×385且A/B字节与RGBA完全一致', () => {
    expect(evidence.renderings.map(({ name }: any) => name)).toEqual(Object.keys(differenceHashes));
    for (const { product } of evidence.renderings) {
      expect(sha256(product.runAPath)).toBe(product.sha256);
      expect(sha256(product.runBPath)).toBe(product.repeatSha256);
      expect(sha256(product.sourceAPath)).toBe(product.sha256);
      expect(sha256(product.sourceBPath)).toBe(product.repeatSha256);
      expect(product.repeatSha256).toBe(product.sha256);
      expect(statSync(product.runAPath).size).toBe(product.byteLength);
      const first = decodePngRgba(readFileSync(product.runAPath));
      const repeat = decodePngRgba(readFileSync(product.runBPath));
      expect([first.width, first.height]).toEqual([708, 385]);
      expect(compareRgbaPixels(first, repeat)).toMatchObject({ status: 'matched', differingPixels: 0, exactPixelRatio: 1, meanAbsoluteChannelError: 0, rootMeanSquareChannelError: 0, maximumChannelError: 0 });
      expect(product.repeat).toMatchObject(compareRgbaPixels(first, repeat));
    }
  });

  it('Oracle A/B/golden绑定PrintWindow、隔离进程清理和实测708×385内容裁剪', () => {
    expect(oracleGolden).toMatchObject({ status: 'completed', stableContentEqual: true, window: { captureMode: 'oracle-forecast-window-print-window', captureApi: 'PrintWindow/PW_RENDERFULLCONTENT', measuredPixelWidth: 708, measuredPixelHeight: 483, wholeWindowEqual: false }, semantics: { productModelReplay: false, productRunId: null, noOracleParityClaim: true } });
    for (const run of [oracleA, oracleB]) {
      expect(run).toMatchObject({ status: 'completed', source: { workbookSha256: evidence.sources.workbookSha256, workbookReadOnly: true, workbookMacrosDisabled: true, sourceWorkbookModified: false, sourceWorkbookSaved: false, sourceWorkbookVbaExecuted: false, externalLinksUpdated: false, automationSecurity: 3 }, runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true }, cleanup: { quitRequested: true, forcedTermination: false, processExited: true } });
    }
    expect(oracleA.cleanup.isolatedExcelProcessId).not.toBe(oracleB.cleanup.isolatedExcelProcessId);
    for (const rendering of evidence.renderings) {
      const goldenView = oracleGolden.views[rendering.name];
      expect(goldenView).toMatchObject({ crop: { left: 0, top: 98, width: 708, height: 385 }, stableContentEqual: true, wholeWindowEqual: false });
      expect(rendering.oracle.sha256).toBe(goldenView.croppedSha256A);
      expect(goldenView.croppedSha256A).toBe(goldenView.croppedSha256B);
      expect(sha256(rendering.oracle.path)).toBe(rendering.oracle.sha256);
    }
  });

  it('五图RGBA指标从真实PNG逐项复算，差异图hash与尺寸有效且严格parity保持false', () => {
    audit(evidence);
    for (const rendering of evidence.renderings) {
      const oracle = decodePngRgba(readFileSync(rendering.oracle.path));
      const product = decodePngRgba(readFileSync(rendering.product.runAPath));
      const actual = compareRgbaPixels(oracle, product);
      expect(rendering.comparison).toMatchObject(actual);
      expect(rendering.comparison).toMatchObject(comparisonBaseline[rendering.name]);
      expect(actual.status).toBe('different');
      expect(actual.differingPixels).toBeGreaterThan(0);
      expect(actual.exactPixelRatio).toBeLessThan(1);
      expect(sha256(rendering.comparison.differencePath)).toBe(differenceHashes[rendering.name]);
      const difference = decodePngRgba(readFileSync(rendering.comparison.differencePath));
      expect([difference.width, difference.height]).toEqual([708, 385]);
    }
    expect(evidence.acceptance).toMatchObject({ productPngsRepeatable: true, oracleContentCropBound: true, oracleABRepeatable: true, exactExternalSequenceBound: true, strictCrossRendererPixelParity: false, browserRgbaPixelParity: false, autonomousRngParity: false });
  });

  it('错crop/尺寸/缺图/假通过均失败，产品派生图不冒充Oracle gold且生产无Oracle依赖', () => {
    const crop = structuredClone(evidence); crop.renderings[0].oracle.crop.top = 0;
    expect(() => audit(crop)).toThrow(/裁剪/);
    const size = structuredClone(evidence); size.renderings[0].product.width = 674;
    expect(() => audit(size)).toThrow(/尺寸/);
    const missing = structuredClone(evidence); missing.renderings.pop();
    expect(() => audit(missing)).toThrow(/五类/);
    const fake = structuredClone(evidence); fake.renderings[0].comparison.status = 'matched'; fake.acceptance.strictCrossRendererPixelParity = true;
    expect(() => audit(fake)).toThrow(/parity|RGBA/);
    const chain = structuredClone(evidence); chain.rendering.chain = 'vite-ssr';
    expect(() => audit(chain)).toThrow(/浏览器Canvas/);
    const screenshot = structuredClone(evidence); screenshot.rendering.browserScreenshot = true;
    expect(() => audit(screenshot)).toThrow(/浏览器Canvas/);
    const mean = structuredClone(evidence); mean.renderings[0].showMeanMarker = false;
    expect(() => audit(mean)).toThrow(/均值标记/);
    const cumulativeMean = structuredClone(evidence); cumulativeMean.renderings[3].showMeanMarker = false;
    expect(() => audit(cumulativeMean)).toThrow(/均值标记/);
    const view = structuredClone(evidence); view.renderings[0].view = 'Frequency';
    expect(() => audit(view)).toThrow(/Probability/);
    expect(evidence.rendering).toMatchObject({ noScaling: true, noInterpolation: true });
    expect(evidence.renderings.every(({ oracle }: any) => !oracle.productDerived)).toBe(true);
    expect(evidence.runtimeDependency).toEqual({ oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true });
  });
});
