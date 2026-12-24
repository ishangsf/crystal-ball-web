import { unzipWorkbookBounded } from './boundedZip';
import { strToU8, zipSync } from 'fflate';
import type { CellData, SheetCellMap, SheetMergedRangeMap, WorkbookCalculation, WorkbookDefinedName, XlsxPreservation } from '../types';
import { normalizeCellAddress } from '../model/formulaEngine';
import { extractForecastStatisticBindings, type ForecastStatisticBinding } from '../import/oracleCbReader';

export { extractForecastStatisticBindings, type ForecastStatisticBinding };

const textDecoder = new TextDecoder('utf-8');
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const MAX_ENTRIES = 5_000;
const MAX_CELLS = 1_000_000;

export type StandardXlsxWorkbook = {
  sheets: string[];
  activeSheet: string;
  sheetCells: SheetCellMap;
  definedNames: WorkbookDefinedName[];
  mergedRanges: SheetMergedRangeMap;
  xlsxPreservation: XlsxPreservation;
  warnings: string[];
  calculation: WorkbookCalculation;
  forecastStatisticBindings: ForecastStatisticBinding[];
};

export type StandardXlsxExportInput = {
  title: string;
  sheets: string[];
  activeSheet: string;
  sheetCells: SheetCellMap;
  definedNames?: WorkbookDefinedName[];
  mergedRanges?: SheetMergedRangeMap;
  xlsxPreservation?: XlsxPreservation;
};

export function importStandardXlsx(archive: Uint8Array): StandardXlsxWorkbook {
  return importXlsxArchive(archive, { compatibilityValidation: false });
}

/**
 * Isolated read-only path for compatibility evidence. It excludes CB_DATA_,
 * never preserves VBA bytes and never follows external links.
 */
export function importXlsxForCompatibilityValidation(archive: Uint8Array): StandardXlsxWorkbook {
  return importXlsxArchive(archive, { compatibilityValidation: true });
}

export type MigrationHiddenSheet = {
  sheet: string;
  state: 'hidden' | 'veryHidden';
  cellCount: number;
  formulaCount: number;
};

export type MigrationHiddenCellGroup = {
  sheet: string;
  hiddenRowCount: number;
  hiddenColumnCount: number;
  defaultRowsHidden: boolean;
  cellCount: number;
  formulaCount: number;
  sampleAddresses: string[];
};

export type MigrationHiddenContent = {
  sheets: MigrationHiddenSheet[];
  cellGroups: MigrationHiddenCellGroup[];
  totalHiddenCellCount: number;
};

type MigrationInspection = {
  blockers: string[];
  missingCaches: Set<string>;
  hasVbaProject: boolean;
  skippedVbaModules: string[];
  hiddenContent: MigrationHiddenContent;
};

export function importVisibleMigrationXlsx(archive: Uint8Array) {
  const migration: MigrationInspection = {
    blockers: [],
    missingCaches: new Set(),
    hasVbaProject: false,
    skippedVbaModules: [],
    hiddenContent: { sheets: [], cellGroups: [], totalHiddenCellCount: 0 },
  };
  const source = importXlsxArchive(archive, { compatibilityValidation: true, migration });
  return { source, ...migration };
}

