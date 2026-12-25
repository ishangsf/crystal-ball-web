import { GRID_MAX_ROWS } from '../components/gridLimits';
import type { DecisionTableRunResult } from '../engine/decisionTable';
import type { ScenarioAnalysisResult } from '../engine/scenarios';
import { sensitivityResults } from '../engine/statistics';
import type { PredictorResult } from '../engine/timeSeries';
import type { TornadoAnalysisResult } from '../engine/tornado';
import type { DistributionDefinition, SimulationResult } from '../engine/types';
import type { CellData, ForecastAutoExtractStat, ForecastPreferences, ModelObject, SheetCellMap } from '../types';
import { excelColumnName } from './rangeData';

export type CapabilityMetrics = {
  count: number;
  mean: number;
  stdDev: number;
  lsl?: number;
  usl?: number;
  target?: number;
  cp?: number;
  cpk?: number;
  pp?: number;
  ppk?: number;
  cpm?: number;
  belowLslPct?: number;
  aboveUslPct?: number;
  withinSpecPct?: number;
  dpmo?: number;
};

export const forecastAutoExtractStatLabels: Record<ForecastAutoExtractStat, string> = {
  trials: '试验次数',
  mean: '平均值',
  median: '中间值',
  stdDev: '标准偏差',
  min: '最小值',
  max: '最大值',
  p10: '10% 百分点',
  p50: '50% 百分点',
  p90: '90% 百分点',
};

export const defaultForecastPreferences = (): ForecastPreferences => ({
  defaultView: 'Frequency',
  autoShow: false,
  autoShowWhen: 'stopped',
  precisionEnabled: false,
  precisionMean: true,
  precisionStdDev: false,
  precisionPercentileEnabled: false,
  precisionPercentile: 95,
  precisionMode: 'percent',
  precisionValue: 5,
  filterEnabled: false,
  filterMode: 'include',
  filterMin: undefined,
  filterMax: undefined,
  filterGlobal: false,
  autoExtractEnabled: false,
  autoExtractStats: ['trials', 'mean', 'median', 'stdDev', 'p10', 'p50', 'p90'],
  autoExtractStartCell: 'A1',
  autoExtractIncludeLabels: true,
  autoExtractAutoFormat: true,
  autoExtractDirection: 'vertical',
});

/** Mirrors Oracle ExtractDataOptionsPanel::ValidateSheetName rules (1..31 chars, forbids : \ / ? * [ ]). */
export function validateOracleSheetName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 31) {
    return '工作表名称必须介于 1 到 31 个字符之间，且不可包含字符: : \\ / ? * [ 或 ]';
  }
  if (/[:\\/?*[\]]/.test(trimmed)) {
    return '工作表名称必须介于 1 到 31 个字符之间，且不可包含字符: : \\ / ? * [ 或 ]';
  }
  return null;
}

/** Converts 0-based column index to A..Z..ZZ Excel notation. */
function columnIndexToLetters(index: number): string {
  return excelColumnName(index + 1);
}

function lettersToColumnIndex(letters: string): number {
  let result = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    result = result * 26 + (upper.charCodeAt(i) - 64);
  }
  return result - 1;
}

/** Mirrors Oracle ValidateStartingCell rules (A1 notation, columns A..ZZ, rows 1..GRID_MAX_ROWS). */
export function parseOracleCellAddress(raw: string): { col: number; row: number; normalized: string } | null {
  const cleaned = raw.trim().replace(/\$/g, '').toUpperCase();
  const match = /^([A-Z]{1,2})([1-9]\d{0,3})$/.exec(cleaned);
  if (!match) return null;
  const col = lettersToColumnIndex(match[1]!);
  const row = Number(match[2]) - 1;
  if (col < 0 || col > 701 || row < 0 || row >= GRID_MAX_ROWS) return null;
  return { col, row, normalized: `${match[1]}${row + 1}` };
}

function addrAt(col: number, row: number): string {
  return `${columnIndexToLetters(col)}${row + 1}`;
}

