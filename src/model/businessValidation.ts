import type { ModelObject, SheetCellMap, WorkbookModel } from '../types';

const ratios = new Set(['gjb-rc-d1','gjb-sr-d1','gjb-dd-d1','gjb-ec-d1','gjb-bi-d1']);
const rounds = new Set(['gjb-qd-d1','gjb-vv-d1']);

export function decisionDefaults(item: ModelObject) {
  if (item.decisionDomain) return item.decisionDomain;
  if (rounds.has(item.id)) return { lower: 1, upper: 5, step: 1 };
  if (ratios.has(item.id)) return { lower: 0, upper: 1 };
  return undefined;
}

export function assertObjectDefinition(item: ModelObject) {
  if (item.unit !== undefined && (item.kind !== 'forecast' || typeof item.unit !== 'string' || !item.unit.trim())) {
    throw new Error('预测单位必须为非空文本。');
  }
  const d = item.decisionDomain;
  if (d === undefined) return;
  if (item.kind !== 'decision' || !d || !Number.isFinite(d.lower) || !Number.isFinite(d.upper)
    || d.lower > d.upper || (d.step !== undefined && (!Number.isFinite(d.step) || d.step <= 0))) {
    throw new Error('决策变量的上下限或步长无效。');
  }
  if (d.type === 'custom') {
    if (!Array.isArray(d.customValues) || d.customValues.length < 2 || d.customValues.some((v) => !Number.isFinite(v))) {
      throw new Error('自定义决策变量至少需要两个有限数值。');
    }
  }
  if (d.type === 'category' && (!Number.isSafeInteger(d.lower) || !Number.isSafeInteger(d.upper))) {
    throw new Error('类别决策变量的上下限必须为整数。');
  }
  if (ratios.has(item.id) && (d.lower < 0 || d.upper > 1)) throw new Error(item.name + '的范围必须在 0 到 1 之间。');
  if (rounds.has(item.id) && (!Number.isSafeInteger(d.lower) || d.lower < 1 || !Number.isSafeInteger(d.upper)
    || !Number.isSafeInteger(d.step))) throw new Error(item.name + '必须设置正整数范围和整数步长。');
}

export function assertDecisionValue(item: ModelObject, value: unknown) {
  assertObjectDefinition(item);
  const d = item.decisionDomain;
  if (ratios.has(item.id) && (typeof value !== 'number' || !(value >= 0 && value <= 1))) throw new Error(item.name + '必须介于 0 与 1。');
  if (rounds.has(item.id) && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)) throw new Error(item.name + '必须是正整数。');
  if (!d) return;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(item.name + '必须是有限数值。');
  if (d.type === 'custom' && d.customValues?.length) {
    if (!d.customValues.some((candidate) => Math.abs(candidate - value) <= 1e-8)) {
      throw new Error(item.name + '的值不在自定义列表内。');
    }
    return;
  }
  if (value < d.lower || value > d.upper) throw new Error(item.name + '超出决策范围。');
  if (d.type === 'category' && !Number.isSafeInteger(value)) {
    throw new Error(item.name + '必须为整数类别值。');
  }
  if (d.step !== undefined) {
    const position = (value - d.lower) / d.step;
    if (!Number.isSafeInteger(Math.round(position)) || Math.abs(position - Math.round(position)) > 1e-8) throw new Error(item.name + '不符合离散步长。');
  }
}

export function assertWorkbookBusinessInputs(workbook: Pick<WorkbookModel,'objects'|'id'>, sheetCells: SheetCellMap): void {
  for (const item of workbook.objects) {
    const value = sheetCells[item.sheet]?.[item.address]?.value;
    if (item.kind === 'decision') assertDecisionValue(item,value);
    if (item.kind !== 'assumption') continue;
    if (['gjb-qd-a2','gjb-vv-a1','gjb-vv-a2','gjb-bi-a2'].includes(item.id)
        && (typeof value !== 'number' || !(value >= 0 && value <= 1))) throw new Error(item.name + '必须在 0 至 1 之间。');
    if (/^gjb-(dd|bi|ec|sr|rc|qd)-a\d+$/.test(item.id) && typeof value === 'number' && value < 0) throw new Error(item.name + '不能为负数。');
    const requirePositive = (address: string, label: string) => {
      const input = sheetCells[item.sheet]?.[address]?.value;
      if (typeof input !== 'number' || !Number.isFinite(input) || input <= 0) throw new Error(label + '必须为正数。');
    };
    if (item.id === 'gjb-dd-a1') {
      requirePositive('C9','GJB 5000B 缺陷密度量化的文档页数');
      requirePositive('C10','GJB 5000B 缺陷密度量化的软件规模');
      requirePositive('C11','GJB 5000B 缺陷密度量化的三方测试用例');
    }
    if (item.id === 'gjb-qd-a1') requirePositive('C8','软件规模');
    if (item.id === 'gjb-sr-a1') {
      requirePositive('C8','基准研制周期');
      const sheet = sheetCells[item.sheet];
      if (sheet.C11?.formula?.replace(/\s/g,'').toUpperCase() === '=MAX(0,1-C10/C8)') {
        throw new Error('历史工期评分不能作为按期概率，请先复核模型并设置独立承诺工期。');
      }
      if (sheet.C11?.formula === '=C8+C10') requirePositive('C9','承诺工期');
    }
  }
}

export function scheduleAttainment(durations: readonly number[], deadline: unknown) {
  if (!durations.length || typeof deadline !== 'number' || !Number.isFinite(deadline) || deadline <= 0
    || durations.some(v => !Number.isFinite(v) || v < 0)) return undefined;
  const attained = durations.filter(v => v <= deadline).length;
  return { attained, total: durations.length, probability: attained / durations.length };
}
