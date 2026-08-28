import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const workbookPath = `${examplesRoot}\\Toxic Waste Site.xlsx`;
const evidencePath = fileURLToPath(new URL('../artifacts/ana-003-toxic-waste-oracle-scenario-evidence.json', import.meta.url));

type Evidence = {
  status: string;
  parityStatus: string;
  source: {
    workbookPath: string;
    byteLength: number;
    sha256: string;
    readOnly: boolean;
    macrosExecuted: boolean;
    externalLinksUpdated: boolean;
    sourceWorkbookWritten: boolean;
    privatePayloadRead: boolean;
    privatePayloadInterpreted: boolean;
    privatePayloadImported: boolean;
  };
  visibleWorkbook: {
    sheets: string[];
    descriptionCells: string[];
    descriptionContract: {
      toolMention: string;
      workflowMentionsSimulationSortAndMatch: boolean;
      forecastName: string;
      forecastAddress: string;
      percentileRange: { lower: number; upper: number };
      maximumTrials: number;
      showOnlyTargetForecast: boolean;
      createsNewWorkbook: boolean;
    };
    formulaContract: {
      forecastAddress: string;
      formula: string;
      cachedBaseCase: number;
      recalculatedValue: number;
      recalculationDiagnostics: unknown[];
    };
    assumptions: Array<{
      address: string;
      name: string;
      group: string;
      distribution: Record<string, unknown>;
      parameterCells: string[];
    }>;
  };
  scenarioConfiguration: {
    source: string;
    tool: string;
    targetForecast: { name: string; address: string };
    rangeOfForecastResultsPercentile: { lower: number; upper: number };
    showOnlyTargetForecast: boolean;
    maximumTrials: number;
    oracleRunCaptured: boolean;
    randomSeed: number | null;
    samplingMethod: string | null;
    groupingAndOrderingContract: unknown;
  };
  oracleOutputEvidence: {
    status: string;
    scenarioResultWorkbook: unknown;
    publicExport: unknown;
    trialInputStreams: unknown;
    sortedMatchedRows: unknown;
    probabilityDenominatorAndOrdering: unknown;
    statistics: unknown;
    percentiles: unknown;
    chartBins: unknown;
    svgOrSnapshot: unknown;
    missing: string[];
  };
  productReplayBoundary: {
    autonomousScenarioMayRun: boolean;
    productModelReplay: boolean;
    productRunId: string | null;
    oracleParityAllowed: boolean;
    productValuesAreOracleGolden: boolean;
    diagnostic: string;
  };
};

function loadEvidence(): Evidence {
  expect(existsSync(evidencePath)).toBe(true);
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
}