/** Formats exact Oracle Chinese cell comments for Assumptions, Decision Variables, and Forecasts. */
export function formatOracleCellComment(item: ModelObject, distribution?: DistributionDefinition): string {
  if (item.kind === 'assumption') {
    const lines = [`假设: ${item.name}`];
    if (distribution) {
      const paramText = Object.entries(distribution)
        .filter(([key, value]) => key !== 'type' && key !== 'truncation' && typeof value === 'number')
        .map(([key, value]) => `${key}=${value}`)
        .join(', ');
      lines.push(`  分布 = ${distribution.type}${paramText ? ` (${paramText})` : ''}`);
      if (distribution.truncation && (distribution.truncation.lower !== null || distribution.truncation.upper !== null)) {
        lines.push(`  截断 = [${distribution.truncation.lower ?? '-∞'}, ${distribution.truncation.upper ?? '+∞'}]`);
      }
    }
    return lines.join('\n');
  }
  if (item.kind === 'decision') {
    const d = item.decisionDomain;
    const typeLabel = d?.type === 'binary' ? '二进制'
      : d?.type === 'category' ? '类别'
        : d?.type === 'custom' ? '自定义'
          : d?.step !== undefined ? '离散'
            : '连续';
    const lines = [`决策变量: ${item.name}`, `  类型 = ${typeLabel}`];
    if (d) {
      if (d.type === 'custom' && d.customValues?.length) {
        lines.push(`  值 = ${d.customValues.join(', ')}`);
      } else {
        lines.push(`  最小值 = ${d.lower}`);
        lines.push(`  最大值 = ${d.upper}`);
        if (d.step !== undefined) lines.push(`  步长 = ${d.step}`);
      }
    }
    return lines.join('\n');
  }
  const lines = [`预测: ${item.name}`];
  if (item.unit) lines.push(`  单位 = ${item.unit}`);
  if (item.forecastSpecs?.lsl !== undefined) lines.push(`  LSL = ${item.forecastSpecs.lsl}`);
  if (item.forecastSpecs?.usl !== undefined) lines.push(`  USL = ${item.forecastSpecs.usl}`);
  if (item.forecastSpecs?.target !== undefined) lines.push(`  目标 = ${item.forecastSpecs.target}`);
  return lines.join('\n');
}

/** Parses CBDecVarForm custom decision values from either a comma list or a Univer worksheet range. */
export function parseCustomDecisionValues(
  raw: string,
  sheetCells: SheetCellMap,
  activeSheet: string,
): { values: number[]; sourceRange?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { values: [], error: '自定义列表不能为空，请输入至少两个值或单元格范围。' };
  }
  const rangeMatch = /^(?:(.+)!)?\$?([A-Za-z]{1,2})\$?([1-9]\d{0,3}):\$?([A-Za-z]{1,2})\$?([1-9]\d{0,3})$/.exec(trimmed);
  if (rangeMatch) {
    const sheetName = (rangeMatch[1] ?? activeSheet).replace(/^'|'$/g, '').trim();
    const sheet = sheetCells[sheetName];
    if (!sheet) return { values: [], error: `找不到工作表“${sheetName}”。` };
    const c1 = lettersToColumnIndex(rangeMatch[2]!);
    const r1 = Number(rangeMatch[3]) - 1;
    const c2 = lettersToColumnIndex(rangeMatch[4]!);
    const r2 = Number(rangeMatch[5]) - 1;
    const minC = Math.min(c1, c2);
    const maxC = Math.max(c1, c2);
    const minR = Math.min(r1, r2);
    const maxR = Math.max(r1, r2);
    const values: number[] = [];
    for (let r = minR; r <= maxR; r += 1) {
      for (let c = minC; c <= maxC; c += 1) {
        const cell = sheet[addrAt(c, r)];
        const numeric = typeof cell?.value === 'number' ? cell.value : cell?.value !== undefined && String(cell.value).trim() !== '' ? Number(cell.value) : Number.NaN;
        if (Number.isFinite(numeric)) values.push(numeric);
      }
    }
    const unique = [...new Set(values)];
    if (unique.length < 2) {
      return { values: unique, error: '自定义列表必须至少包含两个不同的有限数值。' };
    }
    return { values: unique, sourceRange: `${sheetName}!${addrAt(minC, minR)}:${addrAt(maxC, maxR)}` };
  }

  const tokens = trimmed.split(/[,;，；\s]+/).filter(Boolean);
  const values: number[] = [];
  for (const token of tokens) {
    const numeric = Number(token);
    if (!Number.isFinite(numeric)) {
      return { values: [], error: `无效的自定义数值：“${token}”。` };
    }
    values.push(numeric);
  }
  const unique = [...new Set(values)];
  if (unique.length < 2) {
    return { values: unique, error: '自定义列表必须至少包含两个不同的有限数值。' };
  }
  return { values: unique };
}

