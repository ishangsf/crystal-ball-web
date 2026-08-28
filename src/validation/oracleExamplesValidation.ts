import { recognizeOracleCbWorkbook, type OracleCbRecognitionReport } from '../import/oracleCbReader';
import { importXlsxForCompatibilityValidation } from '../io/standardXlsx';
import { recalculateWorkbookCells } from '../model/formulaEngine';
import type { CellData, SheetCellMap } from '../types';

export type ExampleValidationStatus =
  | 'matched'
  | 'differences'
  | 'unsupported-formulas'
  | 'no-formulas'
  | 'not-workbook'
  | 'invalid-workbook';

export type FormulaDifferenceReason =
  | 'unsupported-formula'
  | 'cached-error'
  | 'type-mismatch'
  | 'numeric-difference'
  | 'text-difference';

export type FormulaDiagnosticCategory =
  | 'unsupported-function'
  | 'unsupported-syntax'
  | 'downstream-formula-error'
  | 'cycle'
  | 'evaluation-error';

export type FormulaDifference = {
  sheet: string;
  address: string;
  formula: string;
  cachedValue: string | number;
  calculatedValue: string | number;
  absoluteDifference?: number;
  relativeDifference?: number;
  reason: FormulaDifferenceReason;
  diagnostic?: string;
  diagnosticCode?: 'parse' | 'cycle' | 'evaluation';
  diagnosticCategory?: FormulaDiagnosticCategory;
  unsupportedFunction?: string;
};

export type FormulaDifferenceGroup = {
  sheet: string;
  reason: FormulaDifferenceReason;
  formulaPattern: string;
  count: number;
  examples: FormulaDifference[];
};

export type OracleExampleValidationReport = {
  schemaVersion: '1.1.0';
  relativePath: string;
  extension: string;
  byteLength: number;
  sha256: string;
  validatedAt: string;
  status: ExampleValidationStatus;
  oracle?: Pick<OracleCbRecognitionReport,
    'recognized' | 'confidence' | 'sourceType' | 'hasVbaProject' | 'hiddenDataSheet' | 'versions'
    | 'adapter' | 'mappingCoverage'> & {
      objectCount: number;
      correlationCount: number;
      dataBlockCount: number;
    };
  workbook?: {
    sheets: string[];
    formulaCount: number;
    matchedCount: number;
    differenceCount: number;
    unsupportedCount: number;
    diagnosticCount: number;
    rootDiagnosticCount: number;
    downstreamDiagnosticCount: number;
    functionCounts: Record<string, number>;
    unsupportedFunctionCounts: Record<string, number>;
    diagnosticCategoryCounts: Partial<Record<FormulaDiagnosticCategory, number>>;
    diagnosticMessageCounts: Record<string, number>;
    /** Complete aggregation over every difference, including entries omitted from `differences`. */
    differenceGroups: FormulaDifferenceGroup[];
    calculation: {
      iterative: boolean;
      maximumIterations?: number;
      maximumChange?: number;
      completedIterations?: number;
      converged?: boolean;
      finalMaximumChange?: number;
      initialValues?: 'neutral' | 'cached';
    };
    warnings: string[];
  };
  differences: FormulaDifference[];
  reasonCounts: Partial<Record<FormulaDifferenceReason, number>>;
  warnings: string[];
};

export type ExampleValidationOptions = {
  sha256: string;
  relativeTolerance?: number;
  absoluteTolerance?: number;
  maxDifferences?: number;
  validatedAt?: string;
};