function importXlsxArchive(archive: Uint8Array, options: { compatibilityValidation: boolean; migration?: MigrationInspection }): StandardXlsxWorkbook {
  const migrationBlockers = options.migration?.blockers;
  if (archive.byteLength > MAX_ARCHIVE_BYTES) throw new Error('工作簿超过标准导入器的 50 MB 安全限制。');
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipWorkbookBounded(archive);
  } catch {
    throw new Error('文件不是有效的 .xlsx OOXML 工作簿。');
  }
  const entryNames = Object.keys(entries);
  if (entryNames.length > MAX_ENTRIES) throw new Error('工作簿包含过多内部文件。');
  const uncompressedSize = Object.values(entries).reduce((sum, entry) => sum + entry.byteLength, 0);
  if (uncompressedSize > MAX_UNCOMPRESSED_BYTES) throw new Error('工作簿解压后超过 200 MB 安全限制。');
  const hasVbaProject = entryNames.some((name) => name.toLowerCase() === 'xl/vbaproject.bin');
  if (hasVbaProject && !options.compatibilityValidation) throw new Error('标准 Excel 通道不接受 VBA。请使用隔离兼容识别流程。');
  if (options.migration) options.migration.hasVbaProject = hasVbaProject;

  const workbookXml = decodeEntry(entries, 'xl/workbook.xml');
  const relationshipsXml = decodeEntry(entries, 'xl/_rels/workbook.xml.rels');
  if (!workbookXml || !relationshipsXml) throw new Error('工作簿缺少必要的 OOXML 结构。');

  const sheetTags = [...workbookXml.matchAll(/<sheet\b[^>]*\/?\s*>/gi)].map((match) => match[0]);
  const allSheets = sheetTags.map((tag) => {
    const rawState = (getAttribute(tag, 'state') ?? 'visible').toLowerCase();
    const state: 'visible' | 'hidden' | 'veryHidden' =
      rawState === 'veryhidden' ? 'veryHidden' : rawState === 'visible' ? 'visible' : 'hidden';
    return {
      name: getAttribute(tag, 'name') ?? '',
      relationshipId: getAttribute(tag, 'r:id') ?? '',
      state,
      hidden: state !== 'visible',
    };
  });
  if (!allSheets.length || allSheets.some((sheet) => !sheet.name)
    || (!options.compatibilityValidation && allSheets.some((sheet) => !sheet.relationshipId))) {
    throw new Error('工作簿的工作表定义无效。');
  }
  const isPrivate = (name: string) => name.toUpperCase() === 'CB_DATA_';
  const hasOracleDataSheet = allSheets.some(sheet => isPrivate(sheet.name));
  if (migrationBlockers) {
    if (new Set(allSheets.map(s => s.name.toUpperCase())).size !== allSheets.length || allSheets.some(s => s.name in Object.prototype)) {
      throw new Error('工作表名称重复或不适合迁移。');
    }
  }
  if (hasOracleDataSheet && !options.compatibilityValidation) throw new Error('检测到 Oracle Crystal Ball 私有数据页。请使用 Oracle 工作簿兼容识别入口。');
  const sheets = options.compatibilityValidation
    ? allSheets.filter(sheet => !isPrivate(sheet.name) && Boolean(sheet.relationshipId))
    : allSheets;
  if (!sheets.length) throw new Error('工作簿不包含可用于兼容验证的标准工作表。');

  const relationships = [...relationshipsXml.matchAll(/<Relationship\b[^>]*\/?\s*>/gi)].map((match) => match[0]);
  const relationshipTargets = new Map(relationships.map((tag) => [getAttribute(tag, 'Id') ?? '', getAttribute(tag, 'Target') ?? '']));
  const sharedStrings = readSharedStrings(decodeEntry(entries, 'xl/sharedStrings.xml'));
  const warnings: string[] = [];
  const calculation = parseCalculationSettings(workbookXml);
  const definedNames = parseDefinedNames(workbookXml, allSheets.map((sheet) => sheet.name), warnings)
    .filter((definition) => !options.compatibilityValidation || !/^(?:'CB_DATA_'|CB_DATA_)!/i.test(definition.formula.replace(/^=/, '')))
    .filter(definition => !migrationBlockers || (!definition.hidden
      && (!definition.scopeSheet || sheets.some(sheet => sheet.name === definition.scopeSheet))
      && !/^(?:CB_|CBCR_)/i.test(definition.name) && !/CB_DATA_/i.test(definition.formula)));
  const xlsxPreservation: XlsxPreservation = migrationBlockers ? { parts: {}, drawingRelationships: {} } : buildXlsxPreservation(entries);
  if (hasVbaProject && options.compatibilityValidation) warnings.push('兼容验证检测到 VBA 项目；验证器未读取、保留或执行宏字节。');
  const relationlessSheets = allSheets.filter((sheet) => !sheet.relationshipId);
  if (options.migration) options.migration.skippedVbaModules = relationlessSheets.map((sheet) => sheet.name);
  if (relationlessSheets.length && options.compatibilityValidation) {
    warnings.push(`兼容验证已跳过 ${relationlessSheets.length} 个无 OOXML 关系目标的隐藏模块项：${relationlessSheets.map((sheet) => `“${sheet.name}”`).join('、')}。`);
  }
  if (hasOracleDataSheet && options.compatibilityValidation) warnings.push('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');
  if (entryNames.some((name) => name.toLowerCase().startsWith('xl/externallinks/'))) warnings.push('工作簿包含外部链接；导入器只保留单元格缓存值和公式文本，不访问外部数据源。');
  if (calculation.iterative) warnings.push(`工作簿启用了迭代计算${calculation.maximumIterations ? `（最多 ${calculation.maximumIterations} 次）` : ''}；已执行自主迭代重算，若未收敛则不视为兼容通过。`);

  let cellCount = 0;
  const sheetCells: SheetCellMap = {};
  const mergedRanges: SheetMergedRangeMap = {};
  for (const sheet of sheets) {
    const target = relationshipTargets.get(sheet.relationshipId);
    if (!target) throw new Error(`工作表“${sheet.name}”缺少关系目标。`);
    const worksheetXml = decodeEntry(entries, normalizeWorkbookTarget(target));
    if (!worksheetXml) throw new Error(`无法读取工作表“${sheet.name}”。`);
    const parsed = parseWorksheet(worksheetXml, sheet.name, sharedStrings, warnings, options.migration, sheet.hidden);
    cellCount += Object.keys(parsed.cells).length;
    if (cellCount > MAX_CELLS) throw new Error(`标准导入器最多处理 ${MAX_CELLS.toLocaleString('zh-CN')} 个已用单元格。`);
    sheetCells[sheet.name] = parsed.cells;
    mergedRanges[sheet.name] = parsed.mergedRanges;
    if (parsed.drawingRelationshipId) xlsxPreservation.drawingRelationships[sheet.name] = parsed.drawingRelationshipId;
    if (options.migration && sheet.hidden) {
      const sheetCellList = Object.values(parsed.cells);
      options.migration.hiddenContent.sheets.push({
        sheet: sheet.name,
        state: sheet.state === 'veryHidden' ? 'veryHidden' : 'hidden',
        cellCount: sheetCellList.length,
        formulaCount: sheetCellList.filter((cell) => Boolean(cell.formula)).length,
      });
      options.migration.hiddenContent.totalHiddenCellCount += sheetCellList.length;
    }
  }

  const activeTab = Number(getAttribute(/<workbookView\b[^>]*>/i.exec(workbookXml)?.[0] ?? '', 'activeTab') ?? 0);
  const requestedActiveSheet = allSheets[Math.min(Math.max(0, activeTab), allSheets.length - 1)]?.name;
  const activeSheet = sheets.find((sheet) => sheet.name === requestedActiveSheet && !sheet.hidden)?.name
    ?? sheets.find((sheet) => !sheet.hidden)?.name
    ?? sheets[0].name;
  const forecastStatisticBindings = extractForecastStatisticBindings(sheetCells, definedNames);
  return { sheets: sheets.map((sheet) => sheet.name), activeSheet, sheetCells, definedNames, mergedRanges, xlsxPreservation, warnings, calculation, forecastStatisticBindings };
}