/** Non-destructive forecast filtering mirroring Oracle FrcFilterPrefsPanel. */
export function filterForecastValues(
  values: readonly number[],
  prefs?: Pick<ForecastPreferences, 'filterEnabled' | 'filterMode' | 'filterMin' | 'filterMax'>,
): { values: number[]; excludedCount: number } {
  if (!prefs?.filterEnabled) return { values: [...values], excludedCount: 0 };
  const hasMin = typeof prefs.filterMin === 'number' && Number.isFinite(prefs.filterMin);
  const hasMax = typeof prefs.filterMax === 'number' && Number.isFinite(prefs.filterMax);
  if (!hasMin && !hasMax) return { values: [...values], excludedCount: 0 };
  const low = hasMin ? prefs.filterMin! : Number.NEGATIVE_INFINITY;
  const high = hasMax ? prefs.filterMax! : Number.POSITIVE_INFINITY;
  const kept: number[] = [];
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    const inside = value >= low && value <= high;
    if (prefs.filterMode === 'include' ? inside : !inside) kept.push(value);
  }
  return { values: kept, excludedCount: values.length - kept.length };
}

/** Real Six Sigma process capability metrics mirroring Oracle RunStatsPanel / Capability. */
export function computeCapabilityMetrics(
  values: readonly number[],
  specs: { lsl?: number; usl?: number; target?: number },
): CapabilityMetrics | undefined {
  const finite = values.filter((v) => Number.isFinite(v));
  const hasLsl = typeof specs.lsl === 'number' && Number.isFinite(specs.lsl);
  const hasUsl = typeof specs.usl === 'number' && Number.isFinite(specs.usl);
  if (finite.length < 2 || (!hasLsl && !hasUsl)) return undefined;
  const count = finite.length;
  const mean = finite.reduce((sum, v) => sum + v, 0) / count;
  const variance = finite.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (count - 1);
  const stdDev = Math.sqrt(Math.max(0, variance));
  const belowCount = hasLsl ? finite.filter((v) => v < specs.lsl!).length : 0;
  const aboveCount = hasUsl ? finite.filter((v) => v > specs.usl!).length : 0;
  const belowLslPct = hasLsl ? (belowCount / count) * 100 : undefined;
  const aboveUslPct = hasUsl ? (aboveCount / count) * 100 : undefined;
  const withinSpecPct = ((count - belowCount - aboveCount) / count) * 100;
  const dpmo = ((belowCount + aboveCount) / count) * 1_000_000;

  let cp: number | undefined;
  let cpk: number | undefined;
  let cpm: number | undefined;
  if (stdDev > 0) {
    if (hasLsl && hasUsl) {
      cp = (specs.usl! - specs.lsl!) / (6 * stdDev);
      cpk = Math.min((specs.usl! - mean) / (3 * stdDev), (mean - specs.lsl!) / (3 * stdDev));
      const target = typeof specs.target === 'number' && Number.isFinite(specs.target)
        ? specs.target
        : (specs.lsl! + specs.usl!) / 2;
      const tau = Math.sqrt(variance + (mean - target) ** 2);
      if (tau > 0) cpm = (specs.usl! - specs.lsl!) / (6 * tau);
    } else if (hasUsl) {
      cpk = (specs.usl! - mean) / (3 * stdDev);
    } else if (hasLsl) {
      cpk = (mean - specs.lsl!) / (3 * stdDev);
    }
  }
  return {
    count,
    mean,
    stdDev,
    lsl: specs.lsl,
    usl: specs.usl,
    target: specs.target,
    cp,
    cpk,
    pp: cp,
    ppk: cpk,
    cpm,
    belowLslPct,
    aboveUslPct,
    withinSpecPct,
    dpmo,
  };
}