export function validateOracleExampleFile(
  relativePath: string,
  bytes: Uint8Array,
  options: ExampleValidationOptions,
): OracleExampleValidationReport {
  const normalizedPath = normalizeRelativePath(relativePath);
  const extension = readExtension(normalizedPath);
  const base = {
    schemaVersion: '1.1.0' as const,
    relativePath: normalizedPath,
    extension,
    byteLength: bytes.byteLength,
    sha256: normalizeSha256(options.sha256),
    validatedAt: normalizeTime(options.validatedAt ?? new Date().toISOString()),
  };
  if (extension !== '.xlsx' && extension !== '.xlsm') {
    return {
      ...base,
      status: 'not-workbook',
      differences: [],
      reasonCounts: {},
      warnings: ['文件不是 .xlsx/.xlsm 工作簿，未进入 OOXML 与公式验证。'],
    };
  }

  let oracle: OracleCbRecognitionReport;
  try {
    oracle = recognizeOracleCbWorkbook(bytes);
  } catch (error) {
    return {
      ...base,
      status: 'invalid-workbook',
      differences: [],
      reasonCounts: {},
      warnings: [safeMessage(error, 'Oracle 只读识别失败。')],
    };
  }

  try {
    const workbook = importXlsxForCompatibilityValidation(bytes);
    const cached = cloneSheetCells(workbook.sheetCells);
    const recalculated = recalculateWorkbookCells(cached, {
      definedNames: workbook.definedNames,
      preserveValuesOnEvaluationError: true,
      iterativeCalculation: workbook.calculation.iterative ? {
        maximumIterations: workbook.calculation.maximumIterations,
        maximumChange: workbook.calculation.maximumChange,
        initialValues: 'cached',
      } : undefined,
    });
    const comparison = compareFormulaCells(
      workbook.sheetCells,
      recalculated.sheetCells,
      recalculated.diagnostics,
      options,
    );
    const formulaCount = countFormulaCells(workbook.sheetCells);
    const status: ExampleValidationStatus = formulaCount === 0 ? 'no-formulas'
      : comparison.unsupportedCount > 0 ? 'unsupported-formulas'
        : comparison.differences.length > 0 ? 'differences'
          : 'matched';
    return {
      ...base,
      status,
      oracle: summarizeOracle(oracle),
      workbook: {
        sheets: [...workbook.sheets],
        formulaCount,
        matchedCount: comparison.matchedCount,
        differenceCount: comparison.totalDifferences,
        unsupportedCount: comparison.unsupportedCount,
        diagnosticCount: recalculated.diagnostics.length,
        rootDiagnosticCount: comparison.rootDiagnosticCount,
        downstreamDiagnosticCount: comparison.downstreamDiagnosticCount,
        functionCounts: countWorkbookFunctions(workbook.sheetCells),
        unsupportedFunctionCounts: comparison.unsupportedFunctionCounts,
        diagnosticCategoryCounts: comparison.diagnosticCategoryCounts,
        diagnosticMessageCounts: comparison.diagnosticMessageCounts,
        differenceGroups: comparison.differenceGroups,
        calculation: {
          ...workbook.calculation,
          maximumIterations: recalculated.iteration.enabled ? recalculated.iteration.maximumIterations : undefined,
          maximumChange: recalculated.iteration.enabled ? recalculated.iteration.maximumChange : undefined,
          initialValues: recalculated.iteration.enabled ? recalculated.iteration.initialValues : undefined,
          completedIterations: recalculated.iteration.enabled ? recalculated.iteration.completedIterations : undefined,
          converged: recalculated.iteration.enabled ? recalculated.iteration.converged : undefined,
          finalMaximumChange: recalculated.iteration.enabled ? recalculated.iteration.finalMaximumChange : undefined,
        },
        warnings: [...workbook.warnings],
      },
      differences: comparison.differences,
      reasonCounts: comparison.reasonCounts,
      warnings: [...oracle.warnings, ...comparison.warnings],
    };
  } catch (error) {
    return {
      ...base,
      status: 'invalid-workbook',
      oracle: summarizeOracle(oracle),
      differences: [],
      reasonCounts: {},
      warnings: [safeMessage(error, '兼容验证无法读取可见 OOXML 内容。'), ...oracle.warnings],
    };
  }
}

