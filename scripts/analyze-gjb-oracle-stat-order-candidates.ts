import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

type ForecastProbe = {
  trialValues: number[];
  numericEncoding?: { statistics?: Record<string, string | null> };
};

type Probe = {
  status: string;
  runConfiguration?: { trials?: number; seed?: number; samplingMethod?: string };
  forecasts: Record<string, ForecastProbe>;
};

type ControlledProbe = {
  status: string;
  source: {
    workbookSha256: string;
    sourceWorkbookSha256After?: string;
    workbookReadOnly?: boolean;
    sourceWorkbookModified?: boolean;
  };
  controlledSequence: { status: string };
  execution?: { cbLoadedObservations?: Array<{ loaded?: boolean }> };
  cleanup: { processExited: boolean; forcedTermination: boolean };
  results?: unknown;
  statistics?: unknown;
};

type Summary = {
  mean: number;
  variance: number;
  standardDeviation: number;
  coefficientOfVariation: number;
  meanStandardError: number;
  skewness: number;
  kurtosis: number;
};

const fields: Array<keyof Summary> = [
  'mean',
  'variance',
  'standardDeviation',
  'coefficientOfVariation',
  'meanStandardError',
  'skewness',
  'kurtosis',
];

function loadProbe(file: string): Probe {
  const probe = JSON.parse(readFileSync(resolve(file), 'utf8')) as Probe;
  if (probe.status !== 'completed') throw new Error(`Oracle probe 未完成：${file}`);
  return probe;
}

function loadControlledProbe(file: string): ControlledProbe {
  const probe = JSON.parse(readFileSync(resolve(file), 'utf8')) as ControlledProbe;
  if (probe.status !== 'blocked' || probe.controlledSequence.status !== 'blocked-before-definition') {
    throw new Error(`受控序列探针状态不是安全 blocked-before-definition：${file}`);
  }
  if (!probe.source.workbookReadOnly || probe.source.sourceWorkbookModified || probe.source.sourceWorkbookSha256After !== probe.source.workbookSha256) {
    throw new Error(`受控序列探针源工作簿只读或 SHA 前后校验失败：${file}`);
  }
  if (!probe.execution?.cbLoadedObservations?.some((observation) => observation.loaded === true)) {
    throw new Error(`受控序列探针缺少 CBLoaded=true readiness 观测：${file}`);
  }
  if (!probe.cleanup.processExited || probe.cleanup.forcedTermination || probe.results !== undefined || probe.statistics !== undefined) {
    throw new Error(`受控序列探针清理或结果 fail-closed 校验失败：${file}`);
  }
  return probe;
}

function binary64FromHex(hex: string | null | undefined): number {
  if (!hex) throw new Error(`Oracle probe 缺少 binary64 统计字段：${hex}`);
  if (!/^0x[0-9a-f]{16}$/i.test(hex)) throw new Error(`非法 binary64 十六进制：${hex}`);
  const bytes = new ArrayBuffer(8);
  const view = new DataView(bytes);
  view.setBigUint64(0, BigInt(hex), false);
  return view.getFloat64(0, false);
}

function orderedBits(value: number): bigint {
  const bytes = new ArrayBuffer(8);
  const view = new DataView(bytes);
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const sign = 1n << 63n;
  const mask = (1n << 64n) - 1n;
  return (bits & sign) !== 0n ? (~bits + 1n) & mask : bits + sign;
}

function ulpDistance(expected: number, actual: number): number {
  const distance = orderedBits(expected) - orderedBits(actual);
  const absolute = distance < 0n ? -distance : distance;
  return absolute > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(absolute);
}

function linearSum(values: readonly number[], transform: (value: number) => number): number {
  let sum = 0;
  for (const value of values) sum += transform(value);
  return sum;
}

function kahanSum(values: readonly number[], transform: (value: number) => number): number {
  let sum = 0;
  let compensation = 0;
  for (const value of values) {
    const transformed = transform(value) - compensation;
    const next = sum + transformed;
    compensation = (next - sum) - transformed;
    sum = next;
  }
  return sum;
}

function neumaierSum(values: readonly number[], transform: (value: number) => number): number {
  let sum = 0;
  let compensation = 0;
  for (const value of values) {
    const transformed = transform(value);
    const next = sum + transformed;
    compensation += Math.abs(sum) >= Math.abs(transformed)
      ? (sum - next) + transformed
      : (transformed - next) + sum;
    sum = next;
  }
  return sum + compensation;
}

function pairwiseSum(values: readonly number[], transform: (value: number) => number): number {
  if (values.length === 0) return 0;
  if (values.length === 1) return transform(values[0]!);
  const middle = Math.floor(values.length / 2);
  return pairwiseSum(values.slice(0, middle), transform) + pairwiseSum(values.slice(middle), transform);
}

function summarizeWithOrder(values: readonly number[], centralOrder: readonly number[], sumKind: 'linear' | 'kahan' | 'neumaier' | 'pairwise'): Summary {
  const count = values.length;
  const mean = linearSum(values, (value) => value) / count;
  const deviation = (value: number) => value - mean;
  const sum = (transform: (value: number) => number) => {
    switch (sumKind) {
      case 'kahan': return kahanSum(centralOrder, transform);
      case 'neumaier': return neumaierSum(centralOrder, transform);
      case 'pairwise': return pairwiseSum(centralOrder, transform);
      default: return linearSum(centralOrder, transform);
    }
  };
  const second = sum((value) => deviation(value) ** 2);
  const third = sum((value) => deviation(value) ** 3);
  const fourth = sum((value) => deviation(value) ** 4);
  const variance = second / (count - 1);
  const standardDeviation = Math.sqrt(variance);
  return {
    mean,
    variance,
    standardDeviation,
    coefficientOfVariation: standardDeviation / mean,
    meanStandardError: standardDeviation / Math.sqrt(count),
    skewness: (third / count) / (standardDeviation ** 3),
    kurtosis: (fourth / count) / (standardDeviation ** 4),
  };
}