function normalZ(confidencePercent: number): number {
  if (confidencePercent >= 99) return 2.575829;
  if (confidencePercent >= 98) return 2.326348;
  if (confidencePercent >= 95) return 1.959964;
  if (confidencePercent >= 90) return 1.644854;
  return 1.281552;
}

/** Normal-approximation precision control stop check mirroring Oracle RunStoppingPanel + FrcPrecisionPrefsPanel. */
export function evaluateForecastPrecisionReached(
  result: Pick<SimulationResult, 'completedTrials' | 'forecasts'>,
  forecasts: readonly ModelObject[],
  confidencePercent: number,
): boolean {
  if (result.completedTrials < 30) return false;
  const targets = forecasts.filter((item) => item.forecastPreferences?.precisionEnabled);
  if (targets.length === 0) return false;
  const z = normalZ(confidencePercent);
  const n = result.completedTrials;
  for (const forecast of targets) {
    const prefs = forecast.forecastPreferences!;
    const stats = result.forecasts[forecast.id]?.statistics;
    if (!stats || !Number.isFinite(stats.standardDeviation) || stats.standardDeviation === undefined) return false;
    const s = stats.standardDeviation;
    if (prefs.precisionMean) {
      const halfWidth = z * s / Math.sqrt(n);
      const limit = prefs.precisionMode === 'percent'
        ? Math.abs(stats.mean) * (prefs.precisionValue / 100)
        : prefs.precisionValue;
      if (!(limit >= 0 && halfWidth <= limit)) return false;
    }
    if (prefs.precisionStdDev) {
      const halfWidth = z * s / Math.sqrt(2 * (n - 1));
      const limit = prefs.precisionMode === 'percent'
        ? Math.abs(s) * (prefs.precisionValue / 100)
        : prefs.precisionValue;
      if (!(limit >= 0 && halfWidth <= limit)) return false;
    }
  }
  return true;
}

function getForecastStatValue(series: SimulationResult['forecasts'][string], stat: ForecastAutoExtractStat): number {
  const s = series.statistics;
  switch (stat) {
    case 'trials': return s.count;
    case 'mean': return s.mean;
    case 'median': return s.median;
    case 'stdDev': return s.standardDeviation ?? 0;
    case 'min': return s.minimum;
    case 'max': return s.maximum;
    case 'p10': return s.percentiles.p10;
    case 'p50': return s.percentiles.p50;
    case 'p90': return s.percentiles.p90;
  }
}

const headerStyle = { bg: '#d9e5f3', bold: true, color: '#102b49' } as const;
const titleStyle = { bg: '#1e4e79', bold: true, color: '#ffffff' } as const;
const sectionStyle = { bg: '#ececec', bold: true, color: '#111111' } as const;

