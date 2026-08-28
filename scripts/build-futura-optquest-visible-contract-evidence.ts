import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';

const defaultWorkbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Futura with OptQuest.xlsx';
const defaultOutputPath = 'artifacts/futura-optquest-visible-formula-container-audit.json';
const defaultMarkdownPath = 'artifacts/futura-optquest-visible-formula-container-audit.md';
const numericTolerance = 1e-10;

type DefinedName = { name: string; value: string };

type FormulaAudit = {
  reference: string;
  formula: string;
  cachedValue: unknown;
  recalculatedValue: unknown;
  consistency: 'matched' | 'mismatch' | 'not-comparable';
  difference: number | null;
};

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function decodeXml(value: string) {
  return value.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function attribute(tag: string, name: string) {
  const match = new RegExp(`\\b${name}="([^"]*)"`, 'i').exec(tag);
  return match ? decodeXml(match[1]!) : null;
}

/** Reads the package manifest only. It deliberately never opens CB_DATA_ worksheet XML. */
function readStructuralReferences(bytes: Uint8Array) {
  const entries = unzipSync(bytes);
  const workbookXmlBytes = entries['xl/workbook.xml'];
  requireCondition(workbookXmlBytes, '工作簿缺少 xl/workbook.xml。');
  const workbookXml = strFromU8(workbookXmlBytes);
  const definedNames: DefinedName[] = [...workbookXml.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/gi)].map((match) => ({
    name: attribute(match[1]!, 'name') ?? '',
    value: decodeXml(match[2]!).replace(/^'|'$/g, ''),
  }));
  const objectReferences = definedNames.filter((item) => /^CB_[0-9a-f]{32}$/i.test(item.name) && /!\$?[A-Z]+\$?\d+/i.test(item.value));
  const correlationReferences = definedNames.filter((item) => /^CBCR_[0-9a-f]{32}$/i.test(item.name) && /!\$?[A-Z]+\$?\d+/i.test(item.value));
  return {
    privateDataSheetDeclared: /<sheet\\b[^>]*\\bname="CB_DATA_"/i.test(workbookXml),
    privateDataBlockCount: definedNames.filter((item) => /^CB_Block/i.test(item.name)).length,
    objectReferences,
    correlationReferences,
  };
}

function splitReference(reference: string) {
  const match = /^(.*)!\$?([A-Z]{1,3})\$?(\d+)$/i.exec(reference);
  if (!match) return null;
  return { sheet: match[1]!.replace(/^'|'$/g, '').replace(/''/g, "'"), address: `${match[2]!.toUpperCase()}${match[3]}` };
}

function isVisibleStandardFormula(formula: string) {
  return !/(?:_XLL\.CB\.|\bCB_[0-9a-f]{32}\b|CB_DATA_)/i.test(formula);
}

function comparableDifference(left: unknown, right: unknown) {
  if (typeof left !== 'number' || typeof right !== 'number' || !Number.isFinite(left) || !Number.isFinite(right)) return null;
  return right - left;
}

function consistency(cachedValue: unknown, recalculatedValue: unknown, difference: number | null): FormulaAudit['consistency'] {
  if (difference !== null) return Math.abs(difference) <= numericTolerance * Math.max(1, Math.abs(cachedValue as number), Math.abs(recalculatedValue as number)) ? 'matched' : 'mismatch';
  return cachedValue === recalculatedValue ? 'matched' : 'not-comparable';
}

function markdown(output: ReturnType<typeof buildOutput>) {
  const formulas = output.visibleFormulaAudit.formulas;
  return [
    '# Futura with OptQuest 可见公式与容器审计',
    '',
    `状态：**${output.status}**。本记录仅是只读结构与可见公式审计，不是 OptQuest 重放或兼容性声明。`,
    '',
    '## 来源绑定',
    '',
    `- 工作簿：\`${output.source.workbookPath}\``,
    `- SHA-256：\`${output.source.workbookSha256}\``,
    `- 是否读取私有工作簿数据：${output.scope.privateOraclePayloadRead}`,
    `- 是否执行 VBA：${output.scope.macrosExecuted}`,
    `- 是否写回工作簿：${output.scope.workbookWritten}`,
    '',
    '## 计数',
    '',
    `- 可见标准公式：${output.visibleFormulaAudit.visibleStandardFormulaCount}`,
    `- 缓存与重算一致：${output.visibleFormulaAudit.statusCounts.matched}`,
    `- 缓存与重算不一致：${output.visibleFormulaAudit.statusCounts.mismatch}`,
    `- 不可比较：${output.visibleFormulaAudit.statusCounts['not-comparable']}`,
    `- 私有数据块元数据计数：${output.privateContainer.privateDataBlockCount}`,
    `- 语义对象候选：${output.semanticCandidates.count}`,
    `- 相关性引用：${output.privateContainer.correlationReferenceCount}`,
    '',
    '## 可见公式审计',
    '',
    '| 引用 | 公式 | 缓存值 | 自主重算值 | 结果 |',
    '| --- | --- | ---: | ---: | --- |',
    ...formulas.map((item) => `| ${item.reference} | \`${item.formula.replace(/`/g, '\\`')}\` | ${String(item.cachedValue)} | ${String(item.recalculatedValue)} | ${item.consistency} |`),
    '',
    '## 明确缺失的 Oracle OptQuest 证据',
    '',
    ...output.missingOracleOptQuestEvidence.map((item) => `- ${item}`),
    '',
    '本审计不读取或解释 `CB_DATA_`，不执行 VBA，不调用 Oracle，不生成可执行模型，也不声明与 OptQuest 一致。',
    '',
  ].join('\n');
}

