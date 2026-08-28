import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const publicEvidencePath = fileURLToPath(new URL('../artifacts/crystal-ball-public-assumption-query-roi.json', import.meta.url));
const investigationPath = fileURLToPath(new URL('../artifacts/roi-input-contract-investigation.json', import.meta.url));
const correlationEvidencePath = fileURLToPath(new URL('../artifacts/crystal-ball-public-correlation-roi.json', import.meta.url));
const workbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const percentileLevels = [0, 1, 5, 10, 25, 50, 75, 90, 95, 99, 100];
const expectedReferences = [21, 25, 30, 34, 38].flatMap((row) => ['D', 'E', 'F', 'G', 'H'].map((column) => `ROI Model!${column}${row}`));

type PublicEvidence = {
  source: { workbookPath: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean };
  request: { assumptionReferences: string[]; forecastReference: string; percentiles: number[]; trials: number; seed: number; dataCount: number };
  run: { status: string; completedTrials: number; samplingMethod: string; useSameRandomNumbers: boolean };
  assumptionPercentiles: Record<string, { values: Record<string, string>; errors: Record<string, string>; diagnostics: { macro: string; reference: string; requestedCount: number; valueCount: number; errorCount: number; status: string } }>;
  assumptionData: Record<string, { values: Record<string, unknown>; errors: Record<string, string>; diagnostics: { macro: string; requestedCount: number; valueCount: number; errorCount: number; status: string } }>;
};

type Investigation = {
  status: string;
  scope: { workbookPath: string; sourceReference: string; sourceArtifacts: string[]; workbookReadOnly: boolean; workbookWritten: boolean; macrosExecuted: boolean; externalLinksUpdated: boolean; privateOraclePayloadRead: boolean; privateOraclePayloadInterpreted: boolean };
  sourceBinding: { workbookSha256: string; referenceWorkbookSha256: string; hashMatchesReference: boolean; sourceReadOnly: boolean; sourceMacrosDisabled: boolean; sourceExternalLinksUpdated: boolean };
  referenceRun: { forecast: { reference: string }; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean };
  oracleRecognition: { correlationReferenceCount: number };
  visibleModel: { groups: Array<{ name: string; likelyRow: number }> };
  publicDistributionContract: {
    evidence: string; status: string; assumptionCount: number; percentileLevels: number[]; matchedComparisonCount: number; totalComparisonCount: number;
    comparisons: Array<{ group: string; reference: string; definition: { type: string; minimum: number; likeliest: number; maximum: number }; comparisons: Array<{ level: number; oracleValue: number; definitionValue: number; difference: number; tolerance: number; matched: boolean }>; allPercentilesMatched: boolean; publicTrialData: { requestedCount: number; status: string; valueCount: number; errorCount: number } }>;
  };
  publicCorrelationContract: { evidence: string; status: string; pairCount: number; repeatMatchedPairCount: number; finiteRangePairCount: number; validDiagonalPairCount: number; matrixProbeCount: number; enumerationCount: number; interpretation: string; conclusion: string };
  evidenceCoverage: { candidateGroupsWithLikelyRowObjectEvidence: number; candidateGroupCount: number; unresolvedDistributionGroupCount: number };
  blockers: Array<{ id: string; category: string; evidence: string }>;
  nextVerification: { requiredEvidence: string; publicDistributionEvidence: string; publicCorrelationEvidence: string };
};

