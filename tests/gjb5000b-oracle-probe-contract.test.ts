import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const artifactDirectory = fileURLToPath(new URL('../artifacts/', import.meta.url));
const controlledProbePath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-controlled-sequence-probe.json', import.meta.url));
const statisticOrderPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-stat-order-candidates.json', import.meta.url));

const statisticFields = [
  'mean',
  'variance',
  'standardDeviation',
  'coefficientOfVariation',
  'meanStandardError',
  'skewness',
  'kurtosis',
] as const;

type StatisticField = typeof statisticFields[number];

type ControlledSequenceProbe = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  source: {
    product: string;
    crystalBallVersion: string;
    workbookPath: string;
    workbookSha256: string;
    disposableDerivedWorkbook: boolean;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
    externalLinksUpdated: boolean;
  };
  controlledSequence: {
    requested: Array<{ reference: string; values: number[] }>;
    permutationPlan: string[];
    applicationMethod: string;
    status: string;
  };
  publicApi: {
    requiredMethods: string[];
    privatePayloadRead: boolean;
    sourceVbaExecuted: boolean;
  };
  cleanup: {
    isolatedExcelProcessId: number;
    quitRequested: boolean;
    forcedTermination: boolean;
    processExited: boolean;
  };
  diagnostics: string[];
};

type StatisticCandidate = {
  perSequence: Array<{
    id: string;
    maxUlp: Record<StatisticField, number>;
    exact: Record<StatisticField, boolean>;
  }>;
  maxUlpByField: Record<StatisticField, number>;
  exactSequenceCountByField: Record<StatisticField, number>;
};

type StatisticOrderEvidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  oracleControlledPermutationRun: string;
  oracleControlledPermutationBlocker: string;
  sourceArtifacts: Array<{ path: string; sha256: string }>;
  sequenceCount: number;
  sequences: Array<{ id: string; trials: number; reference: string }>;
  candidates: Record<string, StatisticCandidate>;
  permutationWitnesses: Array<{
    id: string;
    oracleGenerated: boolean;
    note: string;
    orders: Record<string, {
      maxUlp: number;
      ulpByField: Record<StatisticField, number>;
    }>;
  }>;
  interpretation: {
    unifiedRuleFound: boolean;
    closestCandidate: string;
    conclusion: string;
    safety: string;
  };
};

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const controlledProbe = loadJson<ControlledSequenceProbe>(controlledProbePath);
const statisticOrder = loadJson<StatisticOrderEvidence>(statisticOrderPath);

