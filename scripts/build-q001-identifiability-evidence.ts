import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const rngPath = 'artifacts/cell-phone-rng-investigation.json';
const inputContractPath = 'artifacts/cell-phone-input-contract-investigation.json';
const referencePath = 'artifacts/crystal-ball-reference-cell-phone.json';
const productComparisonPath = 'artifacts/product-cell-phone-comparison.json';
const defaultOutputPath = 'artifacts/q001-transform-order-identifiability.json';

type Candidate = {
  generator?: string;
  uniformMode?: string;
  normalMode?: string;
  assumptionOrder?: string;
  oracleComparison?: {
    comparedCount?: number;
    exactMatchCount?: number;
    meanAbsoluteDifference?: number | null;
    pearsonCorrelation?: number | null;
    rankCorrelation?: number | null;
  };
};

type RngEvidence = {
  status?: string;
  reference?: { workbookSha256?: string; trials?: number; seed?: number; forecastReference?: string };
  candidateMethod?: {
    generators?: string[];
    uniformModes?: string[];
    normalModes?: string[];
    assumptionOrders?: string[];
    candidateCount?: number;
  };
  candidateResults?: Candidate[];
};

type InputContractEvidence = {
  status?: string;
  confirmedRunContract?: {
    workbookSha256?: string;
    forecastReference?: string;
    trials?: number;
    seed?: number;
  };
  publicTrialInputAccess?: {
    d11?: { valueCount?: number; errorCount?: number; status?: string };
    d12?: { valueCount?: number; errorCount?: number; status?: string };
  };
  forecastOnlyIdentifiability?: {
    status?: string;
    witnesses?: Array<{
      rate?: number;
      trialCount?: number;
      minutesAtOrBelow400?: number;
      maxRoundTripError?: number;
      witnessDigestSha256?: string;
    }>;
  };
  partialInputContract?: { d11?: { publicDistributionCheck?: boolean }; d12?: { publicDistributionCheck?: boolean } };
};

type ReferenceEvidence = {
  source?: { workbookSha256?: string };
  forecast?: { reference?: string };
  runConfiguration?: { trials?: number; seed?: number };
  trialValues?: number[];
};