function hashFile(file: string): string {
  return createHash('sha256').update(readFileSync(resolve(file))).digest('hex');
}

const probeFiles = [
  'artifacts/gjb5000b-oracle-stat-probe-10.json',
  'artifacts/gjb5000b-oracle-stat-probe-100.json',
  'artifacts/gjb5000b-oracle-binary64-run-a.json',
];
const probes = probeFiles.map(loadProbe);
const controlledProbeFile = 'artifacts/gjb5000b-oracle-controlled-sequence-probe.json';
loadControlledProbe(controlledProbeFile);
const sequenceEntries = probes.flatMap((probe, probeIndex) => Object.entries(probe.forecasts).map(([reference, forecast]) => ({
  id: `${probe.runConfiguration?.trials ?? `probe-${probeIndex}`}/${reference}`,
  reference,
  trials: probe.runConfiguration?.trials ?? forecast.trialValues.length,
  values: forecast.trialValues,
  oracle: Object.fromEntries(fields.map((field) => [field, binary64FromHex(forecast.numericEncoding?.statistics?.[field])])) as Summary,
})));

const ascending = (values: readonly number[]) => [...values].sort((left, right) => left - right);
const descending = (values: readonly number[]) => [...values].sort((left, right) => right - left);
const middleOut = (values: readonly number[]) => {
  const output: number[] = [];
  let left = Math.floor((values.length - 1) / 2);
  let right = left + 1;
  while (left >= 0 || right < values.length) {
    if (left >= 0) output.push(values[left--]!);
    if (right < values.length) output.push(values[right++]!);
  }
  return output;
};

const candidateFactories: Record<string, (values: number[]) => Summary> = {
  current: (values) => summarizeWithOrder(values, values, 'linear'),
  sortedDev: (values) => summarizeWithOrder(values, ascending(values), 'linear'),
  kahan: (values) => summarizeWithOrder(values, values, 'kahan'),
  sortedKahan: (values) => summarizeWithOrder(values, ascending(values), 'kahan'),
  neumaier: (values) => summarizeWithOrder(values, values, 'neumaier'),
  pairwise: (values) => summarizeWithOrder(values, values, 'pairwise'),
};

const candidateResults = Object.fromEntries(Object.entries(candidateFactories).map(([candidate, factory]) => {
  const perSequence = sequenceEntries.map((entry) => {
    const actual = factory(entry.values);
    return {
      id: entry.id,
      maxUlp: Object.fromEntries(fields.map((field) => [field, ulpDistance(entry.oracle[field], actual[field])])),
      exact: Object.fromEntries(fields.map((field) => [field, entry.oracle[field] === actual[field]])),
    };
  });
  return [candidate, {
    perSequence,
    maxUlpByField: Object.fromEntries(fields.map((field) => [field, Math.max(...perSequence.map((item) => item.maxUlp[field]))])),
    exactSequenceCountByField: Object.fromEntries(fields.map((field) => [field, perSequence.filter((item) => item.exact[field]).length])),
  }];
}));

const permutationWitnesses = sequenceEntries.map((entry) => {
  const orders: Record<string, number[]> = {
    original: entry.values,
    reverse: [...entry.values].reverse(),
    ascending: ascending(entry.values),
    descending: descending(entry.values),
    middleOut: middleOut(entry.values),
  };
  return {
    id: entry.id,
    oracleGenerated: false,
    note: '仅对已公开 Oracle trialValues 做本地排列重放；未冒充 Oracle 受控排列运行。',
    orders: Object.fromEntries(Object.entries(orders).map(([name, values]) => {
      const actual = summarizeWithOrder(values, values, 'linear');
      return [name, {
        maxUlp: Math.max(...fields.map((field) => ulpDistance(entry.oracle[field], actual[field]))),
        ulpByField: Object.fromEntries(fields.map((field) => [field, ulpDistance(entry.oracle[field], actual[field])])),
      }];
    })),
  };
});

const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'gjb5000b-oracle-stat-order-candidate-analysis',
  status: 'derived-only',
  oracleControlledPermutationRun: 'blocked',
  oracleControlledPermutationBlocker: '公开 SetAssum/SetForeData 版本化注入合同未确认；CBLoaded 已确认但未执行受控注入。',
  sourceArtifacts: [...probeFiles.map((file) => ({ path: file, sha256: hashFile(file) })), { path: controlledProbeFile, sha256: hashFile(controlledProbeFile) }],
  sequenceCount: sequenceEntries.length,
  sequences: sequenceEntries.map((entry) => ({ id: entry.id, trials: entry.trials, reference: entry.reference })),
  candidates: candidateResults,
  permutationWitnesses,
  interpretation: {
    unifiedRuleFound: false,
    closestCandidate: 'sortedDev',
    conclusion: '升序后二遍求和使标准差在 9 条序列上均 bit-exact，但方差/CV/偏度等仍不统一；公开 trialValues 与最终统计无法唯一确定 Oracle 内部累加顺序。',
    safety: '仅使用公开 trialValues/statistics；未读取 CB_DATA_、CB_* 或执行源工作簿 VBA。',
  },
};

writeFileSync(resolve('artifacts/gjb5000b-oracle-stat-order-candidates.json'), JSON.stringify(output, null, 2), 'utf8');
console.log(JSON.stringify({ status: output.status, sequenceCount: output.sequenceCount, output: 'artifacts/gjb5000b-oracle-stat-order-candidates.json' }));
