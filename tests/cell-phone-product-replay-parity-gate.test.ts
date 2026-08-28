import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type ProductComparison = {
  status: string;
  differenceCategory: string;
  productRun: { runId: string; modelHash: string; resultVersion: string; completedTrials: number; calculationErrors: number; trialValues: number[] };
  diagnostics: { oracleSequence: { matches: boolean; exactMatchCount: number; maxAbsoluteDifference: number; firstMismatch: unknown }; distributionSampling: { oracleForecastDistribution: { compatibleAt95: boolean; diagnostics: string[] } } };
};
type RendererConformance = {
  status: string;
  replayContract: { executionMode: string; productAutonomousRngClaim: boolean };
  acceptance: { exactOracleSequenceBound: boolean; browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean };
};
type NativeGolden = { status: string; stableContentEqual: boolean; views: Record<string, { wholeWindowEqual: boolean }>; semantics: { noOracleParityClaim: boolean } };

const product = JSON.parse(readFileSync('artifacts/product-cell-phone-comparison.json', 'utf8')) as ProductComparison;
const renderer = JSON.parse(readFileSync('artifacts/cell-phone-oracle-sequence-renderer-conformance.json', 'utf8')) as RendererConformance;
const nativeGolden = JSON.parse(readFileSync('artifacts/cell-phone-oracle-chart-golden.json', 'utf8')) as NativeGolden;

function auditParityClaim(input: {
  claim: boolean;
  product: ProductComparison;
  renderer: RendererConformance;
  nativeGolden: NativeGolden;
}) {
  const realProductLineage = /^run-[0-9a-f]+-[0-9a-z]{4}$/.test(input.product.productRun.runId)
    && /^fnv1a64:[0-9a-f]{16}$/.test(input.product.productRun.modelHash)
    && input.product.productRun.resultVersion === '1.1.0'
    && input.product.productRun.completedTrials === 1000
    && input.product.productRun.calculationErrors === 0
    && input.product.productRun.trialValues.length === 1000;
  const autonomousSequenceParity = input.product.diagnostics.oracleSequence.matches
    && input.product.diagnostics.oracleSequence.exactMatchCount === 1000
    && input.product.diagnostics.oracleSequence.maxAbsoluteDifference === 0
    && input.product.diagnostics.oracleSequence.firstMismatch === null
    && input.renderer.acceptance.autonomousRngParityProven;
  const browserPixelParity = input.renderer.acceptance.browserRgbaPixelParityProven;

  if (input.claim && (!realProductLineage || !autonomousSequenceParity || !browserPixelParity || input.nativeGolden.semantics.noOracleParityClaim)) {
    throw new Error('Cell Phone parity 必须同时绑定真实产品运行、Oracle 逐试验/RNG 一致与浏览器 RGBA 证据。');
  }
  return { realProductLineage, autonomousSequenceParity, browserPixelParity, parity: input.claim };
}

describe('Cell Phone 真实产品重放与同序列渲染证据隔离', () => {
  it('真实产品运行有完整谱系，但当前逐试验 ALG/STAT 差异必须保持 blocked', () => {
    expect(product).toMatchObject({ status: '有差异', differenceCategory: 'ALG/STAT' });
    expect(product.diagnostics.oracleSequence).toMatchObject({ matches: false, exactMatchCount: 0 });
    expect(product.diagnostics.oracleSequence.maxAbsoluteDifference).toBeGreaterThan(0);
    expect(product.diagnostics.oracleSequence.firstMismatch).not.toBeNull();
    expect(product.diagnostics.distributionSampling.oracleForecastDistribution.compatibleAt95).toBe(true);
    expect(product.diagnostics.distributionSampling.oracleForecastDistribution.diagnostics.join('')).toContain('不能证明逐试验随机序列');

    expect(auditParityClaim({ claim: false, product, renderer, nativeGolden })).toEqual({
      realProductLineage: true,
      autonomousSequenceParity: false,
      browserPixelParity: false,
      parity: false,
    });
  });

  it('external-sequence renderer 与 Oracle native A/B 自洽不得冒充产品模型或浏览器 parity', () => {
    expect(renderer).toMatchObject({
      status: 'renderer-bin-parity-matched',
      replayContract: { executionMode: 'external-sequence-renderer-audit', productAutonomousRngClaim: false },
      acceptance: { exactOracleSequenceBound: true, autonomousRngParityProven: false, browserRgbaPixelParityProven: false },
    });
    expect(nativeGolden.stableContentEqual).toBe(true);
    expect(Object.values(nativeGolden.views).every((view) => view.wholeWindowEqual === false)).toBe(true);
    expect(nativeGolden.semantics.noOracleParityClaim).toBe(true);
    expect(() => auditParityClaim({ claim: true, product, renderer, nativeGolden })).toThrow(/真实产品运行.*逐试验\/RNG.*浏览器 RGBA/);
  });

  it('仅篡改状态、补 runId 或把产品自洽标为通过都不能越过完整证据门禁', () => {
    const mutations: Array<(copy: ProductComparison) => void> = [
      (copy) => { copy.status = '已通过'; },
      (copy) => { copy.diagnostics.oracleSequence.matches = true; },
      (copy) => { copy.diagnostics.oracleSequence.exactMatchCount = 1000; copy.diagnostics.oracleSequence.maxAbsoluteDifference = 0; copy.diagnostics.oracleSequence.firstMismatch = null; },
      (copy) => { copy.productRun.runId = 'run-deadbeef-0001'; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(product);
      mutate(copy);
      expect(() => auditParityClaim({ claim: true, product: copy, renderer, nativeGolden })).toThrow(/真实产品运行.*逐试验\/RNG.*浏览器 RGBA/);
    }
  });
});