function parseCalculationSettings(workbookXml: string): StandardXlsxWorkbook['calculation'] {
  const tag = /<calcPr\b[^>]*>/i.exec(workbookXml)?.[0] ?? '';
  const iterative = ['1', 'true'].includes((getAttribute(tag, 'iterate') ?? '').toLowerCase());
  const iterationsText = getAttribute(tag, 'iterateCount');
  const changeText = getAttribute(tag, 'iterateDelta');
  const iterations = iterationsText === null ? Number.NaN : Number(iterationsText);
  const change = changeText === null ? Number.NaN : Number(changeText);
  return {
    iterative,
    maximumIterations: iterative && Number.isSafeInteger(iterations) && iterations > 0 ? iterations : undefined,
    maximumChange: iterative && Number.isFinite(change) && change >= 0 ? change : undefined,
  };
}

function buildXlsxPreservation(entries: Record<string, Uint8Array>): XlsxPreservation {
  const parts: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(entries)) {
    const lower = name.toLowerCase();
    const isChartPart = lower.startsWith('xl/charts/') || lower.startsWith('xl/drawings/') || lower.startsWith('xl/media/') || lower.startsWith('xl/theme/');
    const isWorksheetRelation = /^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/i.test(name);
    if (isChartPart || isWorksheetRelation) parts[name] = bytesToBase64(bytes);
  }
  return {
    stylesXml: decodeEntry(entries, 'xl/styles.xml') ?? undefined,
    contentTypesXml: sanitizeContentTypes(decodeEntry(entries, '[Content_Types].xml'), parts),
    parts,
    drawingRelationships: {},
  };
}

function sanitizeContentTypes(xml: string | null, parts: Record<string, string>) {
  if (!xml) return undefined;
  const allowed = new Set(Object.keys(parts).map((name) => `/${name}`.toLowerCase()));
  const result = xml.replace(/<Override\b[^>]*\/?\s*>/gi, (tag) => {
    const partName = getAttribute(tag, 'PartName');
    if (!partName) return tag;
    const normalized = partName.toLowerCase();
    if (normalized === '/xl/workbook.xml' || normalized === '/xl/styles.xml' || normalized === '/docprops/core.xml' || normalized === '/docprops/app.xml' || /^\/xl\/worksheets\/sheet\d+\.xml$/i.test(normalized) || allowed.has(normalized)) return tag;
    return '';
  });
  return result;
}