export function buildReportSheetCells(params: {
  workbookName: string;
  result: SimulationResult;
  assumptions: ModelObject[];
  decisions: ModelObject[];
  forecasts: ModelObject[];
  distributions: Record<string, DistributionDefinition>;
  sections: string[];
  includeLocations: boolean;
  includeComments: boolean;
}): Record<string, CellData> {
  const cells: Record<string, CellData> = {};
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(col, row)] = style ? { value, style } : { value };
  };
  let row = 0;
  set(0, row, `Crystal Ball 报表 — ${params.workbookName}`, titleStyle);
  row += 2;

  if (params.sections.includes('Model summary')) {
    set(0, row, '模型摘要', sectionStyle); row += 1;
    set(0, row, '完成试验数', headerStyle); set(1, row, params.result.completedTrials); row += 1;
    set(0, row, '计算错误数', headerStyle); set(1, row, params.result.calculationErrors); row += 1;
    set(0, row, '随机种子', headerStyle); set(1, row, params.result.seed); row += 1;
    set(0, row, '假设 / 决策 / 预测', headerStyle); set(1, row, `${params.assumptions.length} / ${params.decisions.length} / ${params.forecasts.length}`); row += 1;
    row += 1;
  }

  if (params.sections.includes('Forecasts') || params.sections.includes('Statistics') || params.sections.includes('Percentiles')) {
    set(0, row, '预测统计汇总', sectionStyle); row += 1;
    const headers = ['预测名称', ...(params.includeLocations ? ['单元格'] : []), '平均值', '中间值', '标准偏差', '最小值', '最大值', 'P10', 'P50', 'P90', ...(params.includeComments ? ['注释'] : [])];
    headers.forEach((label, col) => set(col, row, label, headerStyle));
    row += 1;
    for (const forecast of params.forecasts) {
      const series = params.result.forecasts[forecast.id];
      if (!series) continue;
      let col = 0;
      set(col++, row, forecast.name);
      if (params.includeLocations) set(col++, row, `${forecast.sheet}!${forecast.address}`);
      set(col++, row, Number(series.statistics.mean.toFixed(6)));
      set(col++, row, Number(series.statistics.median.toFixed(6)));
      set(col++, row, Number((series.statistics.standardDeviation ?? 0).toFixed(6)));
      set(col++, row, Number(series.statistics.minimum.toFixed(6)));
      set(col++, row, Number(series.statistics.maximum.toFixed(6)));
      set(col++, row, Number(series.statistics.percentiles.p10.toFixed(6)));
      set(col++, row, Number(series.statistics.percentiles.p50.toFixed(6)));
      set(col++, row, Number(series.statistics.percentiles.p90.toFixed(6)));
      if (params.includeComments) set(col, row, formatOracleCellComment(forecast));
      row += 1;
    }
    row += 1;
  }

  if (params.sections.includes('Assumptions')) {
    set(0, row, '假设列表', sectionStyle); row += 1;
    const headers = ['假设名称', ...(params.includeLocations ? ['单元格'] : []), '分布类型', '参数', ...(params.includeComments ? ['注释'] : [])];
    headers.forEach((label, col) => set(col, row, label, headerStyle));
    row += 1;
    for (const asm of params.assumptions) {
      const dist = params.distributions[asm.id];
      let col = 0;
      set(col++, row, asm.name);
      if (params.includeLocations) set(col++, row, `${asm.sheet}!${asm.address}`);
      set(col++, row, dist?.type ?? '未定义');
      set(col++, row, dist ? Object.entries(dist).filter(([k, v]) => k !== 'type' && k !== 'truncation' && typeof v === 'number').map(([k, v]) => `${k}=${v}`).join(', ') : '—');
      if (params.includeComments) set(col, row, formatOracleCellComment(asm, dist));
      row += 1;
    }
    row += 1;
  }

  if (params.sections.includes('Decision variables')) {
    set(0, row, '决策变量列表', sectionStyle); row += 1;
    const headers = ['决策变量名称', ...(params.includeLocations ? ['单元格'] : []), '类型', '下限', '上限', '步长', ...(params.includeComments ? ['注释'] : [])];
    headers.forEach((label, col) => set(col, row, label, headerStyle));
    row += 1;
    for (const dec of params.decisions) {
      const d = dec.decisionDomain;
      let col = 0;
      set(col++, row, dec.name);
      if (params.includeLocations) set(col++, row, `${dec.sheet}!${dec.address}`);
      set(col++, row, d?.type ?? (d?.step !== undefined ? 'discrete' : 'continuous'));
      set(col++, row, d?.lower ?? '—');
      set(col++, row, d?.upper ?? '—');
      set(col++, row, d?.step ?? '—');
      if (params.includeComments) set(col, row, formatOracleCellComment(dec));
      row += 1;
    }
  }
  return cells;
}

