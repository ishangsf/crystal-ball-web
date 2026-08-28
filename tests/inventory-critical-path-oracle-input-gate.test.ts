import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const evidencePath = 'artifacts/inventory-critical-path-input-contract-investigation.json';
const chartGatePath = 'artifacts/oracle-chart-trend-evidence-gate.json';
const mappingsPath = 'artifacts/inventory-critical-path-visible-mappings.json';
const inventoryObjectTypePath = 'artifacts/crystal-ball-public-object-type-inventory.json';

type EvidenceRecord = {
  recordId: string;
  status: string;
  sourceBinding: {
    workbookPath: string;
    workbookSha256: string;
    referenceWorkbookSha256: string;
    hashMatchesReference: boolean;
    readOnly: boolean;
    macrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  referenceRun: {
    evidenceId: string;
    forecast: { reference: string };
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
  };
  visibleFormulaContract: {
    reference: string;
    formula: string;
    cachedValue: number;
    recalculatedValue: number;
    recalculationDiagnostics: string[];
  };
  readOnlyOracleRecognition: {
    privatePayloadRead: boolean;
    privatePayloadInterpreted: boolean;
    macrosExecuted: boolean;
    workbookWritten: boolean;
    privateDataBlockCount: number;
  };
  productReplayMaterial: {
    status: string;
    missing: string[];
    prohibition: string;
  };
  publicInputEvidence: {
    visibleMappings: string;
    publicAssumptionQuery: string;
    publicCorrelationProbe: string;
    distributionContract: {
      status: string; assumptionCount: number; percentileLevels: number[]; matchedComparisonCount: number;
      ordinaryMatchedComparisonCount: number; oracleTailSentinelCount: number;
      objectTypeContract?: { status: string; evidence: string; distributionEnum: string; observedTypeCode: number; enumMember: string; enumValue: number; representativeReferences: string[]; repeatCountPerReference: number; parameterSemantics: string; rngContract: string };
      comparisons: Array<{ reference: string; definition: { type: string; lambda?: number; minimum?: number; likeliest?: number; maximum?: number }; endpointPolicy: string; comparisons: Array<{ level: number; oracleValue: number; definitionValue: number | null; difference: number | null; tolerance: number | null; status: string; matched: boolean }>; allMatched: boolean; publicTrialData: { status: string; valueCount: number; errorCount: number } }>;
    };
    correlationContract: { status: string; pairsRequested: number; rawValues: string[]; interpretation: string; blocker: string; prohibition: string };
  };
  nextVerification: string;
  productRun?: { runId: string | null; modelHash: string | null };
  parityClaimed?: boolean;
};

type Evidence = { status: string; records: EvidenceRecord[] };
type ChartGate = {
  status: string;
  records: Array<{
    source: { workbookPath: string; workbookSha256: string };
    oracleChartEvidence: { status: string; missing: string[] };
  }>;
};

type MappingEvidence = { records: Array<{ recordId: string; workbookSha256: string; forecastReference: string; candidateAssumptionReferences: string[]; counts: { visibleMappings: number; candidateAssumptions: number; recognizedCorrelationReferences: number }; safety: { sourceWorkbookReadOnly: boolean; sourceWorkbookWritten: boolean; sourceWorkbookMacrosDisabled: boolean; externalLinksUpdated: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean } }> };
type PublicQuery = { source: { workbookPath: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean }; request: { assumptionReferences: string[]; percentiles: number[] }; assumptionData: Record<string, { diagnostics: { status: string; valueCount: number; errorCount: number } }> };
type CorrelationProbe = { status: string; recordId: string; source: { workbookSha256: string; workbookReadOnly: boolean; workbookWritten: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean }; probe: { api: string; pairsRequested: number; pairs: Array<{ left: string; right: string; status: string; value: string }>; semanticInterpretation: string; diagnostic: string }; safety: { privatePayloadRead: boolean; privatePayloadInterpreted: boolean; sourceVbaExecuted: boolean; sourceWorkbookSaved: boolean } };
type ObjectTypeProbe = {
  status: string;
  source: { workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean; sourceWorkbookWritten: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean; cbComDevKit: { version: string; sha256: string } };
  request: { assumptionReferences: string[] };
  publicSurface: { distributionTypesAssembly: { version: string; sha256: string; values: Record<string, number> } };
  assumptions: Record<string, { values: Record<string, { type: string; value: string }> }>;
  assumptionIndex2Repeats: Record<string, Array<{ values: Record<string, { type: string; value: string }> }>>;
  semanticDiagnostics: { distribution: { status: string; parameters: string }; parameters: { status: string } };
};

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function auditPromotion(record: EvidenceRecord) {
  const missingJointInput = record.productReplayMaterial.missing.length > 0;
  if (missingJointInput && (record.status !== 'blocked' || record.productRun !== undefined || record.parityClaimed === true)) {
    throw new Error('公开逐试验/联合相关/RNG 合同未闭合时必须 blocked，不得创建产品谱系或 parity。');
  }
  if (!record.sourceBinding.readOnly || !record.sourceBinding.macrosDisabled || record.sourceBinding.externalLinksUpdated
    || record.readOnlyOracleRecognition.privatePayloadRead || record.readOnlyOracleRecognition.privatePayloadInterpreted
    || record.readOnlyOracleRecognition.macrosExecuted || record.readOnlyOracleRecognition.workbookWritten) {
    throw new Error('Oracle 公开输入证据必须保持只读、禁宏、不更新链接且不读取私有载荷。');
  }
  return { status: 'blocked' as const, productRunId: null };
}

function auditPublicInput(record: EvidenceRecord) {
  const distribution = record.publicInputEvidence.distributionContract;
  if (record.recordId === 'EX-INVENTORY-GFX-004') {
    const endpointsValid = distribution.comparisons.every((item) => {
      const p0 = item.comparisons.find(({ level }) => level === 0);
      const p100 = item.comparisons.find(({ level }) => level === 100);
      return item.definition.type === 'poisson' && item.definition.lambda === 100
        && p0?.oracleValue === 0 && p0.definitionValue === 0 && p0.status === 'matched'
        && p100?.oracleValue === 1.11e307 && p100.definitionValue === null && p100.status === 'oracle-tail-sentinel';
    });
    const objectType = distribution.objectTypeContract;
    if (!endpointsValid || distribution.oracleTailSentinelCount !== 52 || !objectType
      || objectType.status !== 'confirmed-public-enum-type-poisson' || objectType.observedTypeCode !== 2
      || objectType.enumMember !== 'Poisson' || objectType.enumValue !== 2
      || record.productReplayMaterial.missing.includes('Inventory 公开对象类型 ID')) {
      throw new Error('Inventory 必须由公共枚举与重复对象查询确认 Poisson=2，同时保留 P0=0、P100 Oracle 尾部哨兵合同。');
    }
  } else {
    const endpointsValid = distribution.comparisons.every((item) => {
      const p0 = item.comparisons.find(({ level }) => level === 0);
      const p100 = item.comparisons.find(({ level }) => level === 100);
      return item.definition.type === 'triangular' && p0?.oracleValue === item.definition.minimum && p0.definitionValue === item.definition.minimum
        && p100?.oracleValue === item.definition.maximum && p100.definitionValue === item.definition.maximum;
    });
    if (!endpointsValid || distribution.oracleTailSentinelCount !== 0) throw new Error('Critical Path 三角分布必须使用可见有限端点。');
  }
  const correlation = record.publicInputEvidence.correlationContract;
  if (correlation.status !== 'unresolved-public-api-returned-noncoefficient-status-values' || correlation.pairsRequested !== 3
    || correlation.rawValues.length !== 3 || correlation.rawValues.some((value) => value !== '2')
    || !correlation.prohibition.includes('不得解释为相关系数')) {
    throw new Error('公开 correlation raw 2 不得解释为系数、零相关或独立。');
  }
  return { status: 'blocked', correlationCoefficientCount: 0 } as const;
}

function auditObjectTypeProbe(probe: ObjectTypeProbe) {
  const references = ['Model!G11', 'Model!G12'];
  const dll = probe.source.cbComDevKit;
  const assembly = probe.publicSurface.distributionTypesAssembly;
  const safe = probe.source.workbookSha256 === '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83'
    && probe.source.workbookReadOnly && probe.source.workbookMacrosDisabled && !probe.source.externalLinksUpdated
    && !probe.source.sourceWorkbookWritten && !probe.source.privatePayloadRead && !probe.source.privatePayloadInterpreted;
  const binaryBound = dll.version === '11.1.4323.0' && assembly.version === dll.version
    && dll.sha256 === '98ABF19829CA2919388AE54D01EB6FEFA05B43A57EA93465BB49FC07AE9757F7'
    && assembly.sha256 === dll.sha256;
  const observationsValid = references.every((reference) => {
    const primary = probe.assumptions[reference]?.values['2'];
    const repeats = probe.assumptionIndex2Repeats[reference];
    return primary?.type === 'System.Int32' && primary.value === '2' && repeats?.length === 2
      && repeats.every(({ values }) => values['2']?.type === 'System.Int32' && values['2']?.value === '2');
  });
  if (!safe || !binaryBound || probe.publicSurface.distributionTypesAssembly.values.Poisson !== 2
    || probe.request.assumptionReferences.join('|') !== references.join('|') || !observationsValid
    || probe.semanticDiagnostics.distribution.status !== 'confirmed-public-enum-type-poisson'
    || probe.semanticDiagnostics.distribution.parameters !== 'unresolved'
    || probe.semanticDiagnostics.parameters.status !== 'unresolved') {
    throw new Error('Inventory 公共 Poisson 类型证据的来源、安全、DevKit 枚举、引用或重复观测不一致。');
  }
  return { type: 'poisson', typeCode: 2, parameters: 'unresolved', rng: 'unresolved' } as const;
}

describe('Inventory / Critical Path Oracle 只读输入与黄金门禁', () => {
  it('真实工作簿存在且证据绑定文件哈希、只读和固定公开运行配置', () => {
    const evidence = load<Evidence>(evidencePath);
    expect(evidence.status).toBe('blocked');
    expect(evidence.records).toHaveLength(2);

    const expected = new Map([
      ['EX-INVENTORY-GFX-004', {
        workbook: 'Inventory System.xlsx',
        hash: '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83',
        forecast: 'Model!P6',
      }],
      ['EX-CRITICAL-PATH-GFX-004', {
        workbook: 'Critical Path.xlsx',
        hash: 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04',
        forecast: 'Model!U4',
      }],
    ]);

    for (const record of evidence.records) {
      const expectedRecord = expected.get(record.recordId);
      expect(expectedRecord).toBeDefined();
      if (!expectedRecord) continue;
      const workbookPath = `${examplesRoot}\\${expectedRecord.workbook}`;
      expect(existsSync(workbookPath)).toBe(true);
      if (!existsSync(workbookPath)) continue;
      expect(sha256(workbookPath)).toBe(expectedRecord.hash);
      expect(record.sourceBinding).toMatchObject({
        workbookPath,
        workbookSha256: expectedRecord.hash,
        referenceWorkbookSha256: expectedRecord.hash,
        hashMatchesReference: true,
        readOnly: true,
        macrosDisabled: true,
        externalLinksUpdated: false,
      });
      expect(record.referenceRun).toMatchObject({
        forecast: { reference: expectedRecord.forecast },
        trials: 1000,
        seed: 999,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      });
    }
  });

  it('可见公式缓存值与自主重算一致，但不把公式重算误标为随机分析对标', () => {
    const evidence = load<Evidence>(evidencePath);
    expect(evidence.records.map((record) => record.visibleFormulaContract.reference)).toEqual(['Model!P6', 'Model!U4']);
    expect(evidence.records.map((record) => record.visibleFormulaContract.formula)).toEqual(['=SUM(P11:P62)', '=IF(T4<0.0001,1,0)']);
    for (const record of evidence.records) {
      expect(record.visibleFormulaContract.recalculatedValue).toBe(record.visibleFormulaContract.cachedValue);
      expect(record.visibleFormulaContract.recalculationDiagnostics).toEqual([]);
      expect(record.productReplayMaterial.status).toBe('not-executable');
    }
  });

  it('私有 CB_DATA_/CB_* 仅记录隔离识别计数，不读取、不解释、不执行或写回', () => {
    const evidence = load<Evidence>(evidencePath);
    for (const record of evidence.records) {
      expect(record.readOnlyOracleRecognition).toMatchObject({
        privatePayloadRead: false,
        privatePayloadInterpreted: false,
        macrosExecuted: false,
        workbookWritten: false,
      });
      expect(record.readOnlyOracleRecognition.privateDataBlockCount).toBeGreaterThan(0);
      expect(record.productReplayMaterial.prohibition).toMatch(/CB_DATA_|CB_.*私有|VBA/);
    }
  });

  it('Inventory/Critical Path 缺少公开逐试验输入、分布参数、相关性/RNG 合同时保持不可执行', () => {
    const evidence = load<Evidence>(evidencePath);
    for (const record of evidence.records) {
      expect(record.status).toBe('blocked');
      expect(record.productReplayMaterial.missing).toEqual(expect.arrayContaining([
        '逐试验输入数据流',
        '相关性系数/分组/顺序合同',
        'Oracle 随机数生成器与抽样顺序合同',
      ]));
      expect(record.productReplayMaterial.missing).not.toContain('Inventory 公开对象类型 ID');
      expect(record.productReplayMaterial.missing).not.toContain('各假设的分布类型与参数合同');
      expect(record.nextVerification).toMatch(/真实 runId|相关性|抽样合同|逐试验/);
      expect(record.productRun).toBeUndefined();
      expect(record.parityClaimed).not.toBe(true);
      expect(auditPromotion(record)).toEqual({ status: 'blocked', productRunId: null });
    }
  });

  it('绑定 55/52/corr1 与 41/20/corr100 的可见映射、精确引用和安全边界', () => {
    const mapping = load<MappingEvidence>(mappingsPath);
    const expected = new Map([
      ['EX-INVENTORY-GFX-004', { hash: '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83', forecast: 'Model!P6', refs: Array.from({ length: 52 }, (_, index) => `Model!G${index + 11}`), counts: { visibleMappings: 55, candidateAssumptions: 52, recognizedCorrelationReferences: 1 } }],
      ['EX-CRITICAL-PATH-GFX-004', { hash: 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04', forecast: 'Model!U4', refs: Array.from({ length: 20 }, (_, index) => `Model!N${index + 4}`), counts: { visibleMappings: 41, candidateAssumptions: 20, recognizedCorrelationReferences: 100 } }],
    ]);
    for (const record of mapping.records) {
      const contract = expected.get(record.recordId)!;
      expect(record).toMatchObject({ workbookSha256: contract.hash, forecastReference: contract.forecast, counts: contract.counts });
      expect(new Set(record.candidateAssumptionReferences)).toEqual(new Set(contract.refs));
      expect(record.safety).toEqual({ sourceWorkbookReadOnly: true, sourceWorkbookWritten: false, sourceWorkbookMacrosDisabled: true, externalLinksUpdated: false, privatePayloadRead: false, privatePayloadInterpreted: false });
    }
  });

  it('Inventory 公共枚举与 G11/G12 重复查询确认 Poisson=2，但参数与 RNG 仍未解决', () => {
    const inventory = load<Evidence>(evidencePath).records.find(({ recordId }) => recordId === 'EX-INVENTORY-GFX-004')!;
    const query = load<PublicQuery>('artifacts/crystal-ball-public-assumption-query-inventory.json');
    const objectTypeProbe = load<ObjectTypeProbe>(inventoryObjectTypePath);
    const distribution = inventory.publicInputEvidence.distributionContract;
    expect(distribution).toMatchObject({ status: 'confirmed-public-poisson-type-visible-lambda-by-percentiles', assumptionCount: 52, matchedComparisonCount: 572, ordinaryMatchedComparisonCount: 520, oracleTailSentinelCount: 52, objectTypeContract: { status: 'confirmed-public-enum-type-poisson', evidence: inventoryObjectTypePath, observedTypeCode: 2, enumMember: 'Poisson', enumValue: 2, representativeReferences: ['Model!G11', 'Model!G12'], repeatCountPerReference: 2, parameterSemantics: expect.stringContaining('not-directly-exposed'), rngContract: 'unresolved' } });
    expect(auditObjectTypeProbe(objectTypeProbe)).toEqual({ type: 'poisson', typeCode: 2, parameters: 'unresolved', rng: 'unresolved' });
    expect(new Set(distribution.comparisons.map(({ reference }) => reference))).toEqual(new Set(Array.from({ length: 52 }, (_, index) => `Model!G${index + 11}`)));
    expect(query.source).toMatchObject({ workbookPath: inventory.sourceBinding.workbookPath, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
    expect(new Set(query.request.assumptionReferences)).toEqual(new Set(Array.from({ length: 52 }, (_, index) => `Model!G${index + 11}`)));
    expect(query.request.percentiles).toEqual([0, 1, 5, 10, 25, 50, 75, 90, 95, 99, 100]);
    expect(Object.values(query.assumptionData)).toHaveLength(52);
    expect(Object.values(query.assumptionData).every(({ diagnostics }) => diagnostics.status === 'unavailable' && diagnostics.valueCount === 0 && diagnostics.errorCount === 1)).toBe(true);
    expect(distribution.comparisons.every(({ definition, comparisons, allMatched, publicTrialData }) => definition.type === 'poisson' && definition.lambda === 100 && comparisons.length === 11 && allMatched && publicTrialData.status === 'unavailable' && publicTrialData.valueCount === 0 && publicTrialData.errorCount === 1)).toBe(true);
    expect(auditPublicInput(inventory)).toEqual({ status: 'blocked', correlationCoefficientCount: 0 });
    const wrongSentinel = structuredClone(inventory);
    wrongSentinel.publicInputEvidence.distributionContract.comparisons[0]!.comparisons.find(({ level }) => level === 100)!.status = 'matched';
    expect(() => auditPublicInput(wrongSentinel)).toThrow(/P100.*Oracle 尾部哨兵/);
    for (const mutate of [
      (probe: ObjectTypeProbe) => { probe.publicSurface.distributionTypesAssembly.values.Poisson = 3; },
      (probe: ObjectTypeProbe) => { probe.assumptions['Model!G11']!.values['2']!.value = '1'; },
      (probe: ObjectTypeProbe) => { probe.assumptionIndex2Repeats['Model!G12']!.pop(); },
      (probe: ObjectTypeProbe) => { probe.request.assumptionReferences[0] = 'Model!G13'; },
      (probe: ObjectTypeProbe) => { probe.source.cbComDevKit.sha256 = '0'.repeat(64); },
      (probe: ObjectTypeProbe) => { probe.source.privatePayloadRead = true; },
    ]) {
      const tampered = structuredClone(objectTypeProbe);
      mutate(tampered);
      expect(() => auditObjectTypeProbe(tampered)).toThrow(/来源、安全、DevKit 枚举、引用或重复观测/);
    }
  });

  it('Critical Path 20 个可见 H/N/L 三角定义 220/220 匹配且端点严格有限', () => {
    const critical = load<Evidence>(evidencePath).records.find(({ recordId }) => recordId === 'EX-CRITICAL-PATH-GFX-004')!;
    const query = load<PublicQuery>('artifacts/crystal-ball-public-assumption-query-critical-path.json');
    const distribution = critical.publicInputEvidence.distributionContract;
    expect(distribution).toMatchObject({ status: 'confirmed-visible-triangular-by-public-percentiles', assumptionCount: 20, matchedComparisonCount: 220, ordinaryMatchedComparisonCount: 220, oracleTailSentinelCount: 0 });
    expect(new Set(distribution.comparisons.map(({ reference }) => reference))).toEqual(new Set(Array.from({ length: 20 }, (_, index) => `Model!N${index + 4}`)));
    expect(query.source).toMatchObject({ workbookPath: critical.sourceBinding.workbookPath, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
    expect(new Set(query.request.assumptionReferences)).toEqual(new Set(Array.from({ length: 20 }, (_, index) => `Model!N${index + 4}`)));
    expect(query.request.percentiles).toEqual([0, 1, 5, 10, 25, 50, 75, 90, 95, 99, 100]);
    expect(Object.values(query.assumptionData)).toHaveLength(20);
    expect(Object.values(query.assumptionData).every(({ diagnostics }) => diagnostics.status === 'unavailable' && diagnostics.valueCount === 0 && diagnostics.errorCount === 1)).toBe(true);
    expect(distribution.comparisons.every(({ definition, comparisons, allMatched, publicTrialData }) => definition.type === 'triangular' && [definition.minimum, definition.likeliest, definition.maximum].every(Number.isFinite) && comparisons.length === 11 && allMatched && publicTrialData.status === 'unavailable' && publicTrialData.valueCount === 0 && publicTrialData.errorCount === 1)).toBe(true);
    expect(auditPublicInput(critical)).toEqual({ status: 'blocked', correlationCoefficientCount: 0 });
    const wrongEndpoint = structuredClone(critical);
    wrongEndpoint.publicInputEvidence.distributionContract.comparisons[0]!.comparisons.find(({ level }) => level === 0)!.definitionValue! += 0.001;
    expect(() => auditPublicInput(wrongEndpoint)).toThrow(/可见有限端点/);
  });

  it('两份有界 correlation probe 各 3 对 raw string 2，不得解释为系数或独立', () => {
    for (const [recordId, file] of [
      ['EX-INVENTORY-GFX-004', 'artifacts/crystal-ball-public-correlation-inventory.json'],
      ['EX-CRITICAL-PATH-GFX-004', 'artifacts/crystal-ball-public-correlation-critical-path.json'],
    ] as const) {
      const probe = load<CorrelationProbe>(file);
      expect(probe).toMatchObject({ status: 'blocked', recordId, source: { workbookReadOnly: true, workbookWritten: false, workbookMacrosDisabled: true, externalLinksUpdated: false }, probe: { api: 'GetCorrelationByRef', pairsRequested: 3, semanticInterpretation: 'unavailable' }, safety: { privatePayloadRead: false, privatePayloadInterpreted: false, sourceVbaExecuted: false, sourceWorkbookSaved: false } });
      expect(probe.probe.pairs).toHaveLength(3);
      const record = load<Evidence>(evidencePath).records.find((item) => item.recordId === recordId)!;
      expect(probe.source.workbookSha256).toBe(record.sourceBinding.workbookSha256);
      expect(probe.probe.pairs.every(({ status, value }) => status === 'raw-value' && value === '2')).toBe(true);
      expect(probe.probe.diagnostic).toMatch(/未将其解释为系数、状态、组或顺序/);
      const reinterpretation = structuredClone(record);
      reinterpretation.publicInputEvidence.correlationContract.rawValues[0] = '0';
      expect(() => auditPublicInput(reinterpretation)).toThrow(/不得解释为系数、零相关或独立/);
    }
  });

  it('状态篡改、伪产品谱系或安全属性回退必须失败闭合', () => {
    const [inventory] = load<Evidence>(evidencePath).records;
    expect(inventory).toBeDefined();
    const promoted = { ...structuredClone(inventory!), status: 'captured' };
    expect(() => auditPromotion(promoted)).toThrow(/blocked.*不得创建产品谱系/);
    const fakeRun = { ...structuredClone(inventory!), productRun: { runId: 'simulation-0123456789abcdef-0001', modelHash: 'fnv1a64:0123456789abcdef' } };
    expect(() => auditPromotion(fakeRun)).toThrow(/不得创建产品谱系/);
    const parity = { ...structuredClone(inventory!), parityClaimed: true };
    expect(() => auditPromotion(parity)).toThrow(/parity/);
    const unsafe = structuredClone(inventory!);
    unsafe.readOnlyOracleRecognition.privatePayloadRead = true;
    expect(() => auditPromotion(unsafe)).toThrow(/不读取私有载荷/);
  });

  it('官方 native Chart 证据 available，但产品输入/RNG/browser parity 仍隔离', () => {
    const gate = load<ChartGate>(chartGatePath);
    expect(gate.status).toBe('待复验');
    for (const expected of [
      ['Inventory System.xlsx', '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83'],
      ['Critical Path.xlsx', 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04'],
    ]) {
      const workbookPath = `${examplesRoot}\\${expected[0]}`;
      const record = gate.records.find((candidate) => candidate.source.workbookPath === workbookPath);
      expect(record).toBeDefined();
      expect(record?.source.workbookSha256).toBe(expected[1]);
      expect(record?.oracleChartEvidence).toMatchObject({
        status: 'available',
        missing: [],
      });
    }
  });
});