export function exportStandardXlsx(input: StandardXlsxExportInput, now = new Date()) {
  validateWorkbook(input);
  const entries: Record<string, Uint8Array> = {};
  const preservation = input.xlsxPreservation;
  const worksheetOverrides = input.sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  entries['[Content_Types].xml'] = preservation?.contentTypesXml
    ? xmlBytes(preservation.contentTypesXml)
    : xmlBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${worksheetOverrides}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);
  entries['_rels/.rels'] = xmlBytes('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');

  const sheetDefinitions = input.sheets.map((sheet, index) => `<sheet name="${encodeXml(sheet)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  const activeTab = input.sheets.indexOf(input.activeSheet);
  const definedNamesXml = workbookDefinedNamesXml(input.definedNames ?? [], input.sheets);
  entries['xl/workbook.xml'] = xmlBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="${activeTab}"/></bookViews><sheets>${sheetDefinitions}</sheets>${definedNamesXml}<calcPr calcId="191029" calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>`);
  entries['xl/_rels/workbook.xml.rels'] = xmlBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${input.sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${input.sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  entries['xl/styles.xml'] = preservation?.stylesXml ? xmlBytes(preservation.stylesXml) : xmlBytes(stylesXml());
  for (const [name, encoded] of Object.entries(preservation?.parts ?? {})) entries[name] = base64ToBytes(encoded);

  input.sheets.forEach((sheet, index) => {
    entries[`xl/worksheets/sheet${index + 1}.xml`] = xmlBytes(worksheetXml(input.sheetCells[sheet] ?? {}, sheet === input.activeSheet, input.mergedRanges?.[sheet] ?? [], preservation?.drawingRelationships[sheet], Boolean(preservation?.stylesXml)));
  });

  const timestamp = now.toISOString();
  entries['docProps/core.xml'] = xmlBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${encodeXml(input.title)}</dc:title><dc:creator>水晶球网页版</dc:creator><cp:lastModifiedBy>水晶球网页版</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:modified></cp:coreProperties>`);
  entries['docProps/app.xml'] = xmlBytes(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>水晶球网页版</Application><TitlesOfParts><vt:vector size="${input.sheets.length}" baseType="lpstr">${input.sheets.map((sheet) => `<vt:lpstr>${encodeXml(sheet)}</vt:lpstr>`).join('')}</vt:vector></TitlesOfParts></Properties>`);
  return zipSync(entries, { level: 6 });
}

function migrationVisibility(xml: string) {
  const defaultRowsHidden = /<sheetFormatPr\b[^>]*\bzeroHeight\s*=\s*["'](?:true|1)["']/i.test(xml);
  const hiddenRows = new Set<number>();
  const visibleRows = new Set<number>();
  const hiddenColumns = new Uint8Array(16385);
  for (const [tag] of xml.matchAll(/<(?:row|col)\b[^>]*>/gi)) {
    if (/^<row\b/i.test(tag)) {
      const row = Number(getAttribute(tag, 'r'));
      const hiddenAttr = getAttribute(tag, 'hidden');
      if (hiddenAttr !== null && /^(?:1|true)$/i.test(hiddenAttr)) {
        if (!Number.isSafeInteger(row) || row < 1 || row > 1048576) throw new Error('无法定位隐藏行。');
        hiddenRows.add(row);
      } else if (defaultRowsHidden && Number.isSafeInteger(row) && row >= 1 && row <= 1048576) {
        const heightAttr = getAttribute(tag, 'ht');
        const height = heightAttr === null ? Number.NaN : Number(heightAttr);
        const explicitlyVisible = (hiddenAttr !== null && /^(?:0|false)$/i.test(hiddenAttr))
          || (Number.isFinite(height) && height > 0);
        if (explicitlyVisible) visibleRows.add(row);
        else hiddenRows.add(row);
      }
    } else {
      if (!/^(?:1|true)$/i.test(getAttribute(tag, 'hidden') ?? '')) continue;
      const start = Number(getAttribute(tag, 'min'));
      const end = Number(getAttribute(tag, 'max'));
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > 16384) throw new Error('无法定位隐藏列。');
      hiddenColumns.fill(1, start, end + 1);
    }
  }
  return {
    defaultRowsHidden,
    inspect: (address: string) => {
      const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(address)!;
      const row = Number(digits);
      const rowHidden = hiddenRows.has(row) || (defaultRowsHidden && !visibleRows.has(row));
      const colHidden = hiddenColumns[columnNumber(letters)] === 1;
      return { hidden: rowHidden || colHidden, rowHidden, colHidden, row, col: letters };
    },
  };
}

