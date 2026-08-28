import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Loan Process.xlsx';
const workbookSha = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const captureSha = {
  a: '5724DD409F0F131C406846A461BCA6DE806FAE4521D1AD429235038D87EEAE91',
  b: '9B5F33460D1F3F4CB3E1A7A69644CB51E0304505912B33BB1270825C7C74BDFD',
};
const jointSha = '2653198D8C36837643431E72212939455E622C5EBF072A363A8603FD5E6E5037';
const expectedReferences = ['Model!C14', 'Model!C16', 'Model!C18', 'Model!C20', 'Model!C24', 'Model!C26'];
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function publicLoanArtifacts() {
  return readdirSync('artifacts', { withFileTypes: true })
    .filter((entry) => entry.isFile() && /loan-process/i.test(entry.name) && entry.name.endsWith('.json'))
    .map((entry) => `artifacts/${entry.name}`);
}

function mappingFor(report: ReturnType<typeof recognizeOracleCbWorkbook>, address: string) {
  const mapping = report.semanticMappings.find((candidate) => candidate.address === address);
  expect(mapping, `应找到 Model!${address} 的 Oracle 对象映射`).toBeDefined();
  return mapping!;
}

describe('Loan Process 公共对象与 Trial Values 门禁', () => {
  it('仅绑定六个公开 Oracle 对象，C22 仅作为可见确定性常量参与公式', () => {
    expect(existsSync(workbookPath), `缺少 ${workbookPath}`).toBe(true);
    expect(sha256(workbookPath)).toBe(workbookSha);
    const report = recognizeOracleCbWorkbook(readFileSync(workbookPath));
    expect(report).toMatchObject({ recognized: true, hiddenDataSheet: 'CB_DATA_' });
    expect(mappingFor(report, 'C14').distributionCandidate).toMatchObject({ status: 'resolved', distributionType: 'lognormal' });
    expect(mappingFor(report, 'C16').distributionCandidate).toMatchObject({ status: 'resolved', distributionType: 'triangular' });
    expect(mappingFor(report, 'C20').distributionCandidate).toMatchObject({ status: 'resolved', distributionType: 'uniform' });
    expect(mappingFor(report, 'C24').distributionCandidate).toMatchObject({ status: 'resolved', distributionType: 'normal' });
    const unresolved = mappingFor(report, 'C18').distributionCandidate;
    expect(unresolved).toMatchObject({ status: 'unresolved', distributionType: null, distribution: null, parameters: null, parameterCells: {} });
    expect(JSON.stringify(unresolved)).not.toMatch(/CB_DATA_|CBCR_|private|hidden.*distribution/i);
    expect(report.semanticMappings.some((mapping) => mapping.address === 'C22')).toBe(false);
    const forecast = mappingFor(report, 'C26');
    expect(forecast.kind).toBe('forecast');
    expect(forecast.formula).toBe('=SUM(C14:C24)');
    expect(forecast.distributionCandidate).toMatchObject({ status: 'unresolved', distributionType: null, distribution: null });

    const archive = unzipSync(new Uint8Array(readFileSync(workbookPath)));
    const modelXml = Object.entries(archive)
      .filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
      .map(([, bytes]) => new TextDecoder().decode(bytes))
      .find((xml) => /<c[^>]*r="C26"[^>]*>[\s\S]*?<f>SUM\(C14:C24\)<\/f>/.test(xml));
    expect(modelXml).toBeDefined();
    expect(modelXml).toMatch(/<c[^>]*r="C22"[^>]*>\s*<v>16<\/v>\s*<\/c>/);
  });

  it('1003×7 仅对六个公开对象完成，预览有界且不猜测 C22', () => {
    const capturePath = 'artifacts/crystal-ball-public-trial-values-loan-process-a.json';
    expect(existsSync(capturePath)).toBe(true);
    const capture = JSON.parse(readFileSync(capturePath, 'utf8')) as any;
    expect(capture.status).toBe('completed');
    expect(capture.request.expectedReferences).toEqual(expectedReferences);
    expect(capture.execution.shapeObservations.at(-1)).toMatchObject({ rows: 1003, columns: 7, cellCount: 7021 });
    expect(capture.execution.shapeObservations.at(-1).columns).toBe(expectedReferences.length + 1);
    const preview = capture.execution.publicHeaderPreview;
    expect(preview).toBeInstanceOf(Array);
    expect(preview.length).toBeGreaterThan(0);
    expect(preview.length).toBeLessThanOrEqual(3);
    preview.forEach((row: { values: unknown[]; formulas?: unknown[] }) => {
      expect(row.values).toHaveLength(7);
      expect((row.formulas ?? []).length).toBeLessThanOrEqual(7);
      expect(JSON.stringify(row)).not.toMatch(/CB_DATA_|CBCR_|private/i);
    });
    const table = capture.extraction.table;
    expect(table).toMatchObject({ status: 'completed', rowCount: 1003, columnCount: 7, headerRowOffset: 1, dataStartRowOffset: 3, headerRowCount: 2 });
    expect(Object.keys(table.columns).sort()).toEqual([...expectedReferences].sort());
    expect(Object.keys(table.columns)).not.toContain('Model!C22');
    expect(table.trials).toHaveLength(1000);
    table.trials.forEach((row: Record<string, unknown>, index: number) => {
      expect(row.trialIndex).toBe(index);
      expect(expectedReferences.every((reference) => typeof row[reference] === 'number' && Number.isFinite(row[reference]))).toBe(true);
      expect(row).not.toHaveProperty('Model!C22');
    });
  });

  it.skipIf(publicLoanArtifacts().length < 3)('A/B 必须绑定只读安全、固定配置与连续有限列', () => {
    // 依赖落盘后按最终 schema 绑定；此处故意不猜测 artifact 文件名或 C18 类型码。
    const artifacts = publicLoanArtifacts().map((path) => JSON.parse(readFileSync(path, 'utf8')) as any);
    const captures = artifacts.filter((item) => /trial/i.test(item.evidenceType ?? '') && item.status === 'completed');
    expect(captures).toHaveLength(2);
    expect(sha256('artifacts/crystal-ball-public-trial-values-loan-process-a.json')).toBe(captureSha.a);
    expect(sha256('artifacts/crystal-ball-public-trial-values-loan-process-b.json')).toBe(captureSha.b);
    for (const capture of captures) {
      expect(capture.source).toMatchObject({ workbookSha256: workbookSha, workbookSha256After: workbookSha, sourceWorkbookModified: false, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false, sourceWorkbookSaved: false, sourceWorkbookVbaExecuted: false, privateOraclePayloadRead: false });
      expect(capture.runConfiguration).toMatchObject({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' });
      expect(capture.cleanup).toMatchObject({ processExited: true, forcedTermination: false });
      expect(capture.request.expectedReferences).toEqual(expectedReferences);
      const rows = capture.extraction.table.trials;
      expect(rows).toHaveLength(1000);
      rows.forEach((row: Record<string, unknown>, index: number) => {
        expect(row.trialIndex).toBe(index);
        expect(expectedReferences.every((reference) => typeof row[reference] === 'number' && Number.isFinite(row[reference]))).toBe(true);
      });
      expect(Object.keys(capture.extraction.table.columnSha256)).toEqual(expectedReferences);
      expect(capture.extraction.table.jointSha256).toBe(jointSha);
    }
    expect(captures[0].extraction.table).toEqual(captures[1].extraction.table);
  });
});