export function buildExtractionSheetCells(params: {
  result: SimulationResult;
  types: string[];
  forecasts: ModelObject[];
  assumptions: ModelObject[];
  startCell: string;
  includeLabels: boolean;
  includeLocations: boolean;
  autoFormat: boolean;
}): Record<string, CellData> {
  const origin = parseOracleCellAddress(params.startCell) ?? { col: 0, row: 0, normalized: 'A1' };
  const cells: Record<string, CellData> = {};
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(origin.col + col, origin.row + row)] = params.autoFormat && style ? { value, style } : { value };
  };
  let row = 0;

  for (const type of params.types) {
    if (type === 'Statistics' && params.forecasts.length > 0) {
      if (params.includeLabels) { set(0, row++, '统计值', sectionStyle); }
      const headers = ['预测名称', ...(params.includeLocations ? ['单元格'] : []), '试验次数', '平均值', '中间值', '标准偏差', '最小值', '最大值'];
      if (params.includeLabels) { headers.forEach((h, c) => set(c, row, h, headerStyle)); row += 1; }
      for (const f of params.forecasts) {
        const s = params.result.forecasts[f.id]?.statistics;
        if (!s) continue;
        let c = 0;
        if (params.includeLabels) set(c++, row, f.name);
        if (params.includeLabels && params.includeLocations) set(c++, row, `${f.sheet}!${f.address}`);
        set(c++, row, s.count);
        set(c++, row, Number(s.mean.toFixed(6)));
        set(c++, row, Number(s.median.toFixed(6)));
        set(c++, row, Number((s.standardDeviation ?? 0).toFixed(6)));
        set(c++, row, Number(s.minimum.toFixed(6)));
        set(c, row, Number(s.maximum.toFixed(6)));
        row += 1;
      }
      row += 1;
    } else if (type === 'Percentiles' && params.forecasts.length > 0) {
      if (params.includeLabels) { set(0, row++, '百分位数', sectionStyle); }
      const headers = ['预测名称', ...(params.includeLocations ? ['单元格'] : []), 'P10', 'P25', 'P50', 'P75', 'P90'];
      if (params.includeLabels) { headers.forEach((h, c) => set(c, row, h, headerStyle)); row += 1; }
      for (const f of params.forecasts) {
        const p = params.result.forecasts[f.id]?.statistics.percentiles;
        if (!p) continue;
        let c = 0;
        if (params.includeLabels) set(c++, row, f.name);
        if (params.includeLabels && params.includeLocations) set(c++, row, `${f.sheet}!${f.address}`);
        set(c++, row, Number(p.p10.toFixed(6)));
        set(c++, row, Number(p.p25.toFixed(6)));
        set(c++, row, Number(p.p50.toFixed(6)));
        set(c++, row, Number(p.p75.toFixed(6)));
        set(c, row, Number(p.p90.toFixed(6)));
        row += 1;
      }
      row += 1;
    } else if (type === 'Sensitivity' && params.forecasts.length > 0 && params.assumptions.length > 0) {
      const target = params.forecasts[0]!;
      const targetSeries = params.result.forecasts[target.id];
      const inputSeries = params.assumptions.map((a) => ({ label: a.name, values: params.result.assumptions[a.id]?.values ?? [] }));
      if (targetSeries) {
        const rows = sensitivityResults(inputSeries, targetSeries.values);
        if (params.includeLabels) {
          set(0, row++, `敏感性 (${target.name})`, sectionStyle);
          ['假设名称', '等级相关', '方差贡献'].forEach((h, c) => set(c, row, h, headerStyle));
          row += 1;
        }
        for (const item of rows) {
          set(0, row, item.label);
          set(1, row, Number(item.rankCorrelation.toFixed(6)));
          set(2, row, Number(item.contributionToVariance.toFixed(6)));
          row += 1;
        }
        row += 1;
      }
    } else if (type === 'Values') {
      const cols = [
        ...params.forecasts.map((f) => ({ name: f.name, values: params.result.forecasts[f.id]?.values ?? [] })),
        ...params.assumptions.map((a) => ({ name: a.name, values: params.result.assumptions[a.id]?.values ?? [] })),
      ];
      if (cols.length > 0) {
        const maxRows = Math.min(200, params.result.completedTrials);
        if (params.includeLabels) {
          set(0, row++, `试验值（前 ${maxRows} 次）`, sectionStyle);
          set(0, row, '试验序号', headerStyle);
          cols.forEach((col, i) => set(i + 1, row, col.name, headerStyle));
          row += 1;
        }
        for (let t = 0; t < maxRows; t += 1) {
          set(0, row, t + 1);
          cols.forEach((col, i) => set(i + 1, row, Number((col.values[t] ?? 0).toFixed(6))));
          row += 1;
        }
        row += 1;
      }
    }
  }
  return cells;
}