function parseWorksheet(xml: string, sheetName: string, sharedStrings: string[], warnings: string[], migration?: MigrationInspection, sheetHidden = false) {
  const migrationBlockers = migration?.blockers;
  const visibility = migration && !sheetHidden ? migrationVisibility(xml) : undefined;
  let hiddenCellCount = 0;
  let hiddenFormulaCount = 0;
  const hiddenRowSet = new Set<number>();
  const hiddenColSet = new Set<string>();
  const hiddenSamples: string[] = [];
  type ParsedCell = {
    address: string;
    value: string | number | boolean;
    formulaText: string;
    formulaType: string | null;
    formulaRef: string | null;
    sharedIndex: string | null;
    styleIndex: number;
  };
  const parsedCells: ParsedCell[] = [];
  const sharedMasters = new Map<string, { address: string; formula: string }>();
  for (const match of xml.matchAll(/<c\b([^>]*?)(?:\/\s*>|>([\s\S]*?)<\/c>)/gi)) {
    const address = normalizeCellAddress(getAttribute(match[1], 'r') ?? '');
    if (!address) continue;
    const body = match[2] ?? '';
    const hiddenStatus = visibility?.inspect(address);
    const type = getAttribute(match[1], 't');
    const formulaTag = /<f\b([^>]*)>([\s\S]*?)<\/f>|<f\b([^>]*)\/\s*>/i.exec(body);
    const formulaAttributes = formulaTag?.[1] ?? formulaTag?.[3] ?? '';
    const formulaText = formulaTag?.[2] ? decodeXml(formulaTag[2]) : '';
    const formulaType = getAttribute(formulaAttributes, 't');
    if (migrationBlockers && formulaTag && ((!formulaText.trim() && formulaType !== 'shared')
      || (formulaType && !['normal', 'shared', 'array'].includes(formulaType)))) {
      migrationBlockers.push(sheetName + '!' + address + ' 公式缺失或类型不支持，禁止以缓存值代替公式。');
    }
    const formulaRef = getAttribute(formulaAttributes, 'ref');
    const sharedIndex = getAttribute(formulaAttributes, 'si');
    const valueText = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(body)?.[1];
    if (migration && formulaTag && (type === 'str' ? !/<v\b/i.test(body) : !valueText?.trim())) {
      migration.missingCaches.add(sheetName + '!' + address);
    }
    const inlineText = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((item) => decodeXml(item[1])).join('');
    let value: string | number | boolean = '';
    if (type === 's') value = sharedStrings[Number(valueText)] ?? '';
    else if (type === 'inlineStr') value = inlineText;
    else if (type === 'str') value = decodeXml(valueText ?? '');
    else if (type === 'b') {
      const normalized = valueText?.trim().toLowerCase();
      value = normalized === '1' || normalized === 'true';
    }
    else if (type === 'e') {
      const error = decodeXml(valueText ?? '#错误');
      value = error.startsWith('#') ? error : `#${error}`;
    } else if (valueText !== undefined && valueText !== '') {
      const numeric = Number(valueText);
      value = Number.isFinite(numeric) ? numeric : decodeXml(valueText);
    }
    if (formulaType === 'shared' && sharedIndex && formulaText) sharedMasters.set(sharedIndex, { address, formula: formulaText });
    const styleIndexValue = Number(getAttribute(match[1], 's') ?? 0);
    if (value !== '' || formulaTag) {
      if (hiddenStatus?.hidden) {
        hiddenCellCount++;
        if (formulaTag) hiddenFormulaCount++;
        if (hiddenStatus.rowHidden) hiddenRowSet.add(hiddenStatus.row);
        if (hiddenStatus.colHidden) hiddenColSet.add(hiddenStatus.col);
        if (hiddenSamples.length < 8) hiddenSamples.push(address);
      }
      parsedCells.push({ address, value, formulaText, formulaType, formulaRef, sharedIndex, styleIndex: Number.isInteger(styleIndexValue) && styleIndexValue >= 0 ? styleIndexValue : 0 });
    }
  }

  if (migration && !sheetHidden && hiddenCellCount > 0) {
    migration.hiddenContent.cellGroups.push({
      sheet: sheetName,
      hiddenRowCount: hiddenRowSet.size,
      hiddenColumnCount: hiddenColSet.size,
      defaultRowsHidden: Boolean(visibility?.defaultRowsHidden),
      cellCount: hiddenCellCount,
      formulaCount: hiddenFormulaCount,
      sampleAddresses: hiddenSamples,
    });
    migration.hiddenContent.totalHiddenCellCount += hiddenCellCount;
  }
  const cells: Record<string, CellData> = {};
  for (const parsed of parsedCells) {
    let formulaText = parsed.formulaText;
    if (parsed.formulaType === 'shared' && !formulaText) {
      const master = parsed.sharedIndex ? sharedMasters.get(parsed.sharedIndex) : undefined;
      if (master) formulaText = shiftSharedFormula(master.formula, master.address, parsed.address);
      else warnings.push(`工作表“${sheetName}”的 ${parsed.address} 缺少共享公式主单元格，已保留缓存值。`);
    }
    const formula = formulaText ? `=${formulaText}` : undefined;
    const cell: CellData = { value: parsed.value as CellData['value'], formula, styleIndex: parsed.styleIndex };
    if (parsed.formulaType === 'array' && formula) {
      const normalizedRef = parsed.formulaRef ? normalizeRangeReference(parsed.formulaRef) : null;
      cell.formulaType = 'array';
      cell.formulaRef = normalizedRef ?? parsed.address;
      if (parsed.formulaRef && !normalizedRef) warnings.push(`工作表“${sheetName}”的 ${parsed.address} 包含无效数组公式范围，已按单元格公式导入。`);
    }
    cells[parsed.address] = cell;
  }

  const mergedRanges = [...xml.matchAll(/<mergeCell\b([^>]*)\/?>/gi)].flatMap((match) => {
    const raw = getAttribute(match[1], 'ref') ?? '';
    const normalized = normalizeRangeReference(raw);
    if (normalized) return [normalized];
    warnings.push(`工作表“${sheetName}”包含无效合并区域“${raw}”，已忽略。`);
    return [];
  });
  const drawingTag = /<drawing\b[^>]*>/i.exec(xml)?.[0];
  return { cells, mergedRanges: [...new Set(mergedRanges)], drawingRelationshipId: drawingTag ? getAttribute(drawingTag, 'r:id') ?? undefined : undefined };
}

