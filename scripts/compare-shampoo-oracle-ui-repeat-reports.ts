import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';

const firstReportPath = 'artifacts/Shampoo-Sales-auto-ui-report-20260826.xlsx';
const repeatReportPath = 'artifacts/Shampoo-Sales-auto-ui-report-repeat-20260827.xlsx';
const chartEntry = 'xl/media/image1.png';
const sheetEntry = 'xl/worksheets/sheet1.xml';
const sharedStringsEntry = 'xl/sharedStrings.xml';

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function requireEntry(entries: Record<string, Uint8Array>, name: string) {
  const entry = entries[name];
  if (!entry) throw new Error(`Oracle Predictor 报告缺少 ${name}。`);
  return entry;
}

function decodeXml(bytes: Uint8Array) {
  return new TextDecoder().decode(bytes);
}

function decodeEntities(value: string) {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function sharedStrings(entries: Record<string, Uint8Array>) {
  const xml = decodeXml(requireEntry(entries, sharedStringsEntry));
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => (
    decodeEntities([...match[1]!.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((part) => part[1])
      .join(''))
  ));
}

function worksheetValues(entries: Record<string, Uint8Array>) {
  const strings = sharedStrings(entries);
  const xml = decodeXml(requireEntry(entries, sheetEntry));
  const cells = new Map<string, string | number | boolean | null>();
  for (const match of xml.matchAll(/<c\s+([^>]*)>([\s\S]*?)<\/c>/g)) {
    const attributes = match[1]!;
    const body = match[2]!;
    const reference = /\br="([^"]+)"/.exec(attributes)?.[1];
    if (!reference) continue;
    const type = /\bt="([^"]+)"/.exec(attributes)?.[1];
    const rawValue = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    if (type === 's' && rawValue !== undefined) {
      cells.set(reference, strings[Number(rawValue)] ?? null);
    } else if (type === 'inlineStr') {
      const inline = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? '';
      cells.set(reference, decodeEntities(inline));
    } else if (type === 'b' && rawValue !== undefined) {
      cells.set(reference, rawValue === '1');
    } else if (rawValue !== undefined) {
      const numeric = Number(rawValue);
      cells.set(reference, Number.isFinite(numeric) ? numeric : decodeEntities(rawValue));
    } else {
      cells.set(reference, null);
    }
  }
  return cells;
}

function compareReports(leftPath: string, rightPath: string) {
  const leftBytes = new Uint8Array(readFileSync(leftPath));
  const rightBytes = new Uint8Array(readFileSync(rightPath));
  const leftEntries = unzipSync(leftBytes);
  const rightEntries = unzipSync(rightBytes);
  const leftCells = worksheetValues(leftEntries);
  const rightCells = worksheetValues(rightEntries);
  const references = new Set([...leftCells.keys(), ...rightCells.keys()]);
  const differingCells = [...references]
    .filter((reference) => leftCells.get(reference) !== rightCells.get(reference))
    .map((reference) => ({ reference, first: leftCells.get(reference), repeat: rightCells.get(reference) }));
  const materialDifferences = differingCells.filter(({ reference }) => reference !== 'F2');
  const leftChart = requireEntry(leftEntries, chartEntry);
  const rightChart = requireEntry(rightEntries, chartEntry);
  return {
    reports: {
      first: { path: leftPath, byteLength: leftBytes.byteLength, sha256: sha256(leftBytes) },
      repeat: { path: rightPath, byteLength: rightBytes.byteLength, sha256: sha256(rightBytes) },
    },
    worksheet: {
      comparedCellCount: references.size,
      differingCells,
      materialDifferences,
      exactValuesMatchExcludingCreationTimestamp: materialDifferences.length === 0,
    },
    chart: {
      entry: chartEntry,
      firstByteLength: leftChart.byteLength,
      repeatByteLength: rightChart.byteLength,
      firstSha256: sha256(leftChart),
      repeatSha256: sha256(rightChart),
      exactByteMatch: sha256(leftChart) === sha256(rightChart),
    },
    exactWorkbookByteMatch: sha256(leftBytes) === sha256(rightBytes),
  };
}

const comparison = compareReports(firstReportPath, repeatReportPath);
if (!comparison.worksheet.exactValuesMatchExcludingCreationTimestamp) {
  throw new Error(`Oracle Predictor 两次报告存在实质单元格差异：${JSON.stringify(comparison.worksheet.materialDifferences)}`);
}
if (!comparison.chart.exactByteMatch) {
  throw new Error('Oracle Predictor 两次原生图表字节不一致。');
}
process.stdout.write(`${JSON.stringify(comparison, null, 2)}\n`);
