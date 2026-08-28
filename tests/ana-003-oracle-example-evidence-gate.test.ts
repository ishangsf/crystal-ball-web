import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeScenario } from '../src/engine/scenarios';
import { summarize } from '../src/engine/statistics';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import type { SimulationResult, SimulationSeries } from '../src/engine/types';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const toxicWastePath = `${examplesRoot}\\Toxic Waste Site.xlsx`;
const evidencePath = fileURLToPath(new URL('../artifacts/ana-003-oracle-example-evidence-gate.json', import.meta.url));

type Ana003Evidence = {
  status: string;
  parityStatus: string;
  scope: {
    directoryInspected: boolean;
    workbookReadOnly: boolean;
    macrosExecuted: boolean;
    externalLinksUpdated: boolean;
    privateOraclePayloadRead: boolean;
    privateOraclePayloadInterpreted: boolean;
    sourceWorkbookWritten: boolean;
  };
  publicReference: {
    workbookPath: string;
    workbookSha256: string;
    visibleSheets: string[];
    descriptionCells: string[];
    descriptionContract: {
      toolMention: string;
      workflowMention: string;
      suggestedForecast: string;
      suggestedPercentileRange: string;
      suggestedMaximumTrials: number;
      outputDescription: string;
    };
    formulaContract: {
      forecastReference: string;
      formula: string;
      cachedBaseCase: number;
      recalculatedValue: number;
      recalculationDiagnostics: unknown[];
    };
    visibleInputContract: { variability: string[]; uncertainty: string[] };
  };
  oracleScenarioOutputEvidence: {
    status: string;
    scenarioResultWorkbook: unknown;
    trialInputStreams: unknown;
    sortedMatchedRows: unknown;
    probabilityDenominatorAndOrdering: unknown;
    statistics: unknown;
    chartBins: unknown;
    svgOrSnapshot: unknown;
    missing: string[];
    diagnostic: string;
  };
  productReplayPolicy: {
    autonomousScenarioAllowed: boolean;
    oracleParityAllowed: boolean;
    runIdRequiredForParity: boolean;
    prohibition: string;
  };
};

function series(id: string, values: number[], trialIndexes?: number[]): SimulationSeries {
  return {
    id,
    name: id,
    address: `${id}!A1`,
    values,
    ...(trialIndexes === undefined ? {} : { trialIndexes }),
    statistics: summarize(values),
    histogram: [],
  };
}

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    modelId: 'ana-003-oracle-gate',
    modelName: 'ANA-003 Oracle gate',
    seed: 999,
    requestedTrials: 8,
    completedTrials: 8,
    calculationErrors: 0,
    durationMs: 1,
    assumptions: {
      demand: series('demand', [1, 2, 3, 4, 5, 6, 7, 8]),
      cost: series('cost', [10, 20, 30, 40, 50, 60, 70, 80]),
    },
    forecasts: { risk: series('risk', [100, 200, 300, 400, 500, 600, 700, 800]) },
    ...overrides,
  };
}

function loadEvidence() {
  expect(existsSync(evidencePath)).toBe(true);
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as Ana003Evidence;
}

