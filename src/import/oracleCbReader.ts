import { unzipWorkbookBounded } from '../io/boundedZip';

import { exponentialRateToMean } from '../engine/distributions';
import type { DistributionDefinition } from '../engine/types';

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

export type OracleCbRecognitionReport = {
  recognized: boolean;
  confidence: 'none' | 'medium' | 'high';
  sourceType: 'xlsx' | 'xlsm';
  hasVbaProject: boolean;
  hiddenDataSheet: string | null;
  versions: string[];
  objectReferences: OracleCbObjectReference[];
  correlationReferences: OracleCbCorrelationReference[];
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
  const match = /^((?:'[^']+'|[^!]+))!\$?([A-Z]+)\$?(\d+)$/i.exec(target.trim());
  if (!match) return null;
  const sheet = match[1].replace(/^'|'$/g, '').replace(/''/g, "'");
  return { sheet, address: `${match[2].toUpperCase()}${match[3]}` };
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
    blockMetadata,
    dataBlocks,
    adapter,
    semanticMappings,
    mappingCoverage,
    warnings,
  };
}
