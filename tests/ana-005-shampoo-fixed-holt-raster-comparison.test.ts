import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const evidencePath = 'artifacts/ana-005-shampoo-fixed-holt-raster-comparison.json';
const historicalPath = 'artifacts/ana-005-shampoo-oracle-ui-auto-raster-comparison.json';

type Evidence = {
  schemaVersion: string; evidenceType: string; generatedAt: string; status: string;
  source: Record<string, string>;
  safety: Record<string, boolean | string>;
  contract: Record<string, boolean | number | string>;
  lineage: Record<string, string>;
  oracle: { path: string; sha256: string; width: number; height: number; productDerived: boolean; oracleRasterGold: boolean };
  product: { svgPath: string; repeatSvgPath: string; pngPath: string; repeatPngPath: string; svgSha256: string; repeatSvgSha256: string; pngSha256: string; repeatPngSha256: string; byteLength: number; width: number; height: number; presentation: string; renderProfile: string; productDerived: boolean; oracleGoldenResult: boolean };
  comparison: { status: string; width: number; height: number; pixelCount: number; differingPixels: number; exactPixelRatio: number; meanAbsoluteChannelError: number; rootMeanSquareChannelError: number; maximumChannelError: number; diagnostic: string; differencePath: string; exactPixelMatch: boolean };
  releaseGate: Record<string, string>;
};

const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
const bytes = (path: string) => readFileSync(path);
const sha256 = (path: string) => createHash('sha256').update(bytes(path)).digest('hex').toUpperCase();

// Regression floor for the current report-2d renderer. These values are not a
// parity target: a future renderer is allowed to improve all four metrics, but
// must not silently ship a worse comparison while the Oracle result remains
// explicitly marked as non-pixel-identical.
const rasterRegressionBaseline = {
  differingPixels: 30433,
  exactPixelRatio: 0.8290242477359042,
  meanAbsoluteChannelError: 7.696292332411964,
  rootMeanSquareChannelError: 29.336124975117247,
} as const;

