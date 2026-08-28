import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Sales Projection.xlsx';
const referencePath = 'artifacts/crystal-ball-reference-sales-projection.json';
const repeatPath = 'artifacts/crystal-ball-reference-sales-projection-repeat.json';
const inventoryPath = 'artifacts/sales-projection-input-inventory.json';
const inputContractPath = 'artifacts/sales-projection-input-contract-investigation.json';
const gfxEvidencePath = 'artifacts/sales-projection-output-sequence-gfx-evidence.json';
const productComparisonPath = 'artifacts/sales-projection-product-comparison.json';
const defaultOutputPath = 'artifacts/sales-projection-readonly-evidence.json';

type JsonObject = Record<string, unknown>;

type ReferenceEvidence = {
  schemaVersion?: string;
  evidenceId?: string;
  captureRole?: 'baseline' | 'repeat';
  repeatOf?: string | null;
  capturedAt?: string;
  source?: {
    product?: string;
    crystalBallVersion?: string;
    excelVersion?: string;
    officeVersion?: string;
    workbookPath?: string;
    workbookSha256?: string;
    workbookReadOnly?: boolean;
    workbookMacrosDisabled?: boolean;
    externalLinksUpdated?: boolean;
  };
  forecast?: { reference?: string; worksheet?: string; cell?: string; name?: string; units?: string };
  runConfiguration?: {
    trials?: number;
    seed?: number;
    useSameRandomNumbers?: boolean;
    samplingMethod?: string;
  };
  statistics?: Record<string, number | string>;
  percentileDirection?: string;
  percentiles?: Array<{ level: number; value: number }>;
  trialValues?: number[];
  execution?: { completedTrials?: number };
};

type InputInventory = {
  schemaVersion?: string;
  source?: JsonObject;
  forecastTarget?: JsonObject;
  visibleParameterRows?: Array<JsonObject>;
  privateStructure?: JsonObject;
};

type InputContract = {
  status?: string;
  scope?: JsonObject;
  confirmedReferenceContract?: JsonObject;
  partialInputContract?: JsonObject;
  formulaContract?: JsonObject;
  publicTrialInputAccess?: JsonObject;
  unresolvedSamplingContract?: JsonObject;
  productReplayMaterial?: JsonObject;
  blockers?: unknown[];
  nextVerification?: JsonObject;
};

type GfxEvidence = {
  status?: string;
  source?: JsonObject;
  interpretation?: JsonObject;
  statistics?: JsonObject;
  percentiles?: JsonObject;
  snapshots?: Array<JsonObject>;
  safety?: JsonObject;
  blockers?: unknown[];
};

