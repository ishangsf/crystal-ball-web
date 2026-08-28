import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { generateReport, inspectReportLineage, type ReportInput, type ReportRow } from './reportGenerator';

const bundledFontBytes = new Uint8Array([]);

export type GeneratedReportPdf = {
  fileName: string;
  bytes: Uint8Array;
};

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const LEFT_MARGIN = 48;
const RIGHT_MARGIN = 48;
const TABLE_WIDTH = PAGE_WIDTH - LEFT_MARGIN - RIGHT_MARGIN;
const COLUMN_WIDTHS = [72, 130, 88, TABLE_WIDTH - 72 - 130 - 88];
const ROW_HEIGHT = 16;
const HEADER_HEIGHT = 20;
const BODY_FONT_SIZE = 8;
const META_FONT_SIZE = 8;
const TITLE_FONT_SIZE = 17;
const TEXT = rgb(0.14, 0.21, 0.23);
const MUTED = rgb(0.36, 0.45, 0.48);
const GRID = rgb(0.78, 0.84, 0.85);
const HEADER_FILL = rgb(0.89, 0.94, 0.94);
const fontUrl = '/fonts/NotoSansHans-Regular.otf';

const reportTypeLabels: Record<string, string> = {
  Assumptions: '假设',
  'Decision Variables': '决策变量',
  Forecasts: '预测',
  Full: '完整报告',
  Index: '索引',
  Custom: '自定义',
  OptQuest: '优化求解',
  Predictor: '时间序列预测',
};

const tableHeaders: ReportRow = ['章节', '对象', '字段', '值'];
let fontBytesPromise: Promise<Uint8Array> | undefined;

function loadFontBytes(): Promise<Uint8Array> {
  fontBytesPromise ??= (async () => {
    if (bundledFontBytes.length) return bundledFontBytes;
    const response = await fetch(fontUrl, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('中文 PDF 字体资源加载失败。');
    return new Uint8Array(await response.arrayBuffer());
  })();
  return fontBytesPromise;
}

function fitText(value: string, font: PDFFont, size: number, maxWidth: number): string {
  const text = String(value ?? '').replace(/[\r\n]+/g, ' ');
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  const suffix = '…';
  let output = '';
  for (const character of text) {
    const candidate = `${output}${character}${suffix}`;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth) break;
    output += character;
  }
  return output ? `${output}${suffix}` : suffix;
}

function drawText(page: PDFPage, text: string, x: number, y: number, font: PDFFont, size: number, color = TEXT): void {
  page.drawText(text, { x, y, font, size, color, lineHeight: size + 2 });
}

function drawTableRow(page: PDFPage, row: ReportRow, y: number, font: PDFFont, header = false): void {
  let x = LEFT_MARGIN;
  if (header) {
    page.drawRectangle({ x: LEFT_MARGIN, y, width: TABLE_WIDTH, height: HEADER_HEIGHT, color: HEADER_FILL });
  }
  for (let index = 0; index < row.length; index += 1) {
    const width = COLUMN_WIDTHS[index];
    const text = fitText(row[index], font, header ? META_FONT_SIZE : BODY_FONT_SIZE, width - 10);
    drawText(page, text, x + 5, y + (header ? 6 : 4), font, header ? META_FONT_SIZE : BODY_FONT_SIZE);
    if (index < row.length - 1) {
      page.drawLine({ start: { x: x + width, y }, end: { x: x + width, y: y + (header ? HEADER_HEIGHT : ROW_HEIGHT) }, thickness: 0.5, color: GRID });
    }
    x += width;
  }
  page.drawLine({ start: { x: LEFT_MARGIN, y }, end: { x: LEFT_MARGIN + TABLE_WIDTH, y }, thickness: 0.5, color: GRID });
}