describe('GJB 5000B Oracle 受控序列探针与统计顺序证据门禁', () => {
  it('受控序列探针在公开 API 不可执行时安全失败并完成隔离清理', () => {
    expect(controlledProbe).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-controlled-sequence-probe',
      status: 'blocked',
      source: {
        product: 'Oracle Crystal Ball',
        crystalBallVersion: '11.1.4323.0',
        disposableDerivedWorkbook: true,
        sourceWorkbookModified: false,
        sourceWorkbookVbaExecuted: false,
        privatePayloadPersisted: false,
        automationSecurity: 3,
        externalLinksUpdated: false,
      },
      controlledSequence: {
        applicationMethod: 'public-DevKit-SetAssum-or-SetForeData-only',
        status: 'blocked-before-definition',
      },
      publicApi: {
        privatePayloadRead: false,
        sourceVbaExecuted: false,
      },
      cleanup: {
        quitRequested: true,
        forcedTermination: false,
        processExited: true,
      },
    });
    expect(controlledProbe.source.workbookPath).toMatch(/tmp[\\/]gjb5000b-oracle-devkit-run[\\/].*\.xlsx$/i);
    expect(controlledProbe.source.workbookSha256).toMatch(/^[0-9a-f]{64}$/i);
    expect(controlledProbe.cleanup.isolatedExcelProcessId).toBeGreaterThan(0);
    expect(controlledProbe.diagnostics.join('\n')).toMatch(/CBLoaded/);
    expect(controlledProbe.diagnostics.join('\n')).toMatch(/AutomationSecurity=3/);
    expect(controlledProbe.diagnostics.join('\n')).toMatch(/未尝试降低宏安全级别/);
  });

  it('受控序列请求只保留可审计的有限输入，不持久化 Oracle 私有载荷', () => {
    expect(controlledProbe.controlledSequence.requested).toHaveLength(3);
    expect(controlledProbe.controlledSequence.requested.map((item) => item.reference).sort())
      .toEqual(['项目策划模拟!C5', '项目策划模拟!C6', '项目策划模拟!C7']);
    expect(controlledProbe.controlledSequence.requested.every((item) => item.values.length === 5
      && item.values.every(Number.isFinite))).toBe(true);
    expect(controlledProbe.controlledSequence.permutationPlan).toEqual(['original', 'reverse', 'middle-out']);
    expect(controlledProbe.publicApi.requiredMethods).toEqual([
      'DefineAssumND',
      'DefineForeND',
      'SetAssum',
      'SetForeData',
      'GetForeStat',
      'GetForeData',
    ]);

    const serialized = JSON.stringify(controlledProbe);
    expect(serialized).not.toMatch(/CB_DATA_|CBCR_|_XLL\.CB\./i);
    expect(controlledProbe.source.privatePayloadPersisted).toBe(false);
    expect(controlledProbe.publicApi.privatePayloadRead).toBe(false);
  });

  it('统计顺序候选覆盖 9 条序列，但 Oracle 受控排列仍被阻塞', () => {
    const expectedSequenceIds = [
      '10/项目策划模拟!C15',
      '10/项目策划模拟!C13',
      '10/项目策划模拟!C14',
      '100/项目策划模拟!C15',
      '100/项目策划模拟!C14',
      '100/项目策划模拟!C13',
      '1000/项目策划模拟!C13',
      '1000/项目策划模拟!C15',
      '1000/项目策划模拟!C14',
    ];
    expect(statisticOrder).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-stat-order-candidate-analysis',
      status: 'derived-only',
      oracleControlledPermutationRun: 'blocked',
      sequenceCount: 9,
      interpretation: {
        unifiedRuleFound: false,
        closestCandidate: 'sortedDev',
      },
    });
    expect(statisticOrder.sequences.map((sequence) => sequence.id)).toEqual(expectedSequenceIds);
    expect(statisticOrder.sequences.every((sequence) => [10, 100, 1000].includes(sequence.trials)
      && sequence.reference.startsWith('项目策划模拟!C'))).toBe(true);
    expect(new Set(Object.keys(statisticOrder.candidates))).toEqual(new Set([
      'current',
      'sortedDev',
      'kahan',
      'sortedKahan',
      'neumaier',
      'pairwise',
    ]));
    expect(statisticOrder.permutationWitnesses).toHaveLength(9);
    expect(statisticOrder.permutationWitnesses.every((witness) => witness.oracleGenerated === false
      && witness.note.includes('未冒充 Oracle 受控排列运行'))).toBe(true);
    expect(statisticOrder.oracleControlledPermutationBlocker).toMatch(/CBLoaded/);
  });

  it('derived-only 和 blocked 证据不得升级为 Statistics bit-exact', () => {
    expect(statisticOrder.status).toBe('derived-only');
    expect(statisticOrder.oracleControlledPermutationRun).toBe('blocked');
    expect(statisticOrder.interpretation.unifiedRuleFound).toBe(false);
    expect(statisticOrder).not.toHaveProperty('statisticsBitExact', true);

    for (const candidate of Object.values(statisticOrder.candidates)) {
      expect(candidate.perSequence).toHaveLength(statisticOrder.sequenceCount);
      expect(candidate.perSequence.every((sequence) => statisticFields.every((field) =>
        typeof sequence.maxUlp[field] === 'number'
        && Number.isFinite(sequence.maxUlp[field])
        && typeof sequence.exact[field] === 'boolean'))).toBe(true);
      expect(candidate.perSequence.some((sequence) => statisticFields.some((field) => !sequence.exact[field]))).toBe(true);
    }

    const current = statisticOrder.candidates.current;
    expect(current.exactSequenceCountByField.mean).toBe(statisticOrder.sequenceCount);
    expect(current.exactSequenceCountByField.variance).toBeLessThan(statisticOrder.sequenceCount);
    expect(current.exactSequenceCountByField.skewness).toBeLessThan(statisticOrder.sequenceCount);
    expect(current.maxUlpByField.variance).toBeGreaterThan(0);
    expect(current.maxUlpByField.skewness).toBeGreaterThan(0);
    expect(current.maxUlpByField.kurtosis).toBeGreaterThan(0);
    expect(statisticOrder.interpretation.conclusion).toMatch(/无法唯一确定 Oracle 内部累加顺序/);
    expect(statisticOrder.interpretation.safety).toMatch(/未读取 CB_DATA_|CB_\*|执行源工作簿 VBA/);
    expect(artifactDirectory.length).toBeGreaterThan(0);
  });
});
