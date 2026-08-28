import type { ScenarioAnalysisResult } from '../engine/scenarios';

export type ScenarioMappingAudit = {
  status: 'global' | 'legacy' | 'invalid' | 'inconsistent';
  reason: string;
};

/**
 * Checks the persisted/report-facing scenario lineage without repairing old
 * results or treating a retained position as a global trial number.
 */
export function auditScenarioMapping(analysis: ScenarioAnalysisResult): ScenarioMappingAudit {
  if (!analysis || typeof analysis !== 'object') {
    return { status: 'invalid', reason: '情景结果必须是对象。' };
  }
  if (!Number.isSafeInteger(analysis.matchedTrials) || analysis.matchedTrials < 0
    || !Number.isSafeInteger(analysis.totalTrials) || analysis.totalTrials < 0
    || analysis.matchedTrials > analysis.totalTrials) {
    return { status: 'invalid', reason: '情景结果 matchedTrials/totalTrials 必须是有效的非负试验数。' };
  }
  if (typeof analysis.probability !== 'number' || !Number.isFinite(analysis.probability)
    || analysis.probability < 0 || analysis.probability > 1) {
    return { status: 'invalid', reason: '情景结果 probability 必须位于 0 到 1 之间。' };
  }

  const pairs = analysis.matchingTrialPairs;
  if (!Array.isArray(pairs) || pairs.length !== analysis.matchedTrials) {
    return { status: 'invalid', reason: 'matchingTrialPairs 缺失或数量与 matchedTrials 不一致。' };
  }
  if (!Array.isArray(analysis.matchingTrialIndexes) || analysis.matchingTrialIndexes.length !== pairs.length) {
    return { status: 'invalid', reason: 'matchingTrialIndexes 缺失或数量与 matchingTrialPairs 不一致。' };
  }
  if (typeof analysis.matchingTrialIndexesAreGlobal !== 'boolean') {
    return { status: 'invalid', reason: 'matchingTrialIndexesAreGlobal 必须是布尔值。' };
  }

  let previousPosition = -1;
  let previousGlobal = -1;
  for (let index = 0; index < pairs.length; index += 1) {
    const pair = pairs[index];
    if (!pair || !Number.isSafeInteger(pair.retainedPosition) || pair.retainedPosition < 0
      || pair.retainedPosition <= previousPosition) {
      return { status: 'invalid', reason: 'matchingTrialPairs 的保留序列位置必须是严格递增的非负安全整数。' };
    }
    previousPosition = pair.retainedPosition;
    const global = pair.globalTrialIndex;
    if (analysis.matchingTrialIndexesAreGlobal) {
      if (typeof global !== 'number' || !Number.isSafeInteger(global) || global < 0 || global >= analysis.totalTrials
        || global <= previousGlobal || analysis.matchingTrialIndexes[index] !== global) {
        return { status: 'inconsistent', reason: 'matchingTrialPairs 与全局 matchingTrialIndexes 不一致，无法按全局试验对齐。' };
      }
      previousGlobal = global;
    } else if (global !== null || analysis.matchingTrialIndexes[index] !== pair.retainedPosition) {
      return { status: 'inconsistent', reason: '缺失映射结果不得将保留序列位置冒充全局试验编号。' };
    }
  }
  return analysis.matchingTrialIndexesAreGlobal
    ? { status: 'global', reason: '全局试验映射有效。' }
    : { status: 'legacy', reason: '缺失全局映射，仅可解释为保留序列位置。' };
}
