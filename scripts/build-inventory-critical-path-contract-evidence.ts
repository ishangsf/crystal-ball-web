import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { inverseSample } from '../src/engine/sampling';
import type { DistributionDefinition } from '../src/engine/types';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

type ReferenceEvidence = {
  evidenceId: string;
  source: { workbookPath: string; workbookSha256: string; crystalBallVersion: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean };
  forecast: { reference: string; name: string; units?: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean };
  statistics: Record<string, number | string>;
  percentileDirection: string;
};

type VisibleMappingsEvidence = {
  status?: string;
  records?: Array<{
    recordId?: string;
    workbookPath?: string;
    workbookSha256?: string;
    forecastReference?: string;
    candidateAssumptionReferences?: string[];
    counts?: { visibleMappings?: number; candidateAssumptions?: number; recognizedCorrelationReferences?: number };
    safety?: { sourceWorkbookReadOnly?: boolean; sourceWorkbookWritten?: boolean; sourceWorkbookMacrosDisabled?: boolean; externalLinksUpdated?: boolean; privatePayloadRead?: boolean; privatePayloadInterpreted?: boolean };
  }>;
};

type PublicAssumptionQuery = {
  source?: { workbookPath?: string; workbookReadOnly?: boolean; workbookMacrosDisabled?: boolean; externalLinksUpdated?: boolean };
  request?: { assumptionReferences?: string[]; forecastReference?: string; percentiles?: number[]; trials?: number; seed?: number; dataCount?: number };
  run?: { status?: string; completedTrials?: number; samplingMethod?: string; useSameRandomNumbers?: boolean };
  assumptionPercentiles?: Record<string, { values?: Record<string, string | number | null>; diagnostics?: { status?: string; valueCount?: number; errorCount?: number } }>;
  assumptionData?: Record<string, { diagnostics?: { status?: string; valueCount?: number; errorCount?: number } }>;
};

type PublicCorrelationProbe = {
  status?: string;
  recordId?: string;
  source?: { workbookPath?: string; workbookSha256?: string; workbookReadOnly?: boolean; workbookWritten?: boolean; workbookMacrosDisabled?: boolean; externalLinksUpdated?: boolean; completedTrials?: number; trials?: number; seed?: number; samplingMethod?: string; useSameRandomNumbers?: boolean };
  probe?: { api?: string; pairsRequested?: number; pairs?: Array<{ left?: string; right?: string; status?: string; value?: string | number | null }>; semanticInterpretation?: string; diagnostic?: string };
  safety?: { privatePayloadRead?: boolean; privatePayloadInterpreted?: boolean; sourceVbaExecuted?: boolean; sourceWorkbookSaved?: boolean };
  blocker?: string;
};

type PublicObjectTypeProbe = {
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
    cbComDevKit?: { path?: string; version?: string; sha256?: string };
  };
  request?: { assumptionReferences?: string[]; forecastReference?: string };
  publicSurface?: { distributionTypesAssembly?: { path?: string; version?: string; sha256?: string; values?: Record<string, number> } };
  assumptions?: Record<string, { values?: Record<string, { type?: string; value?: string }> }>;
  assumptionIndex2Repeats?: Record<string, Array<{ status?: string; values?: Record<string, { type?: string; value?: string }> }>>;
  semanticDiagnostics?: { distribution?: { status?: string; parameters?: string }; parameters?: { status?: string } };
};

const mappingsPath = 'artifacts/inventory-critical-path-visible-mappings.json';
const inventoryObjectTypePath = 'artifacts/crystal-ball-public-object-type-inventory.json';
const publicEvidence = {
  'EX-INVENTORY-GFX-004': {
    queryPath: 'artifacts/crystal-ball-public-assumption-query-inventory.json',
    correlationPath: 'artifacts/crystal-ball-public-correlation-inventory.json',
  },
  'EX-CRITICAL-PATH-GFX-004': {
    queryPath: 'artifacts/crystal-ball-public-assumption-query-critical-path.json',
    correlationPath: 'artifacts/crystal-ball-public-correlation-critical-path.json',
  },
} as const;