describe('ANA-003 Oracle Examples 情景输出黄金门禁', () => {
  it('真实 Examples 目录只提供情景工具说明和输入/公式线索，不提供可复验情景输出黄金', () => {
    expect(existsSync(examplesRoot)).toBe(true);
    expect(existsSync(toxicWastePath)).toBe(true);
    const evidence = loadEvidence();
    const bytes = new Uint8Array(readFileSync(toxicWastePath));
    const hash = createHash('sha256').update(bytes).digest('hex').toUpperCase();
    expect(hash).toBe(evidence.publicReference.workbookSha256);
    expect(evidence).toMatchObject({
      status: 'blocked',
      parityStatus: 'oracle-scenario-output-golden-missing',
      scope: {
        directoryInspected: true,
        workbookReadOnly: true,
        macrosExecuted: false,
        externalLinksUpdated: false,
        privateOraclePayloadRead: false,
        privateOraclePayloadInterpreted: false,
        sourceWorkbookWritten: false,
      },
      publicReference: {
        workbookPath: toxicWastePath,
        visibleSheets: ['Description', 'Model'],
        descriptionCells: ['Description!B38', 'Description!B39', 'Description!B41', 'Description!B43'],
        formulaContract: {
          forecastReference: 'Model!C9',
          formula: '=Concentration*Volume*CPF/(Body_Weight*Conv_Factor)',
          recalculationDiagnostics: [],
        },
      },
      oracleScenarioOutputEvidence: {
        status: 'blocked',
        scenarioResultWorkbook: null,
        trialInputStreams: null,
        sortedMatchedRows: null,
        probabilityDenominatorAndOrdering: null,
        statistics: null,
        chartBins: null,
        svgOrSnapshot: null,
      },
      productReplayPolicy: {
        autonomousScenarioAllowed: true,
        oracleParityAllowed: false,
        runIdRequiredForParity: true,
      },
    });

    const workbook = importXlsxForCompatibilityValidation(bytes);
    expect(workbook.sheets).toEqual(['Description', 'Model']);
    expect(workbook.sheetCells.CB_DATA_).toBeUndefined();
    expect(workbook.warnings).toContain('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');
    const description = workbook.sheetCells.Description ?? {};
    expect(description.B38?.value).toBe(evidence.publicReference.descriptionContract.toolMention);
    expect(description.B39?.value).toContain(evidence.publicReference.descriptionContract.workflowMention);
    expect(description.B41?.value).toContain(evidence.publicReference.descriptionContract.suggestedForecast);
    expect(description.B41?.value).toContain(evidence.publicReference.descriptionContract.suggestedPercentileRange);
    expect(description.B41?.value).toContain(String(evidence.publicReference.descriptionContract.suggestedMaximumTrials));
    expect(description.B41?.value).toContain(evidence.publicReference.descriptionContract.outputDescription);
    expect(description.B43?.value).toContain('Scenario Analysis tool');

    const cached = workbook.sheetCells.Model?.C9;
    expect(cached).toMatchObject({ formula: evidence.publicReference.formulaContract.formula });
    const recalculated = recalculateWorkbookCells(workbook.sheetCells, { definedNames: workbook.definedNames });
    expect(recalculated.diagnostics).toEqual([]);
    expect(recalculated.sheetCells.Model?.C9?.value).toBe(cached?.value);
    const recognition = recognizeOracleCbWorkbook(bytes);
    expect(recognition).toMatchObject({ recognized: true, hiddenDataSheet: 'CB_DATA_' });

    const workbookNames = readdirSync(examplesRoot).filter((name) => /\.(xlsx|xlsm)$/i.test(name));
    expect(workbookNames.some((name) => /scenario analysis results|scenario results/i.test(name))).toBe(false);
  });

  it('ANA-003 产品算法使用全部已完成试验作概率分母，并按 AND + inclusive 条件筛选', () => {
    const analysis = analyzeScenario(result(), {
      id: 'and-boundary',
      name: '多条件边界',
      targetForecastId: 'risk',
      conditions: [
        { seriesId: 'demand', operator: 'between', value: 2, upperValue: 6 },
        { seriesId: 'cost', operator: 'greater-than-or-equal', value: 20 },
        { seriesId: 'cost', operator: 'less-than-or-equal', value: 60 },
      ],
    });
    expect(analysis.matchingTrialIndexes).toEqual([1, 2, 3, 4, 5]);
    expect(analysis.forecast.values).toEqual([200, 300, 400, 500, 600]);
    expect(analysis.totalTrials).toBe(8);
    expect(analysis.matchedTrials).toBe(5);
    expect(analysis.probability).toBe(5 / 8);
    expect(analysis.forecast.statistics).toMatchObject({ count: 5, mean: 400, minimum: 200, maximum: 600 });
  });

  it('计算错误压缩值时保留全局映射，匹配值按 retainedPosition 读取，概率仍用完整分母', () => {
    const source = result({
      completedTrials: 8,
      calculationErrors: 3,
      assumptions: {
        demand: series('demand', [1, 3, 5, 8, 9], [0, 2, 4, 6, 7]),
        cost: series('cost', [10, 30, 50, 70, 90], [0, 2, 4, 6, 7]),
      },
      forecasts: { risk: series('risk', [100, 300, 500, 700, 900], [0, 2, 4, 6, 7]) },
    });
    const analysis = analyzeScenario(source, {
      id: 'compressed',
      name: '压缩错误',
      targetForecastId: 'risk',
      conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 2 }],
    });
    expect(analysis.matchingTrialPairs).toEqual([
      { retainedPosition: 1, globalTrialIndex: 2 },
      { retainedPosition: 2, globalTrialIndex: 4 },
      { retainedPosition: 3, globalTrialIndex: 6 },
      { retainedPosition: 4, globalTrialIndex: 7 },
    ]);
    expect(analysis.matchingTrialIndexes).toEqual([2, 4, 6, 7]);
    expect(analysis.forecast.values).toEqual([300, 500, 700, 900]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(true);
    expect(analysis.totalTrials).toBe(8);
    expect(analysis.probability).toBe(4 / 8);
  });

  it('错位映射、非法条件和空匹配均返回阻断/空状态，不伪造全局编号或统计量', () => {
    const mismatched = result({
      completedTrials: 8,
      calculationErrors: 3,
      assumptions: { demand: series('demand', [1, 3, 5, 8, 9], [0, 2, 4, 6, 7]), cost: series('cost', [10, 30, 50, 70, 90], [0, 2, 4, 6, 7]) },
      forecasts: { risk: series('risk', [100, 300, 500, 700, 900], [0, 3, 4, 6, 7]) },
    });
    expect(() => analyzeScenario(mismatched, {
      id: 'misaligned', name: '错位', targetForecastId: 'risk',
      conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 0 }],
    })).toThrow('情景分析结果序列的全局试验索引不一致，无法按试验索引对齐。');

    expect(() => analyzeScenario(result(), {
      id: 'invalid', name: '非法', targetForecastId: 'risk',
      conditions: [{ seriesId: 'demand', operator: 'between', value: 6, upperValue: 2 }],
    })).toThrow('区间条件必须提供不小于下限的上限。');

    const empty = analyzeScenario(result(), {
      id: 'empty', name: '无匹配', targetForecastId: 'risk',
      conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 999 }],
    });
    expect(empty).toMatchObject({ totalTrials: 8, matchedTrials: 0, probability: 0, matchingTrialIndexes: [], matchingTrialPairs: [] });
    expect(empty.forecast.values).toEqual([]);
    expect(empty.forecast.statistics.count).toBe(0);
    expect(empty.forecast.statistics.mean).toBeNaN();
    expect(empty.forecast.statistics.percentiles).toEqual({});
  });

  it('缺少 Oracle 情景黄金时自主结果不升级为 parity', () => {
    const evidence = loadEvidence();
    expect(evidence.oracleScenarioOutputEvidence.missing).toEqual(expect.arrayContaining([
      'Oracle Scenario Analysis 输出工作簿或公开导出',
      '目标预测与假设逐试验配对/排序数据',
      '匹配概率的分母、边界和排序合同',
      '情景结果 Statistics/Percentiles 数值黄金',
      '情景结果 Chart Bins/SVG 或快照黄金',
    ]));
    expect(evidence.oracleScenarioOutputEvidence.diagnostic).toContain('只说明工具流程和建议设置');
    expect(evidence.productReplayPolicy.prohibition).toContain('不得标记 Oracle parity');
    expect(evidence.productReplayPolicy.oracleParityAllowed).toBe(false);
  });
});