function worksheetXml(cells: Record<string, CellData>, active: boolean, mergedRanges: string[], drawingRelationshipId?: string, usePreservedStyles = false) {
  const validCells = Object.entries(cells).map(([address, cell]) => {
    const normalized = normalizeCellAddress(address);
    if (!normalized) throw new Error(`无法导出无效单元格地址“${address}”。`);
    return [normalized, cell] as const;
  }).sort(([left], [right]) => compareAddresses(left, right));
  const rows = new Map<number, Array<readonly [string, CellData]>>();
  for (const entry of validCells) {
    const row = Number(/\d+$/.exec(entry[0])?.[0]);
    rows.set(row, [...(rows.get(row) ?? []), entry]);
  }
  const sheetData = [...rows.entries()].sort(([left], [right]) => left - right).map(([row, rowCells]) => `<row r="${row}">${rowCells.map(([address, cell]) => cellXml(address, cell, usePreservedStyles)).join('')}</row>`).join('');
  const normalizedMerges = mergedRanges.map((range) => normalizeRangeReference(range)).filter((range): range is string => Boolean(range));
  const usedAddresses = [...validCells.map(([address]) => address), ...normalizedMerges.flatMap((range) => range.split(':'))];
  const maximumRow = usedAddresses.reduce((maximum, address) => Math.max(maximum, Number(/\d+$/.exec(address)?.[0] ?? 1)), 1);
  const maximumColumn = usedAddresses.reduce((maximum, address) => Math.max(maximum, columnNumber(/^([A-Z]+)/.exec(address)?.[1] ?? 'A')), 1);
  const dimension = usedAddresses.length ? `A1:${columnLetters(maximumColumn)}${maximumRow}` : 'A1';
  const mergesXml = normalizedMerges.length ? `<mergeCells count="${normalizedMerges.length}">${normalizedMerges.map((range) => `<mergeCell ref="${range}"/>`).join('')}</mergeCells>` : '';
  const drawingXml = drawingRelationshipId ? `<drawing xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${encodeXml(drawingRelationshipId)}"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="${dimension}"/><sheetViews><sheetView workbookViewId="0"${active ? ' tabSelected="1"' : ''}/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="26" width="14" customWidth="1"/></cols><sheetData>${sheetData}</sheetData>${mergesXml}${drawingXml}</worksheet>`;
}

function cellXml(address: string, cell: CellData, usePreservedStyles = false) {
  const style = cell.styleIndex ?? (usePreservedStyles ? 0 : styleIndex(cell));
  const formula = cell.formula?.trim().startsWith('=')
    ? `<f${cell.formulaType === 'array' ? ` t="array" ref="${encodeXml(normalizeRangeReference(cell.formulaRef ?? address) ?? address)}"` : ''}>${encodeXml(cell.formula.trim().slice(1))}</f>`
    : '';
  const value: string | number | boolean = cell.value;
  if (typeof value === 'boolean') return `<c r="${address}" s="${style}" t="b">${formula}<v>${value ? 1 : 0}</v></c>`;
  if (typeof value === 'number') return `<c r="${address}" s="${style}">${formula}<v>${Number.isFinite(value) ? value : 0}</v></c>`;
  if (formula) return `<c r="${address}" s="${style}" t="str">${formula}<v>${encodeXml(value)}</v></c>`;
  return `<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${encodeXml(value)}</t></is></c>`;
}

function styleIndex(cell: CellData) {
  const percentage = typeof cell.value === 'number' && cell.value !== 0 && Math.abs(cell.value) < 1;
  const kindIndex = cell.kind === 'assumption' ? 1 : cell.kind === 'decision' ? 2 : cell.kind === 'forecast' ? 3 : 0;
  return percentage ? kindIndex + 4 : kindIndex;
}

function stylesXml() {
  const xfs = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/>',
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/>',
    '<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/>',
    '<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '<xf numFmtId="10" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1" applyNumberFormat="1"/>',
    '<xf numFmtId="10" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyNumberFormat="1"/>',
    '<xf numFmtId="10" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1" applyNumberFormat="1"/>',
  ].join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="10"/><name val="Microsoft YaHei"/><family val="2"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDEBFA"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE9C7"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCF5E7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">${xfs}</cellXfs><cellStyles count="1"><cellStyle name="常规" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