describe('ANA-005 Shampoo 固定Holt report-2d 离线栅格比较证据', () => {
  it('绑定固定公开参数数值回放、report-2d合同及诚实非像素一致状态', () => {
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'ana-005-shampoo-fixed-holt-report-2d-raster-comparison',
      generatedAt: '2026-08-26T23:54:00+08:00', status: 'different-not-pixel-identical',
      contract: {
        parameterMode: 'fixed-public-parameters', selectedMethod: 'holt', presentation: 'report-2d', width: 546, height: 326,
        repeatSsrRequired: true, repeatRasterRequired: true, automaticParameterEstimationParity: false, rasterPixelParityClaimed: false,
      },
      lineage: {
        runId: 'predictor-a8886396e4467619-fixed1', modelHash: 'fnv1a64:a8886396e4467619', resultVersion: '1.0.0',
        sourceWorkbookId: 'shampoo-sales-visible-input-only', sourceSheet: 'Model', sourceRange: 'Model!C4:C42', periodLabelRange: 'Model!B4:B42',
      },
      releaseGate: {
        fixedPublicParameterNumericReplay: 'matched-bitwise', productSsrRepeatability: 'matched', productRasterRepeatability: 'matched',
        productVsOraclePixelParity: 'different', automaticOptimizerParity: 'blocked-fixed-parameters-are-not-auto-selection',
      },
    });
    expect(evidence.source.replayArtifactSha256).toBe('8588B8ACBA3AB4E5DE4CCF596FC3A0A340DB1BB6923D5A6415D9496F92F6E4B9');
    expect(sha256(evidence.source.replayArtifact)).toBe(evidence.source.replayArtifactSha256);
  });

  it('Oracle与产品两次PNG/SVG绑定真实SHA、546×326尺寸且产品重复字节一致', () => {
    expect(evidence.oracle).toEqual({
      path: 'artifacts/Shampoo-Sales-auto-ui-report-chart-20260826.png',
      sha256: '485806AE2DCE331D6A3D2F30E78A8819F6098C78F5D9A8DF572D5AAE81661DDB',
      width: 546, height: 326, productDerived: false, oracleRasterGold: true,
    });
    expect(sha256(evidence.oracle.path)).toBe(evidence.oracle.sha256);
    expect(evidence.product).toMatchObject({
      width: 546, height: 326, presentation: 'report-2d', renderProfile: 'oracle-predictor-report-autonomous',
      productDerived: true, oracleGoldenResult: false,
    });
    expect(sha256(evidence.product.svgPath)).toBe(evidence.product.svgSha256);
    expect(sha256(evidence.product.repeatSvgPath)).toBe(evidence.product.repeatSvgSha256);
    expect(evidence.product.repeatSvgSha256).toBe(evidence.product.svgSha256);
    expect(sha256(evidence.product.pngPath)).toBe(evidence.product.pngSha256);
    expect(sha256(evidence.product.repeatPngPath)).toBe(evidence.product.repeatPngSha256);
    expect(evidence.product.repeatPngSha256).toBe(evidence.product.pngSha256);
    expect(statSync(evidence.product.pngPath).size).toBe(evidence.product.byteLength);
    for (const path of [evidence.oracle.path, evidence.product.pngPath, evidence.product.repeatPngPath]) {
      const image = decodePngRgba(bytes(path));
      expect([image.width, image.height]).toEqual([546, 326]);
    }
  });

  it('产品SVG几何有限并绑定product-derived、谱系、源数据计数和五条series', () => {
    const svg = readFileSync(evidence.product.svgPath, 'utf8');
    expect(svg).toMatch(/viewBox="0 0 546 326"/);
    expect(svg).toMatch(/data-evidence-provenance="product-derived"/);
    expect(svg).toMatch(/data-render-profile="oracle-predictor-report-autonomous"/);
    expect(svg).toMatch(/data-presentation="report-2d"/);
    expect(svg).toMatch(/data-run-id="predictor-a8886396e4467619-fixed1"/);
    expect(svg).toMatch(/data-model-hash="fnv1a64:a8886396e4467619"/);
    expect(svg).toMatch(/data-history-count="39"/);
    expect(svg).toMatch(/data-fitted-count="39"/);
    expect(svg).toMatch(/data-forecast-count="12"/);
    expect(svg).toMatch(/data-unit="units"/);
    expect(svg).not.toMatch(/<text[^>]*class="trend-unit-label"/);
    expect(svg).toMatch(/<text[^>]*class="trend-period-label"[^>]*>[^<]+<\/text>/);
    for (const series of ['history', 'fitted', 'forecast', 'lower-bound', 'upper-bound']) expect(svg).toContain(`data-series="${series}"`);
    expect(svg).not.toMatch(/(?:NaN|Infinity)/);
  });

  it('report-2d固定546×326画布保留轴、置信区间和五条线型结构', () => {
    const svg = readFileSync(evidence.product.svgPath, 'utf8');
    expect(svg).toMatch(/<svg\b[^>]*width="546"[^>]*height="326"[^>]*viewBox="0 0 546 326"/);
    expect(svg).toMatch(/<path class="chart-axis" d="M50 30 V250 H515"/);
    expect(svg).toMatch(/<g class="predictor-y-axis" data-axis-kind="numeric-y">/);
    expect((svg.match(/class="chart-axis-tick predictor-y-axis-tick"/g) ?? [])).toHaveLength(9);
    expect(svg).toMatch(/<line class="predictor-forecast-boundary"[^>]*data-series="history-forecast-boundary"/);
    expect(svg).toMatch(/<polygon class="trend-band predictor-forecast-band"[^>]*data-series="forecast-interval"[^>]*data-series-role="confidence-region"/);

    const expectedSeries = [
      ['history', 'history-actual', '39'],
      ['fitted', 'history-fitted', '39'],
      ['forecast', 'forecast', '12'],
      ['lower-bound', 'lower-2.5-percentile', '12'],
      ['upper-bound', 'upper-97.5-percentile', '12'],
    ] as const;
    for (const [series, role, count] of expectedSeries) {
      expect(svg).toMatch(new RegExp(`data-series="${series}"[^>]*data-series-role="${role}"[^>]*data-point-count="${count}"`));
    }
    expect(svg).toMatch(/<g class="predictor-native-legend" aria-label="Oracle Predictor 报告式图例">/);
    for (const lineClass of ['predictor-actual', 'predictor-fitted', 'predictor-forecast', 'predictor-bound']) {
      expect(svg).toMatch(new RegExp(`<line class="${lineClass}(?: [^"]+)?"`));
    }
    expect(svg).not.toMatch(/(?:NaN|Infinity)/);
  });

  it('RGBA比较指标可由真实PNG独立复算，difference PNG尺寸/hash有效且不得升级parity', () => {
    const actual = compareRgbaPixels(decodePngRgba(bytes(evidence.oracle.path)), decodePngRgba(bytes(evidence.product.pngPath)));
    expect(actual).toMatchObject({
      status: 'different', width: 546, height: 326, pixelCount: 177996,
      maximumChannelError: expect.any(Number),
    });
    expect(actual.differingPixels).toBeLessThanOrEqual(rasterRegressionBaseline.differingPixels);
    expect(actual.exactPixelRatio).toBeGreaterThanOrEqual(rasterRegressionBaseline.exactPixelRatio);
    expect(actual.meanAbsoluteChannelError).toBeLessThanOrEqual(rasterRegressionBaseline.meanAbsoluteChannelError);
    expect(actual.rootMeanSquareChannelError).toBeLessThanOrEqual(rasterRegressionBaseline.rootMeanSquareChannelError);
    expect(evidence.comparison).toMatchObject(actual);
    expect(evidence.comparison.diagnostic).toMatch(/\d+.*RGBA/);
    expect(sha256(evidence.comparison.differencePath)).toBe('17E740F759DDC0679EED9E4C122EA9A82866F3C25641D6332C2137B8FAC4CFDF');
    const difference = decodePngRgba(bytes(evidence.comparison.differencePath));
    expect([difference.width, difference.height]).toEqual([546, 326]);
    expect(evidence.comparison.exactPixelRatio).toBeLessThan(1);
    expect(evidence.contract.rasterPixelParityClaimed).toBe(false);
  });

  it('没有位级一致证据时产品结果保持fail-closed，不伪造parity', () => {
    expect(evidence.oracle.productDerived).toBe(false);
    expect(evidence.oracle.oracleRasterGold).toBe(true);
    expect(evidence.comparison.exactPixelMatch).toBe(false);
    expect(evidence.contract.rasterPixelParityClaimed).toBe(false);
    expect(evidence.releaseGate.productVsOraclePixelParity).toBe('different');
    const svg = readFileSync(evidence.product.svgPath, 'utf8');
    expect(svg).not.toMatch(/data-oracle-(?:gold|parity)="true"/i);
  });

  it('无Oracle运行时/私有载荷依赖，历史autonomous auto raster证据未被覆盖', () => {
    expect(evidence.safety).toMatchObject({
      productRuntimeDependencyOnOracle: false, oracleRuntimeLoadedByProduct: false, oraclePrivatePayloadRead: false,
      rasterizerIncludedInBrowserProductionBundle: false,
    });
    expect(JSON.stringify(evidence)).not.toMatch(/CB_DATA_|CBCR_|_XLL\.CB|pixelParityClaimed"\s*:\s*true/i);
    expect(sha256(historicalPath)).toBe('ACEA6317BD366D44DD59F4DB4FED5F2527AC984549FE28A1E3BC960303660F87');
    const historical = JSON.parse(readFileSync(historicalPath, 'utf8')) as { evidenceType: string; oracle: { path: string } };
    expect(historical.evidenceType).not.toBe(evidence.evidenceType);
    expect(historical.oracle.path).toBe(evidence.oracle.path);
  });
});
