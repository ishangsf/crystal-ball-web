import { unzipWorkbookBounded } from '../io/boundedZip';

import { exponentialRateToMean, lognormalFromArithmetic } from '../engine/distributions';
import type { DistributionDefinition, DistributionTruncation } from '../engine/types';

const textDecoder = new TextDecoder('utf-8');
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const MAX_ENTRIES = 5_000;

export type OracleCbObjectReference = {
  name: string;
  target: string;
};

export type OracleCbDataBlock = {
  cell: string;
  encodedCharacters: number;
  decodedBytes: number;
  prefix: string;
  entropy: number;
};

export type OracleCbAdapter = {
  id: string;
  label: string;
  family: '7.x' | '11.1.x' | 'mixed' | 'unknown';
  status: 'supported' | 'partial' | 'unsupported';
  evidence: string[];
};

export type OracleCbSemanticMapping = {
  objectName: string;
  sourceTarget: string;
  sheet: string;
  address: string;
  kind: 'assumption' | 'forecast' | 'decision' | 'unknown';
  label: string | null;
  value: string | number | null;
  formula: string | null;
  confidence: 'high' | 'medium' | 'unknown';
  evidence: string[];
  warnings: string[];
  distributionCandidate: OracleCbDistributionCandidate;
};

export type OracleCbDistributionCandidate =
  | {
    status: 'resolved';
    requiresManualConfirmation: true;
    distributionType: DistributionDefinition['type'];
    distribution: DistributionDefinition;
    parameters: Record<string, number>;
    parameterCells: Record<string, string>;
    visibleDistributionText: string;
    evidence: string[];
    diagnostic: null;
  }
  | {
    status: 'unresolved';
    requiresManualConfirmation: true;
    distributionType: null;
    distribution: null;
    parameters: null;
    parameterCells: Record<string, string>;
    visibleDistributionText: string | null;
    evidence: string[];
    diagnostic: string;
  };

export type OracleCbCorrelationReference = {
  name: string;
  target: string;
};

export type OracleCbEmbeddedAssumption = {
  sheet: string;
  address: string;
  kind: 'assumption' | 'decision' | 'forecast';
  label: string;
  distributionType: DistributionDefinition['type'] | null;
  distribution: DistributionDefinition | null;
  parameters: Record<string, number> | null;
  truncation: DistributionTruncation | null;
  text: string;
  diagnostic: string | null;
};

export type OracleCbCorrelationMatrix = {
  sheet: string;
  range: string;
  labels: string[];
  matrix: number[][];
};

export type OracleCbForecastStatisticBinding = {
  targetSheet: string;
  targetAddress: string;
  forecastSheet: string;
  forecastAddress: string;
  statisticIndex: number;
  formula: string;
  source: 'formula' | 'auto-extract';
};

export type ForecastStatisticBinding = OracleCbForecastStatisticBinding;

export type OracleCbRecognitionReport = {
  recognized: boolean;
  confidence: 'none' | 'medium' | 'high';
  sourceType: 'xlsx' | 'xlsm';
  hasVbaProject: boolean;
  hiddenDataSheet: string | null;
  versions: string[];
  objectReferences: OracleCbObjectReference[];
  correlationReferences: OracleCbCorrelationReference[];
  embeddedAssumptions: OracleCbEmbeddedAssumption[];
  correlationMatrices: OracleCbCorrelationMatrix[];
  forecastStatisticBindings: OracleCbForecastStatisticBinding[];
  blockMetadata: Array<{ name: string; value: string }>;
  dataBlocks: OracleCbDataBlock[];
  adapter: OracleCbAdapter;
  semanticMappings: OracleCbSemanticMapping[];
  mappingCoverage: { high: number; medium: number; unknown: number };
  warnings: string[];
};

