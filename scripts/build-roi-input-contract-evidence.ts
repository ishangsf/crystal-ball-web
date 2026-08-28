import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { inverseSample } from '../src/engine/sampling';
import type { DistributionDefinition } from '../src/engine/types';
import { expandDefinedNamesInFormula, extractFormulaDependencies, normalizeCellAddress, recalculateWorkbookCells } from '../src/model/formulaEngine';
import { recognizeOracleCbWorkbook, type OracleCbRecognitionReport } from '../src/import/oracleCbReader';
import { importXlsxForCompatibilityValidation, type StandardXlsxWorkbook } from '../src/io/standardXlsx';
import type { CellData, WorkbookDefinedName } from '../src/types';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Return on Investment.xlsx';
const referencePath = 'artifacts/crystal-ball-reference-roi-irr.json';
const publicQueryPath = 'artifacts/crystal-ball-public-assumption-query-roi.json';
const publicCorrelationPath = 'artifacts/crystal-ball-public-correlation-roi.json';
const defaultOutputPath = 'artifacts/roi-input-contract-investigation.json';
const targetReference = 'ROI Model!D15';
const expectedTargetFormula = '=IF(ISERROR(IRR(C53:H53))=TRUE,"N/A",IRR(C53:H53))';

type ReferenceEvidence = {
  evidenceId?: string;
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
    latinHypercubeSampleSize?: number | null;
    precisionControl?: boolean;
    workbookUserMacros?: boolean;
    forecastWindowsHidden?: boolean;
  };
  statistics?: Record<string, number | string>;
  percentileDirection?: string;
};

type PublicQuery = {
  source?: {
    workbookPath?: string;
    workbookReadOnly?: boolean;
    workbookMacrosDisabled?: boolean;
    externalLinksUpdated?: boolean;
  };
  request?: {
    assumptionReferences?: string[];
    forecastReference?: string;
    percentiles?: number[];
    trials?: number;
    seed?: number;
    dataCount?: number;
  };
  run?: { status?: string; completedTrials?: number; samplingMethod?: string; useSameRandomNumbers?: boolean };
  assumptionPercentiles?: Record<string, { values?: Record<string, string | number | null>; diagnostics?: { status?: string; valueCount?: number; errorCount?: number } }>;
  assumptionData?: Record<string, { diagnostics?: { status?: string; valueCount?: number; errorCount?: number } }>;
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
    enumeration?: Array<{ assumption1?: unknown; assumption2?: unknown; correlation?: unknown; result?: { raw?: number | null }; error?: string | null }>;
  };
  interpretation?: { rawValuesOnly?: boolean; correlationSemanticsClaimed?: boolean; message?: string };
};

type Dependency = { key: string; sheet: string; address: string; reference: string };

type FormulaRecord = {
  sheet: string;
  address: string;
  reference: string;
  formula: string;
  expandedFormula: string | null;
  dependencies: Dependency[];
  parseError: string | null;
};

