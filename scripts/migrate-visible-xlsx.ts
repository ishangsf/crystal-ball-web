import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { previewVisibleWorkbook } from '../src/import/migrationPreview';
import { parseOpenModelDocument } from '../src/model/openModel';
import { inspectVisibleWorkbook, migrateVisibleWorkbook } from '../src/import/visibleMigration';

const [, , input, checklist, output] = process.argv;
if (!input || !/\.xlsx$/i.test(input)) throw new Error('请指定 .xlsx 源文件，可另附确认清单和新的 .cbw.json 输出路径。');
const bytes = readFileSync(input);
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const sourceSha256 = sha256(bytes);
const checkSource = () => {
  if (sha256(readFileSync(input)) !== sourceSha256) throw new Error('源工作簿已变化。');
};
if ((!checklist && !output) || checklist === '--preview') {
  const preview = previewVisibleWorkbook(inspectVisibleWorkbook(bytes));
  const report = JSON.stringify({ sourceSha256, ...preview,
    review: { sourceSha256, reviewer: '', inventoryConfirmed: false, correlationsConfirmed: false, objects: [], correlations: [] },
  }, null, 2);
  checkSource();
  if (output) {
    if (!output.endsWith('.json') || output.toLowerCase().endsWith('.cbw.json')) throw new Error('预检报告须另存为普通 .json 文件。');
    writeFileSync(output, report, { flag: 'wx' });
    console.log(JSON.stringify({ sourceSha256, status: preview.status, formulaCount: preview.formulaCount, output }));
  } else console.log(report);
} else {
  if (!checklist || !output?.endsWith('.cbw.json')) throw new Error('必须提供确认清单和新文件路径。');
  const reviewBytes = readFileSync(checklist);
  const review = JSON.parse(reviewBytes.toString('utf8').replace(/^\uFEFF/, ''));
  const { document, modelHash, forecasts } = await migrateVisibleWorkbook(bytes, review);
  const serialized = JSON.stringify(document, null, 2);
  checkSource();
  if (!reviewBytes.equals(readFileSync(checklist))) throw new Error('确认清单已变化。');
  writeFileSync(output, serialized, { flag: 'wx' });
  const saved = readFileSync(output);
  if (!saved.equals(Buffer.from(serialized))) throw new Error('输出文件与已验证内容不一致。');
  const reopened = parseOpenModelDocument(saved.toString('utf8'));
  checkSource();
  console.log(JSON.stringify({ sourceSha256, reviewSha256: sha256(reviewBytes), outputSha256: sha256(saved),
    reviewer: review.reviewer, modelHash, objects: reopened.model.objects.length, forecasts, trials: 100, seed: 999, reopened: true }));
}