type CorrelationEvidence = {
  status: string;
  source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean; sourceWorkbookWritten: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean };
  request: { assumptionReferences: string[]; pairCount: number; repeatedCallsPerPair: number };
  result: {
    successfulPairCount: number; repeatMatchedPairCount: number; finiteRangePairCount: number; validDiagonalPairCount: number;
    pairs: Array<{ left: string; right: string; first: number; second: number; repeatMatched: boolean; firstError: string | null; secondError: string | null }>;
    referenceVariantProbe: Array<{ name: string; value: number; error: string | null }>;
    matrixProbe: Array<{ column: number; row: number; value: number; error: string | null }>;
    enumeration: Array<{ assumption1: null; assumption2: null; correlation: null; result: { type: string; raw: number }; error: string | null }>;
  };
  interpretation: { rawValuesOnly: boolean; correlationSemanticsClaimed: boolean; message: string };
};

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function auditPublicMarginals(publicEvidence: PublicEvidence, investigation: Investigation) {
  if (investigation.status !== 'blocked') throw new Error('ROI 联合输入未闭合时必须保持 blocked。');
  if (investigation.publicDistributionContract.assumptionCount !== 25
    || investigation.publicDistributionContract.totalComparisonCount !== 275
    || investigation.publicDistributionContract.matchedComparisonCount !== 275) throw new Error('ROI 公开边际分位数证据必须完整匹配 25×11。');
  if (Object.values(publicEvidence.assumptionData).some(({ diagnostics }) => diagnostics.status !== 'unavailable' || diagnostics.valueCount !== 0)) {
    throw new Error('GetAssumData 尚未提供 25 条逐试验流。');
  }
  if (investigation.oracleRecognition.correlationReferenceCount !== 100) throw new Error('ROI CBCR 结构计数必须保留为 100，不得推断语义。');
  return { status: 'blocked', confirmedMarginals: 25, matchedPercentiles: 275 } as const;
}

function auditCorrelationStatusValues(evidence: CorrelationEvidence) {
  const rawStatusOnly = evidence.status === 'unavailable-public-api-returned-noncoefficient-status-values'
    && evidence.result.pairs.length === 325 && evidence.result.pairs.every((pair) => pair.first === 2 && pair.second === 2 && pair.repeatMatched && pair.firstError === null && pair.secondError === null)
    && evidence.result.matrixProbe.length === 625 && evidence.result.matrixProbe.every((probe) => probe.value === 2 && probe.error === null)
    && evidence.result.referenceVariantProbe.length === 4 && evidence.result.referenceVariantProbe.every((probe) => probe.value === 2 && probe.error === null)
    && evidence.result.enumeration.length === 2 && evidence.result.enumeration.every((entry) => entry.result.raw === 0 && entry.assumption1 === null && entry.assumption2 === null && entry.correlation === null && entry.error === null);
  if (!rawStatusOnly || !evidence.interpretation.rawValuesOnly || evidence.interpretation.correlationSemanticsClaimed) {
    throw new Error('ROI 公开 correlation 返回的 raw 2/0/null 只是状态值，不得解释为系数、零相关或独立。');
  }
  return { status: 'unresolved', coefficientCount: 0 } as const;
}

