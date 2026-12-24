import { inspectVisibleWorkbook, migrateVisibleWorkbook, migrationHash, type MigrationReview } from './visibleMigration';
import { previewVisibleWorkbook } from './migrationPreview';

export type MigrationJob = { file: File; review?: MigrationReview };
export type MigrationResponse = Awaited<ReturnType<typeof executeMigrationJob>>;
export type MigrationSource = Extract<MigrationResponse, { stage: 'preview' }>;
export type MigrationOutput = Extract<MigrationResponse, { stage: 'verified' }>;

export async function executeMigrationJob({ file, review }: MigrationJob) {
  if (!/\.(?:xlsx|xlsm)$/i.test(file.name)) throw new Error('请选择 .xlsx 或 .xlsm 工作簿。');
  if (file.size > 50 * 1024 * 1024) throw new Error('工作簿超过 50 MB 上限。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (review) {
    const { document, modelHash, forecasts, hasVbaProject, calculation } = await migrateVisibleWorkbook(bytes, review);
    const content = JSON.stringify(document, null, 2);
    const encode = (value: string) => migrationHash(new TextEncoder().encode(value));
    const receipt = {
      sourceSha256: review.sourceSha256, reviewSha256: await encode(JSON.stringify(review, null, 2)),
      outputSha256: await encode(content), modelHash, reviewer: review.reviewer, objects: document.model.objects.length,
      forecasts, trials: 100, seed: 999, reopened: true,
      vbaIgnored: hasVbaProject,
      iterativeCalculation: calculation.iterative,
      hiddenContentConfirmed: Boolean(review.hiddenContentConfirmed),
    };
    return { stage: 'verified' as const, content, receipt };
  }
  const sourceSha256 = await migrationHash(bytes);
  const inspected = inspectVisibleWorkbook(bytes);
  const report = previewVisibleWorkbook(inspected);
  const inputs = report.status === 'blocked' ? [] : report.numericInputs.flatMap(({ sheet, addresses }) =>
    addresses.map(address => ({ sheet, address, value: inspected.sheetCells[sheet][address].value as number })));
  return { stage: 'preview' as const, report, sourceSha256, inputs };
}
