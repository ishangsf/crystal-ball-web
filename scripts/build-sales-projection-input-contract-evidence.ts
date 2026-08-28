import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { inverseSample } from '../src/engine/sampling';
import type { DistributionDefinition } from '../src/engine/types';

const referencePath = 'artifacts/crystal-ball-reference-sales-projection.json';
const inventoryPath = 'artifacts/sales-projection-input-inventory.json';
const publicQueryPath = 'artifacts/crystal-ball-public-assumption-query-sales-projection.json';
const publicCorrelationPath = 'artifacts/crystal-ball-public-correlation-sales-projection.json';
const defaultOutputPath = 'artifacts/sales-projection-input-contract-investigation.json';
const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Sales Projection.xlsx';
const absoluteTolerance = 1e-6;
const relativeTolerance = 1e-9;

type ReferenceEvidence = {
  evidenceId?: string;
  source?: { workbookPath?: string; workbookSha256?: string; crystalBallVersion?: string };
  forecast?: { reference?: string; name?: string; units?: string };
  runConfiguration?: {
    trials?: number;
    seed?: number;
    samplingMethod?: string;
    useSameRandomNumbers?: boolean;
  };
  trialValues?: number[];
};

type PublicQuery = {
  source?: { workbookPath?: string; workbookReadOnly?: boolean; workbookMacrosDisabled?: boolean; externalLinksUpdated?: boolean };
  request?: { assumptionReferences?: string[]; forecastReference?: string; trials?: number; seed?: number; percentiles?: number[]; dataCount?: number };
  run?: { status?: string; completedTrials?: number; samplingMethod?: string; useSameRandomNumbers?: boolean };
  assumptionPercentiles?: Record<string, { values?: Record<string, string | number | null>; diagnostics?: Record<string, unknown> }>;
  assumptionData?: Record<string, {
    diagnostics?: { macro?: string; requestedCount?: number; valueCount?: number; errorCount?: number; status?: string };
    errors?: Record<string, string>;
  }>;
  diagnostics?: Record<string, unknown>;
};

type PublicCorrelationQuery = {
  status?: string;
  source?: {
    workbookPath?: string;
    workbookSha256?: string;
    workbookReadOnly?: boolean;
    workbookMacrosDisabled?: boolean;
    externalLinksUpdated?: boolean;
    sourceWorkbookWritten?: boolean;
    privatePayloadRead?: boolean;
    privatePayloadInterpreted?: boolean;
  };
  request?: { assumptionReferences?: string[]; pairCount?: number; repeatedCallsPerPair?: number };
  result?: {
    successfulPairCount?: number;
    repeatMatchedPairCount?: number;
    finiteRangePairCount?: number;
    validDiagonalPairCount?: number;
    pairs?: Array<{ first?: number | null; second?: number | null; repeatMatched?: boolean; firstError?: string | null; secondError?: string | null }>;
    referenceVariantProbe?: Array<{ value?: number | null; error?: string | null }>;
    matrixProbe?: Array<{ value?: number | null; error?: string | null }>;
    enumeration?: Array<{
      assumption1?: unknown;
      assumption2?: unknown;
      correlation?: unknown;
      result?: { raw?: number | null };
      error?: string | null;
    }>;
  };
  interpretation?: { rawValuesOnly?: boolean; correlationSemanticsClaimed?: boolean; message?: string };
};

type InputRow = {
  quarter: string;
  growthCell: string;
  growth: number;
  stdDevCell: string;
  stdDev: number;
  startingSalesCell: string;
  startingSales: number;
  startingSalesFormula?: string;
  endingSalesCell: string;
  endingSales: number;
  endingSalesFormula: string;
};

type Inventory = {
  source?: { workbookPath?: string; workbookSha256?: string; detectedVersionMarkers?: string[] };
  forecastTarget?: { reference?: string; formula?: string; cachedBaseCase?: number };
  visibleParameterRows?: InputRow[];
  privateStructure?: { hiddenDataSheet?: string; correlationReferences?: unknown[]; definedNameCounts?: Record<string, number> };
};

