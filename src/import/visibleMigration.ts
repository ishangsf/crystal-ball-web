import { validateDistribution } from '../engine/distributions';
import { correlationFromPairs } from '../engine/samplingPlan';
import { runSimulation } from '../engine/simulation';
import type { DistributionDefinition } from '../engine/types';
import { importVisibleMigrationXlsx } from '../io/standardXlsx';
import { normalizeCellAddress, recalculateWorkbookCells } from '../model/formulaEngine';
import { createOpenModelDocument, parseOpenModelDocument, type CorrelationPairDefinition } from '../model/openModel';
import { toWorkbookModel } from '../model/openWorkbook';
import { buildRuntimeModel } from '../model/runtimeModels';
import type { ModelObject, WorkbookModel } from '../types';

export type MigrationReview = {
  sourceSha256: string;
  reviewer: string;
  inventoryConfirmed: boolean;
  correlationsConfirmed: boolean;
  objects: (ModelObject & { confirmed: boolean; distribution?: DistributionDefinition })[];
  correlations: (CorrelationPairDefinition & { confirmed: boolean })[];
};

export function inspectVisibleWorkbook(bytes: Uint8Array) {
  const { source, blockers, missingCaches } = importVisibleMigrationXlsx(bytes);
  const { sheetCells, diagnostics } = recalculateWorkbookCells(source.sheetCells, {
    definedNames: source.definedNames, preserveValuesOnEvaluationError: false, requireSupportedBranches: true,
  });
  blockers.push(...source.warnings.filter(warning => warning !== '兼容验证已跳过 Oracle 私有数据页 CB_DATA_。' && !warning.startsWith('工作簿启用了迭代计算')));
  source.warnings = source.warnings.filter(warning => !warning.includes('工作簿启用了迭代计算'));
  if (source.calculation.iterative) blockers.push('工作簿启用了迭代计算，当前迁移通道不支持。');
  const issues = new Map<string, { reason: string; count: number; first: string }>();
  for (const d of diagnostics) {
    const reason = d.code === 'cycle' ? '循环引用' : d.message;
    const issue = issues.get(reason) ?? { reason, count: 0, first: d.sheet + '!' + d.address };
    issue.count++;
    issues.set(reason, issue);
  }
  for (const diagnostic of diagnostics.slice(0, 10)) {
    blockers.push(`${diagnostic.sheet}!${diagnostic.address} ${diagnostic.message}`);
  }
  if (!blockers.length) {
    const cells = Object.values(sheetCells).flatMap(sheet => Object.values(sheet));
    if (!cells.some(c => c.formula && Number.isFinite(c.value))) blockers.push('没有可绑定为预测的数值公式。');
    if (!cells.some(c => !c.formula && Number.isFinite(c.value))) blockers.push('没有可绑定为假设的数值输入。');
  }
  return { source, sheetCells, blockers, missingCaches, errorCount: diagnostics.length, issues: [...issues.values()] };
}

// The caller binds the review to the exact source bytes. No candidates are inferred
// from cached numeric values, formatting, or proprietary workbook metadata.
export async function migrationHash(bytes: Uint8Array) {
  if (!globalThis.crypto?.subtle) throw new Error('当前页面无法核对 SHA-256，请在 HTTPS 或本机地址打开。');
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('');
}