function drawPage(page: PDFPage, input: ReportInput, rows: ReportRow[], pageNumber: number, pageCount: number, font: PDFFont): void {
  const reportType = reportTypeLabels[input.reportType] ?? input.reportType;
  const result = input.result;
  const lineage = inspectReportLineage(result);
  const lineageStatus = lineage.status === 'current' ? '当前运行（谱系字段已提供）' : lineage.diagnostic;
  drawText(page, fitText(`${input.workbookName} · ${reportType}`, font, TITLE_FONT_SIZE, TABLE_WIDTH), LEFT_MARGIN, 796, font, TITLE_FONT_SIZE);
  drawText(page, '水晶球网页版 · 计算结果报告', LEFT_MARGIN, 778, font, META_FONT_SIZE, MUTED);
  drawText(page, fitText(`模型标识：${result.modelId}    引擎：${result.engineVersion}    结果版本：${lineage.resultVersion ?? '缺失或无效'}`, font, META_FONT_SIZE, TABLE_WIDTH), LEFT_MARGIN, 762, font, META_FONT_SIZE, MUTED);
  drawText(page, fitText(`运行标识：${lineage.runId ?? '缺失或无效'}    模型哈希：${lineage.modelHash ?? '缺失或无效'}`, font, META_FONT_SIZE, TABLE_WIDTH), LEFT_MARGIN, 748, font, META_FONT_SIZE, MUTED);
  drawText(page, fitText(`生成时间：${lineage.createdAt ?? '缺失或无效'}    随机种子：${result.seed}`, font, META_FONT_SIZE, TABLE_WIDTH), LEFT_MARGIN, 734, font, META_FONT_SIZE, MUTED);
  drawText(page, fitText(`运行配置：${lineage.runConfiguration ? JSON.stringify(lineage.runConfiguration) : '缺失（兼容 legacy 结果）'}`, font, META_FONT_SIZE, TABLE_WIDTH), LEFT_MARGIN, 720, font, META_FONT_SIZE, MUTED);
  drawText(page, fitText(`试验：${result.completedTrials}/${result.requestedTrials}    抽样：${result.samplingMethod === 'latin-hypercube' ? '拉丁超立方' : '蒙特卡洛'}    错误：${result.calculationErrors}    谱系状态：${lineageStatus}`, font, META_FONT_SIZE, TABLE_WIDTH), LEFT_MARGIN, 706, font, META_FONT_SIZE, MUTED);

  const tableTop = 686;
  drawTableRow(page, tableHeaders, tableTop - HEADER_HEIGHT, font, true);
  let y = tableTop - HEADER_HEIGHT;
  for (const row of rows) {
    y -= ROW_HEIGHT;
    drawTableRow(page, row, y, font);
  }
  const tableBottom = tableTop - HEADER_HEIGHT - rows.length * ROW_HEIGHT;
  page.drawLine({ start: { x: LEFT_MARGIN, y: tableTop }, end: { x: LEFT_MARGIN + TABLE_WIDTH, y: tableTop }, thickness: 0.5, color: GRID });
  page.drawLine({ start: { x: LEFT_MARGIN, y: tableBottom }, end: { x: LEFT_MARGIN, y: tableTop }, thickness: 0.5, color: GRID });
  page.drawLine({ start: { x: LEFT_MARGIN + TABLE_WIDTH, y: tableBottom }, end: { x: LEFT_MARGIN + TABLE_WIDTH, y: tableTop }, thickness: 0.5, color: GRID });
  drawText(page, '本报告仅包含当前模型和随机种子生成的真实计算结果。', LEFT_MARGIN, 28, font, META_FONT_SIZE, MUTED);
  drawText(page, `第 ${pageNumber} / ${pageCount} 页`, PAGE_WIDTH - RIGHT_MARGIN - 56, 28, font, META_FONT_SIZE, MUTED);
}

function splitRows(rows: ReportRow[]): ReportRow[][] {
  const firstPageCapacity = 39;
  const otherPageCapacity = 39;
  if (!rows.length) return [[]];
  const pages: ReportRow[][] = [rows.slice(0, firstPageCapacity)];
  let offset = firstPageCapacity;
  while (offset < rows.length) {
    pages.push(rows.slice(offset, offset + otherPageCapacity));
    offset += otherPageCapacity;
  }
  return pages;
}

export async function generateReportPdf(input: ReportInput): Promise<GeneratedReportPdf> {
  const report = generateReport(input);
  const pdfDocument = await PDFDocument.create();
  pdfDocument.registerFontkit(fontkit);
  const font = await pdfDocument.embedFont(await loadFontBytes(), { subset: true });
  const pages = splitRows(report.rows);
  pages.forEach((rows, index) => {
    const page = pdfDocument.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    drawPage(page, input, rows, index + 1, pages.length, font);
  });
  pdfDocument.setTitle(`${input.workbookName} · ${reportTypeLabels[input.reportType] ?? input.reportType}`);
  pdfDocument.setAuthor('水晶球网页版');
  pdfDocument.setSubject(`runId=${inspectReportLineage(input.result).runId ?? 'missing'}; modelHash=${inspectReportLineage(input.result).modelHash ?? 'missing'}; resultVersion=${inspectReportLineage(input.result).resultVersion ?? 'missing'}`);
  return { fileName: `${report.baseName}.pdf`, bytes: await pdfDocument.save() };
}