type ComparisonStatus = 'matched' | 'oracle-sentinel' | 'mismatch' | 'missing';

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function readJson<T>(path: string): T {
  if (!existsSync(path)) throw new Error(`缺少必要证据文件：${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function asNumber(value: string | number | null | undefined) {
  const result = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(result) ? result : null;
}

function isNormalEndpointSentinel(level: number, value: number | null) {
  return (level === 0 || level === 100) && value !== null && Math.abs(value) >= 1e300;
}

function comparisonTolerance(oracleValue: number | null, definitionValue: number) {
  const scale = Math.max(Math.abs(oracleValue ?? 0), Math.abs(definitionValue), 1);
  return Math.max(absoluteTolerance, scale * relativeTolerance);
}

function normalDefinition(row: InputRow): DistributionDefinition {
  return { type: 'normal', mean: row.growth, standardDeviation: row.stdDev };
}

function compareDistribution(row: InputRow, query: PublicQuery, levels: number[]) {
  const definition = normalDefinition(row);
  const values = query.assumptionPercentiles?.[row.growthCell]?.values ?? {};
  const comparisons = levels.map((level) => {
    const oracleValue = asNumber(values[String(level)]);
    const definitionValue = inverseSample(definition, level / 100);
    const difference = oracleValue === null ? null : oracleValue - definitionValue;
    const sentinel = isNormalEndpointSentinel(level, oracleValue);
    const tolerance = sentinel ? null : comparisonTolerance(oracleValue, definitionValue);
    const matched = sentinel || (difference !== null && tolerance !== null && Math.abs(difference) <= tolerance);
    return {
      level,
      oracleValue,
      definitionValue,
      difference,
      tolerance,
      status: (sentinel ? 'oracle-sentinel' : oracleValue === null ? 'missing' : matched ? 'matched' : 'mismatch') as ComparisonStatus,
      matched,
    };
  });
  const trialData = query.assumptionData?.[row.growthCell];
  return {
    reference: row.growthCell,
    label: row.quarter,
    definition,
    visibleParameterCells: { mean: row.growthCell, standardDeviation: row.stdDevCell },
    formulaDependents: { startingSales: row.startingSalesCell, endingSales: row.endingSalesCell, endingSalesFormula: row.endingSalesFormula },
    publicPercentileMacro: 'GetAssumPercent',
    comparisons,
    allMatched: comparisons.every((comparison) => comparison.matched),
    publicTrialData: {
      macro: trialData?.diagnostics?.macro ?? null,
      requestedCount: trialData?.diagnostics?.requestedCount ?? null,
      valueCount: trialData?.diagnostics?.valueCount ?? null,
      errorCount: trialData?.diagnostics?.errorCount ?? null,
      status: trialData?.diagnostics?.status ?? null,
      firstError: trialData?.errors ? Object.values(trialData.errors)[0] ?? null : null,
    },
  };
}

function main() {
  const reference = readJson<ReferenceEvidence>(referencePath);
  const inventory = readJson<Inventory>(inventoryPath);
  const query = readJson<PublicQuery>(publicQueryPath);
  const correlationQuery = readJson<PublicCorrelationQuery>(publicCorrelationPath);
  const rows = inventory.visibleParameterRows ?? [];
  const levels = (query.request?.percentiles ?? []).map(Number);
  const liveWorkbookHash = existsSync(workbookPath)
    ? createHash('sha256').update(readFileSync(workbookPath)).digest('hex').toUpperCase()
    : null;

  requireCondition(rows.length === 12, 'Sales Projection 可见增长参数必须包含 12 行。');
  requireCondition(levels.length > 0, '公开百分位查询未包含百分位级别。');
  requireCondition(levels.every((level) => Number.isFinite(level) && level >= 0 && level <= 100), '公开百分位查询包含无效级别。');
  requireCondition(reference.source?.workbookSha256 === inventory.source?.workbookSha256, '参考证据与输入清单的工作簿哈希不一致。');
  requireCondition(reference.source?.workbookSha256 === liveWorkbookHash, '当前工作簿哈希与参考证据不一致。');
  requireCondition(reference.source?.workbookPath === inventory.source?.workbookPath && reference.source.workbookPath === query.source?.workbookPath, '证据未指向同一个工作簿。');
  requireCondition(reference.source?.workbookPath === correlationQuery.source?.workbookPath
    && reference.source.workbookSha256 === correlationQuery.source?.workbookSha256, '公开相关性探测未绑定同一个工作簿及哈希。');
  requireCondition(reference.forecast?.reference === 'Model!F15' && inventory.forecastTarget?.reference === reference.forecast.reference && query.request?.forecastReference === reference.forecast.reference, '证据未一致指向 Model!F15。');
  requireCondition(reference.runConfiguration?.trials === query.request?.trials && reference.runConfiguration?.seed === query.request?.seed, '参考运行与公开查询的试验配置不一致。');
  requireCondition(query.run?.status === 'completed' && query.run.completedTrials === reference.runConfiguration?.trials, '公开查询未完成参考试验数。');
  requireCondition(query.run.samplingMethod === reference.runConfiguration?.samplingMethod && query.run.useSameRandomNumbers === reference.runConfiguration?.useSameRandomNumbers, '公开查询运行设置与参考证据不一致。');
  requireCondition(new Set(rows.map((row) => row.growthCell)).size === rows.length, '可见增长参数引用必须唯一。');
  requireCondition(rows.every((row) => query.request?.assumptionReferences?.includes(row.growthCell)), '公开查询未包含全部可见增长假设。');
  requireCondition(rows.every((row) => Number.isFinite(row.growth) && row.stdDev > 0 && Number.isFinite(row.stdDev)), '可见增长参数必须是有限均值和正有限标准差。');
  requireCondition(rows.every((row) => row.startingSalesCell && row.endingSalesCell && row.endingSalesFormula), '可见参数行缺少公式依赖合同。');
  requireCondition(correlationQuery.status === 'unavailable-public-api-returned-noncoefficient-status-values', '公开相关性探测状态发生变化，需要重新核验证据。');
  requireCondition(correlationQuery.source?.workbookReadOnly === true
    && correlationQuery.source.workbookMacrosDisabled === true
    && correlationQuery.source.externalLinksUpdated === false
    && correlationQuery.source.sourceWorkbookWritten === false
    && correlationQuery.source.privatePayloadRead === false
    && correlationQuery.source.privatePayloadInterpreted === false, '公开相关性探测未满足只读、禁宏及私有载荷隔离要求。');
  requireCondition(correlationQuery.request?.pairCount === 78
    && correlationQuery.request.repeatedCallsPerPair === 2
    && correlationQuery.result?.successfulPairCount === 78
    && correlationQuery.result.repeatMatchedPairCount === 78, '公开相关性探测未完成全部配对及重复调用。');
  requireCondition(correlationQuery.result?.finiteRangePairCount === 0
    && correlationQuery.result.validDiagonalPairCount === 0
    && correlationQuery.result.pairs?.length === 78
    && correlationQuery.result.pairs.every((pair) => pair.first === 2 && pair.second === 2 && pair.repeatMatched === true && pair.firstError === null && pair.secondError === null), '公开相关性配对返回值不再是已审计的非系数状态值。');
  requireCondition(correlationQuery.result.referenceVariantProbe?.length === 4
    && correlationQuery.result.referenceVariantProbe.every((probe) => probe.value === 2 && probe.error === null)
    && correlationQuery.result.matrixProbe?.length === 144
    && correlationQuery.result.matrixProbe.every((probe) => probe.value === 2 && probe.error === null), '公开相关性引用或矩阵探测结果发生变化。');
  requireCondition(correlationQuery.result.enumeration?.length === 2
    && correlationQuery.result.enumeration.every((entry) => entry.assumption1 === null
      && entry.assumption2 === null && entry.correlation === null && entry.result?.raw === 0 && entry.error === null)
    && correlationQuery.interpretation?.rawValuesOnly === true
    && correlationQuery.interpretation.correlationSemanticsClaimed === false, '公开相关性枚举结果不得被解释为系数。');

  const assumptions = rows.map((row) => compareDistribution(row, query, levels));
  requireCondition(assumptions.every((assumption) => assumption.allMatched), '至少一个可见正态候选与公开百分位不一致。');
  requireCondition(assumptions.every((assumption) => assumption.publicTrialData.status === 'unavailable'
    && assumption.publicTrialData.valueCount === 0 && assumption.publicTrialData.errorCount === query.request?.dataCount), '公开逐试验数据可用性发生变化，需要重新核验证据。');

  const comparisons = assumptions.flatMap((assumption) => assumption.comparisons);
  const statusCounts = comparisons.reduce<Record<ComparisonStatus, number>>((counts, comparison) => {
    counts[comparison.status] += 1;
    return counts;
  }, { matched: 0, 'oracle-sentinel': 0, mismatch: 0, missing: 0 });
  const output = {
    schemaVersion: '1.0.0',
    evidenceType: 'sales-projection-input-random-contract-investigation',
    generatedAt: new Date().toISOString(),
    status: 'blocked',
    scope: {
      queueId: 'Q-002',
      recordId: 'EX-SALES-PROJECTION-GFX-002',
      builderOracleInteraction: false,
      builderWorkbookOpened: false,
      sourcePublicDevKitProbe: true,
      sourceWorkbookReadOnly: query.source?.workbookReadOnly === true,
      sourceWorkbookMacrosDisabled: query.source?.workbookMacrosDisabled === true,
      sourceWorkbookWritten: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
      sourceArtifacts: [referencePath, inventoryPath, publicQueryPath, publicCorrelationPath],
    },
    confirmedReferenceContract: {
      workbookPath: reference.source?.workbookPath,
      workbookSha256: reference.source?.workbookSha256,
      liveWorkbookSha256: liveWorkbookHash,
      crystalBallVersion: reference.source?.crystalBallVersion,
      forecast: reference.forecast,
      trials: reference.runConfiguration?.trials,
      seed: reference.runConfiguration?.seed,
      samplingMethod: reference.runConfiguration?.samplingMethod,
      useSameRandomNumbers: reference.runConfiguration?.useSameRandomNumbers,
      publicReadOnlyRun: query.run,
    },
    partialInputContract: {
      status: 'all-visible-univariate-normal-definitions-crosschecked-not-trial-stream-confirmed',
      source: {
        visibleInventory: inventoryPath,
        publicPercentiles: publicQueryPath,
      },
      tolerance: { absolute: absoluteTolerance, relative: relativeTolerance },
      endpointPolicy: 'Oracle 正态分布 P0/P100 的 +/-1.11E+307 是尾部哨兵，不是普通分位数。',
      comparisonStatusCounts: statusCounts,
      assumptions,
      conclusion: '12 个可见 D4:D15 边际正态定义均与公开 GetAssumPercent 值一致；该结论仅确认单变量分布定义。',
    },
    formulaContract: {
      target: {
        reference: inventory.forecastTarget?.reference,
        formula: inventory.forecastTarget?.formula,
        cachedBaseCase: inventory.forecastTarget?.cachedBaseCase,
      },
      recurrence: rows.map((row) => ({
        quarter: row.quarter,
        startingSalesCell: row.startingSalesCell,
        startingSalesFormula: row.startingSalesFormula ?? null,
        growthCell: row.growthCell,
        endingSalesCell: row.endingSalesCell,
        endingSalesFormula: row.endingSalesFormula,
      })),
    },
    publicTrialInputAccess: {
      requestedReferences: rows.map((row) => row.growthCell),
      requestedValuesPerAssumption: query.request?.dataCount,
      availableReferenceCount: assumptions.filter((assumption) => assumption.publicTrialData.valueCount !== 0).length,
      unavailableReferenceCount: assumptions.filter((assumption) => assumption.publicTrialData.status === 'unavailable').length,
      sharedFailure: assumptions[0]?.publicTrialData.firstError ?? null,
      conclusion: '公开查询未取得 Sales Projection 逐试验假设值，因此未提取逐试验输入序列或随机数生成合同。',
    },
    unresolvedSamplingContract: {
      correlation: {
        status: 'unresolved',
        structuralReferenceCount: inventory.privateStructure?.correlationReferences?.length ?? null,
        publicProbe: {
          evidence: publicCorrelationPath,
          status: correlationQuery.status,
          successfulPairCount: correlationQuery.result?.successfulPairCount,
          repeatMatchedPairCount: correlationQuery.result?.repeatMatchedPairCount,
          finiteRangePairCount: correlationQuery.result?.finiteRangePairCount,
          validDiagonalPairCount: correlationQuery.result?.validDiagonalPairCount,
          matrixProbeCount: correlationQuery.result?.matrixProbe?.length ?? null,
          enumerationCount: correlationQuery.result?.enumeration?.length ?? null,
          interpretation: correlationQuery.interpretation?.message,
        },
        limit: '公共 GetCorrelationByRef/GetCorrelation 只返回超出 [-1,1] 的状态值 2，EnumCorrelation 返回 0 且未填充输出，因此不得解释为系数；CBCR 私有结构仍只保留计数，不提取或推断系数、分组、顺序或语义。',
      },
      randomNumberGeneration: {
        status: 'unresolved',
        limit: 'The same-sequence seed setting establishes repeatability intent but does not disclose generator family, seed expansion, draw order, or inverse-distribution implementation.',
      },
      perTrialValues: { status: 'unavailable-through-attempted-public-GetAssumData' },
    },
    productReplayMaterial: {
      status: 'not-executable',
      available: ['12 public marginal normal definitions', 'visible formula recurrence', 'reference run configuration'],
      missing: ['D4:D15 逐试验数据流', '相关系数/分组/顺序合同', 'Oracle 随机数生成器与分布抽样合同'],
      prohibition: '在缺失的输入与抽样合同得到独立确认前，不得创建产品运行、声称一致性或用生成样本替代。',
    },
    blockers: [
      {
        id: 'Q002-INPUT-003',
        category: 'INPUT',
        evidence: 'GetAssumData returned zero values and one unavailable error for each of the 12 public Sales Projection assumption probes after a completed 1000-trial read-only run.',
      },
      {
        id: 'Q002-INPUT-004',
        category: 'INPUT',
        evidence: `公共 GetCorrelationByRef/GetCorrelation 的 78 个重复配对和 144 个矩阵探测均只返回状态值 2，EnumCorrelation 返回 0 且未填充系数；工作簿另保留 ${inventory.privateStructure?.correlationReferences?.length ?? '未知'} 个 CBCR 结构引用，但未读取或推断其私有语义。`,
      },
      {
        id: 'Q002-RNG-001',
        category: 'ALG/STAT',
        evidence: '没有可用于逐试验一致性对标的公开生成器、种子扩展、抽样顺序或变换合同。',
      },
    ],
    nextVerification: {
      requiredExternalEvidence: 'Obtain a documented, supported Oracle public export of the D4:D15 trial streams and correlation configuration, or official RNG/distribution-sampling documentation. The audited public correlation methods returned status values rather than coefficients. Do not inspect CB_DATA_ to fill this gap.',
      rebuildEvidence: 'pnpm exec tsx scripts/build-sales-projection-input-contract-evidence.ts',
      publicProbeEvidence: publicQueryPath,
      publicCorrelationProbeEvidence: publicCorrelationPath,
    },
  };
  const outputPath = argumentValue('--output', defaultOutputPath);
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, assumptionCount: assumptions.length, matchedComparisons: statusCounts.matched })}\n`);
}

main();