type CellRecord = CellData & { address: string; sheet: string };

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function readJson<T>(path: string): T {
  if (!existsSync(path)) throw new Error(`Missing required evidence: ${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function numericValue(value: string | number | null | undefined) {
  const result = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(result) ? result : null;
}

function comparisonTolerance(left: number, right: number) {
  return Math.max(1e-9, Math.max(Math.abs(left), Math.abs(right), 1) * 1e-12);
}

function cellKey(sheet: string, address: string) {
  return `${sheet}\u0000${address}`;
}

function displayReference(sheet: string, address: string) {
  return `${sheet}!${address}`;
}

function parseDependency(raw: string, currentSheet: string): Dependency | null {
  const qualified = /^(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.\\]*))!([A-Z]{1,3}\$?\d+)$/i.exec(raw.trim());
  const sheet = qualified?.[1]?.replace(/''/g, "'") ?? qualified?.[2] ?? currentSheet;
  const address = normalizeCellAddress(qualified?.[3] ?? raw);
  if (!address) return null;
  return { key: cellKey(sheet, address), sheet, address, reference: displayReference(sheet, address) };
}

function formulaRecords(workbook: StandardXlsxWorkbook) {
  const records = new Map<string, FormulaRecord>();
  for (const [sheet, cells] of Object.entries(workbook.sheetCells)) {
    for (const [address, cell] of Object.entries(cells)) {
      if (!cell.formula) continue;
      const reference = displayReference(sheet, address);
      let expandedFormula: string | null = null;
      let dependencies: Dependency[] = [];
      let parseError: string | null = null;
      try {
        expandedFormula = expandDefinedNamesInFormula(cell.formula, sheet, workbook.definedNames);
        dependencies = extractFormulaDependencies(expandedFormula)
          .map((raw) => parseDependency(raw, sheet))
          .filter((item): item is Dependency => item !== null);
      } catch (error) {
        parseError = error instanceof Error ? error.message : String(error);
      }
      records.set(cellKey(sheet, address), {
        sheet,
        address,
        reference,
        formula: cell.formula,
        expandedFormula,
        dependencies,
        parseError,
      });
    }
  }
  return records;
}

function cellAt(workbook: StandardXlsxWorkbook, reference: string): CellRecord | null {
  const match = /^(.*)!([A-Z]{1,3}\d+)$/i.exec(reference);
  if (!match) return null;
  const sheet = match[1]!;
  const address = normalizeCellAddress(match[2]!);
  if (!address) return null;
  const cell = workbook.sheetCells[sheet]?.[address];
  return cell ? { ...cell, address, sheet } : null;
}

function dependencyClosure(workbook: StandardXlsxWorkbook, records: Map<string, FormulaRecord>, target: string) {
  const targetCell = cellAt(workbook, target);
  requireCondition(targetCell, `Target cell is missing: ${target}`);
  const targetKey = cellKey(targetCell.sheet, targetCell.address);
  const visited = new Set<string>();
  const stack = [targetKey];
  const formulas: FormulaRecord[] = [];
  const inputLeaves: CellRecord[] = [];
  const unresolved: string[] = [];
  while (stack.length) {
    const key = stack.pop()!;
    if (visited.has(key)) continue;
    visited.add(key);
    const separator = key.indexOf('\u0000');
    const sheet = key.slice(0, separator);
    const address = key.slice(separator + 1);
    const cell = workbook.sheetCells[sheet]?.[address];
    if (!cell) {
      unresolved.push(displayReference(sheet, address));
      continue;
    }
    const record = records.get(key);
    if (!record) {
      inputLeaves.push({ ...cell, address, sheet });
      continue;
    }
    formulas.push(record);
    record.dependencies.forEach((dependency) => stack.push(dependency.key));
    if (record.parseError) unresolved.push(record.reference);
  }
  formulas.sort((left, right) => left.reference.localeCompare(right.reference));
  inputLeaves.sort((left, right) => displayReference(left.sheet, left.address).localeCompare(displayReference(right.sheet, right.address)));
  return {
    target: target,
    visitedReferenceCount: visited.size,
    formulas,
    inputLeaves,
    unresolved: [...new Set(unresolved)].sort(),
  };
}

function valueSnapshot(cell: CellRecord | undefined) {
  if (!cell) return null;
  return { address: cell.address, value: cell.value, formula: cell.formula ?? null, styleIndex: cell.styleIndex ?? null };
}

function rowValueSnapshots(workbook: StandardXlsxWorkbook, row: number) {
  return ['D', 'E', 'F', 'G', 'H'].map((column) => valueSnapshot(cellAt(workbook, `ROI Model!${column}${row}`)!)).filter((item): item is NonNullable<typeof item> => item !== null);
}

function definedNameSnapshot(definition: WorkbookDefinedName) {
  return {
    name: definition.name,
    formula: definition.formula,
    scopeSheet: definition.scopeSheet ?? null,
    hidden: definition.hidden === true,
  };
}

function visibleInputContract(workbook: StandardXlsxWorkbook, recognition: OracleCbRecognitionReport) {
  const namedControls = ['Discrete', 'DiscountRate', 'DiscountCost', 'Tax', 'Growth', 'Year'];
  const namedDefinitions = workbook.definedNames.filter((definition) => namedControls.includes(definition.name));
  const namedControlTargets = namedDefinitions.map((definition) => definedNameSnapshot(definition));
  const scalarControls = [
    { reference: 'ROI Model!G2', label: 'Discounting convention selector (Discrete)', definedName: 'Discrete' },
    { reference: 'ROI Model!D6', label: 'Discount Rate (Cash Flow)', definedName: 'DiscountRate' },
    { reference: 'ROI Model!D7', label: 'Discount Rate (Cost)', definedName: 'DiscountCost' },
    { reference: 'ROI Model!D8', label: 'Tax Rate', definedName: 'Tax' },
    { reference: 'ROI Model!D9', label: 'Terminal Growth Rate', definedName: 'Growth' },
    { reference: 'ROI Model!H6', label: 'Valuation Year', definedName: 'Year' },
  ].map((control) => ({ ...control, cell: valueSnapshot(cellAt(workbook, control.reference)!) }));
  const groups = [
    { name: 'Revenue', outputRow: 19, minimumRow: 20, likelyRow: 21, maximumRow: 22 },
    { name: 'Cost of Revenue', outputRow: 23, minimumRow: 24, likelyRow: 25, maximumRow: 26 },
    { name: 'Operating Expenses', outputRow: 28, minimumRow: 29, likelyRow: 30, maximumRow: 31 },
    { name: 'Depreciation Expense', outputRow: 32, minimumRow: 33, likelyRow: 34, maximumRow: 35 },
    { name: 'Interest Expense', outputRow: 36, minimumRow: 37, likelyRow: 38, maximumRow: 39 },
  ].map((group) => ({
    ...group,
    outputCells: rowValueSnapshots(workbook, group.outputRow),
    parameterRows: {
      minimum: rowValueSnapshots(workbook, group.minimumRow),
      likely: rowValueSnapshots(workbook, group.likelyRow),
      maximum: rowValueSnapshots(workbook, group.maximumRow),
    },
    oracleObjectTargets: recognition.semanticMappings
      .filter((mapping) => mapping.sheet === 'ROI Model' && mapping.address.endsWith(String(group.likelyRow)))
      .map((mapping) => ({ name: mapping.objectName, reference: displayReference(mapping.sheet, mapping.address), confidence: mapping.confidence })),
    distributionContract: {
      status: 'unresolved',
      visibleDistributionText: null,
      requiresManualConfirmation: true,
      reason: 'The visible worksheet exposes minimum/most-likely/maximum rows, but no distribution label or supported public parameter contract was used to infer a distribution.',
    },
  }));
  const ordinaryInputs = [
    { label: 'Non-Cash Expenses', references: ['D44:H46'] },
    { label: 'Capital Cost', references: ['D49:H49'] },
  ];
  return { namedControlTargets, scalarControls, groups, ordinaryInputs };
}

function mappingCoverage(workbook: StandardXlsxWorkbook, recognition: OracleCbRecognitionReport, inputContract: ReturnType<typeof visibleInputContract>) {
  const mappedTargets = recognition.semanticMappings
    .map((mapping) => displayReference(mapping.sheet, mapping.address))
    .filter((reference) => cellAt(workbook, reference) !== null);
  const uniqueMappedTargets = [...new Set(mappedTargets)].sort();
  const inputTargets = recognition.semanticMappings
    .filter((mapping) => mapping.label?.trim() === 'Most Likely Value')
    .map((mapping) => displayReference(mapping.sheet, mapping.address));
  const parameterCellCount = inputContract.groups.reduce((sum, group) => sum + group.parameterRows.minimum.length + group.parameterRows.likely.length + group.parameterRows.maximum.length, 0);
  const uniqueInputTargets = [...new Set(inputTargets)];
  return {
    oracleObjectReferenceCount: recognition.objectReferences.length,
    semanticMappingCount: recognition.semanticMappings.length,
    uniqueMappedTargetCount: uniqueMappedTargets.length,
    mappedTargetCoverage: recognition.semanticMappings.length ? uniqueMappedTargets.length / recognition.semanticMappings.length : 0,
    confidence: recognition.mappingCoverage,
    byKind: recognition.semanticMappings.reduce<Record<string, number>>((counts, mapping) => {
      counts[mapping.kind] = (counts[mapping.kind] ?? 0) + 1;
      return counts;
    }, {}),
    candidateInputObjectTargetCount: uniqueInputTargets.length,
    candidateInputTargetCoverageOfVisibleParameterRange: parameterCellCount ? uniqueInputTargets.length / parameterCellCount : 0,
    visibleParameterRangeCellCount: parameterCellCount,
    candidateGroupsWithLikelyRowObjectEvidence: inputContract.groups.filter((group) => group.oracleObjectTargets.length > 0).length,
    candidateGroupCount: inputContract.groups.length,
    unresolvedDistributionGroupCount: inputContract.groups.filter((group) => group.distributionContract.status === 'unresolved').length,
  };
}

function main() {
  const reference = readJson<ReferenceEvidence>(referencePath);
  const publicQuery = readJson<PublicQuery>(publicQueryPath);
  const publicCorrelation = readJson<PublicCorrelationQuery>(publicCorrelationPath);
  requireCondition(existsSync(workbookPath), `Missing Oracle workbook: ${workbookPath}`);
  const workbookBytes = new Uint8Array(readFileSync(workbookPath));
  const liveWorkbookSha256 = sha256(workbookBytes);
  requireCondition(reference.source?.workbookPath?.toLowerCase() === workbookPath.toLowerCase(), 'Reference evidence does not identify the requested ROI workbook.');
  requireCondition(reference.source?.workbookSha256?.toUpperCase() === liveWorkbookSha256, 'Live ROI workbook hash differs from reference evidence.');
  requireCondition(reference.forecast?.reference === targetReference, 'Reference evidence does not target ROI Model!D15.');
  requireCondition(reference.runConfiguration?.trials === 1000 && reference.runConfiguration?.seed === 999, 'ROI reference run configuration is not the expected 1000 trials / seed 999 contract.');
  requireCondition(publicQuery.source?.workbookPath?.toLowerCase() === workbookPath.toLowerCase()
    && publicQuery.source.workbookReadOnly === true
    && publicQuery.source.workbookMacrosDisabled === true
    && publicQuery.source.externalLinksUpdated === false, 'ROI public query does not satisfy the bound read-only, macros-disabled workbook contract.');
  requireCondition(publicQuery.request?.forecastReference === targetReference
    && publicQuery.request.trials === reference.runConfiguration.trials
    && publicQuery.request.seed === reference.runConfiguration.seed
    && publicQuery.run?.status === 'completed'
    && publicQuery.run.completedTrials === reference.runConfiguration.trials
    && publicQuery.run.samplingMethod === reference.runConfiguration.samplingMethod
    && publicQuery.run.useSameRandomNumbers === reference.runConfiguration.useSameRandomNumbers, 'ROI public query run configuration differs from the reference run.');
  requireCondition(publicCorrelation.status === 'unavailable-public-api-returned-noncoefficient-status-values'
    && publicCorrelation.source?.workbookPath?.toLowerCase() === workbookPath.toLowerCase()
    && publicCorrelation.source.workbookSha256 === liveWorkbookSha256
    && publicCorrelation.source.workbookReadOnly === true
    && publicCorrelation.source.workbookMacrosDisabled === true
    && publicCorrelation.source.externalLinksUpdated === false
    && publicCorrelation.source.sourceWorkbookWritten === false
    && publicCorrelation.source.privatePayloadRead === false
    && publicCorrelation.source.privatePayloadInterpreted === false, 'ROI public correlation probe is not bound to the safe read-only source contract.');
  requireCondition(publicCorrelation.request?.pairCount === 325
    && publicCorrelation.request.repeatedCallsPerPair === 2
    && publicCorrelation.result?.successfulPairCount === 325
    && publicCorrelation.result.repeatMatchedPairCount === 325
    && publicCorrelation.result.finiteRangePairCount === 0
    && publicCorrelation.result.validDiagonalPairCount === 0
    && publicCorrelation.result.pairs?.length === 325
    && publicCorrelation.result.pairs.every((pair) => pair.first === 2 && pair.second === 2 && pair.repeatMatched === true && pair.firstError === null && pair.secondError === null), 'ROI public correlation pair results changed and require re-audit.');
  requireCondition(publicCorrelation.result.referenceVariantProbe?.length === 4
    && publicCorrelation.result.referenceVariantProbe.every((probe) => probe.value === 2 && probe.error === null)
    && publicCorrelation.result.matrixProbe?.length === 625
    && publicCorrelation.result.matrixProbe.every((probe) => probe.value === 2 && probe.error === null), 'ROI public correlation reference or matrix probe changed and requires re-audit.');
  requireCondition(publicCorrelation.result.enumeration?.length === 2
    && publicCorrelation.result.enumeration.every((entry) => entry.assumption1 === null && entry.assumption2 === null
      && entry.correlation === null && entry.result?.raw === 0 && entry.error === null)
    && publicCorrelation.interpretation?.rawValuesOnly === true
    && publicCorrelation.interpretation.correlationSemanticsClaimed === false, 'ROI public correlation enumeration must remain raw and uninterpreted.');

  const workbook = importXlsxForCompatibilityValidation(workbookBytes);
  requireCondition(workbook.sheets.includes('ROI Model'), 'Standard importer did not expose the ROI Model sheet.');
  const targetCell = cellAt(workbook, targetReference);
  requireCondition(targetCell?.formula === expectedTargetFormula, 'ROI Model!D15 formula differs from the expected visible formula contract.');
  requireCondition(typeof targetCell.value === 'number' && Number.isFinite(targetCell.value), 'ROI Model!D15 cached value is not finite.');

  const recognition = recognizeOracleCbWorkbook(workbookBytes);
  requireCondition(recognition.recognized && recognition.confidence !== 'none', 'Oracle Crystal Ball structure was not recognized.');
  const records = formulaRecords(workbook);
  const closure = dependencyClosure(workbook, records, targetReference);
  const recalculated = recalculateWorkbookCells(workbook.sheetCells, {
    definedNames: workbook.definedNames,
    preserveValuesOnEvaluationError: true,
  });
  const recalculatedTarget = recalculated.sheetCells['ROI Model']?.D15;
  const inputContract = visibleInputContract(workbook, recognition);
  const publicLevels = publicQuery.request?.percentiles ?? [];
  requireCondition(publicLevels.length === 11 && publicLevels.every((level) => Number.isFinite(level) && level >= 0 && level <= 100), 'ROI public percentile query is incomplete or invalid.');
  const publicDistributionComparisons = inputContract.groups.flatMap((group) => group.parameterRows.likely.map((likelyCell, index) => {
    const minimumCell = group.parameterRows.minimum[index];
    const maximumCell = group.parameterRows.maximum[index];
    requireCondition(minimumCell && maximumCell, `ROI ${group.name} parameter rows are misaligned.`);
    requireCondition(typeof minimumCell.value === 'number' && typeof likelyCell.value === 'number' && typeof maximumCell.value === 'number'
      && Number.isFinite(minimumCell.value) && Number.isFinite(likelyCell.value) && Number.isFinite(maximumCell.value)
      && minimumCell.value <= likelyCell.value && likelyCell.value <= maximumCell.value && minimumCell.value < maximumCell.value,
    `ROI ${group.name} ${likelyCell.address} does not define finite ordered triangular parameters.`);
    const referenceName = `ROI Model!${likelyCell.address}`;
    const definition: DistributionDefinition = {
      type: 'triangular',
      minimum: minimumCell.value,
      likeliest: likelyCell.value,
      maximum: maximumCell.value,
    };
    const publicValues = publicQuery.assumptionPercentiles?.[referenceName]?.values ?? {};
    const comparisons = publicLevels.map((level) => {
      const oracleValue = numericValue(publicValues[String(level)]);
      const definitionValue = level === 0
        ? minimumCell.value
        : level === 100
          ? maximumCell.value
          : inverseSample(definition, level / 100);
      const tolerance = oracleValue === null ? null : comparisonTolerance(oracleValue, definitionValue);
      const difference = oracleValue === null ? null : oracleValue - definitionValue;
      return {
        level,
        oracleValue,
        definitionValue,
        difference,
        tolerance,
        matched: difference !== null && tolerance !== null && Math.abs(difference) <= tolerance,
      };
    });
    const trialDiagnostics = publicQuery.assumptionData?.[referenceName]?.diagnostics;
    return {
      group: group.name,
      reference: referenceName,
      definition,
      parameterCells: { minimum: minimumCell.address, mode: likelyCell.address, maximum: maximumCell.address },
      comparisons,
      allPercentilesMatched: comparisons.every((comparison) => comparison.matched),
      publicTrialData: {
        requestedCount: publicQuery.request?.dataCount ?? null,
        status: trialDiagnostics?.status ?? 'missing',
        valueCount: trialDiagnostics?.valueCount ?? 0,
        errorCount: trialDiagnostics?.errorCount ?? 0,
      },
    };
  }));
  requireCondition(publicDistributionComparisons.length === 25
    && new Set(publicDistributionComparisons.map((comparison) => comparison.reference)).size === 25
    && publicQuery.request?.assumptionReferences?.length === 25
    && publicDistributionComparisons.every((comparison) => publicQuery.request?.assumptionReferences?.includes(comparison.reference)), 'ROI public query does not cover the 25 visible likely-value assumptions exactly.');
  requireCondition(publicDistributionComparisons.every((comparison) => comparison.allPercentilesMatched), 'At least one ROI public percentile contract differs from the visible triangular definition.');
  requireCondition(publicDistributionComparisons.every((comparison) => comparison.publicTrialData.status === 'unavailable'
    && comparison.publicTrialData.valueCount === 0 && comparison.publicTrialData.errorCount === publicQuery.request?.dataCount), 'ROI public trial-data availability changed and requires re-audit.');
  const confirmedInputContract = {
    ...inputContract,
    groups: inputContract.groups.map((group) => ({
      ...group,
      distributionContract: {
        status: 'confirmed-public-percentile-crosscheck',
        visibleDistributionText: null,
        type: 'triangular',
        requiresManualConfirmation: false,
        publicEvidence: publicQueryPath,
        matchedAssumptionCount: publicDistributionComparisons.filter((comparison) => comparison.group === group.name).length,
        matchedPercentileCount: publicDistributionComparisons
          .filter((comparison) => comparison.group === group.name)
          .reduce((sum, comparison) => sum + comparison.comparisons.filter((item) => item.matched).length, 0),
        reason: 'The visible minimum/most-likely/maximum parameters reproduce all audited public GetAssumPercent values under the triangular inverse CDF.',
      },
    })),
  };
  const coverage = mappingCoverage(workbook, recognition, confirmedInputContract);
  const targetRecord = records.get(cellKey('ROI Model', 'D15'));
  const formulaParseErrors = [...records.values()].filter((record) => record.parseError !== null);
  const output = {
    schemaVersion: '1.0.0',
    evidenceType: 'roi-input-formula-contract-investigation',
    generatedAt: new Date().toISOString(),
    status: 'blocked',
    scope: {
      queueId: 'Q-003-preparation',
      recordIds: ['EX-ROI-GFX-003'],
      relatedFunctionIds: ['GFX-002', 'GFX-003'],
      workbookPath,
      sourceReference: referencePath,
      sourceArtifacts: [referencePath, publicQueryPath, publicCorrelationPath],
      workbookReadOnly: true,
      workbookWritten: false,
      macrosExecuted: false,
      externalLinksUpdated: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
      privateStructurePolicy: 'The Oracle recognizer is used only for structural counts and visible object-target metadata; CB_DATA_ payload bytes and CBCR semantics are not exported or interpreted.',
    },
    sourceBinding: {
      workbookSha256: liveWorkbookSha256,
      referenceWorkbookSha256: reference.source?.workbookSha256,
      hashMatchesReference: liveWorkbookSha256 === reference.source?.workbookSha256?.toUpperCase(),
      crystalBallVersion: reference.source?.crystalBallVersion,
      excelVersion: reference.source?.excelVersion,
      officeVersion: reference.source?.officeVersion,
      sourceReadOnly: reference.source?.workbookReadOnly === true,
      sourceMacrosDisabled: reference.source?.workbookMacrosDisabled === true,
      sourceExternalLinksUpdated: reference.source?.externalLinksUpdated === true,
    },
    referenceRun: {
      evidenceId: reference.evidenceId,
      capturedAt: reference.capturedAt,
      forecast: reference.forecast,
      trials: reference.runConfiguration?.trials,
      seed: reference.runConfiguration?.seed,
      samplingMethod: reference.runConfiguration?.samplingMethod,
      useSameRandomNumbers: reference.runConfiguration?.useSameRandomNumbers,
      percentileDirection: reference.percentileDirection,
      statistics: reference.statistics,
    },
    standardXlsxImport: {
      importer: 'importXlsxForCompatibilityValidation',
      sheets: workbook.sheets,
      activeSheet: workbook.activeSheet,
      visibleSheetCellCounts: Object.fromEntries(Object.entries(workbook.sheetCells).map(([sheet, cells]) => [sheet, Object.keys(cells).length])),
      definedNameCount: workbook.definedNames.length,
      mergedRangeCounts: Object.fromEntries(Object.entries(workbook.mergedRanges).map(([sheet, ranges]) => [sheet, ranges.length])),
      warnings: workbook.warnings,
      calculation: workbook.calculation,
      excludedPrivateSheet: 'CB_DATA_',
    },
    oracleRecognition: {
      recognized: recognition.recognized,
      confidence: recognition.confidence,
      sourceType: recognition.sourceType,
      hasVbaProject: recognition.hasVbaProject,
      hiddenDataSheet: recognition.hiddenDataSheet,
      versions: recognition.versions,
      adapter: recognition.adapter,
      objectReferenceCount: recognition.objectReferences.length,
      correlationReferenceCount: recognition.correlationReferences.length,
      privateDataBlockCount: recognition.dataBlocks.length,
      blockMetadataNames: recognition.blockMetadata.map((item) => item.name),
      warnings: recognition.warnings,
    },
    formulaContract: {
      target: {
        reference: targetReference,
        formula: targetCell.formula,
        expectedFormula: expectedTargetFormula,
        exactFormulaMatch: targetCell.formula === expectedTargetFormula,
        cachedValue: targetCell.value,
        directDependencies: targetRecord?.dependencies.map((dependency) => dependency.reference) ?? [],
        expandedFormula: targetRecord?.expandedFormula ?? null,
      },
      dependencyClosure: {
        visitedReferenceCount: closure.visitedReferenceCount,
        formulaCount: closure.formulas.length,
        inputLeafCount: closure.inputLeaves.length,
        unresolvedReferenceCount: closure.unresolved.length,
        unresolvedReferences: closure.unresolved,
        formulas: closure.formulas.map((record) => ({
          reference: record.reference,
          formula: record.formula,
          expandedFormula: record.expandedFormula,
          dependencies: record.dependencies.map((dependency) => dependency.reference),
          parseError: record.parseError,
        })),
        inputLeaves: closure.inputLeaves.map((cell) => ({ reference: displayReference(cell.sheet, cell.address), value: cell.value, formula: cell.formula ?? null })),
      },
      visibleFormulaCount: records.size,
      visibleFormulaParseErrorCount: formulaParseErrors.length,
      visibleFormulaParseErrors: formulaParseErrors.map((record) => ({ reference: record.reference, error: record.parseError })),
      inMemoryRecalculation: {
        diagnostics: recalculated.diagnostics,
        evaluationOrderCount: recalculated.order.length,
        targetValue: recalculatedTarget?.value ?? null,
        targetCachedDifference: typeof recalculatedTarget?.value === 'number' && typeof targetCell.value === 'number' ? recalculatedTarget.value - targetCell.value : null,
      },
      noProductRun: true,
      noProductRunId: true,
    },
    visibleInputContract: confirmedInputContract,
    publicDistributionContract: {
      evidence: publicQueryPath,
      status: 'confirmed-univariate-triangular-definitions-not-trial-stream-confirmed',
      assumptionCount: publicDistributionComparisons.length,
      percentileLevels: publicLevels,
      matchedComparisonCount: publicDistributionComparisons.reduce((sum, comparison) => sum + comparison.comparisons.filter((item) => item.matched).length, 0),
      totalComparisonCount: publicDistributionComparisons.reduce((sum, comparison) => sum + comparison.comparisons.length, 0),
      comparisons: publicDistributionComparisons,
      conclusion: '25 个可见假设的三角分布参数与公开 GetAssumPercent 值逐点一致；该证据只确认单变量边际分布，不确认逐试验序列、相关结构或 RNG。',
    },
    publicCorrelationContract: {
      evidence: publicCorrelationPath,
      status: 'unresolved-public-api-returned-status-values',
      pairCount: publicCorrelation.result?.successfulPairCount,
      repeatMatchedPairCount: publicCorrelation.result?.repeatMatchedPairCount,
      finiteRangePairCount: publicCorrelation.result?.finiteRangePairCount,
      validDiagonalPairCount: publicCorrelation.result?.validDiagonalPairCount,
      matrixProbeCount: publicCorrelation.result?.matrixProbe?.length ?? null,
      enumerationCount: publicCorrelation.result?.enumeration?.length ?? null,
      interpretation: publicCorrelation.interpretation?.message,
      conclusion: '公共 GetCorrelationByRef/GetCorrelation 只返回非系数状态值 2，EnumCorrelation 返回 0 且未填充输出；不得解释为零相关、变量独立或相关矩阵。',
    },
    evidenceCoverage: coverage,
    blockers: [
      {
        id: 'ROI-INPUT-001',
        category: 'INPUT',
        evidence: 'The 25 visible triangular definitions reproduce all 275 audited public GetAssumPercent values, but GetAssumData returned no trial values; the per-trial input stream remains unavailable.',
      },
      {
        id: 'ROI-ALG-001',
        category: 'ALG/STAT',
        evidence: `The public correlation probe returned raw status 2 for all 325 repeated pairs and 625 matrix calls, while EnumCorrelation returned 0 with null outputs; these are not coefficients. The recognizer also reports ${recognition.correlationReferences.length} CBCR references whose private semantics were not read or inferred.`,
      },
      {
        id: 'ROI-ALG-002',
        category: 'ALG/STAT',
        evidence: 'The reference fixes Monte Carlo, seed 999, and same-random-number repeatability, but does not provide a supported Oracle RNG, draw-order, or distribution transform contract.',
      },
      {
        id: 'ROI-LINEAGE-001',
        category: 'LINEAGE',
        evidence: 'No product run was executed or assigned a runId; a product statistics/parity claim would be unsupported until the missing input and correlation contracts are confirmed.',
      },
    ],
    nextVerification: {
      requiredEvidence: 'Obtain an official, supported Oracle export of the 25 assumption trial streams and correlation semantics, or an official RNG/draw-order contract. The univariate triangular definitions are confirmed, but this does not disclose the joint or per-trial sampling contract. Keep CB_DATA_ and CBCR private payloads uninterpreted.',
      reproduce: 'pnpm exec tsx scripts/build-roi-input-contract-evidence.ts',
      sourceWorkbookHashCheck: `Get-FileHash -Algorithm SHA256 "${workbookPath}"`,
      referenceEvidence: referencePath,
      publicDistributionEvidence: publicQueryPath,
      publicCorrelationEvidence: publicCorrelationPath,
    },
  };
  const outputPath = argumentValue('--output', defaultOutputPath);
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, workbookSha256: liveWorkbookSha256, targetReference, objectReferenceCount: recognition.objectReferences.length, correlationReferenceCount: recognition.correlationReferences.length, closureFormulaCount: closure.formulas.length })}\n`);
}

main();