function compareFormulaCells(
  cached: SheetCellMap,
  calculated: SheetCellMap,
  diagnostics: Array<{ sheet?: string; address: string; code: 'parse' | 'cycle' | 'evaluation'; message: string }>,
  options: ExampleValidationOptions,
) {
  const absoluteTolerance = options.absoluteTolerance ?? 1e-9;
  const relativeTolerance = options.relativeTolerance ?? 1e-7;
  const maxDifferences = options.maxDifferences ?? 200;
  if (!Number.isFinite(absoluteTolerance) || absoluteTolerance < 0
    || !Number.isFinite(relativeTolerance) || relativeTolerance < 0
    || !Number.isSafeInteger(maxDifferences) || maxDifferences < 1) {
    throw new Error('兼容验证容差或最大差异数无效。');
  }
  const diagnosticMap = new Map(diagnostics.map((diagnostic) => [
    `${diagnostic.sheet ?? ''}\u0000${diagnostic.address}`,
    diagnostic,
  ]));
  const differences: FormulaDifference[] = [];
  const reasonCounts: Partial<Record<FormulaDifferenceReason, number>> = {};
  const diagnosticCategoryCounts: Partial<Record<FormulaDiagnosticCategory, number>> = {};
  const diagnosticMessageCounts: Record<string, number> = {};
  const unsupportedFunctionCounts: Record<string, number> = {};
  const differenceGroupMap = new Map<string, FormulaDifferenceGroup>();
  let matchedCount = 0;
  let unsupportedCount = 0;
  let totalDifferences = 0;
  let rootDiagnosticCount = 0;
  let downstreamDiagnosticCount = 0;

  for (const [sheet, cells] of Object.entries(cached)) {
    for (const [address, cell] of Object.entries(cells)) {
      if (!cell.formula?.trim().startsWith('=')) continue;
      const cachedValue = cell.value;
      const calculatedValue = calculated[sheet]?.[address]?.value ?? '';
      const diagnostic = diagnosticMap.get(`${sheet}\u0000${address}`);
      const difference = compareValues(sheet, address, cell.formula, cachedValue, calculatedValue, diagnostic, absoluteTolerance, relativeTolerance);
      if (!difference) {
        matchedCount += 1;
        continue;
      }
      totalDifferences += 1;
      const formulaPattern = normalizeFormulaPattern(difference.formula);
      const groupKey = `${difference.sheet}\u0000${difference.reason}\u0000${formulaPattern}`;
      const group = differenceGroupMap.get(groupKey) ?? {
        sheet: difference.sheet,
        reason: difference.reason,
        formulaPattern,
        count: 0,
        examples: [],
      };
      group.count += 1;
      if (group.examples.length < 3) group.examples.push(difference);
      differenceGroupMap.set(groupKey, group);
      reasonCounts[difference.reason] = (reasonCounts[difference.reason] ?? 0) + 1;
      if (difference.reason === 'unsupported-formula') unsupportedCount += 1;
      if (difference.diagnosticCategory) {
        diagnosticCategoryCounts[difference.diagnosticCategory] = (diagnosticCategoryCounts[difference.diagnosticCategory] ?? 0) + 1;
        if (difference.diagnosticCategory === 'downstream-formula-error') downstreamDiagnosticCount += 1;
        else rootDiagnosticCount += 1;
      }
      if (difference.diagnostic) {
        const normalizedMessage = normalizeDiagnosticMessage(difference.diagnostic);
        diagnosticMessageCounts[normalizedMessage] = (diagnosticMessageCounts[normalizedMessage] ?? 0) + 1;
      }
      if (difference.unsupportedFunction) {
        unsupportedFunctionCounts[difference.unsupportedFunction] = (unsupportedFunctionCounts[difference.unsupportedFunction] ?? 0) + 1;
      }
      if (differences.length < maxDifferences) differences.push(difference);
    }
  }
  const warnings = totalDifferences > differences.length
    ? [`共有 ${totalDifferences} 个公式差异；报告仅保留前 ${differences.length} 个代表项。`]
    : [];
  const differenceGroups = [...differenceGroupMap.values()].sort((left, right) =>
    right.count - left.count
    || left.sheet.localeCompare(right.sheet, 'zh-CN')
    || left.reason.localeCompare(right.reason, 'en-US')
    || left.formulaPattern.localeCompare(right.formulaPattern, 'en-US'));
  if (differenceGroups.reduce((sum, group) => sum + group.count, 0) !== totalDifferences) {
    throw new Error('公式差异聚类计数与差异总数不一致。');
  }
  return {
    differences, reasonCounts, matchedCount, unsupportedCount, totalDifferences, warnings,
    differenceGroups,
    rootDiagnosticCount, downstreamDiagnosticCount,
    functionCounts: undefined,
    unsupportedFunctionCounts: sortCounts(unsupportedFunctionCounts),
    diagnosticCategoryCounts,
    diagnosticMessageCounts: sortCounts(diagnosticMessageCounts),
  };
}