export async function migrateVisibleWorkbook(bytes: Uint8Array, review: MigrationReview) {
  const sha = await migrationHash(bytes);
  if (typeof review?.sourceSha256 !== 'string' || sha !== review.sourceSha256.toLowerCase()) throw new Error('工作簿哈希与确认清单不符。');
  if (typeof review.reviewer !== 'string' || !review.reviewer.trim() || review.inventoryConfirmed !== true || review.correlationsConfirmed !== true
    || !Array.isArray(review.objects) || !Array.isArray(review.correlations)
    || [...review.objects, ...review.correlations].some(o => o?.confirmed !== true)) throw new Error('对象、参数及相关性必须逐项确认。');
  const { source, sheetCells, blockers } = inspectVisibleWorkbook(bytes);
  if (blockers.length) throw new Error(blockers.join('\n'));
  const ids = new Set<string>();
  const occupied = new Set<string>();
  const assumptionDistributions: Record<string, DistributionDefinition> = {};
  const objects: ModelObject[] = review.objects.map(item => {
    const { id, sheet, name, kind, unit, decisionDomain, distribution } = item;
    if (typeof item.address !== 'string' || typeof id !== 'string' || typeof name !== 'string' || typeof sheet !== 'string') {
      throw new Error('对象标识、名称、表名及单元格地址须为文本。');
    }
    const address = normalizeCellAddress(item.address);
    const cell = address && sheetCells[sheet]?.[address];
    if (!address || !source.sheets.includes(sheet) || !cell || !Number.isFinite(cell.value)) throw new Error('对象必须引用现有的有限数值单元格。');
    if (!name.trim() || !/^[\w.-]+$/.test(id) || id in Object.prototype || ids.has(id) || occupied.has(sheet + '!' + address)) throw new Error('对象名称、标识或单元格重复或无效。');
    ids.add(id);
    occupied.add(sheet + '!' + address);
    if (!['assumption', 'forecast', 'decision'].includes(kind) || (kind === 'forecast') !== !!cell.formula) throw new Error('预测必须绑定公式，输入不得覆盖公式。');
    if ((kind === 'decision') !== !!decisionDomain) throw new Error('决策域必须明确且只能用于决策变量。');
    if ((kind === 'assumption') !== !!distribution) throw new Error('必须为每个假设明确指定分布。');
    if (distribution) {
      const errors = validateDistribution(distribution);
      if (errors.length) throw new Error(errors.join(' '));
      assumptionDistributions[id] = distribution;
    }
    cell.kind = kind;
    return { id, name, sheet, address, kind, ...(unit !== undefined && { unit }), ...(decisionDomain && { decisionDomain }) };
  });
  if (!objects.some(o => o.kind === 'assumption') || !objects.some(o => o.kind === 'forecast')) throw new Error('迁移需要已确认的假设和预测。');
  const correlations = review.correlations.map(({ assumptionIds, coefficient, metric }) => {
    if (metric !== 'spearman') throw new Error('迁移前必须确认目标为秩相关。');
    return { assumptionIds, coefficient, metric };
  });
  const { sheets, activeSheet, definedNames, mergedRanges } = source;
  const name = '迁移模型-' + sha.slice(0, 12);
  const book: WorkbookModel = {
    id: 'xlsx-' + sha, name, file: name + '.cbw.json', category: '迁移', description: '经确认的可见输入',
    sheets, activeSheet, cells: sheetCells[activeSheet], sheetCells, definedNames, mergedRanges, objects,
  };
  const document = createOpenModelDocument(book, { sheetCells, objects, assumptionDistributions, correlations });
  document.metadata.source = 'xlsx';
  const reopened = parseOpenModelDocument(JSON.stringify(document));
  const roundtrip = toWorkbookModel(reopened);
  const simulate = (workbook: WorkbookModel, model: typeof document.model) => runSimulation(
    buildRuntimeModel(workbook, workbook.cells, model.assumptionDistributions), 100, 999, 'monte-carlo', correlationFromPairs(model.correlations),
  );
  const first = simulate(book, document.model);
  const second = simulate(roundtrip, reopened.model);
  if (first.completedTrials !== 100 || second.completedTrials !== 100 || first.calculationErrors || second.calculationErrors
    || first.modelHash !== second.modelHash || JSON.stringify(first.assumptions) !== JSON.stringify(second.assumptions)
    || JSON.stringify(first.forecasts) !== JSON.stringify(second.forecasts)) throw new Error('重开复算失败或两次预测不一致。');
  return { document: reopened, modelHash: first.modelHash,
    forecasts: Object.entries(first.forecasts).map(([id, series]) => ({ id, compared: series.values.length, different: 0 })) };
}
