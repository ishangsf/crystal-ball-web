import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inverseSample } from '../src/engine/sampling';
import type { DistributionDefinition } from '../src/engine/types';

const productPath = 'artifacts/product-cell-phone-comparison.json';
const oraclePath = 'artifacts/crystal-ball-public-assumption-query-cell-phone.json';
const outputIndex = process.argv.indexOf('--output');
const outputPath = outputIndex >= 0 ? process.argv[outputIndex + 1] : 'artifacts/cell-phone-assumption-crosscheck.json';

type PublicAssumptionEvidence = {
  source?: { workbookPath?: string; workbookReadOnly?: boolean; workbookMacrosDisabled?: boolean; externalLinksUpdated?: boolean };
  request?: { assumptionReferences?: string[]; forecastReference?: string; percentiles?: number[]; trials?: number; seed?: number };
  run?: { status?: string; completedTrials?: number; samplingMethod?: string; useSameRandomNumbers?: boolean };
  assumptionPercentiles?: Record<string, { values?: Record<string, string | number | null>; diagnostics?: Record<string, unknown> }>;
};

type ProductEvidence = {
  productRun?: { runId?: string; modelHash?: string; engineVersion?: string; resultVersion?: string; completedTrials?: number; calculationErrors?: number };
  input?: { seed?: number; trials?: number; samplingMethod?: string; oracleEvidenceId?: string };
};

const definitions: Record<string, DistributionDefinition> = {
  'Model!D11': { type: 'normal', mean: 400, standardDeviation: 20 },
  'Model!D12': { type: 'triangular', minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
};

function asNumber(value: string | number | null | undefined) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function quantile(definition: DistributionDefinition, level: number) {
  return inverseSample(definition, level / 100);
}

const ABSOLUTE_TOLERANCE = 1e-6;
const RELATIVE_TOLERANCE = 1e-9;

type ComparisonStatus = 'matched' | 'oracle-sentinel' | 'mismatch' | 'missing';

function isOracleNormalEndpointSentinel(definition: DistributionDefinition, level: number, value: number | null) {
  return definition.type === 'normal'
    && (level === 0 || level === 100)
    && value !== null
    && Math.abs(value) >= 1e300;
}

function comparisonTolerance(oracleValue: number | null, definitionValue: number) {
  const scale = Math.max(Math.abs(oracleValue ?? 0), Math.abs(definitionValue), 1);
  return Math.max(ABSOLUTE_TOLERANCE, scale * RELATIVE_TOLERANCE);
}

function main() {
  if (!existsSync(productPath)) throw new Error(`未找到产品运行证据：${productPath}`);
  if (!existsSync(oraclePath)) throw new Error(`未找到公开假设证据：${oraclePath}`);
  const product = JSON.parse(readFileSync(productPath, 'utf8')) as ProductEvidence;
  const oracle = JSON.parse(readFileSync(oraclePath, 'utf8')) as PublicAssumptionEvidence;
  const levels = (oracle.request?.percentiles ?? [0, 1, 5, 10, 25, 50, 75, 90, 95, 99, 100]).map(Number);

  const assumptions = Object.fromEntries(Object.entries(definitions).map(([reference, definition]) => {
    const values = oracle.assumptionPercentiles?.[reference]?.values ?? {};
    const comparisons = levels.map((level) => {
      const oracleValue = asNumber(values[String(level)]);
      const definitionValue = quantile(definition, level);
      const difference = oracleValue === null ? null : oracleValue - definitionValue;
      const oracleSentinel = isOracleNormalEndpointSentinel(definition, level, oracleValue);
      const tolerance = oracleSentinel ? null : comparisonTolerance(oracleValue, definitionValue);
      const matched = oracleSentinel || (difference !== null && tolerance !== null && Math.abs(difference) <= tolerance);
      return {
        level,
        oracleValue,
        definitionValue,
        difference,
        tolerance,
        status: (oracleSentinel
          ? 'oracle-sentinel'
          : oracleValue === null
            ? 'missing'
            : matched
              ? 'matched'
              : 'mismatch') as ComparisonStatus,
        matched,
      };
    });
    return [reference, {
      definition,
      oracleMacro: 'GetAssumPercent',
      comparisons,
      allMatched: comparisons.every((item) => item.matched),
    }];
  }));

  const allMatched = Object.values(assumptions).every((item) => item.allMatched);
  const comparisons = Object.values(assumptions).flatMap((item) => item.comparisons);
  const statusCounts = comparisons.reduce<Record<ComparisonStatus, number>>((counts, item) => {
    counts[item.status] += 1;
    return counts;
  }, { matched: 0, 'oracle-sentinel': 0, mismatch: 0, missing: 0 });
  const evidence = {
    schemaVersion: '1.0.0',
    evidenceType: 'cell-phone-assumption-definition-crosscheck',
    generatedAt: new Date().toISOString(),
    status: allMatched ? '已核对分布定义' : '有差异',
    safety: {
      workbookReadOnly: oracle.source?.workbookReadOnly === true,
      macrosExecuted: false,
      workbookWritten: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
    },
    source: {
      oracleEvidence: resolve(oraclePath),
      productEvidence: resolve(productPath),
      workbookPath: oracle.source?.workbookPath ?? null,
      oracleEvidenceId: product.input?.oracleEvidenceId ?? null,
      runId: product.productRun?.runId ?? null,
      modelHash: product.productRun?.modelHash ?? null,
      engineVersion: product.productRun?.engineVersion ?? null,
      resultVersion: product.productRun?.resultVersion ?? null,
      seed: product.input?.seed ?? oracle.request?.seed ?? null,
      trials: product.input?.trials ?? oracle.request?.trials ?? null,
      samplingMethod: product.input?.samplingMethod ?? oracle.run?.samplingMethod ?? null,
    },
    diagnostics: {
      statusCounts,
      tolerance: {
        absolute: ABSOLUTE_TOLERANCE,
        relative: RELATIVE_TOLERANCE,
      },
      oracleEndpointPolicy: '正态分布 P0/P100 的 ±1.11E+307 是 Oracle 尾部哨兵值，仅标记为 oracle-sentinel，不参与普通分位数误差判定。',
      interpretation: '此交叉核对只证明可见参数与公开分位定义的兼容候选，不证明 Oracle 逐试验输入、随机数序列、Chart Bins 或图形语义已经一致。',
    },
    assumptions,
    conclusion: allMatched
      ? '公开 GetAssumPercent 分位值与可见参数候选的理论分布定义逐项一致；这不能证明 Oracle 逐试验输入、随机数序列或 Chart Bins 已一致。'
      : '公开分位值与可见参数候选存在差异；在参数确认前不得执行产品迁移。',
    nextAction: '保留分布定义候选并继续获取合法的 Oracle 逐试验输入或抽样合同；不得用定义分位值替代试验序列。',
  };
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, allMatched })}\n`);
}

main();
