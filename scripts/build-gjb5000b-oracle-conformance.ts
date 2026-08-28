import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { hashRuntimeModel } from '../src/engine/lineage';
import {
  ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  runOracleConformanceReplay,
  type OracleConformanceMapping,
  type OracleTrialMatrix,
} from '../src/engine/oracleConformance';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';

type RawSequence = {
  reference: string;
  name: string;
  values: number[];
};

type RawOracleRun = {
  status: string;
  capturedAt: string;
  source: {
    product: 'Oracle Crystal Ball';
    crystalBallVersion: string;
    workbookSha256: string;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
  };
  runConfiguration: {
    trials: number;
    seed: number;
    useSameRandomNumbers: boolean;
    samplingMethod: string;
    percentileDirection: 'below' | 'above';
  };
  trialMatrix: {
    status: string;
    executionMode: string;
    trialIndexes: number[];
    assumptions: Record<string, RawSequence>;
    forecasts: Record<string, RawSequence>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
};

const inputPath = resolve(process.argv[2] ?? 'artifacts/gjb5000b-oracle-trial-matrix-raw.json');
const outputPath = resolve(process.argv[3] ?? 'artifacts/gjb5000b-oracle-conformance.json');
const rawText = readFileSync(inputPath, 'utf8');
const raw = JSON.parse(rawText) as RawOracleRun;

if (raw.status !== 'completed' || raw.trialMatrix.status !== 'completed') {
  throw new Error('Oracle Trial Matrix 尚未完整提取，拒绝生成一致性证据。');
}
if (raw.runConfiguration.samplingMethod !== 'monte-carlo') {
  throw new Error('Oracle external-sequence v1 仅接受 Monte Carlo 来源运行。');
}
if (raw.source.sourceWorkbookModified || raw.source.sourceWorkbookVbaExecuted || raw.source.privatePayloadPersisted
  || raw.trialMatrix.sourceWorkbookSaved || raw.trialMatrix.extractionWorkbookSaved) {
  throw new Error('Oracle 提取违反只读源与不持久化私有载荷的安全合同。');
}

const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification');
if (!workbook) throw new Error('缺少 GJB 5000B 质量目标与缺陷密度量化内置模型。');
const runtime = buildRuntimeModel(workbook, workbook.cells);
const runtimeModelHash = hashRuntimeModel(runtime);
const trialIndexes = [...raw.trialMatrix.trialIndexes];

const assumptionMapping: Record<string, string> = {
  'gjb-dd-a1': '项目策划模拟!C5',
  'gjb-dd-a2': '项目策划模拟!C6',
  'gjb-dd-a3': '项目策划模拟!C7',
};
const forecastMapping: Record<string, string> = {
  'gjb-dd-f1': '项目策划模拟!C13',
  'gjb-dd-f2': '项目策划模拟!C14',
  'gjb-dd-f3': '项目策划模拟!C15',
};
const mapping: OracleConformanceMapping = {
  assumptions: assumptionMapping,
  forecasts: forecastMapping,
};

function sequences(
  source: Record<string, RawSequence>,
  requiredReferences: readonly string[],
): Record<string, { trialIndexes: number[]; values: number[] }> {
  return Object.fromEntries(requiredReferences.map((reference) => {
    const sequence = source[reference];
    if (!sequence) throw new Error(`Oracle Trial Matrix 缺少序列：${reference}`);
    return [reference, { trialIndexes: [...trialIndexes], values: [...sequence.values] }];
  }));
}

const matrix: OracleTrialMatrix = {
  schemaVersion: ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  source: {
    product: 'Oracle Crystal Ball',
    productVersion: raw.source.crystalBallVersion,
    workbookSha256: raw.source.workbookSha256,
    capturedAt: raw.capturedAt,
  },
  modelIdentity: {
    modelId: runtime.id,
    runtimeModelHash,
  },
  runConfiguration: {
    requestedTrials: raw.runConfiguration.trials,
    samplingMethod: 'monte-carlo',
    seed: raw.runConfiguration.seed,
    useSameRandomNumbers: raw.runConfiguration.useSameRandomNumbers,
    percentileDirection: raw.runConfiguration.percentileDirection,
  },
  assumptions: sequences(raw.trialMatrix.assumptions, Object.values(assumptionMapping)),
  expectedForecasts: sequences(raw.trialMatrix.forecasts, Object.values(forecastMapping)),
};

const replay = runOracleConformanceReplay(runtime, matrix, mapping);
const simulation = replay.simulation;
const forecasts = Object.fromEntries(Object.entries(simulation.forecasts).map(([id, series]) => [id, {
  name: series.name,
  address: series.address,
  trialIndexes: series.trialIndexes,
  values: series.values,
  statistics: series.statistics,
}]));
const evidence = {
  schemaVersion: '1.0.0',
  evidenceType: 'gjb5000b-oracle-external-sequence-conformance',
  status: replay.status === 'identical' ? 'matched' : replay.status,
  generatedAt: new Date().toISOString(),
  sourceArtifact: {
    path: inputPath,
    sha256: createHash('sha256').update(rawText).digest('hex'),
  },
  safety: {
    sourceWorkbookModified: raw.source.sourceWorkbookModified,
    sourceWorkbookVbaExecuted: raw.source.sourceWorkbookVbaExecuted,
    privatePayloadPersisted: raw.source.privatePayloadPersisted,
    sourceWorkbookSaved: raw.trialMatrix.sourceWorkbookSaved,
    extractionWorkbookSaved: raw.trialMatrix.extractionWorkbookSaved,
  },
  runtimeDependency: {
    oracleRequiredByProduction: false,
    oracleRequiredToReplayCommittedEvidence: false,
    oracleRequiredToRegenerateGoldenEvidence: true,
  },
  trialMatrix: { ...matrix, trialIndexes },
  mapping,
  replay: {
    executionMode: replay.executionMode,
    conformanceVersion: replay.conformanceVersion,
    runId: simulation.runId,
    modelHash: simulation.modelHash,
    resultVersion: replay.resultVersion,
    simulationResultVersion: simulation.resultVersion,
    engineVersion: simulation.engineVersion,
    requestedTrials: simulation.requestedTrials,
    completedTrials: simulation.completedTrials,
    calculationErrors: simulation.calculationErrors,
    status: replay.status,
    comparisons: replay.comparisons,
    forecasts,
  },
  diagnostics: replay.status === 'identical'
    ? ['Oracle 假设逐试验序列已由自主计算内核回放；全部预测值逐试验严格相等。']
    : ['Oracle 假设逐试验序列已回放，但至少一个预测序列存在逐值差异，禁止声明严格一致。'],
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, comparisons: replay.comparisons }, null, 2)}\n`);
