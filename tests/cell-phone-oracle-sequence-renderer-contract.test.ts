import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildDisplayDistributionView, buildHistogram, probabilityBetweenValues } from '../src/engine/statistics';
import type { DistributionView, DistributionViewDisplay } from '../src/engine/types';

type RawRow = { rowOffset: number; values: Array<number | string | null> };
type Evidence = {
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: { displayedRangeExtraction: { rows: RawRow[]; frequencyTotal: number }; fullRangeExtraction: { rows: RawRow[]; frequencyTotal: number } };
};
type Conformance = {
  status: string;
  sources: { baseline: SourceBinding & { evidenceId: string }; repeat: SourceBinding & { evidenceId: string; repeatOf: string }; stableOracleChartGolden: SourceBinding; workbookSha256: string; forecastReference: string };
  replayContract: { executionMode: string; productAutonomousRngClaim: boolean; sameOracleSequenceAAndB: boolean; trials: number; seed: number; samplingMethod: string; percentileDirection: string; automaticDisplayStandardDeviations: number; bins: number; automaticRangeBoundary: string; certaintyRangeBoundary: string };
  oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
  viewComparisons: Array<{ view: DistributionView; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; countsExact: boolean; boundariesWithinOracleExtractionPrecision: boolean; boundariesBinary64Exact: boolean; denominatorExact: boolean; renderedValueExact: boolean; binComparisons: Array<{ boundaryBinary64Exact: boolean; boundaryWithinOracleExtractionPrecision: boolean; boundaryDelta: { minimum: number; maximum: number }; countExact: boolean }> }>;
  fullRange: { binCount: number; frequencyTotal: number; certaintyBetweenObservedExtrema: number; closedBoundaryMatched: boolean };
  acceptance: { exactOracleSequenceBound: boolean; oracleABRepeatable: boolean; fiftyBinBoundariesWithinOracleExtractionPrecision: boolean; fiftyBinBoundariesBinary64Exact: boolean; fiftyBinCountsExact: boolean; frequencyProbabilityCumulativeReverseValuesExact: boolean; completeTrialDenominatorPreserved: boolean; fullRangeAndCertaintyClosedBoundaryPreserved: boolean; browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean };
  runtimeDependency: { oracleRequiredByProduction: boolean; oracleRequiredToReplayCommittedEvidence: boolean; oracleRequiredToRegenerateGoldenEvidence: boolean };
};
type SourceBinding = { path: string; sha256: string };

const evidence = JSON.parse(readFileSync('artifacts/crystal-ball-cell-phone-graphical-reference-a.json', 'utf8')) as Evidence;
const values = evidence.forecasts['Model!D15']!.trialValues;
const displayedRows = evidence.graphicalAnalysis.displayedRangeExtraction.rows.slice(32);
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function auditDisplay(display: DistributionViewDisplay, mode: DistributionView) {
  if (display.totalCount !== 1000 || display.displayedCount !== 980 || display.belowRangeCount !== 19 || display.aboveRangeCount !== 1
    || display.bins.length !== 50 || display.bins.reduce((sum, bin) => sum + bin.count, 0) !== 980
    || display.bins.some((bin, index) => bin.count !== displayedRows[index]?.values[3]
      || Math.abs(bin.minimum - Number(displayedRows[index]?.values[1])) > 1e-12
      || Math.abs(bin.maximum - Number(displayedRows[index]?.values[2])) > 1e-12
      || bin.probability !== bin.count / 1000
      || bin.cumulativeProbability !== bin.cumulativeCount / 1000
      || bin.reverseCumulativeProbability !== bin.reverseCumulativeCount / 1000)) {
    throw new Error(`Cell Phone ${mode} 显示分箱必须使用 Oracle 边界/频数和完整 1000 试验分母。`);
  }
  const last = display.bins.at(-1)!;
  if (last.count !== 1 || last.maximum !== display.maximum || last.cumulativeCount !== 999
    || values.filter((value) => value >= display.maximum).length !== 1
    || last.cumulativeProbability !== 0.999 || last.reverseCumulativeCount !== 2 || last.reverseCumulativeProbability !== 0.002) {
    throw new Error('Cell Phone 显示范围最后一箱频数必须为1，且不得吸收右端点最大样本，必须保留 above=1。');
  }
  return display;
}

