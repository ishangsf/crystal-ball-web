import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseOpenModelDocument } from '../src/model/openModel';

const artifactDirectory = fileURLToPath(new URL('../artifacts/', import.meta.url));
const sourceDirectory = fileURLToPath(new URL('../src/', import.meta.url));
const packagePath = fileURLToPath(new URL('../package.json', import.meta.url));
const runAPath = join(artifactDirectory, 'gjb5000b-oracle-binary64-run-a.json');
const runBPath = join(artifactDirectory, 'gjb5000b-oracle-binary64-run-b.json');
const numericPath = join(artifactDirectory, 'gjb5000b-oracle-numeric-conformance.json');
const pixelPath = join(artifactDirectory, 'gjb5000b-oracle-binary64-pixel-conformance.json');
const replayPath = join(artifactDirectory, 'gjb5000b-oracle-external-sequence-replay.cbw.json');

type ForecastCapture = {
  reference: string;
  trialValuesStatus: string;
  trialValues: number[];
  numericEncoding: {
    statistics: Record<string, string | null>;
    percentiles: Array<{ level: number; valueHex: string }>;
    trialValues: string[];
  };
};

type OracleCapture = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  source: {
    product: string;
    crystalBallVersion: string;
    workbookSha256: string;
    disposableDerivedWorkbook: boolean;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
    externalLinksUpdated: boolean;
  };
  runConfiguration: Record<string, unknown>;
  definitionAudit: { assumptions: unknown[]; forecasts: unknown[] };
  graphicalAnalysis: {
    status: string;
    worksheets: unknown[];
    screenshots: unknown[];
    displayedRangeExtraction: { status: string; worksheets: unknown[]; totalCounts: unknown[] };
  };
  trialMatrix: {
    status: string;
    trialIndexes: number[];
    assumptions: Record<string, unknown>;
    forecasts: Record<string, { values: number[]; valuesBinary64: string[] }>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
  forecasts: Record<string, ForecastCapture>;
  numericEncoding: {
    version: string;
    format: string;
    hexPrefix: string;
    byteOrder: string;
    finiteOnly: boolean;
    fields: Record<string, string>;
  };
};

type NumericConformance = {
  runtimeDependency: {
    oracleRequiredByProduction: boolean;
    oracleRequiredToReplayCommittedEvidence: boolean;
    oracleRequiredToRegenerateGoldenEvidence: boolean;
  };
};

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return ['.ts', '.tsx', '.js', '.jsx'].includes(extname(path)) ? [path] : [];
  });
}

describe('GJB 5000B Oracle 许可恢复与外部运行安全门禁', () => {
  it('许可证恢复后 A/B 均为 completed，重复捕获配置、试验序列、统计和图形数据逐项稳定', () => {
    const runA = loadJson<OracleCapture>(runAPath);
    const runB = loadJson<OracleCapture>(runBPath);

    for (const run of [runA, runB]) {
      expect(run).toMatchObject({
        schemaVersion: '1.0.0',
        evidenceType: 'gjb5000b-oracle-public-devkit-run',
        status: 'completed',
        source: {
          product: 'Oracle Crystal Ball',
          crystalBallVersion: '11.1.4323.0',
          disposableDerivedWorkbook: true,
          sourceWorkbookModified: false,
          sourceWorkbookVbaExecuted: false,
          privatePayloadPersisted: false,
          automationSecurity: 3,
          externalLinksUpdated: false,
        },
        runConfiguration: {
          trials: 1000,
          seed: 999,
          useSameRandomNumbers: true,
          samplingMethod: 'monte-carlo',
          percentileDirection: 'below',
          precisionControl: false,
          runUserMacros: false,
          skipForecastTrialValues: false,
        },
        graphicalAnalysis: {
          status: 'completed',
          displayedRangeExtraction: { status: 'completed' },
        },
        trialMatrix: {
          status: 'completed',
          sourceWorkbookSaved: false,
          extractionWorkbookSaved: false,
        },
      });
      expect(run.definitionAudit.assumptions).toHaveLength(3);
      expect(run.definitionAudit.forecasts).toHaveLength(3);
      expect(run.graphicalAnalysis.worksheets.length).toBeGreaterThan(0);
      expect(run.graphicalAnalysis.screenshots.length).toBeGreaterThanOrEqual(7);
      expect(run.trialMatrix.trialIndexes).toHaveLength(1000);
      expect(Object.keys(run.trialMatrix.forecasts)).toHaveLength(3);
      expect(Object.keys(run.forecasts)).toHaveLength(3);
    }

    expect(runB.runConfiguration).toEqual(runA.runConfiguration);
    expect(runB.source.workbookSha256).toBe(runA.source.workbookSha256);
    expect(runB.numericEncoding).toEqual(runA.numericEncoding);
    expect(runB.trialMatrix.trialIndexes).toEqual(runA.trialMatrix.trialIndexes);
    expect(runB.trialMatrix.forecasts).toEqual(runA.trialMatrix.forecasts);
    expect(runB.forecasts).toEqual(runA.forecasts);
  });

  it('当前 Oracle 数值/像素黄金可离线复现，但重新生成黄金仍明确需要 Oracle', () => {
    const numeric = loadJson<NumericConformance>(numericPath);
    const pixel = loadJson<NumericConformance>(pixelPath);
    expect(numeric.runtimeDependency).toEqual({
      oracleRequiredByProduction: false,
      oracleRequiredToReplayCommittedEvidence: false,
      oracleRequiredToRegenerateGoldenEvidence: true,
    });
    expect(pixel.runtimeDependency).toEqual(numeric.runtimeDependency);
  });

  it('产品离线 replay 不依赖 Oracle，生产包和源码没有 Oracle runtime 依赖', () => {
    const replay = parseOpenModelDocument(readFileSync(replayPath, 'utf8')).results.simulation;
    expect(replay).toMatchObject({
      executionMode: 'external-sequence',
      requestedTrials: 1000,
      completedTrials: 1000,
      calculationErrors: 0,
    });
    expect(Object.values(replay!.forecasts)).toHaveLength(3);
    expect(Object.values(replay!.forecasts).every((forecast) => forecast.values.length === 1000
      && forecast.values.every(Number.isFinite))).toBe(true);

    const packageJson = loadJson<{ dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }>(packagePath);
    const productionPackages = [
      ...Object.keys(packageJson.dependencies ?? {}),
      ...Object.keys(packageJson.optionalDependencies ?? {}),
    ];
    expect(productionPackages.filter((name) => /oracle|crystal.?ball/i.test(name))).toEqual([]);

    const externalOracleImports = sourceFiles(sourceDirectory).flatMap((path) => {
      const imports = [...readFileSync(path, 'utf8').matchAll(/(?:from\s+|import\s*\()\s*['"]([^'"]+)['"]/g)]
        .map((match) => match[1]!);
      return imports.filter((specifier) => !specifier.startsWith('.') && /oracle|crystal.?ball/i.test(specifier))
        .map((specifier) => ({ path, specifier }));
    });
    expect(externalOracleImports).toEqual([]);
  });
});