function parseDefinedNames(workbookXml: string, sheets: string[], warnings: string[]): WorkbookDefinedName[] {
  const definitions: WorkbookDefinedName[] = [];
  for (const match of workbookXml.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/gi)) {
    const name = getAttribute(match[1], 'name') ?? '';
    const formula = decodeXml(match[2]).trim();
    if (!name || !formula) {
      warnings.push('工作簿包含空的定义名称，已忽略。');
      continue;
    }
    const localSheetIdText = getAttribute(match[1], 'localSheetId');
    const localSheetId = localSheetIdText === null ? null : Number(localSheetIdText);
    if (localSheetId !== null && (!Number.isInteger(localSheetId) || !sheets[localSheetId])) {
      warnings.push(`定义名称“${name}”的工作表作用域无效，已按全局名称导入。`);
    }
    if (/\[[^\]]+\]/.test(formula)) warnings.push(`定义名称“${name}”引用外部或结构化来源；仅保留公式文本，不访问外部数据源。`);
    definitions.push({
      name,
      formula: formula.startsWith('=') ? formula : `=${formula}`,
      scopeSheet: localSheetId !== null && sheets[localSheetId] ? sheets[localSheetId] : undefined,
      hidden: ['1', 'true'].includes((getAttribute(match[1], 'hidden') ?? '').toLowerCase()) || undefined,
    });
  }
  return definitions;
}

function workbookDefinedNamesXml(definedNames: WorkbookDefinedName[], sheets: string[]) {
  if (!definedNames.length) return '';
  const definitions = definedNames.map((definition) => {
    const localSheetId = definition.scopeSheet ? sheets.indexOf(definition.scopeSheet) : -1;
    const attributes = [
      `name="${encodeXml(definition.name)}"`,
      localSheetId >= 0 ? `localSheetId="${localSheetId}"` : '',
      definition.hidden ? 'hidden="1"' : '',
    ].filter(Boolean).join(' ');
    return `<definedName ${attributes}>${encodeXml(definition.formula.trim().replace(/^=/, ''))}</definedName>`;
  }).join('');
  return `<definedNames>${definitions}</definedNames>`;
}

function shiftSharedFormula(formula: string, masterAddress: string, targetAddress: string) {
  const master = addressCoordinates(masterAddress);
  const target = addressCoordinates(targetAddress);
  const rowDelta = target.row - master.row;
  const columnDelta = target.column - master.column;
  let output = '';
  let index = 0;
  while (index < formula.length) {
    const character = formula[index];
    if (character === '"' || character === "'") {
      const end = copyFormulaQuotedSegment(formula, index, character);
      output += formula.slice(index, end);
      index = end;
      continue;
    }
    if (character === '[') {
      const end = formula.indexOf(']', index + 1);
      const next = end < 0 ? formula.length : end + 1;
      output += formula.slice(index, next);
      index = next;
      continue;
    }
    const match = /^\$?([A-Z]{1,3})\$?([1-9]\d*)/i.exec(formula.slice(index));
    if (!match) {
      output += character;
      index++;
      continue;
    }
    const token = match[0];
    const previous = formula[index - 1] ?? '';
    const nextNonSpace = formula.slice(index + token.length).match(/^\s*(.)/)?.[1] ?? '';
    const following = formula[index + token.length] ?? '';
    if (/[A-Z0-9_.]/i.test(previous) || /[A-Z0-9_.]/i.test(following) || nextNonSpace === '(' || !normalizeCellAddress(token)) {
      output += token;
      index += token.length;
      continue;
    }
    const absoluteColumn = token.startsWith('$');
    const absoluteRow = /\$\d+$/.test(token);
    const shiftedColumn = columnNumber(match[1]) + (absoluteColumn ? 0 : columnDelta);
    const shiftedRow = Number(match[2]) + (absoluteRow ? 0 : rowDelta);
    if (shiftedColumn < 1 || shiftedColumn > 16_384 || shiftedRow < 1 || shiftedRow > 1_048_576) throw new Error(`共享公式从 ${masterAddress} 展开到 ${targetAddress} 时引用超出工作表边界。`);
    output += `${absoluteColumn ? '$' : ''}${columnLetters(shiftedColumn)}${absoluteRow ? '$' : ''}${shiftedRow}`;
    index += token.length;
  }
  return output;
}

function copyFormulaQuotedSegment(source: string, start: number, quote: string) {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] !== quote) {
      index++;
      continue;
    }
    if (source[index + 1] === quote) {
      index += 2;
      continue;
    }
    return index + 1;
  }
  return source.length;
}

function normalizeRangeReference(reference: string) {
  const parts = reference.trim().split(':');
  if (parts.length > 2) return null;
  const start = normalizeCellAddress(parts[0]);
  const end = normalizeCellAddress(parts[1] ?? parts[0]);
  if (!start || !end) return null;
  const startParts = addressCoordinates(start);
  const endParts = addressCoordinates(end);
  const minimumColumn = Math.min(startParts.column, endParts.column);
  const maximumColumn = Math.max(startParts.column, endParts.column);
  const minimumRow = Math.min(startParts.row, endParts.row);
  const maximumRow = Math.max(startParts.row, endParts.row);
  const normalizedStart = `${columnLetters(minimumColumn)}${minimumRow}`;
  const normalizedEnd = `${columnLetters(maximumColumn)}${maximumRow}`;
  return normalizedStart === normalizedEnd ? normalizedStart : `${normalizedStart}:${normalizedEnd}`;
}

