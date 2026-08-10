import fs from "node:fs/promises";
import path from "node:path";
import { FileBlob, SpreadsheetFile } from "@oai/artifact-tool";

const sourceDir = "C:\\Program Files\\Oracle\\Crystal Ball\\Examples";
const previewDir = path.resolve(".tmp", "example-previews");
const files = [
  "Futura Apartments.xlsx",
  "Oil Field Development.xlsx",
  "Portfolio Allocation.xlsx",
  "Product Forecasting.xlsx",
  "Project Cost Estimation.xlsx",
];

await fs.mkdir(previewDir, { recursive: true });

for (const file of files) {
  const workbook = await SpreadsheetFile.importXlsx(
    await FileBlob.load(path.join(sourceDir, file)),
  );
  const overview = await workbook.inspect({
    kind: "sheet,definedName,table,region,formula",
    maxChars: 7000,
    tableMaxRows: 14,
    tableMaxCols: 12,
    tableMaxCellChars: 80,
    options: { maxResults: 80 },
  });
  console.log(`\n===== ${file} =====`);
  console.log(overview.ndjson);

  const sheetInfo = await workbook.inspect({
    kind: "sheet",
    include: "id,name",
    maxChars: 1200,
  });
  const firstSheet = JSON.parse(sheetInfo.ndjson.split("\n")[0]);
  const preview = await workbook.render({
    sheetName: firstSheet.name,
    range: "A1:L28",
    scale: 1,
    format: "png",
  });
  const outputName = file.replace(/\.xlsx$/i, "-preview.png");
  await fs.writeFile(
    path.join(previewDir, outputName),
    new Uint8Array(await preview.arrayBuffer()),
  );
}