describe('ROI Q-003 公开边际三角分布输入证据', () => {
  it('绑定 25 引用公开 correlation probe：325 对×2、625 矩阵与 EnumCorrelation 均只作状态值', () => {
    const evidence = load<CorrelationEvidence>(correlationEvidencePath);
    expect(evidence).toMatchObject({
      status: 'unavailable-public-api-returned-noncoefficient-status-values',
      source: {
        workbookSha256, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false,
        sourceWorkbookWritten: false, privatePayloadRead: false, privatePayloadInterpreted: false,
      },
      request: { pairCount: 325, repeatedCallsPerPair: 2 },
      result: { successfulPairCount: 325, repeatMatchedPairCount: 325, finiteRangePairCount: 0, validDiagonalPairCount: 0 },
      interpretation: { rawValuesOnly: true, correlationSemanticsClaimed: false },
    });
    expect(createHash('sha256').update(readFileSync(evidence.source.workbookPath)).digest('hex').toUpperCase()).toBe(workbookSha256);
    expect(evidence.request.assumptionReferences).toEqual(expectedReferences);
    expect(evidence.result.pairs).toHaveLength(325);
    expect(evidence.result.referenceVariantProbe).toHaveLength(4);
    expect(evidence.result.referenceVariantProbe.map(({ value }) => value)).toEqual([2, 2, 2, 2]);
    expect(evidence.result.matrixProbe).toHaveLength(625);
    expect(new Set(evidence.result.matrixProbe.map(({ column, row }) => `${column}:${row}`)).size).toBe(625);
    expect(evidence.result.enumeration).toHaveLength(2);
    expect(evidence.result.enumeration.every((entry) => entry.result.type === 'System.Int32' && entry.result.raw === 0)).toBe(true);
    expect(auditCorrelationStatusValues(evidence)).toEqual({ status: 'unresolved', coefficientCount: 0 });

    const coefficientTamper = structuredClone(evidence);
    coefficientTamper.interpretation.correlationSemanticsClaimed = true;
    expect(() => auditCorrelationStatusValues(coefficientTamper)).toThrow(/不得解释为系数/);
    const independenceTamper = structuredClone(evidence);
    independenceTamper.result.pairs[0]!.first = 0;
    independenceTamper.result.pairs[0]!.second = 0;
    expect(() => auditCorrelationStatusValues(independenceTamper)).toThrow(/零相关或独立/);
  });

  it('绑定 Return on Investment.xlsx 只读来源、IRR 预测与 1000/999/Monte Carlo 同随机数运行', () => {
    const evidence = load<PublicEvidence>(publicEvidencePath);
    const investigation = load<Investigation>(investigationPath);
    expect(evidence.source).toMatchObject({ workbookPath: investigation.scope.workbookPath, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
    expect(createHash('sha256').update(readFileSync(evidence.source.workbookPath)).digest('hex').toUpperCase()).toBe(workbookSha256);
    expect(investigation.sourceBinding).toEqual({
      workbookSha256, referenceWorkbookSha256: workbookSha256, hashMatchesReference: true,
      crystalBallVersion: expect.any(String), excelVersion: expect.any(String), officeVersion: expect.any(String),
      sourceReadOnly: true, sourceMacrosDisabled: true, sourceExternalLinksUpdated: false,
    });
    expect(evidence.request).toMatchObject({ forecastReference: 'ROI Model!D15', percentiles: percentileLevels, trials: 1000, seed: 999, dataCount: 1 });
    expect(evidence.run).toEqual({ status: 'completed', completedTrials: 1000, samplingMethod: 'monte-carlo', useSameRandomNumbers: true });
    expect(investigation.referenceRun).toMatchObject({ forecast: { reference: 'ROI Model!D15' }, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true });
    expect(investigation.scope).toMatchObject({ workbookReadOnly: true, workbookWritten: false, macrosExecuted: false, externalLinksUpdated: false, privateOraclePayloadRead: false, privateOraclePayloadInterpreted: false });
  });

  it('锁定 25 个 likely-row 引用、11 个公开分位水平与 GetAssumPercent 无错返回', () => {
    const evidence = load<PublicEvidence>(publicEvidencePath);
    expect(new Set(evidence.request.assumptionReferences)).toEqual(new Set(expectedReferences));
    expect(evidence.request.assumptionReferences).toHaveLength(25);
    expect(evidence.request.percentiles).toEqual(percentileLevels);
    expect(Object.keys(evidence.assumptionPercentiles)).toHaveLength(25);
    for (const reference of expectedReferences) {
      const item = evidence.assumptionPercentiles[reference]!;
      expect(Object.keys(item.values).map(Number)).toEqual(percentileLevels);
      expect(Object.values(item.values).map(Number).every(Number.isFinite)).toBe(true);
      expect(item.errors).toEqual({});
      expect(item.diagnostics).toMatchObject({ macro: 'GetAssumPercent', reference, requestedCount: 11, valueCount: 11, errorCount: 0, status: 'raw-values-available' });
    }
  });

  it('25 个可见三角定义全部 275/275 匹配，P0/P100 严格使用可见端点', () => {
    const investigation = load<Investigation>(investigationPath);
    const contract = investigation.publicDistributionContract;
    expect(contract).toMatchObject({
      evidence: 'artifacts/crystal-ball-public-assumption-query-roi.json',
      status: 'confirmed-univariate-triangular-definitions-not-trial-stream-confirmed',
      assumptionCount: 25, percentileLevels, matchedComparisonCount: 275, totalComparisonCount: 275,
    });
    expect(contract.comparisons).toHaveLength(25);
    expect(new Set(contract.comparisons.map(({ group }) => group))).toEqual(new Set(['Revenue', 'Cost of Revenue', 'Operating Expenses', 'Depreciation Expense', 'Interest Expense']));
    for (const item of contract.comparisons) {
      expect(item.definition).toMatchObject({ type: 'triangular' });
      expect(item.definition.minimum).toBeLessThanOrEqual(item.definition.likeliest);
      expect(item.definition.likeliest).toBeLessThanOrEqual(item.definition.maximum);
      expect(item.comparisons).toHaveLength(11);
      expect(item.comparisons.map(({ level }) => level)).toEqual(percentileLevels);
      expect(item.comparisons.every(({ matched, difference, tolerance }) => matched && Number.isFinite(difference) && Math.abs(difference) <= tolerance)).toBe(true);
      const p0 = item.comparisons.find(({ level }) => level === 0)!;
      const p100 = item.comparisons.find(({ level }) => level === 100)!;
      expect(p0.oracleValue).toBe(item.definition.minimum);
      expect(p0.definitionValue).toBe(item.definition.minimum);
      expect(p0.difference).toBe(0);
      expect(p100.oracleValue).toBe(item.definition.maximum);
      expect(p100.definitionValue).toBe(item.definition.maximum);
      expect(p100.difference).toBe(0);
      expect(item.allPercentilesMatched).toBe(true);
    }
    expect(investigation.evidenceCoverage).toMatchObject({ candidateGroupsWithLikelyRowObjectEvidence: 5, candidateGroupCount: 5, unresolvedDistributionGroupCount: 0 });
  });

  it('GetAssumData/100 CBCR/RNG 仍未闭合，状态必须 blocked 且不得创建产品 run', () => {
    const evidence = load<PublicEvidence>(publicEvidencePath);
    const investigation = load<Investigation>(investigationPath);
    expect(Object.keys(evidence.assumptionData)).toHaveLength(25);
    expect(Object.values(evidence.assumptionData).every(({ values, diagnostics }) => Object.keys(values).length === 0
      && diagnostics.macro === 'GetAssumData' && diagnostics.requestedCount === 1
      && diagnostics.valueCount === 0 && diagnostics.errorCount === 1 && diagnostics.status === 'unavailable')).toBe(true);
    expect(investigation.status).toBe('blocked');
    expect(investigation.scope.sourceArtifacts).toContain('artifacts/crystal-ball-public-correlation-roi.json');
    expect(investigation.oracleRecognition.correlationReferenceCount).toBe(100);
    expect(investigation.publicCorrelationContract).toMatchObject({
      evidence: 'artifacts/crystal-ball-public-correlation-roi.json', status: 'unresolved-public-api-returned-status-values',
      pairCount: 325, repeatMatchedPairCount: 325, finiteRangePairCount: 0, validDiagonalPairCount: 0, matrixProbeCount: 625, enumerationCount: 2,
    });
    expect(investigation.publicCorrelationContract.conclusion).toMatch(/不得解释为零相关、变量独立或相关矩阵/);
    expect(investigation.blockers.map(({ id }) => id)).toEqual(['ROI-INPUT-001', 'ROI-ALG-001', 'ROI-ALG-002', 'ROI-LINEAGE-001']);
    expect(investigation.blockers.find(({ id }) => id === 'ROI-ALG-001')?.evidence).toMatch(/100 CBCR.*not read or inferred/i);
    expect(investigation.blockers.find(({ id }) => id === 'ROI-ALG-002')?.evidence).toMatch(/RNG, draw-order/);
    expect(investigation.blockers.find(({ id }) => id === 'ROI-LINEAGE-001')?.evidence).toMatch(/No product run.*runId/);
    expect(investigation.nextVerification.requiredEvidence).toMatch(/25 assumption trial streams.*correlation semantics.*RNG\/draw-order.*CB_DATA_.*CBCR/i);
    expect(investigation.nextVerification.publicCorrelationEvidence).toBe('artifacts/crystal-ball-public-correlation-roi.json');
    expect((investigation as unknown as Record<string, unknown>).productRun).toBeUndefined();
    expect(auditPublicMarginals(evidence, investigation)).toEqual({ status: 'blocked', confirmedMarginals: 25, matchedPercentiles: 275 });

    const tampered = structuredClone(investigation);
    tampered.publicDistributionContract.matchedComparisonCount = 274;
    expect(() => auditPublicMarginals(evidence, tampered)).toThrow(/25×11/);
    const falseTrialStream = structuredClone(evidence);
    falseTrialStream.assumptionData[expectedReferences[0]!]!.diagnostics.status = 'captured';
    expect(() => auditPublicMarginals(falseTrialStream, investigation)).toThrow(/GetAssumData/);
    expect(() => auditPublicMarginals(evidence, { ...investigation, status: 'captured' })).toThrow(/blocked/);
  });
});
