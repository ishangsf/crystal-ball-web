import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRangeTable } from '../src/model/rangeData';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples\\Bakery.xlsx';
const predictorAssemblyPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Bin\\Predictor.Net.dll';
const predictorScript = resolve('scripts/run-predictor-net-public-api.ps1');
const outputPath = 'artifacts/ana-005-bakery-predictor-net-parameter-golden.json';
const inputContractRange = 'Operations!B40:E213';

type SeriesContract = {
  id: string;
  name: string;
  values: number[];
  order: {
    p: number;
    d: number;
    q: number;
    seasonalP?: number;
    seasonalD?: number;
    seasonalQ?: number;
    seasonLength?: number;
    includeConstant: boolean;
  };
};

function sha256(bytes: Uint8Array | string) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, normalize((value as Record<string, unknown>)[key])]));
  }
  return value;
}

function runOraclePublicApi(contract: SeriesContract) {
  const payload = {
    name: contract.name,
    values: contract.values,
    horizon: 12,
    errorMeasure: 'RMSE',
    forecastTechnique: 'STANDARD',
    arimaSelectionCriterion: 'BIC',
    confidenceLevel: 'CI_95',
    methodSet: ['Algorithms.ARIMA.CustomArimaMethod'],
    customArimaOrder: contract.order,
  };
  const inputBase64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const child = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    predictorScript,
    '-InputBase64',
    inputBase64,
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (child.status !== 0) throw new Error(`Predictor.Net ${contract.name} failed (${child.status}): ${child.stderr || child.stdout}`);
  const line = child.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
  if (!line) throw new Error(`Predictor.Net ${contract.name} returned no JSON output.`);
  return JSON.parse(line) as Record<string, unknown>;
}

const workbookBytes = new Uint8Array(readFileSync(workbookPath));
const workbook = importXlsxForCompatibilityValidation(workbookBytes);
const table = extractNumericRangeTable(workbook.sheetCells, inputContractRange, true);
if (!table || table.rowCount !== 173 || table.columns.length !== 4) throw new Error(`Unexpected Bakery input contract: ${inputContractRange}`);

const orders: SeriesContract['order'][] = [
  { p: 2, d: 1, q: 1, includeConstant: false },
  { p: 0, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 52, includeConstant: false },
  { p: 1, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 52, includeConstant: false },
];
const series = table.columns.slice(1).map((column, index): SeriesContract => ({
  id: column.column,
  name: column.header,
  values: column.values,
  order: orders[index]!,
}));
if (series.some((item) => item.values.length !== 173 || item.values.some((value) => !Number.isFinite(value)))) throw new Error('Bakery input contains an invalid series.');

const captures = series.map((contract) => {
  const first = runOraclePublicApi(contract);
  const second = runOraclePublicApi(contract);
  const firstNormalized = JSON.stringify(normalize({ configuration: first.configuration, result: first.result }));
  const secondNormalized = JSON.stringify(normalize({ configuration: second.configuration, result: second.result }));
  return {
    id: contract.id,
    name: contract.name,
    order: contract.order,
    first,
    second,
    repeat: {
      exactConfigurationAndResultMatch: firstNormalized === secondNormalized,
      firstSha256: sha256(firstNormalized),
      secondSha256: sha256(secondNormalized),
    },
  };
});

const automaticArimaCandidateContracts: SeriesContract[] = series.flatMap((contract, index) => {
  const nonSeasonal = [
    { ...contract, order: { p: 0, d: 1, q: 1, includeConstant: false } },
    { ...contract, order: { p: 2, d: 1, q: 1, includeConstant: false } },
  ];
  if (index === 0) return nonSeasonal;
  return [
    ...nonSeasonal,
    { ...contract, order: { p: 0, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 52, includeConstant: false } },
    { ...contract, order: { p: 1, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 52, includeConstant: false } },
  ];
});

const automaticArimaCandidateCaptures = automaticArimaCandidateContracts.map((contract) => {
  const first = runOraclePublicApi(contract);
  const second = runOraclePublicApi(contract);
  const firstNormalized = JSON.stringify(normalize({ configuration: first.configuration, result: first.result }));
  const secondNormalized = JSON.stringify(normalize({ configuration: second.configuration, result: second.result }));
  return {
    id: contract.id,
    name: contract.name,
    order: contract.order,
    first,
    second,
    repeat: {
      exactConfigurationAndResultMatch: firstNormalized === secondNormalized,
      firstSha256: sha256(firstNormalized),
      secondSha256: sha256(secondNormalized),
    },
  };
});

const repeatMatch = [...captures, ...automaticArimaCandidateCaptures].every((capture) => capture.repeat.exactConfigurationAndResultMatch);
const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'oracle-predictor-public-api-bakery-fixed-model-parameter-golden',
  generatedAt: new Date().toISOString(),
  status: repeatMatch ? 'captured' : 'blocked-repeat-mismatch',
  parityStatus: 'oracle-fixed-model-numeric-and-parameter-golden-captured-ui-method-selection-and-raster-separate',
  source: {
    workbook: {
      path: workbookPath,
      sha256: sha256(workbookBytes),
      byteLength: workbookBytes.byteLength,
      range: inputContractRange,
      sourceReadOnly: true,
      workbookWritten: false,
      privatePayloadRead: false,
      privatePayloadInterpreted: false,
    },
    publicApi: {
      assemblyPath: predictorAssemblyPath,
      assemblySha256: sha256(new Uint8Array(readFileSync(predictorAssemblyPath))),
      executionMode: 'isolated in-memory ForecastEngine; workbook not opened',
    },
  },
  configuration: {
    observations: 173,
    horizon: 12,
    errorMeasure: 'RMSE',
    arimaSelectionCriterion: 'BIC',
    confidenceLevel: 'CI_95',
    includeConstant: 'false because each fixed model contains d=1; Oracle ARIMA AutoSelect constant contract',
  },
  captures,
  automaticArimaCandidateCaptures,
  restrictions: {
    automaticUiMethodSelectionCapturedHere: false,
    oracleUiRasterCapturedHere: false,
    productMayLoadOracleAtRuntime: false,
  },
};

writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, series: captures.map((capture) => ({ name: capture.name, model: (capture.first.configuration as Record<string, unknown>).arimaModel, metrics: (capture.first.result as Record<string, unknown>).metrics })) }, null, 2)}\n`);