/** Writes a single forecast's auto-extract stats starting at startCell, vertically or horizontally. */
export function buildForecastAutoExtractCells(params: {
  forecast: ModelObject;
  series: SimulationResult['forecasts'][string];
  prefs: ForecastPreferences;
}): Record<string, CellData> {
  const origin = parseOracleCellAddress(params.prefs.autoExtractStartCell) ?? { col: 0, row: 0, normalized: 'A1' };
  const cells: Record<string, CellData> = {};
  const format = params.prefs.autoExtractAutoFormat;
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(origin.col + col, origin.row + row)] = format && style ? { value, style } : { value };
  };
  const stats = params.prefs.autoExtractStats.length > 0 ? params.prefs.autoExtractStats : (['mean', 'stdDev'] as ForecastAutoExtractStat[]);
  if (params.prefs.autoExtractDirection === 'horizontal') {
    if (params.prefs.autoExtractIncludeLabels) {
      set(0, 0, params.forecast.name, headerStyle);
      stats.forEach((st, i) => set(i + 1, 0, forecastAutoExtractStatLabels[st], headerStyle));
      set(0, 1, `${params.forecast.sheet}!${params.forecast.address}`);
      stats.forEach((st, i) => set(i + 1, 1, Number(getForecastStatValue(params.series, st).toFixed(6))));
    } else {
      stats.forEach((st, i) => set(i, 0, Number(getForecastStatValue(params.series, st).toFixed(6))));
    }
  } else {
    let r = 0;
    if (params.prefs.autoExtractIncludeLabels) {
      set(0, r, params.forecast.name, headerStyle);
      set(1, r, `${params.forecast.sheet}!${params.forecast.address}`, headerStyle);
      r += 1;
    }
    for (const st of stats) {
      if (params.prefs.autoExtractIncludeLabels) {
        set(0, r, forecastAutoExtractStatLabels[st]);
        set(1, r, Number(getForecastStatValue(params.series, st).toFixed(6)));
      } else {
        set(0, r, Number(getForecastStatValue(params.series, st).toFixed(6)));
      }
      r += 1;
    }
  }
  return cells;
}

export function buildDecisionTableSheetCells(result: DecisionTableRunResult): Record<string, CellData> {
  const cells: Record<string, CellData> = {};
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(col, row)] = style ? { value, style } : { value };
  };
  set(0, 0, `决策表结果 — ${result.definition.name}`, titleStyle);
  const headers = [...result.definition.variables.map((v) => v.name), '目标预测'];
  headers.forEach((h, c) => set(c, 2, h, headerStyle));
  result.rows.slice(0, 200).forEach((row, idx) => {
    result.definition.variables.forEach((v, c) => set(c, 3 + idx, Number((row.values[v.id] ?? 0).toFixed(6))));
    set(result.definition.variables.length, 3 + idx, Number(row.targetValue.toFixed(6)));
  });
  return cells;
}

export function buildScenarioSheetCells(analysis: ScenarioAnalysisResult, targetName: string): Record<string, CellData> {
  const cells: Record<string, CellData> = {};
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(col, row)] = style ? { value, style } : { value };
  };
  set(0, 0, `方案分析结果 — ${analysis.definition.name}`, titleStyle);
  set(0, 2, '指标', headerStyle); set(1, 2, '值', headerStyle);
  set(0, 3, '目标预测'); set(1, 3, targetName);
  set(0, 4, '匹配试验数'); set(1, 4, analysis.matchedTrials);
  set(0, 5, '总试验数'); set(1, 5, analysis.totalTrials);
  set(0, 6, '发生概率'); set(1, 6, `${(analysis.probability * 100).toFixed(2)}%`);
  if (analysis.forecast) {
    set(0, 7, '条件均值'); set(1, 7, Number(analysis.forecast.statistics.mean.toFixed(6)));
    set(0, 8, '条件中位数'); set(1, 8, Number(analysis.forecast.statistics.median.toFixed(6)));
    set(0, 9, '条件标准差'); set(1, 9, Number((analysis.forecast.statistics.standardDeviation ?? 0).toFixed(6)));
  }
  return cells;
}