const examples = [
  {
    id: 'EX-INVENTORY-GFX-004',
    workbookPath: 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Inventory System.xlsx',
    referencePath: 'artifacts/crystal-ball-reference-inventory-weeks.json',
    target: 'Model!P6',
    expectedFormula: '=SUM(P11:P62)',
  },
  {
    id: 'EX-CRITICAL-PATH-GFX-004',
    workbookPath: 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Critical Path.xlsx',
    referencePath: 'artifacts/crystal-ball-reference-critical-path-start-fs.json',
    target: 'Model!U4',
    expectedFormula: '=IF(T4<0.0001,1,0)',
  },
] as const;

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readJson<T>(path: string): T {
  requireCondition(existsSync(path), `未找到证据文件：${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function numericValue(value: string | number | null | undefined) {
  const result = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(result) ? result : null;
}

function comparisonTolerance(left: number, right: number) {
  return Math.max(1e-9, Math.max(Math.abs(left), Math.abs(right), 1) * 1e-12);
}

function publicDistributionContract(
  example: typeof examples[number],
  workbook: ReturnType<typeof importXlsxForCompatibilityValidation>,
  mappings: NonNullable<VisibleMappingsEvidence['records']>[number],
  query: PublicAssumptionQuery,
  inventoryObjectType: PublicObjectTypeProbe | null,
) {
  const references = mappings.candidateAssumptionReferences ?? [];
  const levels = query.request?.percentiles ?? [];
  requireCondition(levels.length === 11 && levels.every((level) => Number.isFinite(level) && level >= 0 && level <= 100), `${example.id} 的公开分位数级别不完整。`);
  requireCondition(query.request?.assumptionReferences?.length === references.length
    && new Set(query.request.assumptionReferences).size === references.length
    && references.every((reference) => query.request?.assumptionReferences?.includes(reference)), `${example.id} 的公开查询未精确覆盖可见候选假设。`);

  const comparisons = references.map((reference) => {
    const match = /^(.*)!([A-Z]+)(\d+)$/i.exec(reference);
    requireCondition(match, `${example.id} 包含无效假设引用：${reference}`);
    const sheet = match[1]!;
    const column = match[2]!.toUpperCase();
    const row = Number(match[3]);
    const assumptionCell = workbook.sheetCells[sheet]?.[`${column}${row}`];
    requireCondition(typeof assumptionCell?.value === 'number' && Number.isFinite(assumptionCell.value), `${reference} 的可见假设值无效。`);
    let definition: DistributionDefinition;
    let endpointPolicy: string;
    if (example.id === 'EX-INVENTORY-GFX-004') {
      definition = { type: 'poisson', lambda: assumptionCell.value };
      endpointPolicy = 'P0 使用泊松支持域下界 0；P100 的 1.11E+307 是 Oracle 无穷尾部哨兵，不参与普通数值比较。';
    } else {
      const minimum = workbook.sheetCells[sheet]?.[`H${row}`]?.value;
      const maximum = workbook.sheetCells[sheet]?.[`L${row}`]?.value;
      requireCondition(typeof minimum === 'number' && typeof maximum === 'number'
        && Number.isFinite(minimum) && Number.isFinite(maximum)
        && minimum <= assumptionCell.value && assumptionCell.value <= maximum && minimum < maximum, `${reference} 的 H/N/L 三角参数无效。`);
      definition = { type: 'triangular', minimum, likeliest: assumptionCell.value, maximum };
      endpointPolicy = 'P0/P100 分别使用可见有限最小值/最大值，不使用逆采样器的开放区间钳制值。';
    }
    const publicValues = query.assumptionPercentiles?.[reference]?.values ?? {};
    const pointComparisons = levels.map((level) => {
      const oracleValue = numericValue(publicValues[String(level)]);
      const oracleTailSentinel = example.id === 'EX-INVENTORY-GFX-004' && level === 100 && oracleValue !== null && Math.abs(oracleValue) >= 1e300;
      const definitionValue = example.id === 'EX-CRITICAL-PATH-GFX-004' && level === 0
        ? (definition as Extract<DistributionDefinition, { type: 'triangular' }>).minimum
        : example.id === 'EX-CRITICAL-PATH-GFX-004' && level === 100
          ? (definition as Extract<DistributionDefinition, { type: 'triangular' }>).maximum
          : example.id === 'EX-INVENTORY-GFX-004' && level === 0
            ? 0
            : oracleTailSentinel
              ? null
              : inverseSample(definition, level / 100);
      const difference = oracleValue === null || definitionValue === null ? null : oracleValue - definitionValue;
      const tolerance = oracleValue === null || definitionValue === null ? null : comparisonTolerance(oracleValue, definitionValue);
      return {
        level,
        oracleValue,
        definitionValue,
        difference,
        tolerance,
        status: oracleTailSentinel ? 'oracle-tail-sentinel' : difference !== null && tolerance !== null && Math.abs(difference) <= tolerance ? 'matched' : 'mismatch',
        matched: oracleTailSentinel || (difference !== null && tolerance !== null && Math.abs(difference) <= tolerance),
      };
    });
    const trialDiagnostics = query.assumptionData?.[reference]?.diagnostics;
    return {
      reference,
      definition,
      endpointPolicy,
      comparisons: pointComparisons,
      allMatched: pointComparisons.every((comparison) => comparison.matched),
      publicTrialData: {
        status: trialDiagnostics?.status ?? 'missing',
        valueCount: trialDiagnostics?.valueCount ?? 0,
        errorCount: trialDiagnostics?.errorCount ?? 0,
      },
    };
  });
  requireCondition(comparisons.every((comparison) => comparison.allMatched), `${example.id} 至少一个公开边际分位数与候选定义不一致。`);
  requireCondition(comparisons.every((comparison) => comparison.publicTrialData.status === 'unavailable'
    && comparison.publicTrialData.valueCount === 0 && comparison.publicTrialData.errorCount === query.request?.dataCount), `${example.id} 的逐试验公开数据可用性发生变化。`);
  const inventoryObjectTypeConfirmed = example.id !== 'EX-INVENTORY-GFX-004' || inventoryObjectType?.semanticDiagnostics?.distribution?.status === 'confirmed-public-enum-type-poisson';
  requireCondition(inventoryObjectTypeConfirmed, 'Inventory 公开 Poisson 对象类型证据未闭合。');
  return {
    status: example.id === 'EX-INVENTORY-GFX-004'
      ? 'confirmed-public-poisson-type-visible-lambda-by-percentiles'
      : 'confirmed-visible-triangular-by-public-percentiles',
    evidence: publicEvidence[example.id].queryPath,
    objectTypeContract: example.id === 'EX-INVENTORY-GFX-004' ? {
      status: 'confirmed-public-enum-type-poisson',
      evidence: inventoryObjectTypePath,
      distributionEnum: 'Decisioneering.CB.CBCOMDevKit.Simulation.DistributionTypes',
      observedTypeCode: 2,
      enumMember: 'Poisson',
      enumValue: 2,
      representativeReferences: ['Model!G11', 'Model!G12'],
      repeatCountPerReference: 2,
      parameterSemantics: 'not-directly-exposed; visible λ=100 is independently cross-checked by public percentiles',
      rngContract: 'unresolved',
    } : null,
    assumptionCount: comparisons.length,
    percentileLevels: levels,
    matchedComparisonCount: comparisons.reduce((sum, comparison) => sum + comparison.comparisons.filter((point) => point.matched).length, 0),
    ordinaryMatchedComparisonCount: comparisons.reduce((sum, comparison) => sum + comparison.comparisons.filter((point) => point.status === 'matched').length, 0),
    oracleTailSentinelCount: comparisons.reduce((sum, comparison) => sum + comparison.comparisons.filter((point) => point.status === 'oracle-tail-sentinel').length, 0),
    comparisons,
    conclusion: example.id === 'EX-INVENTORY-GFX-004'
      ? '公开 CBCOMDevKit 枚举与 G11/G12 两次 GetAssum 查询确认对象类型为 Poisson；52 个可见 λ=100 定义再由公开分位数逐点交叉验证。参数接口、逐试验输入和 RNG 仍未取得。'
      : '20 个可见 H/N/L 最小值、最可能值、最大值定义与三角分布公开分位数逐点一致。',
  };
}

function splitReference(reference: string) {
  const match = /^(.*)!([A-Z]{1,3}\d+)$/i.exec(reference);
  requireCondition(match, `目标引用无效：${reference}`);
  return { sheet: match[1]!, address: match[2]!.toUpperCase() };
}

function buildExampleEvidence(example: typeof examples[number]) {
  requireCondition(existsSync(example.workbookPath), `未找到 Oracle 示例工作簿：${example.workbookPath}`);
  const reference = readJson<ReferenceEvidence>(example.referencePath);
  const bytes = new Uint8Array(readFileSync(example.workbookPath));
  const workbookHash = sha256(bytes);
  const workbook = importXlsxForCompatibilityValidation(bytes);
  const recognition = recognizeOracleCbWorkbook(bytes);
  const mappingsEvidence = readJson<VisibleMappingsEvidence>(mappingsPath);
  const mappings = mappingsEvidence.records?.find((record) => record.recordId === example.id);
  const publicQuery = readJson<PublicAssumptionQuery>(publicEvidence[example.id].queryPath);
  const publicCorrelation = readJson<PublicCorrelationProbe>(publicEvidence[example.id].correlationPath);
  const inventoryObjectType = example.id === 'EX-INVENTORY-GFX-004' ? readJson<PublicObjectTypeProbe>(inventoryObjectTypePath) : null;
  const { sheet, address } = splitReference(example.target);
  const cachedTarget = workbook.sheetCells[sheet]?.[address];
  const recalculated = recalculateWorkbookCells(workbook.sheetCells, {
    definedNames: workbook.definedNames,
    preserveValuesOnEvaluationError: true,
  });
  const calculatedTarget = recalculated.sheetCells[sheet]?.[address];

  requireCondition(reference.source.workbookPath.toLowerCase() === example.workbookPath.toLowerCase(), `${example.id} 的参考工作簿路径不一致。`);
  requireCondition(reference.source.workbookSha256.toUpperCase() === workbookHash, `${example.id} 的工作簿摘要与参考证据不一致。`);
  requireCondition(reference.forecast.reference === example.target, `${example.id} 的参考预测目标不一致。`);
  requireCondition(reference.runConfiguration.trials === 1000 && reference.runConfiguration.seed === 999, `${example.id} 的参考运行配置不符合 1000 次、种子 999 合同。`);
  requireCondition(mappingsEvidence.status === 'blocked' && mappings
    && mappings.workbookPath?.replace(/\\/g, '/').toLowerCase() === example.workbookPath.replace(/\\/g, '/').toLowerCase()
    && mappings.workbookSha256 === workbookHash
    && mappings.forecastReference === example.target
    && mappings.safety?.sourceWorkbookReadOnly === true
    && mappings.safety.sourceWorkbookWritten === false
    && mappings.safety.sourceWorkbookMacrosDisabled === true
    && mappings.safety.externalLinksUpdated === false
    && mappings.safety.privatePayloadRead === false
    && mappings.safety.privatePayloadInterpreted === false, `${example.id} 的可见映射证据未绑定安全源合同。`);
  requireCondition(publicQuery.source?.workbookPath?.toLowerCase() === example.workbookPath.toLowerCase()
    && publicQuery.source.workbookReadOnly === true
    && publicQuery.source.workbookMacrosDisabled === true
    && publicQuery.source.externalLinksUpdated === false
    && publicQuery.request?.forecastReference === example.target
    && publicQuery.request.trials === reference.runConfiguration.trials
    && publicQuery.request.seed === reference.runConfiguration.seed
    && publicQuery.run?.status === 'completed'
    && publicQuery.run.completedTrials === reference.runConfiguration.trials
    && publicQuery.run.samplingMethod === reference.runConfiguration.samplingMethod
    && publicQuery.run.useSameRandomNumbers === reference.runConfiguration.useSameRandomNumbers, `${example.id} 的公开假设查询未绑定参考运行。`);
  requireCondition(publicCorrelation.status === 'blocked'
    && publicCorrelation.recordId === example.id
    && publicCorrelation.source?.workbookPath?.toLowerCase() === example.workbookPath.toLowerCase()
    && publicCorrelation.source.workbookSha256 === workbookHash
    && publicCorrelation.source.workbookReadOnly === true
    && publicCorrelation.source.workbookWritten === false
    && publicCorrelation.source.workbookMacrosDisabled === true
    && publicCorrelation.source.externalLinksUpdated === false
    && publicCorrelation.probe?.api === 'GetCorrelationByRef'
    && publicCorrelation.probe.pairsRequested === 3
    && publicCorrelation.probe.pairs?.length === 3
    && publicCorrelation.probe.pairs.every((pair) => pair.status === 'raw-value' && Number(pair.value) === 2)
    && publicCorrelation.probe.semanticInterpretation === 'unavailable'
    && publicCorrelation.safety?.privatePayloadRead === false
    && publicCorrelation.safety.privatePayloadInterpreted === false
    && publicCorrelation.safety.sourceVbaExecuted === false
    && publicCorrelation.safety.sourceWorkbookSaved === false, `${example.id} 的公开相关性探针未保持只读原始状态边界。`);
  if (inventoryObjectType) {
    const typeReferences = ['Model!G11', 'Model!G12'];
    const assemblyPath = inventoryObjectType.publicSurface?.distributionTypesAssembly?.path;
    requireCondition(inventoryObjectType.status === 'completed-probe-blocked'
      && inventoryObjectType.source?.workbookPath?.toLowerCase() === example.workbookPath.toLowerCase()
      && inventoryObjectType.source.workbookSha256 === workbookHash
      && inventoryObjectType.source.workbookReadOnly === true
      && inventoryObjectType.source.workbookMacrosDisabled === true
      && inventoryObjectType.source.externalLinksUpdated === false
      && inventoryObjectType.source.sourceWorkbookWritten === false
      && inventoryObjectType.source.privatePayloadRead === false
      && inventoryObjectType.source.privatePayloadInterpreted === false
      && inventoryObjectType.request?.forecastReference === example.target
      && new Set(inventoryObjectType.request.assumptionReferences).size === typeReferences.length
      && typeReferences.every((reference) => inventoryObjectType.request?.assumptionReferences?.includes(reference))
      && typeof assemblyPath === 'string' && existsSync(assemblyPath)
      && inventoryObjectType.publicSurface?.distributionTypesAssembly?.sha256 === sha256(new Uint8Array(readFileSync(assemblyPath)))
      && inventoryObjectType.publicSurface.distributionTypesAssembly.values?.Poisson === 2
      && inventoryObjectType.semanticDiagnostics?.distribution?.status === 'confirmed-public-enum-type-poisson'
      && inventoryObjectType.semanticDiagnostics.distribution.parameters === 'unresolved'
      && inventoryObjectType.semanticDiagnostics.parameters?.status === 'unresolved'
      && typeReferences.every((reference) => inventoryObjectType.assumptions?.[reference]?.values?.['2']?.type === 'System.Int32'
        && inventoryObjectType.assumptions?.[reference]?.values?.['2']?.value === '2'
        && inventoryObjectType.assumptionIndex2Repeats?.[reference]?.length === 2
        && inventoryObjectType.assumptionIndex2Repeats[reference].every((repeat) => repeat.status === 'raw-values-available'
          && repeat.values?.['2']?.type === 'System.Int32' && repeat.values['2'].value === '2')), 'Inventory 公开对象类型证据与程序集枚举、重复查询或安全边界不一致。');
  }
  requireCondition(cachedTarget?.formula === example.expectedFormula, `${example.id} 的可见预测公式与固定合同不一致。`);
  requireCondition(typeof cachedTarget.value === 'number' && Number.isFinite(cachedTarget.value), `${example.id} 的预测缓存值无效。`);
  requireCondition(calculatedTarget?.value === cachedTarget.value, `${example.id} 的可见预测公式自主重算与缓存值不一致。`);
  requireCondition(recalculated.diagnostics.length === 0, `${example.id} 的可见公式重算出现诊断。`);

  const visibleMappings = recognition.semanticMappings.filter((mapping) => workbook.sheetCells[mapping.sheet]?.[mapping.address] !== undefined);
  requireCondition(mappings.counts?.visibleMappings === visibleMappings.length
    && mappings.counts.candidateAssumptions === mappings.candidateAssumptionReferences?.length
    && mappings.counts.recognizedCorrelationReferences === recognition.correlationReferences.length, `${example.id} 的可见映射计数与当前识别结果不一致。`);
  const distributionContract = publicDistributionContract(example, workbook, mappings, publicQuery, inventoryObjectType);
  return {
    recordId: example.id,
    status: 'blocked' as const,
    sourceBinding: {
      workbookPath: example.workbookPath,
      workbookSha256: workbookHash,
      referenceWorkbookSha256: reference.source.workbookSha256,
      hashMatchesReference: true,
      readOnly: reference.source.workbookReadOnly,
      macrosDisabled: reference.source.workbookMacrosDisabled,
      externalLinksUpdated: reference.source.externalLinksUpdated,
      crystalBallVersion: reference.source.crystalBallVersion,
    },
    referenceRun: {
      evidenceId: reference.evidenceId,
      forecast: reference.forecast,
      trials: reference.runConfiguration.trials,
      seed: reference.runConfiguration.seed,
      samplingMethod: reference.runConfiguration.samplingMethod,
      useSameRandomNumbers: reference.runConfiguration.useSameRandomNumbers,
      percentileDirection: reference.percentileDirection,
      statistics: reference.statistics,
    },
    visibleFormulaContract: {
      reference: example.target,
      formula: cachedTarget.formula,
      cachedValue: cachedTarget.value,
      recalculatedValue: calculatedTarget.value,
      formulaCount: Object.values(workbook.sheetCells).reduce((total, cells) => total + Object.values(cells).filter((cell) => cell.formula?.startsWith('=')).length, 0),
      recalculationDiagnostics: recalculated.diagnostics,
    },
    readOnlyOracleRecognition: {
      objectReferenceCount: recognition.objectReferences.length,
      visibleSemanticMappingCount: visibleMappings.length,
      correlationReferenceCount: recognition.correlationReferences.length,
      privateDataBlockCount: recognition.dataBlocks.length,
      privatePayloadRead: false,
      privatePayloadInterpreted: false,
      macrosExecuted: false,
      workbookWritten: false,
    },
    publicInputEvidence: {
      visibleMappings: mappingsPath,
      publicAssumptionQuery: publicEvidence[example.id].queryPath,
      publicCorrelationProbe: publicEvidence[example.id].correlationPath,
      publicObjectTypeProbe: example.id === 'EX-INVENTORY-GFX-004' ? inventoryObjectTypePath : null,
      distributionContract,
      correlationContract: {
        status: 'unresolved-public-api-returned-noncoefficient-status-values',
        pairsRequested: publicCorrelation.probe?.pairsRequested,
        rawValues: publicCorrelation.probe?.pairs?.map((pair) => pair.value),
        interpretation: publicCorrelation.probe?.diagnostic,
        blocker: publicCorrelation.blocker,
        prohibition: '原始值 2 不得解释为相关系数、零相关、变量独立、分组或顺序。',
      },
      publicTrialData: {
        requestedReferenceCount: mappings.candidateAssumptionReferences?.length ?? 0,
        availableReferenceCount: distributionContract.comparisons.filter((comparison) => comparison.publicTrialData.valueCount > 0).length,
        unavailableReferenceCount: distributionContract.comparisons.filter((comparison) => comparison.publicTrialData.status === 'unavailable').length,
      },
    },
    productReplayMaterial: {
      status: 'not-executable' as const,
      available: ['可见工作簿公式与缓存重算合同', 'Oracle Forecast 公开试验序列的统计参考', '固定种子和试验数', '公开单变量边际分位数合同', ...(example.id === 'EX-INVENTORY-GFX-004' ? ['公开 Poisson 对象类型枚举与重复查询合同'] : [])],
      missing: ['逐试验输入数据流', '相关性系数/分组/顺序合同', 'Oracle 随机数生成器与抽样顺序合同'],
      prohibition: '不得读取或解释 CB_DATA_、CB_* 私有载荷，不得执行 VBA，不得基于可见基准值猜测随机分布或创建伪造的产品运行。',
    },
    diagnostics: [
      '可见公式重算通过只证明标准 Excel 公式兼容，不能证明 Crystal Ball 假设抽样或结果图形一致。',
      '私有对象仅保留只读计数和可见目标元数据；未从私有结构推断分布、相关性或随机数语义。',
    ],
    nextVerification: '取得受支持的公开假设分布/逐试验/相关性与抽样合同后，才可用同一输入生成真实 runId、模型哈希、统计表及图形结构对比。',
  };
}

function main() {
  const outputPath = argumentValue('--output', 'artifacts/inventory-critical-path-input-contract-investigation.json');
  const records = examples.map(buildExampleEvidence);
  const output = {
    schemaVersion: '1.0.0',
    evidenceType: 'inventory-critical-path-visible-formula-contract-investigation',
    generatedAt: new Date().toISOString(),
    status: 'blocked' as const,
    records,
  };
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, records: records.map((record) => record.recordId) })}\n`);
}

main();