function auditConformance(value: Conformance) {
  const expectedViews: DistributionView[] = ['frequency', 'probability', 'cumulative', 'reverse-cumulative'];
  const sourcesValid = value.sources.baseline.sha256 === sha256(value.sources.baseline.path)
    && value.sources.repeat.sha256 === sha256(value.sources.repeat.path)
    && value.sources.stableOracleChartGolden.sha256 === sha256(value.sources.stableOracleChartGolden.path)
    && value.sources.workbookSha256 === '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610'
    && value.sources.forecastReference === 'Model!D15'
    && value.sources.repeat.repeatOf === value.sources.baseline.evidenceId;
  const contractValid = JSON.stringify(value.replayContract) === JSON.stringify({ executionMode: 'external-sequence-renderer-audit', productAutonomousRngClaim: false, sameOracleSequenceAAndB: true, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below', automaticDisplayStandardDeviations: 2.8, bins: 50, automaticRangeBoundary: '[minimum, maximum)', certaintyRangeBoundary: '[minimum, maximum]' });
  const viewsValid = value.viewComparisons.length === 4 && value.viewComparisons.every((view, index) => view.view === expectedViews[index]
    && view.status === 'matched' && view.displayedCount === 980 && view.belowRangeCount === 19 && view.aboveRangeCount === 1 && view.totalCount === 1000
    && view.countsExact && view.boundariesWithinOracleExtractionPrecision && !view.boundariesBinary64Exact && view.denominatorExact && view.renderedValueExact
    && view.binComparisons.length === 50 && view.binComparisons.every((bin) => bin.countExact && bin.boundaryWithinOracleExtractionPrecision
      && Number.isFinite(bin.boundaryDelta.minimum) && Number.isFinite(bin.boundaryDelta.maximum)
      && Math.abs(bin.boundaryDelta.minimum) <= 1e-12 && Math.abs(bin.boundaryDelta.maximum) <= 1e-12));
  if (value.status !== 'renderer-bin-parity-matched' || !sourcesValid || !contractValid || !viewsValid
    || JSON.stringify(value.oracleDisplayedRange) !== JSON.stringify({ displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1, totalCount: 1000 })
    || value.fullRange.binCount !== 50 || value.fullRange.frequencyTotal !== 1000 || value.fullRange.certaintyBetweenObservedExtrema !== 1 || !value.fullRange.closedBoundaryMatched
    || !value.acceptance.exactOracleSequenceBound || !value.acceptance.oracleABRepeatable || !value.acceptance.fiftyBinBoundariesWithinOracleExtractionPrecision
    || value.acceptance.fiftyBinBoundariesBinary64Exact || !value.acceptance.fiftyBinCountsExact || !value.acceptance.frequencyProbabilityCumulativeReverseValuesExact
    || !value.acceptance.completeTrialDenominatorPreserved || !value.acceptance.fullRangeAndCertaintyClosedBoundaryPreserved
    || value.acceptance.browserRgbaPixelParityProven || value.acceptance.autonomousRngParityProven
    || value.runtimeDependency.oracleRequiredByProduction || value.runtimeDependency.oracleRequiredToReplayCommittedEvidence || !value.runtimeDependency.oracleRequiredToRegenerateGoldenEvidence) {
    throw new Error('Cell Phone 同序列 renderer conformance 的谱系、容差、闭区间或非依赖语义不一致。');
  }
  return { status: value.status, strictBoundaryBits: false, productOracleRgbaParity: false, autonomousRngParity: false };
}

describe('Cell Phone Oracle same-sequence displayed renderer', () => {
  it('2.8σ 的四种视图共享 50 箱几何、980 个显示样本与完整 1000 分母', () => {
    expect(values).toHaveLength(1000);
    expect(displayedRows).toHaveLength(50);
    expect(evidence.graphicalAnalysis.displayedRangeExtraction.frequencyTotal).toBe(980);
    const modes: DistributionView[] = ['frequency', 'probability', 'cumulative', 'reverse-cumulative'];
    const displays = modes.map((mode) => auditDisplay(buildDisplayDistributionView(values, mode, 50, 2.8, false), mode));
    const geometry = displays[0]!.bins.map(({ minimum, maximum, width, count }) => ({ minimum, maximum, width, count }));
    for (const display of displays.slice(1)) {
      expect(display.bins.map(({ minimum, maximum, width, count }) => ({ minimum, maximum, width, count }))).toEqual(geometry);
    }
    expect(displays[0]!.bins.map(({ value }) => value)).toEqual(displays[0]!.bins.map(({ count }) => count));
    expect(displays[1]!.bins.map(({ value }) => value)).toEqual(displays[1]!.bins.map(({ probability }) => probability));
    expect(displays[2]!.bins.map(({ value }) => value)).toEqual(displays[2]!.bins.map(({ cumulativeProbability }) => cumulativeProbability));
    expect(displays[3]!.bins.map(({ value }) => value)).toEqual(displays[3]!.bins.map(({ reverseCumulativeProbability }) => reverseCumulativeProbability));
  });

  it('默认显示分箱保持右端点 inclusive，只有 Oracle replay 显式 false 使用 upper-exclusive', () => {
    const inclusive = buildDisplayDistributionView(values, 'frequency', 50, 2.8);
    const oracleReplay = buildDisplayDistributionView(values, 'frequency', 50, 2.8, false);
    expect(inclusive).toMatchObject({ totalCount: 1000, displayedCount: 981, belowRangeCount: 19, aboveRangeCount: 0 });
    expect(inclusive.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(981);
    expect(oracleReplay).toMatchObject({ totalCount: 1000, displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1 });
    expect(oracleReplay.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(980);
  });

  it('普通完整范围 histogram 保留全部1000试验和样本最大值，闭区间 certainty 为100%', () => {
    const full = buildHistogram(values, 50);
    let minimum = values[0]!;
    let maximum = values[0]!;
    for (let index = 1; index < values.length; index += 1) {
      const value = values[index]!;
      if (value < minimum) minimum = value;
      if (value > maximum) maximum = value;
    }
    expect(evidence.graphicalAnalysis.fullRangeExtraction.frequencyTotal).toBe(1000);
    expect(full).toHaveLength(50);
    expect(full.reduce((sum, bin) => sum + bin.count, 0)).toBe(1000);
    expect(full[0]!.minimum).toBe(minimum);
    expect(full.at(-1)!.maximum).toBe(maximum);
    expect(full.at(-1)!.count).toBeGreaterThan(0);
    expect(probabilityBetweenValues(values, minimum, maximum)).toBe(1);
  });

  it('last-bin、above tail 或全体分母篡改必须失败闭合', () => {
    const original = buildDisplayDistributionView(values, 'probability', 50, 2.8, false);
    const mutations: Array<(display: DistributionViewDisplay) => void> = [
      (display) => { display.bins.at(-1)!.count = 0; },
      (display) => { display.aboveRangeCount = 0; },
      (display) => { display.totalCount = 980; },
      (display) => { display.bins[0]!.probability = display.bins[0]!.count / 980; },
    ];
    for (const mutate of mutations) {
      const tampered = structuredClone(original);
      mutate(tampered);
      expect(() => auditDisplay(tampered, 'probability')).toThrow(/完整 1000 试验分母|不得吸收右端点最大样本/);
    }
  });

  it('绑定生成的 renderer conformance 谱系并诚实区分 exact counts 与 tolerance-only boundaries', () => {
    const conformance = JSON.parse(readFileSync('artifacts/cell-phone-oracle-sequence-renderer-conformance.json', 'utf8')) as Conformance;
    expect(auditConformance(conformance)).toEqual({ status: 'renderer-bin-parity-matched', strictBoundaryBits: false, productOracleRgbaParity: false, autonomousRngParity: false });
    expect(conformance.viewComparisons.some((view) => view.binComparisons.some((bin) => !bin.boundaryBinary64Exact))).toBe(true);

    const mutations: Array<(copy: Conformance) => void> = [
      (copy) => { copy.sources.baseline.sha256 = '0'.repeat(64); },
      (copy) => { copy.viewComparisons[0]!.countsExact = false; },
      (copy) => { copy.viewComparisons[0]!.binComparisons[0]!.boundaryDelta.minimum = 2e-12; },
      (copy) => { copy.acceptance.fiftyBinBoundariesBinary64Exact = true; },
      (copy) => { copy.acceptance.browserRgbaPixelParityProven = true; },
      (copy) => { copy.acceptance.autonomousRngParityProven = true; },
      (copy) => { copy.runtimeDependency.oracleRequiredByProduction = true; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(conformance);
      mutate(copy);
      expect(() => auditConformance(copy)).toThrow(/谱系、容差、闭区间或非依赖语义/);
    }
  });

  it('构建脚本只离线读取已提交证据，且来源不安全或不完整时显式失败闭合', () => {
    const script = readFileSync('scripts/build-cell-phone-oracle-sequence-renderer-conformance.ts', 'utf8');
    expect(script).toContain("import { readFileSync, writeFileSync } from 'node:fs'");
    expect(script).not.toMatch(/CBCOMDevKit|CBAddIn|ActiveXObject|child_process|execSync|spawnSync|CB_DATA_|privatePayload/i);
    expect(script).toMatch(/run\.source\.workbookReadOnly\s*&&\s*!run\.source\.sourceWorkbookSaved\s*&&\s*!run\.source\.sourceWorkbookVbaExecuted/);
    expect(script).toMatch(/run\.status === 'completed'/);
    expect(script).toMatch(/repeat\.repeatOf === baseline\.evidenceId/);
    expect(script).toMatch(/requireCondition\(artifact\.status === 'renderer-bin-parity-matched'/);
    expect(script).toMatch(/oracleRequiredByProduction:\s*false/);
    expect(script).toMatch(/oracleRequiredToReplayCommittedEvidence:\s*false/);
  });
});