function compareValues(
  sheet: string,
  address: string,
  formula: string,
  cachedValue: string | number,
  calculatedValue: string | number,
  diagnostic: { code: 'parse' | 'cycle' | 'evaluation'; message: string } | undefined,
  absoluteTolerance: number,
  relativeTolerance: number,
): FormulaDifference | undefined {
  if (diagnostic) {
    const classification = classifyDiagnostic(diagnostic.code, diagnostic.message);
    return {
      sheet, address, formula, cachedValue, calculatedValue,
      reason: classification.unsupported ? 'unsupported-formula' : 'cached-error',
      diagnostic: diagnostic.message,
      diagnosticCode: diagnostic.code,
      diagnosticCategory: classification.category,
      unsupportedFunction: classification.unsupportedFunction,
    };
  }
  if (typeof cachedValue === 'number' && typeof calculatedValue === 'number') {
    const absoluteDifference = Math.abs(cachedValue - calculatedValue);
    const scale = Math.max(1, Math.abs(cachedValue), Math.abs(calculatedValue));
    const relativeDifference = absoluteDifference / scale;
    if (absoluteDifference <= absoluteTolerance || relativeDifference <= relativeTolerance) return undefined;
    return {
      sheet, address, formula, cachedValue, calculatedValue,
      absoluteDifference, relativeDifference, reason: 'numeric-difference',
    };
  }
  if (typeof cachedValue !== typeof calculatedValue) {
    return { sheet, address, formula, cachedValue, calculatedValue, reason: 'type-mismatch' };
  }
  if (cachedValue === calculatedValue) return undefined;
  return { sheet, address, formula, cachedValue, calculatedValue, reason: 'text-difference' };
}

function classifyDiagnostic(code: 'parse' | 'cycle' | 'evaluation', diagnostic: string): {
  category: FormulaDiagnosticCategory;
  unsupported: boolean;
  unsupportedFunction?: string;
} {
  const unsupportedFunction = /^不支持函数\s+([^。]+)。?$/.exec(diagnostic)?.[1]?.toUpperCase();
  if (unsupportedFunction) return { category: 'unsupported-function', unsupported: true, unsupportedFunction };
  if (diagnostic.includes('包含公式错误')) return { category: 'downstream-formula-error', unsupported: false };
  if (code === 'cycle') return { category: 'cycle', unsupported: false };
  if (code === 'parse' || diagnostic.includes('不支持') || diagnostic.includes('无法识别')
    || diagnostic.includes('公式包含') || diagnostic.includes('结构化引用') || diagnostic.includes('外部工作簿')) {
    return { category: 'unsupported-syntax', unsupported: true };
  }
  return { category: 'evaluation-error', unsupported: false };
}

function summarizeOracle(report: OracleCbRecognitionReport): NonNullable<OracleExampleValidationReport['oracle']> {
  return {
    recognized: report.recognized,
    confidence: report.confidence,
    sourceType: report.sourceType,
    hasVbaProject: report.hasVbaProject,
    hiddenDataSheet: report.hiddenDataSheet,
    versions: [...report.versions],
    adapter: structuredClone(report.adapter),
    mappingCoverage: { ...report.mappingCoverage },
    objectCount: report.objectReferences.length,
    correlationCount: report.correlationReferences.length,
    dataBlockCount: report.dataBlocks.length,
  };
}