function buildOutput(workbookPath: string) {
  requireCondition(existsSync(workbookPath), `未找到 Oracle 示例工作簿：${workbookPath}`);
  const bytes = new Uint8Array(readFileSync(workbookPath));
  const structure = readStructuralReferences(bytes);
  const workbook = importXlsxForCompatibilityValidation(bytes);
  const recalculated = recalculateWorkbookCells(workbook.sheetCells, {
    definedNames: workbook.definedNames,
    preserveValuesOnEvaluationError: true,
  });
  const formulas: FormulaAudit[] = [];
  let excludedNonStandardFormulaCount = 0;
  for (const [sheet, cells] of Object.entries(workbook.sheetCells)) {
    for (const [address, cell] of Object.entries(cells)) {
      if (!cell.formula) continue;
      if (!isVisibleStandardFormula(cell.formula)) {
        excludedNonStandardFormulaCount += 1;
        continue;
      }
      const recalculatedCell = recalculated.sheetCells[sheet]?.[address];
      const difference = comparableDifference(cell.value, recalculatedCell?.value);
      formulas.push({
        reference: `${sheet}!${address}`,
        formula: cell.formula,
        cachedValue: cell.value ?? null,
        recalculatedValue: recalculatedCell?.value ?? null,
        consistency: consistency(cell.value, recalculatedCell?.value, difference),
        difference,
      });
    }
  }
  formulas.sort((left, right) => left.reference.localeCompare(right.reference, 'en-US'));
  const statusCounts = formulas.reduce<Record<FormulaAudit['consistency'], number>>((counts, item) => {
    counts[item.consistency] += 1;
    return counts;
  }, { matched: 0, mismatch: 0, 'not-comparable': 0 });
  const candidateReferences = structure.objectReferences.map((item) => {
    const target = splitReference(item.value);
    const cell = target ? workbook.sheetCells[target.sheet]?.[target.address] : undefined;
    return {
      visibleTarget: target ? `${target.sheet}!${target.address}` : null,
      hasVisibleTarget: Boolean(cell),
      cachedValue: cell?.value ?? null,
      formula: cell?.formula ?? null,
    };
  });
  return {
    schemaVersion: '1.0.0',
    evidenceType: 'futura-optquest-visible-formula-container-audit',
    generatedAt: new Date().toISOString(),
    status: 'blocked' as const,
    scope: {
      oracleProgramInvoked: false,
      workbookReadOnly: true,
      workbookWritten: false,
      macrosExecuted: false,
      externalLinksUpdated: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
      privateDataPolicy: '仅读取 xl/workbook.xml 的元数据以统计和定位可见目标。脚本从不打开、解码、导出或解释 CB_DATA_ 工作表载荷。',
    },
    source: { workbookPath, workbookSha256: sha256(bytes), workbookBytes: bytes.byteLength },
    privateContainer: {
      privateDataSheetDeclared: structure.privateDataSheetDeclared,
      privateDataBlockCount: structure.privateDataBlockCount,
      objectReferenceCount: structure.objectReferences.length,
      correlationReferenceCount: structure.correlationReferences.length,
      payloadRead: false,
      payloadInterpreted: false,
    },
    semanticCandidates: {
      count: candidateReferences.length,
      visibleTargetCount: candidateReferences.filter((item) => item.hasVisibleTarget).length,
      candidates: candidateReferences,
      limitation: '候选仅为结构引用，不推断对象类型、决策变量范围、目标、约束、分布或相关性语义。',
    },
    visibleFormulaAudit: {
      visibleStandardFormulaCount: formulas.length,
      excludedNonStandardFormulaCount,
      statusCounts,
      recalculationDiagnostics: recalculated.diagnostics,
      formulas,
      conclusion: statusCounts.mismatch === 0
        ? '可比较的可见标准公式缓存值与自主重算一致；该结论仅限自主公式引擎。'
        : '至少一个可见标准公式缓存值与自主重算不同，不能得出兼容性结论。',
    },
    missingOracleOptQuestEvidence: [
      'Oracle OptQuest 搜索算法和候选生成行为。',
      'Oracle OptQuest 停止条件、预算、收敛准则和随机化控制。',
      'Oracle OptQuest 对目标、约束和可行性的解释。',
      'Oracle OptQuest 最优解数值黄金结果。',
      'Oracle OptQuest Pareto 前沿数值黄金结果和并列决策规则。',
    ],
    prohibition: '不得用此证据生成可执行模型、推断私有 CB_DATA_ 或 CBCR 语义、运行 VBA、调用 Oracle 软件或声明 OptQuest 一致性。',
  };
}

function main() {
  const workbookPath = argumentValue('--workbook', defaultWorkbookPath);
  const outputPath = argumentValue('--output', defaultOutputPath);
  const markdownPath = argumentValue('--markdown', defaultMarkdownPath);
  const output = buildOutput(workbookPath);
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  writeFileSync(markdownPath, markdown(output), 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, markdownPath, status: output.status, workbookSha256: output.source.workbookSha256, visibleStandardFormulaCount: output.visibleFormulaAudit.visibleStandardFormulaCount, privateDataBlockCount: output.privateContainer.privateDataBlockCount })}\n`);
}

main();