describe('ANA-003 Toxic Waste Oracle 情景证据隔离门禁', () => {
  it('只读取公开工作簿并锁定可见模型、分组与情景建议', () => {
    expect(existsSync(examplesRoot)).toBe(true);
    expect(existsSync(workbookPath)).toBe(true);
    const evidence = loadEvidence();
    const bytes = new Uint8Array(readFileSync(workbookPath));
    const hash = createHash('sha256').update(bytes).digest('hex').toUpperCase();
    expect(bytes.byteLength).toBe(evidence.source.byteLength);
    expect(hash).toBe(evidence.source.sha256);
    expect(evidence.source).toMatchObject({
      workbookPath,
      readOnly: true,
      macrosExecuted: false,
      externalLinksUpdated: false,
      sourceWorkbookWritten: false,
      privatePayloadRead: false,
      privatePayloadInterpreted: false,
      privatePayloadImported: false,
    });

    const workbook = importXlsxForCompatibilityValidation(bytes);
    expect(workbook.sheets).toEqual(evidence.visibleWorkbook.sheets);
    expect(workbook.sheets).toEqual(['Description', 'Model']);
    expect(workbook.sheetCells.CB_DATA_).toBeUndefined();
    expect(workbook.warnings).toContain('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');
    const description = workbook.sheetCells.Description ?? {};
    const model = workbook.sheetCells.Model ?? {};
    expect(description.B38?.value).toBe(evidence.visibleWorkbook.descriptionContract.toolMention);
    expect(String(description.B39?.value)).toMatch(/simulation.*sorts and matches/i);
    expect(String(description.B41?.value)).toContain(evidence.visibleWorkbook.descriptionContract.forecastName);
    expect(String(description.B41?.value)).toContain('95 to 100 percent');
    expect(String(description.B41?.value)).toContain('1000');
    expect(String(description.B41?.value)).toContain('Show Only Target Forecast');
    expect(String(description.B41?.value)).toContain('new workbook');
    expect(model.C9).toMatchObject({
      formula: evidence.visibleWorkbook.formulaContract.formula,
      value: evidence.visibleWorkbook.formulaContract.cachedBaseCase,
    });
    expect(model.C4?.value).toBe(70);
    expect(model.C5?.value).toBe(2);
    expect(model.C6?.value).toBe(100);
    expect(model.C7?.value).toBe(0.03);
    expect(model.G4?.value).toBe(70);
    expect(model.H4?.value).toBe(10);
    expect(model.G5?.value).toBe(2);
    expect(model.H5?.value).toBe(1);
    expect(model.G6?.value).toBe(80);
    expect(model.H6?.value).toBe(110);
    expect(model.I6?.value).toBe(120);
    expect(model.G7?.value).toBe(0);
    expect(model.H7?.value).toBe(0.03);
    expect(model.I7?.value).toBe(0.01);
    const recalculated = recalculateWorkbookCells(workbook.sheetCells, { definedNames: workbook.definedNames });
    expect(recalculated.diagnostics).toEqual(evidence.visibleWorkbook.formulaContract.recalculationDiagnostics);
    expect(recalculated.sheetCells.Model?.C9?.value).toBe(evidence.visibleWorkbook.formulaContract.recalculatedValue);

    const recognition = recognizeOracleCbWorkbook(bytes);
    expect(recognition.recognized).toBe(true);
    expect(recognition.hiddenDataSheet).toBe('CB_DATA_');
    expect(recognition.semanticMappings.find((mapping) => mapping.address === 'C4')?.distributionCandidate).toMatchObject({
      distributionType: 'normal',
      parameterCells: { mean: 'Model!G4', standardDeviation: 'Model!H4' },
    });
    expect(recognition.semanticMappings.find((mapping) => mapping.address === 'C5')?.distributionCandidate).toMatchObject({
      distributionType: 'normal',
      parameterCells: { mean: 'Model!G5', standardDeviation: 'Model!H5' },
    });
    expect(recognition.semanticMappings.find((mapping) => mapping.address === 'C6')?.distributionCandidate).toMatchObject({
      distributionType: 'triangular',
      parameterCells: { minimum: 'Model!G6', likeliest: 'Model!H6', maximum: 'Model!I6' },
    });
    expect(recognition.semanticMappings.find((mapping) => mapping.address === 'C7')?.distributionCandidate).toMatchObject({
      distributionType: 'lognormal',
      parameterCells: { location: 'Model!G7', mean: 'Model!H7', standardDeviation: 'Model!I7' },
    });
  });

  it('把 Scenario Analysis 启动配置与产品执行边界分离', () => {
    const evidence = loadEvidence();
    expect(evidence.scenarioConfiguration).toMatchObject({
      source: 'Description!B41',
      tool: 'Scenario Analysis',
      targetForecast: { name: 'Risk Assessment', address: 'Model!C9' },
      rangeOfForecastResultsPercentile: { lower: 95, upper: 100 },
      showOnlyTargetForecast: true,
      maximumTrials: 1000,
      oracleRunCaptured: false,
      randomSeed: null,
      samplingMethod: null,
      groupingAndOrderingContract: null,
    });
    expect(evidence.productReplayBoundary).toMatchObject({
      autonomousScenarioMayRun: true,
      productModelReplay: false,
      productRunId: null,
      oracleParityAllowed: false,
      productValuesAreOracleGolden: false,
    });
  });

  it('Oracle 情景输出、分组排序概率和图形黄金缺失时保持 blocked', () => {
    const evidence = loadEvidence();
    expect(evidence).toMatchObject({
      status: 'blocked',
      parityStatus: 'oracle-scenario-output-golden-missing',
      oracleOutputEvidence: {
        status: 'blocked',
        scenarioResultWorkbook: null,
        publicExport: null,
        trialInputStreams: null,
        sortedMatchedRows: null,
        probabilityDenominatorAndOrdering: null,
        statistics: null,
        percentiles: null,
        chartBins: null,
        svgOrSnapshot: null,
      },
    });
    expect(evidence.oracleOutputEvidence.missing).toEqual(expect.arrayContaining([
      '受支持的 Oracle Scenario Analysis 结果工作簿或公开导出',
      '目标预测与四个假设的逐试验配对数据',
      '情景分组、排序、边界和概率分母合同',
      '情景 Statistics/Percentiles 数值黄金',
      '情景 Chart Bins/SVG 或截图黄金',
      '随机种子、抽样顺序和 RNG 合同',
    ]));
    expect(evidence.productReplayBoundary.diagnostic).toContain('不能用产品自主样本');
    expect(evidence.productReplayBoundary.diagnostic).toContain('Oracle');

    const workbookNames = readdirSync(examplesRoot).filter((name) => /scenario analysis results|scenario results/i.test(name));
    expect(workbookNames).toEqual([]);
    const publicEvidenceJson = JSON.stringify({ visibleWorkbook: evidence.visibleWorkbook, scenarioConfiguration: evidence.scenarioConfiguration });
    expect(publicEvidenceJson).not.toMatch(/(?:CB_DATA_|CBCR_|_XLL\.CB\.)/i);
  });
});