function cloneSheetCells(input: SheetCellMap): SheetCellMap {
  return Object.fromEntries(Object.entries(input).map(([sheet, cells]) => [
    sheet,
    Object.fromEntries(Object.entries(cells).map(([address, cell]) => [address, { ...cell } satisfies CellData])),
  ]));
}

function countFormulaCells(input: SheetCellMap): number {
  return Object.values(input).reduce((total, cells) => total + Object.values(cells)
    .filter((cell) => cell.formula?.trim().startsWith('=')).length, 0);
}

function countWorkbookFunctions(input: SheetCellMap): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const cells of Object.values(input)) {
    for (const cell of Object.values(cells)) {
      if (!cell.formula?.trim().startsWith('=')) continue;
      for (const name of extractFunctionNames(cell.formula)) counts[name] = (counts[name] ?? 0) + 1;
    }
  }
  return sortCounts(counts);
}

function extractFunctionNames(formula: string): string[] {
  const names: string[] = [];
  let index = 0;
  while (index < formula.length) {
    const character = formula[index];
    if (character === '"' || character === "'") {
      const quote = character;
      index += 1;
      while (index < formula.length) {
        if (formula[index] !== quote) { index += 1; continue; }
        if (formula[index + 1] === quote) { index += 2; continue; }
        index += 1;
        break;
      }
      continue;
    }
    const match = /^[A-Z_][A-Z0-9_.]*/i.exec(formula.slice(index));
    if (!match) { index += 1; continue; }
    let next = index + match[0].length;
    while (/\s/.test(formula[next] ?? '')) next += 1;
    if (formula[next] === '(') names.push(match[0].toUpperCase());
    index += match[0].length;
  }
  return names;
}

function normalizeDiagnosticMessage(message: string): string {
  if (message.includes('包含公式错误')) return '依赖单元格包含公式错误。';
  if (message.startsWith('检测到循环引用：')) return '检测到循环引用。';
  return message;
}

function normalizeFormulaPattern(formula: string): string {
  const strings: string[] = [];
  let normalized = formula.toUpperCase().replace(/"(?:""|[^"])*"/g, (value) => {
    strings.push(value);
    return `__STRING_${strings.length - 1}__`;
  });
  normalized = normalized
    .replace(/((?:'(?:''|[^'])+'|[A-Z_][A-Z0-9_. ]*)!)\$?[A-Z]{1,3}\$?\d+/g, (_match, sheet: string) => `${sheet.replace(/\d+/g, '#')}CELL`)
    .replace(/\$?[A-Z]{1,3}\$?\d+/g, 'CELL')
    .replace(/\b\d+(?:\.\d+)?\b/g, '#')
    .replace(/\s+/g, '');
  return normalized.replace(/__STRING_(\d+)__/g, (_match, index: string) => strings[Number(index)] ?? '""');
}

function sortCounts(counts: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(counts).sort(([leftName, leftCount], [rightName, rightCount]) =>
    rightCount - leftCount || leftName.localeCompare(rightName, 'en-US')));
}

function normalizeRelativePath(value: string): string {
  const normalized = value.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.split('/').some((part) => part === '..')) throw new Error('Examples 相对路径无效。');
  return normalized;
}

function readExtension(relativePath: string): string {
  const fileName = relativePath.slice(relativePath.lastIndexOf('/') + 1);
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot).toLowerCase() : '';
}

function normalizeSha256(value: string): string {
  const normalized = value?.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) throw new Error('sha256 必须是 64 位十六进制摘要。');
  return normalized;
}

function normalizeTime(value: string): string {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw new Error('validatedAt 必须是有效时间戳。');
  return new Date(value).toISOString();
}

function safeMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}
