import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const investigationPath = fileURLToPath(new URL('../artifacts/sales-projection-input-contract-investigation.json', import.meta.url));
const gatePath = fileURLToPath(new URL('../artifacts/oracle-examples-sales-projection-product-run-gate.json', import.meta.url));
const correlationPath = fileURLToPath(new URL('../artifacts/crystal-ball-public-correlation-sales-projection.json', import.meta.url));
const correlationScriptPath = fileURLToPath(new URL('../scripts/query-crystal-ball-public-correlations.ps1', import.meta.url));
const salesProjectionSha256 = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';

type Capture = {
  sourceWorkbookSha256: string;
  sourceWorkbookReadOnly: boolean;
  sourceWorkbookWritten: boolean;
  sourceWorkbookMacrosDisabled: boolean;
  privateOraclePayloadRead: boolean;
  privateOraclePayloadInterpreted: boolean;
  trials: number;
  seed: number;
  samplingMethod: string;
  useSameRandomNumbers: boolean;
  assumptionSequenceHashes: Record<string, string>;
  combinedSequenceHash: string;
};

type ReplayEvidenceState = {
  status: 'blocked' | 'captured';
  marginalNormalCount: number;
  perTrialInputStatus: 'missing' | 'captured';
  correlationStatus: 'unresolved' | 'captured';
  rngOrderStatus: 'unresolved' | 'captured';
  captures: Capture[];
  productRun: { runId: string | null; modelHash: string | null; parityClaimed: boolean };
};

const sha256Pattern = /^[0-9A-F]{64}$/;
const runIdPattern = /^simulation-[0-9a-f]{16}-[0-9a-z]{4}$/;
const modelHashPattern = /^fnv1a64:[0-9a-f]{16}$/;

function auditReplayEvidence(state: ReplayEvidenceState) {
  if (state.marginalNormalCount !== 12) throw new Error('Sales Projection 公开边际 Normal 定义必须为 12 个。');
  const jointContractComplete = state.perTrialInputStatus === 'captured'
    && state.correlationStatus === 'captured'
    && state.rngOrderStatus === 'captured';
  if (!jointContractComplete) {
    if (state.status !== 'blocked' || state.productRun.runId !== null || state.productRun.modelHash !== null || state.productRun.parityClaimed) {
      throw new Error('缺少逐试验、相关性或 RNG 顺序时必须 blocked 且不得创建产品谱系。');
    }
    return { status: 'blocked' as const };
  }
  if (state.status !== 'captured') throw new Error('完整联合输入证据必须显式进入 captured 状态。');
  if (state.captures.length !== 2) throw new Error('公开 API 联合输入必须完成两次固定配置采集。');
  for (const capture of state.captures) {
    if (!capture.sourceWorkbookReadOnly || capture.sourceWorkbookWritten || !capture.sourceWorkbookMacrosDisabled
      || capture.privateOraclePayloadRead || capture.privateOraclePayloadInterpreted) {
      throw new Error('公开 API 采集必须保持工作簿只读、禁宏且不读取私有载荷。');
    }
    if (!sha256Pattern.test(capture.sourceWorkbookSha256) || !sha256Pattern.test(capture.combinedSequenceHash)) throw new Error('来源与联合序列必须绑定 SHA-256。');
    if (capture.trials <= 0 || !Number.isSafeInteger(capture.trials) || !Number.isSafeInteger(capture.seed)
      || capture.samplingMethod !== 'monte-carlo' || !capture.useSameRandomNumbers) throw new Error('固定运行配置无效。');
    if (Object.keys(capture.assumptionSequenceHashes).length !== 12 || !Object.values(capture.assumptionSequenceHashes).every((hash) => sha256Pattern.test(hash))) {
      throw new Error('12 个假设的逐试验序列必须分别绑定 SHA-256。');
    }
  }
  const [first, repeat] = state.captures;
  if (JSON.stringify(first) !== JSON.stringify(repeat)) throw new Error('两次固定配置采集的配置、来源与序列哈希必须完全一致。');
  if (!runIdPattern.test(state.productRun.runId ?? '') || !modelHashPattern.test(state.productRun.modelHash ?? '')) throw new Error('可比较产品运行必须绑定 runId/modelHash。');
  if (state.productRun.parityClaimed) throw new Error('公开输入采集本身不能升级 Oracle parity。');
  return { status: 'captured' as const };
}