export function buildTornadoSheetCells(result: TornadoAnalysisResult, targetName: string): Record<string, CellData> {
  const cells: Record<string, CellData> = {};
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(col, row)] = style ? { value, style } : { value };
  };
  set(0, 0, `Tornado 分析结果 — ${targetName}`, titleStyle);
  ['假设名称', '低分位目标均值', '高分位目标均值', '低分位变化', '高分位变化', '影响幅度'].forEach((h, c) => set(c, 2, h, headerStyle));
  result.items.forEach((item, idx) => {
    set(0, 3 + idx, item.assumptionName);
    set(1, 3 + idx, Number(item.lowTargetMean.toFixed(6)));
    set(2, 3 + idx, Number(item.highTargetMean.toFixed(6)));
    set(3, 3 + idx, Number(item.lowDelta.toFixed(6)));
    set(4, 3 + idx, Number(item.highDelta.toFixed(6)));
    set(5, 3 + idx, Number(item.impact.toFixed(6)));
  });
  return cells;
}

export function buildPredictorSheetCells(result: PredictorResult): Record<string, CellData> {
  const cells: Record<string, CellData> = {};
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(col, row)] = style ? { value, style } : { value };
  };
  set(0, 0, `预测器结果 — ${result.definition.name}`, titleStyle);
  ['期间序号', '预测值', '下置信界', '上置信界'].forEach((h, c) => set(c, 2, h, headerStyle));
  result.forecasts.forEach((point, idx) => {
    set(0, 3 + idx, point.period);
    set(1, 3 + idx, Number(point.value.toFixed(6)));
    set(2, 3 + idx, Number(point.lower.toFixed(6)));
    set(3, 3 + idx, Number(point.upper.toFixed(6)));
  });
  return cells;
}

export function buildCorrelationMatrixSheetCells(params: {
  matrixName: string;
  startCell: string;
  orientation: 'lower' | 'upper';
  includeNames: boolean;
  format: boolean;
  variables: Array<{ id: string; name: string; address?: string }>;
  values: Record<string, number>;
}): Record<string, CellData> {
  const origin = parseOracleCellAddress(params.startCell) ?? { col: 0, row: 0, normalized: 'A1' };
  const cells: Record<string, CellData> = {};
  const set = (col: number, row: number, value: string | number, style?: CellData['style']) => {
    cells[addrAt(origin.col + col, origin.row + row)] = params.format && style ? { value, style } : { value };
  };
  const pairKey = (a: string, b: string) => [a, b].sort().join('::');
  let rowOffset = 0;

  if (params.includeNames) {
    set(0, rowOffset, params.matrixName || 'Matrix1', titleStyle);
    params.variables.forEach((v, c) => {
      set(1 + c, rowOffset, v.name || v.address || v.id, headerStyle);
    });
    rowOffset += 1;
  }

  params.variables.forEach((rowVar, r) => {
    const colStart = params.includeNames ? 1 : 0;
    if (params.includeNames) {
      set(0, rowOffset + r, rowVar.name || rowVar.address || rowVar.id, headerStyle);
    }
    params.variables.forEach((colVar, c) => {
      if (r === c) {
        set(colStart + c, rowOffset + r, 1, sectionStyle);
        return;
      }
      const inTriangle = params.orientation === 'lower' ? r > c : r < c;
      if (inTriangle) {
        const coeff = params.values[pairKey(rowVar.id, colVar.id)] ?? 0;
        set(colStart + c, rowOffset + r, Number(coeff.toFixed(3)));
      }
    });
  });

  return cells;
}
