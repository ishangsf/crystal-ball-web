import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const artifactPath = 'artifacts/roi-irr-numeric-parity-analysis.json';
const evidence = JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function audit(candidate: any): void {
  if (candidate.schemaVersion !== '1.0.0' || candidate.evidenceType !== 'roi-irr-numeric-parity-analysis') throw new Error('ROI IRR 数值证据 schema 无效。');
  if (candidate.status !== 'no-candidate-bit-exact' || candidate.productionChangeAllowed !== false || candidate.parityClaimed !== false) throw new Error('ROI IRR 未达到位级一致时不得升级生产或 parity。');
  if (candidate.sampleCount !== 1000 || candidate.cashFlowSamples?.length !== 1000) throw new Error('ROI IRR 必须覆盖连续 1000 条试验。');
  for (let index = 0; index < candidate.cashFlowSamples.length; index += 1) {
    const sample = candidate.cashFlowSamples[index];
    if (sample.trialIndex !== index || sample.cashFlows?.length !== 6 || ![...sample.cashFlows, sample.oracle].every(Number.isFinite)) throw new Error(`ROI IRR 第 ${index} 条试验不连续或包含非有限值。`);
  }
  if (candidate.currentFormulaEngine?.exactMatchCount !== 147 || candidate.currentFormulaEngine?.differentCount !== 853) throw new Error('当前公式引擎 147/1000 blocker 被改写。');
  if (candidate.candidateCount !== 153 || candidate.candidateCount !== candidate.candidates?.length) throw new Error('完整 153 候选组合或候选清单缺失。');
  for (const result of candidate.candidates) {
    if (!result.candidate?.id || !Number.isInteger(result.exactMatchCount) || result.exactMatchCount < 0 || result.exactMatchCount > 1000
      || result.differentCount !== 1000 - result.exactMatchCount || !Number.isFinite(result.maximumAbsoluteDifference)
      || result.maximumAbsoluteDifference < 0 || !/^\d+$/.test(result.maximumUlpDistance)
      || (result.differentCount > 0 && (!result.firstDifference || result.firstDifference.absoluteDifference <= 0 || BigInt(result.firstDifference.ulpDistance) <= 0n))) throw new Error('候选结果必须完整、有限且 ULP/计数自洽。');
  }
  const sorted = candidate.candidates.toSorted((left: any, right: any) => right.exactMatchCount - left.exactMatchCount
    || left.maximumAbsoluteDifference - right.maximumAbsoluteDifference || left.candidate.id.localeCompare(right.candidate.id));
  if (candidate.candidates.some((result: any, index: number) => result.candidate.id !== sorted[index].candidate.id)) throw new Error('候选排序不确定。');
  if (candidate.bestCandidate?.candidate?.id !== 'pow-recurrence-fixed-20' || candidate.bestCandidate.exactMatchCount !== 246
    || candidate.bestCandidate.differentCount !== 754 || candidate.bestCandidate.maximumAbsoluteDifference !== 4.440892098500626e-16
    || candidate.bestCandidate.maximumUlpDistance !== '8'
    || candidate.bestCandidate.candidate.id !== candidate.candidates[0]?.candidate?.id) throw new Error('最佳候选 blocker 摘要不一致。');
}

describe('ROI IRR 数值位级阻塞证据', () => {
  it('绑定公开 Trial Values 与标准工作簿 SHA，并锁定连续有限的 1000 条现金流', () => {
    expect(evidence.sources).toMatchObject({
      rawSha256: '2DD0821E35A31000A2728A50574355EA31ACCA2D7BE3A8B1919DD76800867F13',
      workbookSha256: 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398',
    });
    expect(sha256(evidence.sources.rawPath)).toBe(evidence.sources.rawSha256);
    expect(sha256(evidence.sources.workbookPath)).toBe(evidence.sources.workbookSha256);
    audit(evidence);
  });

  it('完整候选族保持确定排序，最佳候选仍仅 246/1000 而非 parity', () => {
    expect(evidence.status).toBe('no-candidate-bit-exact');
    expect(evidence.currentFormulaEngine).toMatchObject({ exactMatchCount: 147, differentCount: 853 });
    expect(evidence.bestCandidate).toMatchObject({
      candidate: { id: 'pow-recurrence-fixed-20' }, exactMatchCount: 246, differentCount: 754,
      maximumAbsoluteDifference: 4.440892098500626e-16,
    });
    expect(evidence.candidates).toHaveLength(evidence.candidateCount);
    expect(evidence.candidates.every((result: any) => result.exactMatchCount < 1000)).toBe(true);
    expect(evidence.candidates.every((result: any) => result.differentCount > 0 && BigInt(result.maximumUlpDistance) > 0n)).toBe(true);
    expect(evidence.productionChangeAllowed).toBe(false);
    expect(evidence.parityClaimed).toBe(false);
  });

  it('状态、计数或生产许可篡改均失败闭合', () => {
    const validShape = structuredClone(evidence);
    validShape.productionChangeAllowed = false;
    validShape.parityClaimed = false;
    validShape.candidates = structuredClone(evidence.candidates ?? evidence.bestCandidates).toSorted((left: any, right: any) => right.exactMatchCount - left.exactMatchCount
      || left.maximumAbsoluteDifference - right.maximumAbsoluteDifference || left.candidate.id.localeCompare(right.candidate.id));
    validShape.candidateCount = validShape.candidates.length;
    validShape.bestCandidate = validShape.candidates[0];
    audit(validShape);
    for (const mutate of [
      (value: any) => { value.status = 'candidate-bit-exact'; },
      (value: any) => { value.productionChangeAllowed = true; },
      (value: any) => { value.parityClaimed = true; },
      (value: any) => { value.cashFlowSamples[2].trialIndex = 7; },
      (value: any) => { value.candidates[0].maximumAbsoluteDifference = Number.NaN; },
      (value: any) => { value.bestCandidate.exactMatchCount = 1000; },
    ]) {
      const copy = structuredClone(validShape);
      mutate(copy);
      expect(() => audit(copy)).toThrow();
    }
  });
});