describe('Sales Projection 公开输入证据 blocked→captured 状态机', () => {
  it('public correlation脚本使用隔离Excel、CBLoaded有界轮询和PID+StartTime精确清理', () => {
    const script = readFileSync(correlationScriptPath, 'utf8');
    expect(script).toMatch(/New-Object\s+-ComObject\s+Excel\.Application/);
    for (const contract of [/\$excel\.Visible\s*=\s*\$false/, /\$excel\.AutomationSecurity\s*=\s*3/, /\$excel\.EnableEvents\s*=\s*\$false/, /\$excel\.AskToUpdateLinks\s*=\s*\$false/]) expect(script).toMatch(contract);
    expect(script).toMatch(/Workbooks\.Open\([^\n]+devKit[^\n]+,\s*0,\s*\$true\)/i);
    expect(script).toMatch(/Workbooks\.Open\(\$resolvedWorkbookPath,\s*0,\s*\$true\)/);
    expect(script).toMatch(/\$cbLoadedDeadline\s*=\s*\(Get-Date\)\.AddSeconds/);
    expect(script).toMatch(/cbLoadedObservations\s*\+=/);
    expect(script).toMatch(/GetWindowThreadProcessId/);
    expect(script).toMatch(/StartTime\.ToUniversalTime\(\)\.Ticks/);
    expect(script).toMatch(/workbookSha256After/);
    expect(script).toMatch(/\$sourceWorkbook\.Close\(\$false\)/);
    expect(script).toMatch(/\$devKitWorkbook\.Close\(\$false\)/);
    expect(script).toMatch(/\$excel\.Quit\(\)/);
    expect(script).toMatch(/Stop-Process\s+-Id\s+(?:\(\[int\]\$excelProcessId\)|\$excelProcessId)/);
    expect(script).toMatch(/remainingStartTicks\s+-ne\s+\$excelProcessStartTimeTicks/);
    expect(script).not.toMatch(/Stop-Process\s+-Name|Get-Process\s+EXCEL|\.Save(?:As)?\s*\(|CB_DATA_|CBCR_|_XLL\.CB|VBProject/i);
  });

  it('绑定公开 correlation probe 的只读来源与原始状态值，严禁将 2 或 0/null 解释为系数', () => {
    const evidence = JSON.parse(readFileSync(correlationPath, 'utf8')) as {
      status: string;
      source: { product: string; workbookPath: string; workbookSha256: string; workbookSha256After: string; sourceWorkbookModified: boolean; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean; sourceWorkbookWritten: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean; excelProcessId: number; excelProcessStartTime: string };
      request: { assumptionReferences: string[]; pairCount: number; repeatedCallsPerPair: number };
      result: {
        successfulPairCount: number; repeatMatchedPairCount: number; finiteRangePairCount: number; validDiagonalPairCount: number;
        pairs: Array<{ left: string; right: string; first: number; second: number; repeatMatched: boolean; firstError: string | null; secondError: string | null }>;
        matrixProbe: Array<{ column: number; row: number; value: number; error: string | null }>;
        enumeration: Array<{ assumption1: null; assumption2: null; correlation: null; result: { type: string; raw: number }; error: string | null }>;
      };
      execution: { durationMs: number; cbLoadedObservations: Array<{ utc: string; loaded: boolean; diagnostic: string | null }> };
      cleanup: { isolatedExcelProcessId: number; isolatedExcelProcessStartTime: string; quitRequested: boolean; forcedTermination: boolean; processExited: boolean; diagnostics: string[] };
      interpretation: { rawValuesOnly: boolean; correlationSemanticsClaimed: boolean; message: string };
    };
    expect(evidence).toMatchObject({
      status: 'unavailable-public-api-returned-noncoefficient-status-values',
      source: {
        product: 'Oracle Crystal Ball', workbookSha256: salesProjectionSha256, workbookSha256After: salesProjectionSha256,
        sourceWorkbookModified: false, workbookReadOnly: true, workbookMacrosDisabled: true,
        externalLinksUpdated: false, sourceWorkbookWritten: false, privatePayloadRead: false, privatePayloadInterpreted: false,
      },
      request: { pairCount: 78, repeatedCallsPerPair: 2 },
      result: { successfulPairCount: 78, repeatMatchedPairCount: 78, finiteRangePairCount: 0, validDiagonalPairCount: 0 },
      interpretation: { rawValuesOnly: true, correlationSemanticsClaimed: false },
    });
    expect(evidence.execution.durationMs).toBeGreaterThan(0);
    expect(evidence.execution.cbLoadedObservations.length).toBeGreaterThan(0);
    expect(evidence.execution.cbLoadedObservations.some(({ loaded }) => loaded)).toBe(true);
    expect(evidence.cleanup).toMatchObject({
      isolatedExcelProcessId: evidence.source.excelProcessId, isolatedExcelProcessStartTime: evidence.source.excelProcessStartTime,
      quitRequested: true, forcedTermination: false, processExited: true, diagnostics: [],
    });
    expect(createHash('sha256').update(readFileSync(evidence.source.workbookPath)).digest('hex').toUpperCase()).toBe(salesProjectionSha256);
    expect(evidence.request.assumptionReferences).toEqual(Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`));
    expect(evidence.result.pairs).toHaveLength(78);
    expect(evidence.result.pairs.every((pair) => pair.first === 2 && pair.second === 2 && pair.repeatMatched && pair.firstError === null && pair.secondError === null)).toBe(true);
    expect(evidence.result.matrixProbe).toHaveLength(144);
    expect(evidence.result.matrixProbe.every((probe) => probe.value === 2 && probe.error === null)).toBe(true);
    expect(new Set(evidence.result.matrixProbe.map(({ column, row }) => `${column}:${row}`)).size).toBe(144);
    expect(evidence.result.enumeration).toHaveLength(2);
    expect(evidence.result.enumeration.every((entry) => entry.assumption1 === null && entry.assumption2 === null && entry.correlation === null
      && entry.result.type === 'System.Int32' && entry.result.raw === 0 && entry.error === null)).toBe(true);
    expect(evidence.interpretation.message).toMatch(/状态值 2.*不得解释为相关矩阵/);
  });

  it('investigation 引用 correlation artifact 但仍显式 blocked，不产生 product run', () => {
    const investigation = JSON.parse(readFileSync(investigationPath, 'utf8')) as {
      status: string;
      scope: { sourceArtifacts: string[] };
      unresolvedSamplingContract: { correlation: { status: string; publicProbe: { evidence: string; status: string; successfulPairCount: number; repeatMatchedPairCount: number; matrixProbeCount: number; enumerationCount: number }; limit: string } };
      productReplayMaterial: { status: string; prohibition: string };
      blockers: Array<{ id: string; category: string; evidence: string }>;
      nextVerification: { publicCorrelationProbeEvidence: string };
    };
    const gate = JSON.parse(readFileSync(gatePath, 'utf8')) as { status: string; sourceWorkbookSha256: string; productRun: { status: string; runId: null; modelHash: null; productModelReplay: boolean } };
    expect(investigation.status).toBe('blocked');
    expect(investigation.scope.sourceArtifacts).toContain('artifacts/crystal-ball-public-correlation-sales-projection.json');
    expect(investigation.unresolvedSamplingContract.correlation).toMatchObject({
      status: 'unresolved',
      publicProbe: {
        evidence: 'artifacts/crystal-ball-public-correlation-sales-projection.json',
        status: 'unavailable-public-api-returned-noncoefficient-status-values',
        successfulPairCount: 78, repeatMatchedPairCount: 78, matrixProbeCount: 144, enumerationCount: 2,
      },
    });
    expect(investigation.unresolvedSamplingContract.correlation.limit).toMatch(/状态值 2.*不得解释为系数/);
    expect(investigation.blockers.find(({ id }) => id === 'Q002-INPUT-004')).toMatchObject({ category: 'INPUT', evidence: expect.stringMatching(/78.*144.*状态值 2.*EnumCorrelation/) });
    expect(investigation.nextVerification.publicCorrelationProbeEvidence).toBe('artifacts/crystal-ball-public-correlation-sales-projection.json');
    expect(investigation.productReplayMaterial).toMatchObject({ status: 'not-executable', prohibition: expect.stringMatching(/不得创建产品运行/) });
    expect(gate).toMatchObject({ status: 'blocked', sourceWorkbookSha256: salesProjectionSha256, productRun: { status: 'blocked', runId: null, modelHash: null, productModelReplay: false } });
  });

  it('证实 12 个边际 Normal/GetAssumPercent，但不将边际分位数冒充逐试验输入', () => {
    const investigation = JSON.parse(readFileSync(investigationPath, 'utf8')) as {
      partialInputContract: {
        comparisonStatusCounts: { matched: number; 'oracle-sentinel': number; mismatch: number; missing: number };
        assumptions: Array<{ reference: string; definition: { type: string; mean: number; standardDeviation: number }; publicPercentileMacro: string; comparisons: Array<{ level: number; status: string; matched: boolean }>; allMatched: boolean; publicTrialData: { status: string; valueCount: number } }>;
      };
    };
    expect(investigation.partialInputContract.assumptions).toHaveLength(12);
    expect(investigation.partialInputContract.comparisonStatusCounts).toEqual({ matched: 108, 'oracle-sentinel': 24, mismatch: 0, missing: 0 });
    for (const [index, assumption] of investigation.partialInputContract.assumptions.entries()) {
      expect(assumption.reference).toBe(`Model!D${index + 4}`);
      expect(assumption.definition.type).toBe('normal');
      expect([assumption.definition.mean, assumption.definition.standardDeviation].every(Number.isFinite)).toBe(true);
      expect(assumption.definition.standardDeviation).toBeGreaterThan(0);
      expect(assumption.publicPercentileMacro).toBe('GetAssumPercent');
      expect(assumption.comparisons).toHaveLength(11);
      expect(assumption.comparisons.every(({ matched }) => matched)).toBe(true);
      expect(assumption.comparisons.filter(({ status }) => status === 'matched')).toHaveLength(9);
      expect(assumption.comparisons.filter(({ status }) => status === 'oracle-sentinel').map(({ level }) => level)).toEqual([0, 100]);
      expect(assumption.allMatched).toBe(true);
      expect(assumption.publicTrialData).toMatchObject({ status: 'unavailable', valueCount: 0 });
    }
  });

  it('当前联合输入/相关/RNG 缺口必须 blocked，product runId/modelHash 为 null', () => {
    const gate = JSON.parse(readFileSync(gatePath, 'utf8')) as {
      status: string;
      publicInputEvidence: { publicTrialInputProbe: { status: string }; correlationContract: { status: string }; randomNumberGenerationContract: { status: string } };
      productRun: { runId: string | null; modelHash: string | null };
    };
    expect(auditReplayEvidence({
      status: gate.status as 'blocked', marginalNormalCount: 12,
      perTrialInputStatus: gate.publicInputEvidence.publicTrialInputProbe.status === 'captured' ? 'captured' : 'missing',
      correlationStatus: gate.publicInputEvidence.correlationContract.status as 'unresolved',
      rngOrderStatus: gate.publicInputEvidence.randomNumberGenerationContract.status as 'unresolved',
      captures: [], productRun: { ...gate.productRun, parityClaimed: false },
    })).toEqual({ status: 'blocked' });
    expect(gate.productRun).toEqual({ status: 'blocked', runId: null, modelHash: null, productModelReplay: false, reason: expect.any(String) });
  });

  it('未来 captured 状态必须同时具备只读安全、两次固定配置、12条序列哈希和产品谱系', () => {
    const assumptionSequenceHashes = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`Model!D${index + 4}`, String(index + 1).padStart(64, 'A')]));
    const capture: Capture = {
      sourceWorkbookSha256: 'D'.repeat(64), sourceWorkbookReadOnly: true, sourceWorkbookWritten: false,
      sourceWorkbookMacrosDisabled: true, privateOraclePayloadRead: false, privateOraclePayloadInterpreted: false,
      trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true,
      assumptionSequenceHashes, combinedSequenceHash: 'E'.repeat(64),
    };
    const captured: ReplayEvidenceState = {
      status: 'captured', marginalNormalCount: 12, perTrialInputStatus: 'captured', correlationStatus: 'captured', rngOrderStatus: 'captured',
      captures: [structuredClone(capture), structuredClone(capture)],
      productRun: { runId: 'simulation-0123456789abcdef-0001', modelHash: 'fnv1a64:0123456789abcdef', parityClaimed: false },
    };
    expect(auditReplayEvidence(captured)).toEqual({ status: 'captured' });
    expect(() => auditReplayEvidence({ ...captured, captures: [capture] })).toThrow(/两次固定配置/);
    expect(() => auditReplayEvidence({ ...captured, captures: [capture, { ...structuredClone(capture), combinedSequenceHash: 'F'.repeat(64) }] })).toThrow(/必须完全一致/);
    expect(() => auditReplayEvidence({ ...captured, captures: [capture, { ...structuredClone(capture), privateOraclePayloadRead: true }] })).toThrow(/不读取私有载荷/);
    expect(() => auditReplayEvidence({ ...captured, correlationStatus: 'unresolved' })).toThrow(/blocked/);
    expect(() => auditReplayEvidence({ ...captured, productRun: { ...captured.productRun, parityClaimed: true } })).toThrow(/Oracle parity/);
  });

  it('未来公开相关系数只有完整、有限、对称、单位对角线且A/B逐项一致才可captured', () => {
    const references = Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`);
    const matrix = references.map((_, row) => references.map((__, column) => row === column ? 1 : 0.25));
    const audit = (candidate: { status: string; references: string[]; baseline: number[][]; repeat: number[][] }) => {
      if (candidate.status !== 'captured-repeatable-correlation-matrix' || candidate.references.length !== 12
        || candidate.baseline.length !== 12 || candidate.repeat.length !== 12) throw new Error('相关矩阵结构不完整。');
      for (let row = 0; row < 12; row += 1) for (let column = 0; column < 12; column += 1) {
        const value = candidate.baseline[row]?.[column];
        if (!Number.isFinite(value) || value! < -1 || value! > 1) throw new Error('相关系数必须有限且在[-1,1]。');
        if (row === column && value !== 1) throw new Error('相关矩阵对角线必须为1。');
        if (!Object.is(value, candidate.baseline[column]?.[row])) throw new Error('相关矩阵必须对称。');
        if (!Object.is(value, candidate.repeat[row]?.[column])) throw new Error('A/B相关矩阵必须逐项一致。');
      }
    };
    expect(() => audit({ status: 'captured-repeatable-correlation-matrix', references, baseline: matrix, repeat: structuredClone(matrix) })).not.toThrow();
    const badRange = structuredClone(matrix); badRange[0]![1] = badRange[1]![0] = 2;
    expect(() => audit({ status: 'captured-repeatable-correlation-matrix', references, baseline: badRange, repeat: structuredClone(badRange) })).toThrow(/\[-1,1\]/);
    const asymmetric = structuredClone(matrix); asymmetric[0]![1] = 0.5;
    expect(() => audit({ status: 'captured-repeatable-correlation-matrix', references, baseline: asymmetric, repeat: structuredClone(asymmetric) })).toThrow(/对称/);
    const repeatMismatch = structuredClone(matrix); repeatMismatch[0]![1] = repeatMismatch[1]![0] = 0.5;
    expect(() => audit({ status: 'captured-repeatable-correlation-matrix', references, baseline: matrix, repeat: repeatMismatch })).toThrow(/逐项一致/);
  });
});