function addressCoordinates(address: string) {
  const normalized = normalizeCellAddress(address);
  if (!normalized) throw new Error(`单元格地址“${address}”无效。`);
  const match = /^([A-Z]+)(\d+)$/.exec(normalized)!;
  return { column: columnNumber(match[1]), row: Number(match[2]) };
}

function validateWorkbook(input: StandardXlsxExportInput) {
  if (!input.sheets.length) throw new Error('至少需要一个工作表。');
  if (!input.sheets.includes(input.activeSheet)) throw new Error('当前工作表不在工作表列表中。');
  const unique = new Set<string>();
  input.sheets.forEach((sheet) => {
    if (!sheet || sheet.length > 31 || [...sheet].some((character) => ':\\/?*[]'.includes(character))) throw new Error(`工作表名称“${sheet}”不符合 Excel 规则。`);
    if (unique.has(sheet.toLocaleLowerCase('zh-CN'))) throw new Error(`工作表名称“${sheet}”重复。`);
    unique.add(sheet.toLocaleLowerCase('zh-CN'));
  });
  const definedNameKeys = new Set<string>();
  for (const definition of input.definedNames ?? []) {
    if (!/^[\p{L}_\\][\p{L}\p{N}_.\\]*$/u.test(definition.name) || normalizeCellAddress(definition.name) || definition.name.length > 255) throw new Error(`定义名称“${definition.name}”不符合 Excel 规则。`);
    if (!definition.formula.trim()) throw new Error(`定义名称“${definition.name}”缺少引用公式。`);
    if (definition.scopeSheet && !input.sheets.includes(definition.scopeSheet)) throw new Error(`定义名称“${definition.name}”引用不存在的工作表作用域。`);
    const key = `${definition.scopeSheet ?? '*'}\u0000${definition.name.toLocaleUpperCase('en-US')}`;
    if (definedNameKeys.has(key)) throw new Error(`定义名称“${definition.name}”在同一作用域内重复。`);
    definedNameKeys.add(key);
  }
  let mergedRangeCount = 0;
  for (const [sheet, ranges] of Object.entries(input.mergedRanges ?? {})) {
    if (!input.sheets.includes(sheet)) throw new Error(`合并区域引用不存在的工作表“${sheet}”。`);
    const uniqueRanges = new Set<string>();
    for (const range of ranges) {
      const normalized = normalizeRangeReference(range);
      if (!normalized || !normalized.includes(':')) throw new Error(`工作表“${sheet}”的合并区域“${range}”无效。`);
      if (uniqueRanges.has(normalized)) throw new Error(`工作表“${sheet}”的合并区域“${normalized}”重复。`);
      uniqueRanges.add(normalized);
      mergedRangeCount++;
    }
  }
  if (mergedRangeCount > 100_000) throw new Error('工作簿包含过多合并区域。');
  for (const [sheet, cells] of Object.entries(input.sheetCells)) {
    if (!input.sheets.includes(sheet)) continue;
    for (const [address, cell] of Object.entries(cells)) {
      if (cell.formulaType !== 'array') continue;
      if (!cell.formula?.trim().startsWith('=') || !normalizeRangeReference(cell.formulaRef ?? address)) throw new Error(`工作表“${sheet}”的 ${address} 数组公式元数据无效。`);
    }
  }
}

function readSharedStrings(xml: string | null) {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)].map((item) => [...item[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((text) => decodeXml(text[1])).join(''));
}

function decodeEntry(entries: Record<string, Uint8Array>, name: string) {
  const key = Object.keys(entries).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key ? textDecoder.decode(entries[key]) : null;
}

function normalizeWorkbookTarget(target: string) {
  const normalized = target.replace(/\\/g, '/').replace(/^\//, '');
  return normalized.startsWith('xl/') ? normalized : `xl/${normalized.replace(/^\.\//, '')}`;
}

function getAttribute(tag: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match ? decodeXml(match[1] ?? match[2]) : null;
}

function decodeXml(value: string) {
  return value.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16))).replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function encodeXml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function xmlBytes(value: string) {
  return strToU8(value);
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) binary += String.fromCharCode(...bytes.subarray(index, Math.min(index + chunkSize, bytes.length)));
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function compareAddresses(left: string, right: string) {
  const leftMatch = /^([A-Z]+)(\d+)$/.exec(left)!;
  const rightMatch = /^([A-Z]+)(\d+)$/.exec(right)!;
  return Number(leftMatch[2]) - Number(rightMatch[2]) || columnNumber(leftMatch[1]) - columnNumber(rightMatch[1]);
}

function columnNumber(column: string) {
  return [...column].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
}

function columnLetters(value: number) {
  let result = '';
  let current = value;
  while (current > 0) {
    current--;
    result = String.fromCharCode(65 + current % 26) + result;
    current = Math.floor(current / 26);
  }
  return result;
}
