import { FileBlob, SpreadsheetFile } from "@oai/artifact-tool";
import process from "node:process";

const inputPath = process.argv[2];

if (!inputPath) {
  throw new Error("Usage: node inspect-oracle-predictor-ui-report.mjs <report.xlsx>");
}

const input = await FileBlob.load(inputPath);
const workbook = await SpreadsheetFile.importXlsx(input);
const overview = await workbook.inspect({
  kind: "workbook,sheet,table,drawing",
  maxChars: 30_000,
  tableMaxRows: 120,
  tableMaxCols: 16,
  tableMaxCellChars: 160,
});

process.stdout.write(overview.ndjson);