type ProductComparison = {
  input?: { oracleWorkbookSha256?: string; forecastReference?: string; trials?: number; seed?: number };
  diagnostics?: {
    formulaEvaluation?: { trialComparison?: { comparedCount?: number; exactMatchCount?: number } };
    repeatability?: { comparedCount?: number; exactMatchCount?: number };
    oracleSequence?: { comparedCount?: number; exactMatchCount?: number };
  };
};

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function readJson<T>(path: string): T {
  if (!existsSync(path)) throw new Error(`缺少 Q-001 必需证据：${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function fileDigest(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function valueDigest(values: readonly number[]) {
  const bytes = Buffer.alloc(values.length * 8);
  values.forEach((value, index) => bytes.writeDoubleLE(value, index * 8));
  return createHash('sha256').update(bytes).digest('hex');
}

function canonicalDigest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function integrityPayload(evidence: Record<string, unknown>) {
  const payload = { ...evidence };
  delete payload.generatedAt;
  delete payload.integrity;
  return payload;
}

function cartesianKeys(dimensions: string[][]) {
  return dimensions.reduce<string[]>((keys, dimension) => (
    keys.flatMap((key) => dimension.map((value) => key ? `${key}\u0000${value}` : value))
  ), ['']);
}

function candidateKey(candidate: Candidate) {
  return [candidate.generator, candidate.uniformMode, candidate.normalMode, candidate.assumptionOrder].join('\u0000');
}

function buildEvidence() {
  const rng = readJson<RngEvidence>(rngPath);
  const input = readJson<InputContractEvidence>(inputContractPath);
  const reference = readJson<ReferenceEvidence>(referencePath);
  const product = readJson<ProductComparison>(productComparisonPath);
  const values = reference.trialValues ?? [];
  const candidates = rng.candidateResults ?? [];
  const method = rng.candidateMethod;
  const dimensions = [method?.generators ?? [], method?.uniformModes ?? [], method?.normalModes ?? [], method?.assumptionOrders ?? []];
  const expectedKeys = cartesianKeys(dimensions);
  const actualKeys = candidates.map(candidateKey);
  const uniqueKeys = new Set(actualKeys);
  const exactCandidates = candidates.filter((candidate) => candidate.oracleComparison?.exactMatchCount === values.length);
  const comparedCandidates = candidates.filter((candidate) => candidate.oracleComparison?.comparedCount === values.length);
  const d11 = input.publicTrialInputAccess?.d11;
  const d12 = input.publicTrialInputAccess?.d12;
  const witnesses = input.forecastOnlyIdentifiability?.witnesses ?? [];
  const formula = product.diagnostics?.formulaEvaluation?.trialComparison;
  const repeatability = product.diagnostics?.repeatability;
  const oracleSequence = product.diagnostics?.oracleSequence;

  requireCondition(rng.status === 'blocked' && input.status === 'blocked', 'Q-001 上游证据不再处于阻塞状态，请先人工审查状态变化。');
  requireCondition(values.length > 0 && values.every(Number.isFinite), 'Oracle 公开预测序列缺失或包含非有限值。');
  requireCondition(reference.source?.workbookSha256 === rng.reference?.workbookSha256
    && reference.source?.workbookSha256 === input.confirmedRunContract?.workbookSha256
    && reference.source?.workbookSha256 === product.input?.oracleWorkbookSha256, 'Q-001 工件的工作簿哈希不一致。');
  requireCondition(reference.forecast?.reference === rng.reference?.forecastReference
    && reference.forecast?.reference === input.confirmedRunContract?.forecastReference
    && reference.forecast?.reference === product.input?.forecastReference, 'Q-001 工件的预测引用不一致。');
  requireCondition(reference.runConfiguration?.trials === values.length
    && reference.runConfiguration?.trials === rng.reference?.trials
    && reference.runConfiguration?.trials === input.confirmedRunContract?.trials
    && reference.runConfiguration?.trials === product.input?.trials, 'Q-001 工件的试验数不一致。');
  requireCondition(reference.runConfiguration?.seed === rng.reference?.seed
    && reference.runConfiguration?.seed === input.confirmedRunContract?.seed
    && reference.runConfiguration?.seed === product.input?.seed, 'Q-001 工件的随机种子不一致。');
  requireCondition(dimensions.every((dimension) => dimension.length > 0), '候选矩阵维度不完整。');
  requireCondition(method?.candidateCount === expectedKeys.length
    && candidates.length === expectedKeys.length
    && uniqueKeys.size === expectedKeys.length
    && expectedKeys.every((key) => uniqueKeys.has(key)), '90 个 RNG/变换/顺序候选没有形成无重复的完整笛卡尔积。');
  requireCondition(comparedCandidates.length === candidates.length, '至少一个候选没有与完整 Oracle 预测序列比较。');
  requireCondition(exactCandidates.length === 0, '已有完整候选精确匹配 Oracle，必须先人工审查，不能继续报告不可识别。');
  requireCondition(d11?.valueCount === 0 && d11.errorCount === values.length && d11.status === 'unavailable', 'D11 公开逐试验数据可用性发生变化。');
  requireCondition(d12?.valueCount === 0 && d12.errorCount === values.length && d12.status === 'unavailable', 'D12 公开逐试验数据可用性发生变化。');
  requireCondition(input.partialInputContract?.d11?.publicDistributionCheck
    && input.partialInputContract?.d12?.publicDistributionCheck, 'D11/D12 的公开边际定义尚未完成交叉核对。');
  requireCondition(input.forecastOnlyIdentifiability?.status === 'not-identifiable'
    && witnesses.length >= 2
    && witnesses.every((witness) => witness.trialCount === values.length
      && witness.minutesAtOrBelow400 === 0
      && Number.isFinite(witness.rate)
      && Number.isFinite(witness.maxRoundTripError)
      && witness.maxRoundTripError! <= 1e-10
      && typeof witness.witnessDigestSha256 === 'string'), '预测输出多解见证不完整。');
  requireCondition(formula?.comparedCount === values.length && formula.exactMatchCount === values.length, '产品公式回放不再是 1000/1000 精确。');
  requireCondition(repeatability?.comparedCount === values.length && repeatability.exactMatchCount === values.length, '产品固定配置重复运行不再是 1000/1000 精确。');
  requireCondition(oracleSequence?.comparedCount === values.length && oracleSequence.exactMatchCount === 0, '产品与 Oracle 的逐试验差异状态已改变。');

  const factorIsolation = dimensions.map((dimension, index) => ({
    factor: ['generator', 'uniformMode', 'normalMode', 'assumptionOrder'][index],
    testedValues: dimension,
    controlledComparisonPresent: dimension.length > 1,
    deterministicallyIdentified: false,
    reason: '没有任何完整候选精确匹配，且缺少 D11/D12 逐试验输入；单因素误差或相关排名无法把该因素与其他未知因素分离。',
  }));
  const evidence = {
    schemaVersion: '1.0.0',
    evidenceType: 'q001-transform-order-identifiability-gate',
    status: 'blocked-evidence-gap',
    decision: {
      canDeterministicallyDistinguishDistributionTransformFromDrawOrder: false,
      canEliminateTestedCompleteCandidates: true,
      eliminatedCompleteCandidateCount: candidates.length,
      exactCompleteCandidateCount: exactCandidates.length,
      interpretation: '现有证据可排除 90 个完整候选元组，但不能把失败确定性归因到随机数生成器、均匀数映射、正态变换或假设抽样顺序中的某一项。',
    },
    scope: {
      oracleInteraction: false,
      workbookOpened: false,
      workbookWritten: false,
      macrosExecuted: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
      sourceArtifacts: [rngPath, inputContractPath, referencePath, productComparisonPath].map((path) => ({ path, sha256: fileDigest(path) })),
    },
    runIdentity: {
      workbookSha256: reference.source?.workbookSha256,
      forecastReference: reference.forecast?.reference,
      trials: values.length,
      seed: reference.runConfiguration?.seed,
      oracleForecastSequenceSha256: valueDigest(values),
    },
    candidateCoverage: {
      generators: dimensions[0],
      uniformModes: dimensions[1],
      normalModes: dimensions[2],
      assumptionOrders: dimensions[3],
      expectedCartesianCount: expectedKeys.length,
      actualCandidateCount: candidates.length,
      uniqueCandidateCount: uniqueKeys.size,
      fullCartesianCoverage: true,
      fullSequenceComparedCandidateCount: comparedCandidates.length,
      zeroExactMatchCandidateCount: candidates.length - exactCandidates.length,
    },
    publicInputEvidence: {
      d11: { status: d11.status, valueCount: d11.valueCount, errorCount: d11.errorCount },
      d12: { status: d12.status, valueCount: d12.valueCount, errorCount: d12.errorCount },
      marginalDefinitionsCrosschecked: true,
      perTrialInputStreamAvailable: false,
    },
    identifiabilityProof: {
      forecastObservationDimensionPerTrial: 1,
      unknownAssumptionValuesPerTrial: 2,
      distinctRoundTripWitnessCount: witnesses.length,
      witnessDigests: witnesses.map((witness) => witness.witnessDigestSha256),
      conclusion: 'D15 每次试验只给出一个标量，却由 D11、D12 两个未知输入共同决定；已保存至少两组不同输入见证，可在机器精度内回放全部预测值，因此仅凭 D15 无法恢复输入流。',
    },
    factorIsolation,
    evidenceRules: [
      '候选完整序列零精确匹配只能排除该完整候选元组，不能证明其中哪一个因素错误。',
      'Pearson、等级相关和平均绝对误差只用于候选排序，不是随机数、变换或抽样顺序的身份凭据。',
      '输出分布相容不能替代逐试验输入或逐试验预测一致。',
      '在取得受支持的 D11/D12 逐试验公开导出或官方 RNG/变换/顺序合同前，不修改产品随机数或分布实现来追逐该序列。',
    ],
    blockers: [
      { id: 'Q001-IDENT-002', category: 'INPUT', evidence: '公开 GetAssumData 对 D11/D12 均返回 0 个值和 1000 个错误。' },
      { id: 'Q001-IDENT-003', category: 'ALG/STAT', evidence: '90 个完整候选均为 0/1000 精确匹配，缺少可作为单因素消融基线的完整匹配候选。' },
      { id: 'Q001-IDENT-004', category: 'INPUT', evidence: '一个 D15 输出对应两个未知假设输入，且现有不同输入见证均可精确回放全部 D15 值。' },
    ],
    nextEvidenceRequired: {
      preferred: '受支持、公开、只读导出的 Model!D11 与 Model!D12 逐试验值，并与同一次 D15 运行绑定。',
      alternative: 'Oracle 官方公开的 RNG 族、seed-to-state、每个分布耗用随机数数量、分布变换和假设抽样顺序合同。',
      retryCondition: '任一逐试验输入流 valueCount > 0，或出现 1000/1000 精确完整候选时，脚本将拒绝继续输出 blocked 结论并要求人工审查。',
    },
  };
  return evidence;
}

function main() {
  const outputPath = argumentValue('--output', defaultOutputPath);
  const evidence = buildEvidence();
  const integrity = { canonicalEvidenceSha256: canonicalDigest(integrityPayload(evidence)) };
  if (process.argv.includes('--check')) {
    const existing = readJson<Record<string, unknown> & { integrity?: typeof integrity }>(outputPath);
    const storedDigest = existing.integrity?.canonicalEvidenceSha256;
    requireCondition(storedDigest === canonicalDigest(integrityPayload(existing)), 'Q-001 可识别性工件自身完整性校验失败。');
    requireCondition(storedDigest === integrity.canonicalEvidenceSha256, 'Q-001 可识别性工件与当前源证据不一致，请重新生成。');
    process.stdout.write(`${JSON.stringify({ outputPath, status: 'integrity-ok', canonicalEvidenceSha256: integrity.canonicalEvidenceSha256 })}\n`);
    return;
  }
  writeFileSync(outputPath, `${JSON.stringify({ ...evidence, generatedAt: new Date().toISOString(), integrity }, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, candidateCount: evidence.candidateCoverage.actualCandidateCount, canonicalEvidenceSha256: integrity.canonicalEvidenceSha256 })}\n`);
}

main();