type ProductComparison = {
  status?: string;
  oracleReference?: JsonObject;
  productRun?: JsonObject;
  derivedPublicContract?: JsonObject;
  differences?: JsonObject;
  diagnostics?: unknown[];
  nextAction?: string;
};

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function readJson<T>(path: string): T {
  requireCondition(existsSync(path), `Missing required evidence: ${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameNumber(left: unknown, right: unknown) {
  return typeof left === 'number' && typeof right === 'number' && Object.is(left, right);
}

function visibleFormulaAudit(workbook: ReturnType<typeof importXlsxForCompatibilityValidation>) {
  const formulas = Object.entries(workbook.sheetCells).flatMap(([sheet, cells]) => Object.entries(cells)
    .filter(([, cell]) => typeof cell.formula === 'string' && cell.formula.startsWith('='))
    .map(([address, cell]) => ({ sheet, address, formula: cell.formula!, cachedValue: cell.value })));
  const recalculated = recalculateWorkbookCells(workbook.sheetCells, {
    definedNames: workbook.definedNames,
    preserveValuesOnEvaluationError: true,
  });
  const records = formulas.map((formula) => {
    const recalculatedCell = recalculated.sheetCells[formula.sheet]?.[formula.address];
    const recalculatedValue = recalculatedCell?.value;
    const matched = sameNumber(formula.cachedValue, recalculatedValue);
    return {
      reference: `${formula.sheet}!${formula.address}`,
      formula: formula.formula,
      cachedValue: formula.cachedValue,
      recalculatedValue,
      matched,
    };
  });
  return {
    formulaCount: records.length,
    formulaRecalculatedCount: records.filter((record) => record.recalculatedValue !== undefined).length,
    formulaMatchedCount: records.filter((record) => record.matched).length,
    formulaMismatchCount: records.filter((record) => !record.matched).length,
    diagnostics: recalculated.diagnostics,
    target: {
      reference: 'Model!F15',
      formula: workbook.sheetCells.Model?.F15?.formula ?? null,
      cachedValue: workbook.sheetCells.Model?.F15?.value ?? null,
      recalculatedValue: recalculated.sheetCells.Model?.F15?.value ?? null,
      matched: sameNumber(workbook.sheetCells.Model?.F15?.value, recalculated.sheetCells.Model?.F15?.value),
    },
    records,
  };
}

function trialSequenceComparison(reference: ReferenceEvidence, repeat: ReferenceEvidence) {
  const referenceTrials = reference.trialValues ?? [];
  const repeatTrials = repeat.trialValues ?? [];
  const trialValuesIdentical = referenceTrials.length === repeatTrials.length
    && referenceTrials.every((value, index) => Object.is(value, repeatTrials[index]));
  return {
    status: trialValuesIdentical ? 'matched' : 'mismatch',
    trialCount: referenceTrials.length,
    repeatTrialCount: repeatTrials.length,
    trialValuesIdentical,
    statisticsIdentical: sameJson(reference.statistics, repeat.statistics),
    percentilesIdentical: sameJson(reference.percentiles, repeat.percentiles),
    runConfigurationIdentical: sameJson(reference.runConfiguration, repeat.runConfiguration),
    baselineCapturedAt: reference.capturedAt ?? null,
    repeatCapturedAt: repeat.capturedAt ?? null,
  };
}

function snapshotSummary(snapshot: JsonObject) {
  const display = snapshot.display as JsonObject | undefined;
  const directionContract = snapshot.directionContract as JsonObject | undefined;
  return {
    view: snapshot.view ?? null,
    path: snapshot.path ?? null,
    sha256: snapshot.sha256 ?? null,
    binCount: Array.isArray(snapshot.bins) ? snapshot.bins.length : null,
    display: display ? {
      totalCount: display.totalCount ?? null,
      displayedCount: display.displayedCount ?? null,
      belowRangeCount: display.belowRangeCount ?? null,
      aboveRangeCount: display.aboveRangeCount ?? null,
      requestedBins: display.requestedBins ?? null,
      actualBins: display.actualBins ?? null,
    } : null,
    directionContract: directionContract ? {
      monotonic: directionContract.monotonic ?? null,
      complementMaximumDifference: directionContract.complementMaximumDifference ?? null,
    } : null,
  };
}

function main() {
  const reference = readJson<ReferenceEvidence>(referencePath);
  const repeat = readJson<ReferenceEvidence>(repeatPath);
  const inventory = readJson<InputInventory>(inventoryPath);
  const inputContract = readJson<InputContract>(inputContractPath);
  const gfxEvidence = readJson<GfxEvidence>(gfxEvidencePath);
  const productComparison = readJson<ProductComparison>(productComparisonPath);
  requireCondition(existsSync(workbookPath), `Missing Oracle workbook: ${workbookPath}`);

  const workbookBytes = new Uint8Array(readFileSync(workbookPath));
  const liveWorkbookSha256 = sha256(workbookBytes);
  const workbook = importXlsxForCompatibilityValidation(workbookBytes);
  const formulaAudit = visibleFormulaAudit(workbook);
  const referenceSource = reference.source ?? {};
  const referenceRun = reference.runConfiguration ?? {};
  const trialComparison = trialSequenceComparison(reference, repeat);
  const visibleRows = inventory.visibleParameterRows ?? [];
  const sourceHashMatches = liveWorkbookSha256 === String(referenceSource.workbookSha256 ?? '').toUpperCase()
    && liveWorkbookSha256 === String(inventory.source?.workbookSha256 ?? '').toUpperCase();

  requireCondition(sourceHashMatches, 'Live Sales Projection workbook hash differs from the existing evidence.');
  requireCondition(reference.forecast?.reference === 'Model!F15', 'Reference evidence must target Model!F15.');
  requireCondition(reference.captureRole === 'baseline', 'Canonical reference evidence must declare captureRole=baseline.');
  requireCondition(reference.repeatOf == null, 'Canonical baseline evidence must not declare repeatOf.');
  requireCondition(repeat.captureRole === 'repeat', 'Repeat evidence must declare captureRole=repeat.');
  requireCondition(repeat.repeatOf === reference.evidenceId, 'Repeat evidence must reference the canonical baseline evidenceId.');
  requireCondition(referenceRun.trials === 1000 && (reference.trialValues ?? []).length === 1000, 'Reference evidence must contain 1000 trials.');
  requireCondition(trialComparison.status === 'matched', 'Baseline/repeat public output sequences differ.');
  requireCondition(formulaAudit.formulaMismatchCount === 0 && formulaAudit.diagnostics.length === 0, 'Visible formula audit is not clean.');
  requireCondition(visibleRows.length === 12, 'Sales Projection visible input inventory must contain 12 parameter rows.');

  const output = {
    schemaVersion: '1.0.0',
    evidenceType: 'sales-projection-readonly-evidence',
    generatedAt: new Date().toISOString(),
    status: 'blocked' as const,
    scope: {
      queueId: 'Q-002',
      recordIds: ['EX-SALES-PROJECTION-GFX-001', 'EX-SALES-PROJECTION-GFX-002', 'EX-SALES-PROJECTION-GFX-003'],
      relatedFunctionIds: ['GFX-001', 'GFX-002', 'GFX-003'],
      workbookPath,
      sourceWorkbookReadOnly: referenceSource.workbookReadOnly === true,
      sourceWorkbookMacrosDisabled: referenceSource.workbookMacrosDisabled === true,
      sourceWorkbookWritten: false,
      macrosExecuted: false,
      externalLinksUpdated: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
      privateStructurePolicy: 'CB_DATA_、CB_*、CBCR_* 私有载荷仅保留既有结构性边界，不读取、解码或解释。',
    },
    sourceBinding: {
      product: referenceSource.product ?? 'Oracle Crystal Ball',
      crystalBallVersion: referenceSource.crystalBallVersion ?? null,
      workbookPath,
      workbookSha256: liveWorkbookSha256,
      referenceWorkbookSha256: referenceSource.workbookSha256 ?? null,
      fileSizeBytes: workbookBytes.byteLength,
      hashMatchesReference: sourceHashMatches,
      visibleSheets: workbook.sheets,
      activeSheet: workbook.activeSheet,
      excludedPrivateSheet: 'CB_DATA_',
      importerWarnings: workbook.warnings,
    },
    visibleModelContract: {
      forecast: reference.forecast,
      target: formulaAudit.target,
      inputInventory: inventoryPath,
      visibleParameterRows: visibleRows,
      formulaAudit: {
        formulaCount: formulaAudit.formulaCount,
        formulaRecalculatedCount: formulaAudit.formulaRecalculatedCount,
        formulaMatchedCount: formulaAudit.formulaMatchedCount,
        formulaMismatchCount: formulaAudit.formulaMismatchCount,
        diagnostics: formulaAudit.diagnostics,
      },
    },
    oracleReferenceRun: {
      evidence: referencePath,
      repeatEvidence: repeatPath,
      evidenceId: reference.evidenceId ?? null,
      captureRole: reference.captureRole ?? null,
      repeatOf: reference.repeatOf ?? null,
      repeatCaptureRole: repeat.captureRole ?? null,
      repeatReference: repeat.repeatOf ?? null,
      forecast: reference.forecast,
      runConfiguration: reference.runConfiguration,
      statistics: reference.statistics,
      percentiles: reference.percentiles,
      trialValueCount: reference.trialValues?.length ?? 0,
      repeatability: trialComparison,
    },
    inputBoundary: {
      evidence: inputContractPath,
      status: inputContract.status ?? 'blocked',
      confirmedReferenceContract: inputContract.confirmedReferenceContract ?? null,
      partialInputContract: inputContract.partialInputContract ?? null,
      formulaContract: inputContract.formulaContract ?? null,
      publicTrialInputAccess: inputContract.publicTrialInputAccess ?? null,
      unresolvedSamplingContract: inputContract.unresolvedSamplingContract ?? null,
    },
    derivedOutputAndGfxEvidence: {
      evidence: gfxEvidencePath,
      status: gfxEvidence.status ?? null,
      source: gfxEvidence.source ?? null,
      interpretation: gfxEvidence.interpretation ?? null,
      statistics: gfxEvidence.statistics ?? null,
      percentiles: gfxEvidence.percentiles ?? null,
      snapshots: (gfxEvidence.snapshots ?? []).map(snapshotSummary),
      safety: gfxEvidence.safety ?? null,
      nonGoldPolicy: '公开 GetForeData 输出序列派生的统计、分箱、CDF 与 SVG 仅是产品语义证据，不是 Oracle Chart Bins 或 Oracle SVG 黄金。',
    },
    productComparison: {
      evidence: productComparisonPath,
      status: productComparison.status ?? 'blocked',
      oracleReference: productComparison.oracleReference ?? null,
      productRun: productComparison.productRun ?? null,
      derivedPublicContract: productComparison.derivedPublicContract ?? null,
      differences: productComparison.differences ?? null,
    },
    blockers: [
      {
        id: 'Q002-INPUT-003',
        severity: 'high',
        category: 'INPUT',
        evidence: '公开 GetAssumData 对 12 个 Model!D4:D15 假设均返回 0 个值和 1 个 unavailable 错误；逐试验输入流不可用。',
        source: inputContractPath,
      },
      {
        id: 'Q002-INPUT-004',
        severity: 'high',
        category: 'INPUT',
        evidence: '相关性系数、分组与顺序合同未从私有 CBCR 结构推断；可见边际 Normal 定义匹配不足以重放联合输入。',
        source: inputContractPath,
      },
      {
        id: 'Q002-RNG-001',
        severity: 'high',
        category: 'ALG/STAT',
        evidence: 'Oracle RNG、seed expansion、draw order 与分布变换合同仍未通过支持的公开证据取得。',
        source: inputContractPath,
      },
      {
        id: 'Q002-GFX-001',
        severity: 'medium',
        category: 'GFX',
        evidence: 'Oracle Chart Bins 配置/逐箱黄金与 Oracle SVG/快照黄金未采集；现有 SVG 明确标记为非-gold 派生证据。',
        source: gfxEvidencePath,
      },
      {
        id: 'Q002-RUN-001',
        severity: 'high',
        category: 'LINEAGE',
        evidence: '缺少公开输入与抽样合同，因此产品真实 runId/modelHash 保持 null，不得宣称模型重算 parity。',
        source: productComparisonPath,
      },
    ],
    acceptance: {
      status: 'blocked',
      acceptedEvidence: [
        '源工作簿 SHA-256、文件大小与 Oracle 版本绑定',
        '可见 Model!F15 公式及全部可见公式自主重算匹配',
        'Oracle baseline/repeat 的 1000 条 Forecast 输出、统计与百分位完全一致',
        '12 个可见边际 Normal 定义与 GetAssumPercent 匹配',
        '派生 GFX 分箱/CDF 语义快照带有明确非-gold 标识',
      ],
      prohibitedClaims: [
        'Oracle 逐试验假设输入已取得',
        'Oracle RNG/相关性合同已确认',
        '产品已生成同配置真实 runId/modelHash 并完成模型 parity',
        '派生 SVG 或分箱是 Oracle Chart Bins/SVG 黄金',
      ],
    },
    nextVerification: {
      requiredEvidence: '取得官方支持的 Model!D4:D15 逐试验输入、相关性配置与抽样/RNG 合同，或官方 Chart Bins/SVG 黄金；不得读取私有载荷补缺。',
      reproduce: 'pnpm exec tsx scripts/build-sales-projection-readonly-evidence.ts',
      requiredAfterEvidence: '同一工作簿、1000 trials、seed 999、Monte Carlo、same random numbers 下完成两次产品真实 runId 复验，再比较逐试验输出、统计与图形数据。',
    },
  };

  const outputPath = argumentValue('--output', defaultOutputPath);
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, workbookSha256: liveWorkbookSha256, formulaCount: formulaAudit.formulaCount, trialValuesIdentical: trialComparison.trialValuesIdentical })}\n`);
}

main();