function decodeXml(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function getAttribute(tag: string, name: string) {
  const escaped = name.replace(':', '\\:');
  const match = new RegExp(`(?:^|\\s)${escaped}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match ? decodeXml(match[1] ?? match[2] ?? '') : null;
}

function decodeEntry(entries: Record<string, Uint8Array>, name: string) {
  const key = Object.keys(entries).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key ? textDecoder.decode(entries[key]) : null;
}

function normalizeWorkbookTarget(target: string) {
  const normalized = target.replace(/\\/g, '/').replace(/^\//, '');
  return normalized.startsWith('xl/') ? normalized : `xl/${normalized.replace(/^\.\//, '')}`;
}

function readSharedStrings(xml: string | null) {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)].map((item) => (
    [...item[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((text) => decodeXml(text[1])).join('')
  ));
}

function unpackHex(value: string) {
  if (value.length < 64) return null;
  let unpacked = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    unpacked += String.fromCharCode(code & 0xff, code >>> 8);
  }
  return unpacked.length % 2 === 0 && /^[0-9a-f]+$/i.test(unpacked) ? unpacked : null;
}

function byteEntropy(bytes: Uint8Array) {
  if (!bytes.length) return 0;
  const frequencies = new Uint32Array(256);
  bytes.forEach((value) => { frequencies[value] += 1; });
  let entropy = 0;
  frequencies.forEach((count) => {
    if (!count) return;
    const probability = count / bytes.length;
    entropy -= probability * Math.log2(probability);
  });
  return entropy;
}

function hexToBytes(hex: string) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

function extractVersions(values: string[]) {
  const versions = new Set<string>();
  values.forEach((value) => {
    for (const match of value.matchAll(/\b(?:7(?:\.\d+){1,3}|11\.1(?:\.\d+){1,3})\b/g)) versions.add(match[0]);
  });
  return [...versions].sort();
}

type OracleSheetDefinition = {
  name: string;
  relationshipId: string;
  state: string | null;
};

type OracleVisibleCell = {
  value: string | number | null;
  formula: string | null;
};

type OracleVisibleSheetCells = Record<string, Record<string, OracleVisibleCell>>;

function parseOracleCellValue(type: string | null, valueText: string | undefined, inlineText: string, sharedStrings: string[]) {
  if (type === 's') return valueText === undefined ? '' : sharedStrings[Number(valueText)] ?? '';
  if (type === 'inlineStr') return inlineText;
  if (type === 'str') return decodeXml(valueText ?? '');
  if (type === 'b') return valueText === '1' ? 1 : 0;
  if (type === 'e') return decodeXml(valueText ?? '#错误');
  if (valueText === undefined || valueText === '') return null;
  const numeric = Number(valueText);
  return Number.isFinite(numeric) ? numeric : decodeXml(valueText);
}

function readVisibleWorkbookCells(
  entries: Record<string, Uint8Array>,
  sheets: OracleSheetDefinition[],
  relationships: Map<string, string>,
  sharedStrings: string[],
) {
  const result: OracleVisibleSheetCells = {};
  for (const sheet of sheets) {
    if (sheet.name === 'CB_DATA_') continue;
    const target = relationships.get(sheet.relationshipId);
    const worksheetXml = target ? decodeEntry(entries, normalizeWorkbookTarget(target)) : null;
    if (!worksheetXml) continue;
    const cells: Record<string, OracleVisibleCell> = {};
    for (const match of worksheetXml.matchAll(/<c\b([^>]*?)(?:\/\s*>|>([\s\S]*?)<\/c>)/gi)) {
      const address = getAttribute(match[1], 'r');
      if (!address) continue;
      const body = match[2] ?? '';
      const valueText = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(body)?.[1];
      const inlineText = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((item) => decodeXml(item[1])).join('');
      const formulaText = /<f\b[^>]*>([\s\S]*?)<\/f>|<f\b[^>]*\/\s*>/i.exec(body)?.[1];
      const formula = formulaText ? `=${decodeXml(formulaText)}` : null;
      const value = parseOracleCellValue(getAttribute(match[1], 't'), valueText, inlineText, sharedStrings);
      if (value !== null || formula) cells[address.toUpperCase()] = { value, formula };
    }
    result[sheet.name] = cells;
  }
  return result;
}

function parseOracleTarget(target: string) {
  const match = /^((?:'[^']+'|[^!]+))!\$?([A-Z]+)\$?(\d+)$/i.exec(target.trim().replace(/^=/, ''));
  if (!match) return null;
  const sheet = match[1].replace(/^'|'$/g, '').replace(/''/g, "'");
  return { sheet, address: `${match[2].toUpperCase()}${match[3]}` };
}

type ForecastBindingCellLike = {
  value?: string | number | null;
  formula?: string | null;
};

type ForecastBindingDefinedNameLike = {
  name: string;
  formula?: string;
  value?: string;
};

function parseStatisticLabelIndex(rawLabel: string): number | undefined {
  const label = rawLabel.replace(/&gt;/gi, '>').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!label) return undefined;
  if (/^(?:no\.?\s*of\s*trials|number\s+of\s+trials|trials|trial\s+count)$/.test(label)) return 1;
  if (/^(?:mean|average)$/.test(label) || /^avg\.?\s+/.test(label)) return 2;
  if (/^median$/.test(label)) return 3;
  if (/^mode$/.test(label)) return 4;
  if (/^(?:standard\s*deviation|std\.?\s*dev\.?|stdev)$/.test(label)) return 5;
  if (/^variance$/.test(label)) return 6;
  if (/^skewness$/.test(label)) return 7;
  if (/^kurtosis$/.test(label)) return 8;
  if (/^coeff(?:icient)?\.?\s*of\s*vari(?:ability|ation)$/.test(label)) return 9;
  if (/^minimum$/.test(label)) return 10;
  if (/^maximum$/.test(label)) return 11;
  if (/^range(?:\s*width)?$/.test(label)) return 12;
  if (/^mean\s*std\.?\s*error$/.test(label)) return 13;
  return undefined;
}

function splitCellAddressParts(address: string) {
  const match = /^([A-Z]+)(\d+)$/i.exec(address);
  return match ? { column: columnNumber(match[1]), row: Number(match[2]) } : null;
}

function isNumericWritableCell(cell: ForecastBindingCellLike | undefined) {
  return Boolean(cell && !cell.formula && typeof cell.value === 'number' && Number.isFinite(cell.value));
}

function tokenizeSemanticWords(text: string | null | undefined) {
  if (!text) return new Set<string>();
  return new Set(
    text
      .replace(/&gt;/gi, '>')
      .toLowerCase()
      .replace(/^avg\.?\s+/, '')
      .split(/[^a-z0-9>]+/)
      .filter((token) => token.length >= 2 && !['of', 'the', 'per', 'for', 'and'].includes(token)),
  );
}

function formulaReferencesTarget(
  formula: string | null | undefined,
  formulaSheet: string,
  targetSheet: string,
  targetAddress: string,
) {
  if (!formula) return false;
  const escapedAddress = targetAddress.replace(/^([A-Z]+)(\d+)$/i, '\\$?$1\\$?$2');
  if (formulaSheet === targetSheet) {
    return new RegExp(`(?:^|[^A-Z0-9_!])${escapedAddress}(?![0-9A-Z_])`, 'i').test(formula);
  }
  const escapedSheet = targetSheet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:'${escapedSheet}'|${escapedSheet})!${escapedAddress}(?![0-9A-Z_])`, 'i').test(formula);
}

/**
 * Unified ForecastCellRef / CB.GetForeStatFN binding extractor shared by
 * standardXlsx.ts and oracleCbReader.ts.
 *
 * - Explicit `_xll.CB.GetForeStatFN(cell, index)` callbacks are extracted for
 *   any workbook.
 * - Auto Extract writebacks (without explicit formulas) are strictly gated on
 *   Oracle Crystal Ball `CBCR_*` (ExcelCellRef / ForecastCellRef anchor) and
 *   `CB_*` forecast defined names so ordinary spreadsheets with "Mean" or
 *   "Standard Deviation" input tables are never falsely matched.
 */
export function extractForecastStatisticBindings(
  cells: Record<string, Record<string, ForecastBindingCellLike>>,
  definedNames: ForecastBindingDefinedNameLike[] = [],
): ForecastStatisticBinding[] {
  const bindings: ForecastStatisticBinding[] = [];
  const occupied = new Set<string>();
  const addBinding = (binding: ForecastStatisticBinding) => {
    const key = `${binding.targetSheet}\u0000${binding.targetAddress}\u0000${binding.forecastSheet}\u0000${binding.forecastAddress}\u0000${binding.statisticIndex}`;
    if (occupied.has(key)) return;
    occupied.add(key);
    bindings.push(binding);
  };

  // 1. Explicit CB.GetForeStatFN formula references (supported on any workbook).
  const callback = /(?:_xll\.)?CB\.GetForeStatFN\s*\(\s*([^,]+?)\s*,\s*(\d+)\s*\)/gi;
  for (const [targetSheet, sheetCells] of Object.entries(cells)) {
    for (const [targetAddress, cell] of Object.entries(sheetCells)) {
      if (!cell.formula) continue;
      for (const match of cell.formula.matchAll(callback)) {
        const raw = match[1]!.trim();
        const local = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(raw);
        const cross = /^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]{1,3})\$?(\d+)$/i.exec(raw);
        const reference = local
          ? { sheet: targetSheet, address: `${local[1]!.toUpperCase()}${local[2]}` }
          : cross
            ? { sheet: (cross[1] ?? cross[2]!).replace(/''/g, "'"), address: `${cross[3]!.toUpperCase()}${cross[4]}` }
            : null;
        const statisticIndex = Number(match[2]);
        if (reference && Number.isSafeInteger(statisticIndex) && statisticIndex >= 1 && statisticIndex <= 14) {
          addBinding({
            targetSheet,
            targetAddress: targetAddress.toUpperCase(),
            forecastSheet: reference.sheet,
            forecastAddress: reference.address,
            statisticIndex,
            formula: cell.formula,
            source: 'formula',
          });
        }
      }
    }
  }

  // 2. Crystal Ball CB7.ForecastCellRef Auto Extract anchors via CBCR_* + CB_*.
  const cbForecasts: Array<{ sheet: string; address: string; row: number; column: number; label: string | null; formula: string }> = [];
  const cbAssumptionRows = new Set<string>();
  const cbcrAnchors: Array<{ sheet: string; address: string; row: number; column: number }> = [];

  for (const entry of definedNames) {
    const rawTarget = entry.formula ?? entry.value ?? '';
    const parsed = parseOracleTarget(rawTarget);
    if (!parsed || !cells[parsed.sheet]) continue;
    const parts = splitCellAddressParts(parsed.address);
    if (!parts) continue;
    const cell = cells[parsed.sheet]?.[parsed.address];
    if (/^CB_[0-9a-f]{32}$/i.test(entry.name)) {
      if (cell?.formula && !/GetForeStatFN/i.test(cell.formula)) {
        const leftLabel = cells[parsed.sheet]?.[`${columnLetters(Math.max(1, parts.column - 1))}${parts.row}`]?.value;
        cbForecasts.push({
          sheet: parsed.sheet,
          address: parsed.address,
          row: parts.row,
          column: parts.column,
          label: typeof leftLabel === 'string' && leftLabel.trim() ? leftLabel.trim() : null,
          formula: cell.formula,
        });
      } else if (cell && !cell.formula) {
        cbAssumptionRows.add(`${parsed.sheet}\u0000${parts.row}`);
      }
    } else if (/^CBCR_[0-9a-f]{32}$/i.test(entry.name)) {
      cbcrAnchors.push({ sheet: parsed.sheet, address: parsed.address, row: parts.row, column: parts.column });
    }
  }

  if (!cbcrAnchors.length || !cbForecasts.length) return bindings;

  const chooseForecastSource = (
    targetSheet: string,
    targetAddress: string,
    statisticIndex: number,
    targetLabel: string | null,
  ) => {
    const targetParts = splitCellAddressParts(targetAddress);
    if (!targetParts) return null;
    const sameSheetForecasts = cbForecasts.filter((forecast) => (
      forecast.sheet === targetSheet
        && forecast.address !== targetAddress
        && !formulaReferencesTarget(forecast.formula, forecast.sheet, targetSheet, targetAddress)
    ));
    if (!sameSheetForecasts.length) return null;
    const labelTokens = tokenizeSemanticWords(targetLabel);
    return [...sameSheetForecasts].sort((left, right) => {
      const score = (item: typeof sameSheetForecasts[number]) => {
        let value = 0;
        if (statisticIndex !== 1 && item.row === targetParts.row && item.column < targetParts.column) value -= 1_000;
        if (labelTokens.size && item.label) {
          const itemTokens = tokenizeSemanticWords(item.label);
          let overlap = 0;
          for (const token of labelTokens) if (itemTokens.has(token)) overlap += 1;
          value -= overlap * 250;
        }
        if (item.column === targetParts.column && item.row < targetParts.row) value -= 400;
        return value + Math.abs(item.row - targetParts.row) * 5 + Math.abs(item.column - targetParts.column);
      };
      return score(left) - score(right);
    })[0] ?? null;
  };

  const occupiedTargets = new Set(bindings.map((binding) => `${binding.targetSheet}\u0000${binding.targetAddress}`));
  const seenAnchors = new Set<string>();

  for (const anchor of cbcrAnchors) {
    const anchorKey = `${anchor.sheet}\u0000${anchor.address}`;
    if (seenAnchors.has(anchorKey)) continue;
    seenAnchors.add(anchorKey);

    const sheetCells = cells[anchor.sheet];
    if (!sheetCells) continue;
    const anchorCell = sheetCells[anchor.address];
    if (!anchorCell || anchorCell.formula) continue;
    // Skip CBCR parameter cell references sitting on the same row as a CB_* assumption.
    if (cbAssumptionRows.has(`${anchor.sheet}\u0000${anchor.row}`)) continue;

    // Case A: Auto Extract with "Include labels" (anchor is label cell, e.g. Piston Displacement!C32="Mean", value in D32).
    if (typeof anchorCell.value === 'string' && parseStatisticLabelIndex(anchorCell.value) !== undefined) {
      const valueCol = columnLetters(anchor.column + 1);
      const labelCol = columnLetters(anchor.column);
      for (let row = anchor.row; row < anchor.row + 20; row += 1) {
        const labelCell = sheetCells[`${labelCol}${row}`];
        const targetAddress = `${valueCol}${row}`;
        const valueCell = sheetCells[targetAddress];
        if (!labelCell || typeof labelCell.value !== 'string' || !isNumericWritableCell(valueCell)) break;
        const statisticIndex = parseStatisticLabelIndex(labelCell.value);
        if (statisticIndex === undefined) continue;
        const targetKey = `${anchor.sheet}\u0000${targetAddress}`;
        if (occupiedTargets.has(targetKey)) continue;
        const source = chooseForecastSource(anchor.sheet, targetAddress, statisticIndex, labelCell.value);
        if (!source) continue;
        occupiedTargets.add(targetKey);
        addBinding({
          targetSheet: anchor.sheet,
          targetAddress,
          forecastSheet: source.sheet,
          forecastAddress: source.address,
          statisticIndex,
          formula: '',
          source: 'auto-extract',
        });
      }
      continue;
    }

    // Case B: Auto Extract value anchor (e.g. Portfolio Revisited!C20..C21, Workforce!Summary!J9/J12/J13).
    if (!isNumericWritableCell(anchorCell)) continue;
    const valueCol = columnLetters(anchor.column);
    const leftLabelCol = anchor.column > 1 ? columnLetters(anchor.column - 1) : null;
    for (let row = anchor.row; row < anchor.row + 20; row += 1) {
      const targetAddress = `${valueCol}${row}`;
      const valueCell = sheetCells[targetAddress];
      if (!isNumericWritableCell(valueCell)) break;
      const leftLabelValue = leftLabelCol ? sheetCells[`${leftLabelCol}${row}`]?.value : null;
      const leftLabel = typeof leftLabelValue === 'string' ? leftLabelValue : null;
      const statisticIndex = leftLabel ? parseStatisticLabelIndex(leftLabel) : undefined;
      if (statisticIndex === undefined) {
        if (row === anchor.row) break;
        break;
      }
      const targetKey = `${anchor.sheet}\u0000${targetAddress}`;
      if (occupiedTargets.has(targetKey)) continue;
      const source = chooseForecastSource(anchor.sheet, targetAddress, statisticIndex, leftLabel);
      if (!source) continue;
      occupiedTargets.add(targetKey);
      addBinding({
        targetSheet: anchor.sheet,
        targetAddress,
        forecastSheet: source.sheet,
        forecastAddress: source.address,
        statisticIndex,
        formula: '',
        source: 'auto-extract',
      });
    }
  }

  return bindings;
}

function columnNumber(column: string) {
  return [...column.toUpperCase()].reduce((total, character) => total * 26 + character.charCodeAt(0) - 64, 0);
}

function columnLetters(value: number) {
  let current = value;
  let result = '';
  while (current > 0) {
    const remainder = (current - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    current = Math.floor((current - 1) / 26);
  }
  return result || 'A';
}

function findRowLabel(sheetCells: Record<string, OracleVisibleCell> | undefined, address: string) {
  if (!sheetCells) return null;
  const match = /^([A-Z]+)(\d+)$/i.exec(address);
  if (!match) return null;
  const row = match[2];
  for (let index = columnNumber(match[1]) - 1; index >= 1; index -= 1) {
    const candidate = `${columnLetters(index)}${row}`;
    const value = sheetCells[candidate]?.value;
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function cellReference(sheet: string, address: string) {
  return `${sheet}!${address}`;
}

function numericVisibleCell(
  sheetCells: Record<string, OracleVisibleCell> | undefined,
  sheet: string,
  address: string,
) {
  const value = sheetCells?.[address]?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Builds a non-executable candidate from the visible parameter table only.
 * CB_DATA_ payloads and DevKit private indexes are intentionally absent from
 * this function. The caller must still obtain explicit human confirmation.
 */
function buildVisibleDistributionCandidate(
  sheet: string,
  sheetCells: Record<string, OracleVisibleCell> | undefined,
  targetAddress: string,
): OracleCbDistributionCandidate {
  const rowMatch = /^(?:[A-Z]+)(\d+)$/i.exec(targetAddress);
  if (!rowMatch || !sheetCells) {
    return {
      status: 'unresolved',
      requiresManualConfirmation: true,
      distributionType: null,
      distribution: null,
      parameters: null,
      parameterCells: {},
      visibleDistributionText: null,
      evidence: [],
      diagnostic: '未找到目标单元格所在的可见参数行。',
    };
  }
  const row = rowMatch[1];
  const isSameRow = (address: string) => /\d+$/.exec(address)?.[0] === row;
  const distributionCell = Object.entries(sheetCells).find(([address, cell]) => (
    isSameRow(address)
      && typeof cell.value === 'string'
      && /\b(normal|triangular|uniform|lognormal)\b/i.test(cell.value)
  ));
  const visibleDistributionText = typeof distributionCell?.[1].value === 'string' ? distributionCell[1].value : null;
  if (!visibleDistributionText) {
    return {
      status: 'unresolved',
      requiresManualConfirmation: true,
      distributionType: null,
      distribution: null,
      parameters: null,
      parameterCells: {},
      visibleDistributionText: null,
      evidence: [],
      diagnostic: '可见参数行未包含可识别的分布文本；未从私有结构推断分布。',
    };
  }

  const distributionText = visibleDistributionText.toLowerCase();
  const evidence = [`可见分布文本：${visibleDistributionText}`, `可见参数行：${sheet}!${row}`];
  let parameterCells: Record<string, string> = {};

  // Oracle 示例的可见参数表并不总是把分布放在固定列：Cell Phone 使用
  // F/G/H，而 Loan Process、Toxic Waste Site 使用 E/F 或 G/H/I。先保留
  // 旧版固定列作为优先布局，再从同一可见行、分布文本左侧的有限数值中
  // 选择所需数量的最后几个单元格。绝不跨行，也不读取 CB_DATA_ 私有载荷。
  const numericRowCells = Object.entries(sheetCells)
    .filter(([address, cell]) => isSameRow(address) && typeof cell.value === 'number' && Number.isFinite(cell.value) && address !== targetAddress)
    .sort(([left], [right]) => columnNumber(left.replace(/\d+$/, '')) - columnNumber(right.replace(/\d+$/, '')));
  const distributionColumn = distributionCell ? columnNumber(distributionCell[0].replace(/\d+$/, '')) : Number.POSITIVE_INFINITY;
  const genericColumns = (count: number) => numericRowCells
    .filter(([address]) => columnNumber(address.replace(/\d+$/, '')) < distributionColumn)
    .slice(-count)
    .map(([address]) => address.replace(/\d+$/, ''));
  const uniqueColumnSets = (fixedColumns: string[], count: number) => {
    const sets = [fixedColumns, genericColumns(count)];
    return sets.filter((columns, index) => columns.length === count && sets.findIndex((candidate) => candidate.join(',') === columns.join(',')) === index);
  };
  const chooseParameters = (
    names: string[],
    fixedColumns: string[],
    validate: (values: number[]) => boolean,
  ) => {
    const attempts = uniqueColumnSets(fixedColumns, names.length);
    let firstAttempt: { columns: string[]; values: Array<number | null> } | null = null;
    for (const columns of attempts) {
      const values = columns.map((column) => numericVisibleCell(sheetCells, sheet, `${column}${row}`));
      if (!firstAttempt) firstAttempt = { columns, values };
      if (values.every((value): value is number => value !== null) && validate(values)) {
        const selected = Object.fromEntries(names.map((name, index) => [name, values[index]!])) as Record<string, number>;
        const selectedCells = Object.fromEntries(names.map((name, index) => [name, cellReference(sheet, `${columns[index]}${row}`)])) as Record<string, string>;
        return { values: values as number[], parameters: selected, parameterCells: selectedCells };
      }
    }
    if (firstAttempt) {
      parameterCells = Object.fromEntries(names.map((name, index) => [name, cellReference(sheet, `${firstAttempt!.columns[index]}${row}`)]));
      firstAttempt.values.forEach((value, index) => evidence.push(value === null
        ? `参数 ${names[index]}：${cellReference(sheet, `${firstAttempt!.columns[index]}${row}`)} 不是有限数值`
        : `参数 ${names[index]}：${cellReference(sheet, `${firstAttempt!.columns[index]}${row}`)}=${value}`));
    }
    return null;
  };
  const unresolved = (diagnostic: string): OracleCbDistributionCandidate => ({
    status: 'unresolved',
    requiresManualConfirmation: true,
    distributionType: null,
    distribution: null,
    parameters: null,
    parameterCells,
    visibleDistributionText,
    evidence,
    diagnostic,
  });

  if (/\bnormal\b/i.test(distributionText)) {
    const selected = chooseParameters(['mean', 'standardDeviation'], ['F', 'G'], ([, standardDeviation]) => standardDeviation > 0);
    if (!selected) return unresolved('可见正态分布参数不完整或标准差不大于 0。');
    parameterCells = selected.parameterCells;
    evidence.push(...Object.entries(selected.parameterCells).map(([name, address]) => `参数 ${name}：${address}=${selected.parameters[name]}`));
    const { mean, standardDeviation } = selected.parameters;
    return {
      status: 'resolved',
      requiresManualConfirmation: true,
      distributionType: 'normal',
      distribution: { type: 'normal', mean, standardDeviation },
      parameters: { mean, standardDeviation },
      parameterCells,
      visibleDistributionText,
      evidence,
      diagnostic: null,
    };
  }
  if (/\btriangular\b/i.test(distributionText)) {
    const selected = chooseParameters(['minimum', 'likeliest', 'maximum'], ['F', 'G', 'H'], ([minimum, likeliest, maximum]) => minimum <= likeliest && likeliest <= maximum && minimum < maximum);
    if (!selected) {
      return unresolved('可见三角分布参数不完整或不满足最小值 ≤ 最可能值 ≤ 最大值。');
    }
    parameterCells = selected.parameterCells;
    evidence.push(...Object.entries(selected.parameterCells).map(([name, address]) => `参数 ${name}：${address}=${selected.parameters[name]}`));
    const { minimum, likeliest, maximum } = selected.parameters;
    return {
      status: 'resolved',
      requiresManualConfirmation: true,
      distributionType: 'triangular',
      distribution: { type: 'triangular', minimum, likeliest, maximum },
      parameters: { minimum, likeliest, maximum },
      parameterCells,
      visibleDistributionText,
      evidence,
      diagnostic: null,
    };
  }
  if (/\buniform\b/i.test(distributionText)) {
    const selected = chooseParameters(['minimum', 'maximum'], ['F', 'G'], ([minimum, maximum]) => minimum < maximum);
    if (!selected) return unresolved('可见均匀分布参数不完整或最小值不小于最大值。');
    parameterCells = selected.parameterCells;
    evidence.push(...Object.entries(selected.parameterCells).map(([name, address]) => `参数 ${name}：${address}=${selected.parameters[name]}`));
    const { minimum, maximum } = selected.parameters;
    return {
      status: 'resolved',
      requiresManualConfirmation: true,
      distributionType: 'uniform',
      distribution: { type: 'uniform', minimum, maximum },
      parameters: { minimum, maximum },
      parameterCells,
      visibleDistributionText,
      evidence,
      diagnostic: null,
    };
  }
  if (/\blognormal\b/i.test(distributionText)) {
    const hasLocation = /\blocation\b/i.test(distributionText);
    const names = hasLocation ? ['location', 'mean', 'standardDeviation'] : ['mean', 'standardDeviation'];
    const selected = chooseParameters(names, hasLocation ? ['F', 'G', 'H'] : ['F', 'G'], (values) => {
      const location = hasLocation ? values[0] : 0;
      const mean = hasLocation ? values[1] : values[0];
      const standardDeviation = hasLocation ? values[2] : values[1];
      return Number.isFinite(location) && Number.isFinite(mean) && Number.isFinite(standardDeviation)
        && standardDeviation > 0 && mean > location;
    });
    if (!selected) return unresolved('可见对数正态分布参数不完整、标准差不大于 0 或均值不大于位置参数。');
    const location = hasLocation ? selected.parameters.location : 0;
    const arithmeticMean = hasLocation ? selected.parameters.mean : selected.parameters.mean;
    const arithmeticStandardDeviation = hasLocation ? selected.parameters.standardDeviation : selected.parameters.standardDeviation;
    const shiftedMean = arithmeticMean - location;
    const logVariance = Math.log1p((arithmeticStandardDeviation / shiftedMean) ** 2);
    const logStandardDeviation = Math.sqrt(logVariance);
    const logMean = Math.log(shiftedMean) - logVariance / 2;
    if (!(Number.isFinite(logMean) && Number.isFinite(logStandardDeviation) && logStandardDeviation > 0)) {
      return unresolved('可见对数正态分布参数转换到对数空间后不是有限值。');
    }
    parameterCells = selected.parameterCells;
    const parameters = { location, logMean, logStandardDeviation };
    evidence.push(...Object.entries(selected.parameterCells).map(([name, address]) => `可见参数 ${name}：${address}=${selected.parameters[name]}`));
    evidence.push(`算术空间参数已转换为开放模型对数空间：location=${location}、logMean=${logMean}、logStandardDeviation=${logStandardDeviation}`);
    if (!hasLocation) evidence.push('两参数 Lognormal 文本未显示 location，按 Oracle 两参数形式解释为 location=0；仍需人工确认。');
    return {
      status: 'resolved',
      requiresManualConfirmation: true,
      distributionType: 'lognormal',
      distribution: { type: 'lognormal', location, logMean, logStandardDeviation },
      parameters,
      parameterCells,
      visibleDistributionText,
      evidence,
      diagnostic: null,
    };
  }
  if (/\bexponential\b/i.test(distributionText)) {
    // Crystal Ball 指数分布以「率」λ（EXPONENTIAL_RATE）显示，均值 = 1/λ。
    // 本项目 canonical 形式存均值，此处把可见 rate 转成 mean。
    const selected = chooseParameters(['rate'], ['F'], ([rate]) => rate > 0);
    if (!selected) return unresolved('可见指数分布参数不完整或率不大于 0。');
    parameterCells = selected.parameterCells;
    evidence.push(...Object.entries(selected.parameterCells).map(([name, address]) => `参数 ${name}：${address}=${selected.parameters[name]}`));
    const { rate } = selected.parameters;
    let mean: number;
    try {
      mean = exponentialRateToMean(rate);
    } catch (error) {
      return unresolved(`可见指数分布率 ${rate} 无法转换为有限均值：${error instanceof Error ? error.message : String(error)}`);
    }
    evidence.push(`Crystal Ball 指数率 λ=${rate} 已转换为均值 mean=${mean}（mean = 1/λ）。`);
    return {
      status: 'resolved',
      requiresManualConfirmation: true,
      distributionType: 'exponential',
      distribution: { type: 'exponential', mean },
      parameters: { rate, mean },
      parameterCells,
      visibleDistributionText,
      evidence,
      diagnostic: null,
    };
  }
  return unresolved(`可见分布“${visibleDistributionText}”暂不在开放模型候选范围内。`);
}

function classifyOracleMapping(label: string | null, cell: OracleVisibleCell | undefined) {
  const text = label?.toLowerCase() ?? '';
  const assumption = /actual|input|uncertainty|minutes?|long distance|percentage|percent|%|假设|输入|不确定|分钟|长途|百分比/.test(text);
  const forecast = /cost savings|forecast|output|result|saving|预测|结果|节省|输出/.test(text);
  const decision = /decision|choose|plan|决策|方案|选择/.test(text);
  const evidence: string[] = [];
  if (label) evidence.push(`同一行标签“${label}”`);
  if (cell?.formula) evidence.push('目标单元格包含公式');
  if (typeof cell?.value === 'number') evidence.push('目标单元格为数值');
  if (assumption) return { kind: 'assumption' as const, confidence: 'high' as const, evidence };
  if (forecast) return { kind: 'forecast' as const, confidence: 'high' as const, evidence };
  if (decision) return { kind: 'decision' as const, confidence: 'high' as const, evidence };
  if (cell?.formula) return { kind: 'forecast' as const, confidence: 'medium' as const, evidence };
  if (cell && cell.value !== null) return { kind: 'unknown' as const, confidence: 'medium' as const, evidence };
  return { kind: 'unknown' as const, confidence: 'unknown' as const, evidence };
}

function buildOracleAdapter(versions: string[], recognized: boolean, mappingCount: number): OracleCbAdapter {
  const has7 = versions.some((version) => version.startsWith('7.'));
  const has11 = versions.some((version) => version.startsWith('11.1.'));
  const family: OracleCbAdapter['family'] = has7 && has11 ? 'mixed' : has7 ? '7.x' : has11 ? '11.1.x' : 'unknown';
  const exactSupported = versions.some((version) => version === '7.0.0.0' || version === '7.2.0.0' || version === '11.1.3869.0' || version.startsWith('11.1.2.4.'));
  const status: OracleCbAdapter['status'] = !recognized || family === 'unknown' ? 'unsupported' : exactSupported ? 'supported' : 'partial';
  const evidence = versions.length ? [`识别版本：${versions.join('、')}`] : ['未识别可用版本标签'];
  if (mappingCount) evidence.push(`已定位 ${mappingCount} 个可审计对象引用`);
  return {
    id: family === 'unknown' ? 'oracle-unknown' : `oracle-${family.replace('.', '-')}`,
    label: status === 'supported' ? `${family === 'mixed' ? '7.x / 11.1.x' : family} 只读适配器` : status === 'partial' ? `${family} 部分适配器` : '未知版本只读适配器',
    family,
    status,
    evidence,
  };
}

function parseCommentScalar(raw: string): number | null {
  let value = raw.trim().replace(/\s*\(\s*=[^)]*\)\s*$/, '').trim();
  if (!value) return null;
  if (/^\+?\s*infinity$/i.test(value)) return Number.POSITIVE_INFINITY;
  if (/^-\s*infinity$/i.test(value)) return Number.NEGATIVE_INFINITY;
  value = value.replace(/^\$/, '').trim();
  const negative = /^\(.*\)$/.test(value);
  value = value.replace(/^\(|\)$/g, '').trim();
  const percent = /%$/.test(value);
  value = value.replace(/%/g, '').replace(/[$,\s]/g, '');
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return (negative ? -numeric : numeric) / (percent ? 100 : 1);
}

function parseCommentDistribution(text: string): {
  kind: 'assumption' | 'decision' | 'forecast';
  label: string;
  distribution: DistributionDefinition | null;
  parameters: Record<string, number> | null;
  truncation: DistributionTruncation | null;
  diagnostic: string | null;
} {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const header = /^(Assumption|Forecast|Decision Variable):\s*(.+)$/im.exec(normalized);
  const rawKind = header?.[1]?.toLowerCase() ?? '';
  const kind: 'assumption' | 'decision' | 'forecast' = rawKind === 'forecast' ? 'forecast' : rawKind === 'decision variable' ? 'decision' : 'assumption';
  const label = (header?.[2] ?? '').trim();
  if (kind !== 'assumption') {
    return { kind, label, distribution: null, parameters: null, truncation: null, diagnostic: null };
  }

  const distributionName = /([A-Za-z][A-Za-z0-9 -]*?)\s+distribution\b/i.exec(normalized)?.[1]?.trim().toLowerCase() ?? null;
  const parameters: Record<string, number> = {};
  for (const match of normalized.matchAll(/^\s*(Minimum|Likeliest|Maximum|Mean|Standard\s+Dev\.?|Std\.?\s+Dev\.?|Location|Scale|Shape|Rate)\s*=?\s*(.+?)\s*$/gim)) {
    const key = match[1].toLowerCase().replace(/[^a-z]/g, '');
    const value = parseCommentScalar(match[2]);
    if (value === null) continue;
    if (key === 'minimum') parameters.minimum = value;
    else if (key === 'likeliest') parameters.likeliest = value;
    else if (key === 'maximum') parameters.maximum = value;
    else if (key === 'mean') parameters.mean = value;
    else if (key === 'standarddev' || key === 'stddev') parameters.standardDeviation = value;
    else if (key === 'location') parameters.location = value;
    else if (key === 'scale') parameters.scale = value;
    else if (key === 'shape') parameters.shape = value;
    else if (key === 'rate') parameters.rate = value;
  }

  let truncation: DistributionTruncation | null = null;
  const range = /Selected range is\s*from\s*(.+?)\s+to\s*(.+?)(?=\n|$)/i.exec(normalized);
  if (range) {
    const lower = parseCommentScalar(range[1]);
    const upper = parseCommentScalar(range[2]);
    const lowerBound = lower !== null && Number.isFinite(lower) ? lower : null;
    const upperBound = upper !== null && Number.isFinite(upper) ? upper : null;
    if (lowerBound !== null && upperBound !== null && !(lowerBound < upperBound)) {
      return { kind, label, distribution: null, parameters: null, truncation: null, diagnostic: '注释分布截断下界必须小于上界。' };
    }
    if (lowerBound !== null || upperBound !== null) truncation = { lower: lowerBound, upper: upperBound };
  }

  const unresolved = (diagnostic: string) => ({ kind, label, distribution: null, parameters: null, truncation, diagnostic });
  if (!distributionName || distributionName === 'custom') {
    return unresolved('注释未包含可解析的标准分布定义。');
  }

  const finite = (key: string) => Number.isFinite(parameters[key]);
  let distribution: DistributionDefinition | null = null;
  if (distributionName === 'normal') {
    if (!finite('mean') || !finite('standardDeviation') || parameters.standardDeviation <= 0) return unresolved('注释正态分布参数不完整或标准差不大于 0。');
    distribution = { type: 'normal', mean: parameters.mean, standardDeviation: parameters.standardDeviation };
  } else if (distributionName === 'triangular') {
    if (!finite('minimum') || !finite('likeliest') || !finite('maximum')
      || !(parameters.minimum <= parameters.likeliest && parameters.likeliest <= parameters.maximum && parameters.minimum < parameters.maximum)) {
      return unresolved('注释三角分布参数不完整或不满足最小值 ≤ 最可能值 ≤ 最大值。');
    }
    distribution = { type: 'triangular', minimum: parameters.minimum, likeliest: parameters.likeliest, maximum: parameters.maximum };
  } else if (distributionName === 'uniform') {
    if (!finite('minimum') || !finite('maximum') || !(parameters.minimum < parameters.maximum)) return unresolved('注释均匀分布参数不完整或最小值不小于最大值。');
    distribution = { type: 'uniform', minimum: parameters.minimum, maximum: parameters.maximum };
  } else if (distributionName === 'lognormal') {
    const location = finite('location') ? parameters.location : 0;
    const mean = parameters.mean;
    const standardDeviation = parameters.standardDeviation;
    if (!Number.isFinite(mean) || !Number.isFinite(standardDeviation) || !(standardDeviation > 0) || !(mean > location)) {
      return unresolved('注释对数正态分布参数不完整、标准差不大于 0 或均值不大于位置参数。');
    }
    const converted = lognormalFromArithmetic(location, mean, standardDeviation);
    if (!Number.isFinite(converted.logMean) || !Number.isFinite(converted.logStandardDeviation)) return unresolved('注释对数正态分布参数转换失败。');
    distribution = { type: 'lognormal', ...converted };
  } else if (distributionName === 'weibull') {
    if (!finite('location') || !finite('scale') || !finite('shape') || !(parameters.scale > 0) || !(parameters.shape > 0)) {
      return unresolved('注释威布尔分布参数不完整。');
    }
    distribution = { type: 'weibull', location: parameters.location, scale: parameters.scale, shape: parameters.shape };
  } else if (distributionName === 'betapart' || distributionName === 'betapert') {
    if (!finite('minimum') || !finite('likeliest') || !finite('maximum')
      || !(parameters.minimum <= parameters.likeliest && parameters.likeliest <= parameters.maximum && parameters.minimum < parameters.maximum)) {
      return unresolved('注释 BetaPERT 分布参数不完整。');
    }
    distribution = { type: 'beta-pert', minimum: parameters.minimum, likeliest: parameters.likeliest, maximum: parameters.maximum };
  } else if (distributionName === 'exponential') {
    if (finite('rate') && parameters.rate > 0) {
      try { distribution = { type: 'exponential', mean: exponentialRateToMean(parameters.rate) }; } catch { return unresolved('注释指数分布率无效。'); }
    } else if (finite('mean') && parameters.mean > 0) {
      distribution = { type: 'exponential', mean: parameters.mean };
    } else return unresolved('注释指数分布参数不完整。');
  } else if (distributionName === 'gamma') {
    if (!finite('location')) parameters.location = 0;
    if (!finite('scale') || !finite('shape') || !(parameters.scale > 0) || !(parameters.shape > 0)) return unresolved('注释 Gamma 分布参数不完整。');
    distribution = { type: 'gamma', location: parameters.location, scale: parameters.scale, shape: parameters.shape };
  } else {
    return unresolved(`注释分布“${distributionName}”暂不在开放模型解析范围内。`);
  }
  return { kind, label, distribution: truncation ? { ...distribution, truncation } : distribution, parameters, truncation, diagnostic: null };
}

function resolveArchiveRelative(baseDirectory: string, target: string) {
  const normalized = target.startsWith('/') ? target.slice(1) : `${baseDirectory}/${target}`;
  const parts: string[] = [];
  for (const part of normalized.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function readOracleComments(
  entries: Record<string, Uint8Array>,
  sheets: OracleSheetDefinition[],
  relationships: Map<string, string>,
) {
  const comments: Array<{ sheet: string; address: string; text: string }> = [];
  for (const sheet of sheets) {
    const target = relationships.get(sheet.relationshipId);
    if (!target) continue;
    const sheetPath = normalizeWorkbookTarget(target);
    const relsPath = sheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
    const sheetRels = decodeEntry(entries, relsPath);
    if (!sheetRels) continue;
    const directory = sheetPath.slice(0, sheetPath.lastIndexOf('/'));
    for (const match of sheetRels.matchAll(/<Relationship\b[^>]*\/?\s*>/gi)) {
      if (!/comments/i.test(getAttribute(match[0], 'Type') ?? '')) continue;
      const commentTarget = getAttribute(match[0], 'Target');
      if (!commentTarget) continue;
      const xml = decodeEntry(entries, resolveArchiveRelative(directory, commentTarget));
      if (!xml) continue;
      for (const comment of xml.matchAll(/<comment\b([^>]*)>([\s\S]*?)<\/comment>/gi)) {
        const address = getAttribute(comment[1], 'ref');
        if (!address) continue;
        const text = [...comment[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((item) => decodeXml(item[1])).join('');
        if (text.trim()) comments.push({ sheet: sheet.name, address: address.toUpperCase(), text });
      }
    }
  }
  return comments;
}

function parseOracleRangeTarget(target: string) {
  const cleaned = target.trim().replace(/^=/, '').replace(/^"|"$/g, '');
  const match = /^((?:'[^']+'|[^!]+))!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/i.exec(cleaned);
  if (!match) return null;
  const sheet = match[1].replace(/^'|'$/g, '').replace(/''/g, "'");
  return {
    sheet,
    startColumn: columnNumber(match[2]),
    startRow: Number(match[3]),
    endColumn: columnNumber(match[4]),
    endRow: Number(match[5]),
  };
}

function numericMatrixCell(cells: Record<string, OracleVisibleCell> | undefined, address: string) {
  const value = cells?.[address]?.value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(/,/g, '').trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function extractCorrelationMatrixFromRange(
  sheet: string,
  cells: Record<string, OracleVisibleCell> | undefined,
  range: NonNullable<ReturnType<typeof parseOracleRangeTarget>>,
): OracleCbCorrelationMatrix | null {
  if (!cells) return null;
  const rowCount = range.endRow - range.startRow + 1;
  const columnCount = range.endColumn - range.startColumn + 1;
  if (rowCount < 2 || columnCount < 2 || rowCount !== columnCount) return null;
  const size = rowCount;
  const rowLabels = Array.from({ length: size }, (_, index) => {
    const value = cells[`${columnLetters(range.startColumn - 1)}${range.startRow + index}`]?.value;
    return typeof value === 'string' ? value.trim() : '';
  });
  const columnLabels = Array.from({ length: size }, (_, index) => {
    const value = cells[`${columnLetters(range.startColumn + index)}${range.startRow - 1}`]?.value;
    return typeof value === 'string' ? value.trim() : '';
  });
  const labels = columnLabels.every(Boolean) ? columnLabels : rowLabels;
  if (!labels.every(Boolean)) return null;
  if (rowLabels.every(Boolean) && rowLabels.some((label, index) => label !== labels[index])) return null;
  const matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => 0));
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const value = numericMatrixCell(cells, `${columnLetters(range.startColumn + column)}${range.startRow + row}`);
      if (value !== null) {
        if (value < -1 || value > 1) return null;
        matrix[row][column] = value;
      }
    }
  }
  for (let index = 0; index < size; index += 1) matrix[index][index] = 1;
  for (let row = 0; row < size; row += 1) {
    for (let column = row + 1; column < size; column += 1) {
      if (matrix[row][column] === 0 && matrix[column][row] !== 0) matrix[row][column] = matrix[column][row];
      else if (matrix[column][row] === 0 && matrix[row][column] !== 0) matrix[column][row] = matrix[row][column];
    }
  }
  return { sheet, range: `${columnLetters(range.startColumn)}${range.startRow}:${columnLetters(range.endColumn)}${range.endRow}`, labels, matrix };
}

export function recognizeOracleCbWorkbook(archive: Uint8Array): OracleCbRecognitionReport {
  if (archive.byteLength > MAX_ARCHIVE_BYTES) throw new Error('工作簿超过只读导入器的 50 MB 安全限制。');
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipWorkbookBounded(archive);
  } catch {
    throw new Error('文件不是有效的 .xlsx/.xlsm OOXML 工作簿。');
  }
  const entryNames = Object.keys(entries);
  if (entryNames.length > MAX_ENTRIES) throw new Error('工作簿包含过多内部文件。');
  const uncompressedSize = Object.values(entries).reduce((sum, entry) => sum + entry.byteLength, 0);
  if (uncompressedSize > MAX_UNCOMPRESSED_BYTES) throw new Error('工作簿解压后超过 200 MB 安全限制。');

  const workbookXml = decodeEntry(entries, 'xl/workbook.xml');
  const relationshipsXml = decodeEntry(entries, 'xl/_rels/workbook.xml.rels');
  if (!workbookXml || !relationshipsXml) throw new Error('工作簿缺少必要的 OOXML 结构。');

  const sheetTags = [...workbookXml.matchAll(/<sheet\b[^>]*\/?\s*>/gi)].map((match) => match[0]);
  const sheetDefinitions: OracleSheetDefinition[] = sheetTags.map((tag) => ({
    name: getAttribute(tag, 'name') ?? '',
    relationshipId: getAttribute(tag, 'r:id') ?? '',
    state: getAttribute(tag, 'state'),
  }));
  const dataSheetTag = sheetTags.find((tag) => getAttribute(tag, 'name') === 'CB_DATA_');
  const dataSheetRelationshipId = dataSheetTag ? getAttribute(dataSheetTag, 'r:id') : null;
  const dataSheetState = dataSheetTag ? getAttribute(dataSheetTag, 'state') : null;
  const relationships = [...relationshipsXml.matchAll(/<Relationship\b[^>]*\/?\s*>/gi)].map((match) => match[0]);
  const relationshipTargets = new Map(relationships.map((tag) => [getAttribute(tag, 'Id') ?? '', getAttribute(tag, 'Target') ?? '']));
  const dataRelationship = relationships.find((tag) => getAttribute(tag, 'Id') === dataSheetRelationshipId);
  const dataSheetTarget = dataRelationship ? getAttribute(dataRelationship, 'Target') : null;
  const dataSheetXml = dataSheetTarget ? decodeEntry(entries, normalizeWorkbookTarget(dataSheetTarget)) : null;

  const definedNames = [...workbookXml.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/gi)].map((match) => ({
    name: getAttribute(match[1], 'name') ?? '',
    value: decodeXml(match[2]).replace(/^'|'$/g, ''),
  }));
  const objectReferences = definedNames
    .filter((item) => /^CB_[0-9a-f]{32}$/i.test(item.name) && /!\$?[A-Z]+\$?\d+/i.test(item.value))
    .map((item) => ({ name: item.name, target: item.value }));
  const correlationReferences = definedNames
    .filter((item) => /^CBCR_[0-9a-f]{32}$/i.test(item.name) && /!\$?[A-Z]+\$?\d+/i.test(item.value))
    .map((item) => ({ name: item.name, target: item.value }));
  const blockMetadata = definedNames.filter((item) => /^CB_Block/i.test(item.name));

  const sharedStrings = readSharedStrings(decodeEntry(entries, 'xl/sharedStrings.xml'));
  const visibleCells = readVisibleWorkbookCells(entries, sheetDefinitions, relationshipTargets, sharedStrings);
  const embeddedAssumptions: OracleCbEmbeddedAssumption[] = readOracleComments(entries, sheetDefinitions, relationshipTargets)
    .map((comment) => {
      const parsed = parseCommentDistribution(comment.text);
      return {
        sheet: comment.sheet,
        address: comment.address,
        kind: parsed.kind,
        label: parsed.label,
        distributionType: parsed.distribution?.type ?? null,
        distribution: parsed.distribution,
        parameters: parsed.parameters,
        truncation: parsed.truncation,
        text: comment.text,
        diagnostic: parsed.diagnostic,
      };
    });
  const correlationMatrices: OracleCbCorrelationMatrix[] = [];
  const seenMatrixRanges = new Set<string>();
  for (const reference of objectReferences) {
    const range = parseOracleRangeTarget(reference.target);
    if (!range || !visibleCells[range.sheet]) continue;
    const matrix = extractCorrelationMatrixFromRange(range.sheet, visibleCells[range.sheet], range);
    if (!matrix) continue;
    const key = `${matrix.sheet}\u0000${matrix.range}`;
    if (seenMatrixRanges.has(key)) continue;
    seenMatrixRanges.add(key);
    correlationMatrices.push(matrix);
  }
  const forecastStatisticBindings = extractForecastStatisticBindings(visibleCells, definedNames);
  const semanticMappings: OracleCbSemanticMapping[] = objectReferences.map((reference) => {
    const target = parseOracleTarget(reference.target);
    const cell = target ? visibleCells[target.sheet]?.[target.address] : undefined;
    const label = target ? findRowLabel(visibleCells[target.sheet], target.address) : null;
    const classification = classifyOracleMapping(label, cell);
    const distributionCandidate = target
      ? buildVisibleDistributionCandidate(target.sheet, visibleCells[target.sheet], target.address)
      : {
        status: 'unresolved' as const,
        requiresManualConfirmation: true as const,
        distributionType: null,
        distribution: null,
        parameters: null,
        parameterCells: {},
        visibleDistributionText: null,
        evidence: [],
        diagnostic: '对象引用无法解析为工作表和单元格。',
      };
    const warnings = [
      ...(classification.kind === 'unknown' ? ['未能从可见标签或公式确定对象类型。'] : []),
      '这是只读语义候选，进入开放模型前必须人工确认。',
      ...(distributionCandidate.status === 'unresolved' ? [distributionCandidate.diagnostic] : ['分布候选仅来自可见参数表，仍必须人工确认后才能执行。']),
    ];
    return {
      objectName: reference.name,
      sourceTarget: reference.target,
      sheet: target?.sheet ?? '',
      address: target?.address ?? '',
      kind: classification.kind,
      label,
      value: cell?.value ?? null,
      formula: cell?.formula ?? null,
      confidence: classification.confidence,
      evidence: [...classification.evidence, ...distributionCandidate.evidence],
      warnings,
      distributionCandidate,
    };
  });
  const mappingCoverage = semanticMappings.reduce((coverage, mapping) => {
    coverage[mapping.confidence] += 1;
    return coverage;
  }, { high: 0, medium: 0, unknown: 0 });
  const dataBlocks: OracleCbDataBlock[] = [];
  if (dataSheetXml) {
    for (const cell of dataSheetXml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
      if (getAttribute(cell[1], 't') !== 's') continue;
      const valueIndex = /<v>(\d+)<\/v>/i.exec(cell[2]);
      const sharedValue = valueIndex ? sharedStrings[Number(valueIndex[1])] : undefined;
      if (!sharedValue) continue;
      const hex = unpackHex(sharedValue);
      if (!hex) continue;
      const bytes = hexToBytes(hex);
      dataBlocks.push({
        cell: getAttribute(cell[1], 'r') ?? '',
        encodedCharacters: sharedValue.length,
        decodedBytes: bytes.length,
        prefix: hex.slice(0, 16).toUpperCase(),
        entropy: Number(byteEntropy(bytes).toFixed(4)),
      });
    }
  }

  const hasVbaProject = entryNames.some((name) => name.toLowerCase() === 'xl/vbaproject.bin');
  const recognized = Boolean(dataSheetTag && (objectReferences.length || blockMetadata.length || dataBlocks.length));
  const confidence = !recognized ? 'none' : dataBlocks.length && objectReferences.length ? 'high' : 'medium';
  const versions = extractVersions([...blockMetadata.map((item) => item.value), ...sharedStrings]);
  const warnings: string[] = [];
  if (recognized && !dataBlocks.length) warnings.push('已识别 Crystal Ball 元数据，但未发现可分析的私有数据块。');
  if (dataBlocks.length) warnings.push('私有数据块仅完成结构识别，尚未映射为开放模型对象。');
  if (hasVbaProject) warnings.push('工作簿包含 VBA；只读导入器不会执行宏。');
  if (dataSheetTag && dataSheetState !== 'hidden' && dataSheetState !== 'veryHidden') warnings.push('CB_DATA_ 工作表不是隐藏状态，文件可能被其他工具修改。');
  const adapter = buildOracleAdapter(versions, recognized, semanticMappings.length);
  if (correlationReferences.length) warnings.push(`发现 ${correlationReferences.length} 个相关性引用，当前仅登记引用关系，参数仍需人工复核。`);
  if (semanticMappings.length) warnings.push('已生成只读语义候选；导入开放模型前必须人工确认。');
  if (recognized && adapter.status === 'unsupported') warnings.push('版本不在兼容矩阵，当前不生成可执行对象。');

  return {
    recognized,
    confidence,
    sourceType: hasVbaProject ? 'xlsm' : 'xlsx',
    hasVbaProject,
    hiddenDataSheet: dataSheetTag ? 'CB_DATA_' : null,
    versions,
    objectReferences,
    correlationReferences,
    embeddedAssumptions,
    correlationMatrices,
    forecastStatisticBindings,
    blockMetadata,
    dataBlocks,
    adapter,
    semanticMappings,
    mappingCoverage,
    warnings,
  };
}
