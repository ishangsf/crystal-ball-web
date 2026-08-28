import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const referencePath = 'artifacts/crystal-ball-reference-cell-phone.json';
const publicQueryPath = 'artifacts/crystal-ball-public-assumption-query-cell-phone.json';
const crosscheckPath = 'artifacts/cell-phone-assumption-crosscheck.json';
const rngInvestigationPath = 'artifacts/cell-phone-rng-investigation.json';
const productComparisonPath = 'artifacts/product-cell-phone-comparison.json';
const publicForecastCaptureScriptPath = 'scripts/capture-crystal-ball-reference.ps1';
const samplingGuidePath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Docs\\en\\crystal_ball_users_guide\\rp_sampling_tab.htm';
const defaultOutputPath = 'artifacts/cell-phone-input-contract-investigation.json';

const highBranchConstant = 155.01;
const rateCoefficient = 0.08;
const cellularRate = 0.4;
const witnessRates = [0.392, 0.398] as const;
const roundTripTolerance = 1e-10;

type ReferenceEvidence = {
  evidenceId?: string;
  source?: { workbookSha256?: string; workbookPath?: string };
  forecast?: { reference?: string };
  runConfiguration?: {
    trials?: number;
    seed?: number;
    useSameRandomNumbers?: boolean;
    samplingMethod?: string;
  };
  trialValues?: number[];
};

type PublicQuery = {
  request?: { trials?: number; seed?: number; forecastReference?: string; assumptionReferences?: string[] };
  run?: { status?: string; completedTrials?: number; samplingMethod?: string; useSameRandomNumbers?: boolean };
  assumptionData?: Record<string, {
    diagnostics?: { macro?: string; requestedCount?: number; valueCount?: number; errorCount?: number; status?: string };
    errors?: Record<string, string>;
  }>;
};

type CrosscheckEvidence = {
  status?: string;
  conclusion?: string;
  assumptions?: Record<string, { allMatched?: boolean }>;
  diagnostics?: { statusCounts?: Record<string, number> };
};

type RngInvestigation = {
  status?: string;
  candidateMethod?: { candidateCount?: number };
  productBaseline?: {
    candidate?: { oracleComparison?: { comparedCount?: number; exactMatchCount?: number } };
    formulaExactTrialCount?: number;
    repeatabilityExactTrialCount?: number;
  };
};

type ProductComparison = {
  input?: { oracleWorkbookSha256?: string; trials?: number; seed?: number; forecastReference?: string };
  productRun?: { trialValues?: number[] };
  diagnostics?: {
    oracleSequence?: { comparedCount?: number; exactMatchCount?: number; pearsonCorrelation?: number; rankCorrelation?: number };
    formulaEvaluation?: { trialComparison?: { comparedCount?: number; exactMatchCount?: number } };
    repeatability?: { comparedCount?: number; exactMatchCount?: number };
    distributionSampling?: { oracleForecastDistribution?: { status?: string; compatibleAt95?: boolean; ksStatistic?: number; ksCriticalValue95?: number } };
  };
};

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function readJson<T>(path: string): T {
  if (!existsSync(path)) throw new Error(`Missing required evidence: ${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function highBranchForecast(minutes: number, rate: number) {
  return highBranchConstant + minutes * (rateCoefficient * rate - cellularRate);
}

function highBranchMinutes(forecast: number, rate: number) {
  return (highBranchConstant - forecast) / (cellularRate - rateCoefficient * rate);
}

function digestWitnesses(values: readonly number[], rate: number) {
  const bytes = Buffer.alloc(values.length * 16);
  values.forEach((forecast, index) => {
    bytes.writeDoubleLE(rate, index * 16);
    bytes.writeDoubleLE(highBranchMinutes(forecast, rate), index * 16 + 8);
  });
  return createHash('sha256').update(bytes).digest('hex');
}

function digestSequence(values: readonly number[]) {
  const bytes = Buffer.alloc(values.length * 8);
  values.forEach((value, index) => bytes.writeDoubleLE(value, index * 8));
  return createHash('sha256').update(bytes).digest('hex');
}

function summarizeWitness(values: readonly number[], rate: number) {
  const minutes = values.map((forecast) => highBranchMinutes(forecast, rate));
  const roundTripErrors = values.map((forecast, index) => Math.abs(highBranchForecast(minutes[index]!, rate) - forecast));
  const indexes = [0, Math.floor(values.length / 2), values.length - 1];
  return {
    rate,
    rateInsideTriangularSupport: rate > 0.1 && rate < 0.4,
    trialCount: values.length,
    minutesMinimum: Math.min(...minutes),
    minutesMaximum: Math.max(...minutes),
    minutesAtOrBelow400: minutes.filter((minute) => minute <= 400).length,
    maxRoundTripError: Math.max(...roundTripErrors),
    witnessDigestSha256: digestWitnesses(values, rate),
    representativeTrials: indexes.map((index) => ({
      index,
      forecast: values[index],
      minutes: minutes[index],
      rate,
      replay: highBranchForecast(minutes[index]!, rate),
      absoluteError: roundTripErrors[index],
    })),
  };
}

function firstError(query: PublicQuery['assumptionData'] extends Record<string, infer Value> ? Value : never) {
  return query?.errors ? Object.values(query.errors)[0] ?? null : null;
}

function main() {
  const reference = readJson<ReferenceEvidence>(referencePath);
  const publicQuery = readJson<PublicQuery>(publicQueryPath);
  const crosscheck = readJson<CrosscheckEvidence>(crosscheckPath);
  const rngInvestigation = readJson<RngInvestigation>(rngInvestigationPath);
  const productComparison = readJson<ProductComparison>(productComparisonPath);
  const forecastValues = reference.trialValues ?? [];
  const productForecastValues = productComparison.productRun?.trialValues ?? [];
  const d11Data = publicQuery.assumptionData?.['Model!D11'];
  const d12Data = publicQuery.assumptionData?.['Model!D12'];
  const samplingGuide = existsSync(samplingGuidePath) ? readFileSync(samplingGuidePath, 'utf8') : null;
  const publicForecastCaptureScript = existsSync(publicForecastCaptureScriptPath)
    ? readFileSync(publicForecastCaptureScriptPath, 'utf8')
    : null;

  requireCondition(forecastValues.length > 0 && forecastValues.every(Number.isFinite), 'Reference forecast sequence is missing or non-finite.');
  requireCondition(reference.forecast?.reference === 'Model!D15', 'Reference evidence does not target Model!D15.');
  requireCondition(reference.source?.workbookSha256 === productComparison.input?.oracleWorkbookSha256, 'Reference and product artifacts do not identify the same workbook.');
  requireCondition(reference.runConfiguration?.trials === productComparison.input?.trials, 'Reference and product artifacts use different trial counts.');
  requireCondition(reference.runConfiguration?.seed === productComparison.input?.seed, 'Reference and product artifacts use different seeds.');
  requireCondition(reference.forecast?.reference === productComparison.input?.forecastReference, 'Reference and product artifacts target different forecasts.');
  requireCondition(reference.runConfiguration?.trials === publicQuery.request?.trials, 'Reference and public query trials differ.');
  requireCondition(reference.runConfiguration?.seed === publicQuery.request?.seed, 'Reference and public query seeds differ.');
  requireCondition(productForecastValues.length === forecastValues.length && productForecastValues.every(Number.isFinite), 'Product forecast sequence is missing or non-finite.');
  requireCondition(publicQuery.run?.status === 'completed' && publicQuery.run.completedTrials === reference.runConfiguration?.trials, 'Public query did not complete the required run.');
  requireCondition(crosscheck.status === '已核对分布定义', 'Public distribution crosscheck is not complete.');
  requireCondition(crosscheck.assumptions?.['Model!D11']?.allMatched && crosscheck.assumptions?.['Model!D12']?.allMatched, 'Public distribution crosscheck is incomplete.');
  requireCondition(d11Data?.diagnostics?.valueCount === 0 && d11Data.diagnostics.errorCount === forecastValues.length, 'D11 public trial-data availability changed.');
  requireCondition(d12Data?.diagnostics?.valueCount === 0 && d12Data.diagnostics.errorCount === forecastValues.length, 'D12 public trial-data availability changed.');
  requireCondition(rngInvestigation.candidateMethod?.candidateCount === 90, 'Expected 90 independently tested RNG candidates.');
  requireCondition(rngInvestigation.productBaseline?.candidate?.oracleComparison?.exactMatchCount === 0, 'RNG investigation no longer records an unresolved Oracle sequence.');

  const witnesses = witnessRates.map((rate) => summarizeWitness(forecastValues, rate));
  requireCondition(witnesses.every((witness) => witness.rateInsideTriangularSupport
    && witness.minutesAtOrBelow400 === 0 && witness.maxRoundTripError <= roundTripTolerance), 'Forecast sequence did not satisfy the non-identifiability witness construction.');

  const documentedSameSequence = samplingGuide?.includes('Use Same Sequence Of Random Numbers') ?? false;
  const documentedSeedMeaning = samplingGuide?.includes('Determines the first number in the sequence of random numbers generated for the assumption cells') ?? false;
  const documentedGeneratorFamily = samplingGuide?.match(/Mersenne|PCG|XorShift|Park-Miller/i)?.[0] ?? null;
  const repositoryCaptureUsesGetForeData = publicForecastCaptureScript?.includes("-Macro 'GetForeData'") ?? false;
  requireCondition(repositoryCaptureUsesGetForeData, 'Public forecast capture implementation no longer calls GetForeData.');
  const oracleSequence = productComparison.diagnostics?.oracleSequence;
  const formulaComparison = productComparison.diagnostics?.formulaEvaluation?.trialComparison;
  const repeatability = productComparison.diagnostics?.repeatability;
  const distributionComparison = productComparison.diagnostics?.distributionSampling?.oracleForecastDistribution;
  requireCondition(oracleSequence?.comparedCount === forecastValues.length && oracleSequence.exactMatchCount === 0, 'Product/Oracle sequence diagnosis changed unexpectedly.');
  requireCondition(formulaComparison?.exactMatchCount === forecastValues.length, 'Product formula replay is not exact for every trial.');
  requireCondition(repeatability?.exactMatchCount === forecastValues.length, 'Product repeatability is not exact for every trial.');
  const output = {
    schemaVersion: '1.1.0',
    evidenceType: 'cell-phone-input-random-contract-investigation',
    generatedAt: new Date().toISOString(),
    status: 'blocked',
    scope: {
      oracleInteraction: false,
      macrosExecuted: false,
      workbookOpened: false,
      workbookWritten: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
      sourceArtifacts: [referencePath, publicQueryPath, crosscheckPath, rngInvestigationPath, productComparisonPath],
      publicForecastCaptureScript: publicForecastCaptureScriptPath,
      publicDocumentationPath: samplingGuidePath,
    },
    publicEvidenceCapability: {
      getForeData: {
        repositoryCaptureUsesPublicMacro: repositoryCaptureUsesGetForeData,
        referenceArtifact: referencePath,
        artifactEmbedsMacroName: false,
        forecastReference: reference.forecast?.reference,
        trialCount: forecastValues.length,
        sequenceDigestSha256: digestSequence(forecastValues),
        conclusion: '仓库公开采集脚本使用 GetForeData 获取预测逐试验值；当前参考工件本身未嵌入宏名称，因此脚本与工件的采集谱系仍需同时保留。',
      },
      getAssumPercent: {
        source: crosscheckPath,
        d11DefinitionMatched: crosscheck.assumptions?.['Model!D11']?.allMatched === true,
        d12DefinitionMatched: crosscheck.assumptions?.['Model!D12']?.allMatched === true,
        matchedOrSentinelCount: (crosscheck.diagnostics?.statusCounts?.matched ?? 0) + (crosscheck.diagnostics?.statusCounts?.['oracle-sentinel'] ?? 0),
        conclusion: '公开 GetAssumPercent 只确认 D11/D12 边际分布定义；它不提供逐试验随机数、抽样顺序、相关性或变换实现。',
      },
    },
    confirmedRunContract: {
      workbookSha256: reference.source?.workbookSha256,
      forecastReference: reference.forecast?.reference,
      trials: reference.runConfiguration?.trials,
      seed: reference.runConfiguration?.seed,
      samplingMethod: reference.runConfiguration?.samplingMethod,
      useSameRandomNumbers: reference.runConfiguration?.useSameRandomNumbers,
      productArtifactAgrees: reference.source?.workbookSha256 === productComparison.input?.oracleWorkbookSha256
        && reference.runConfiguration?.trials === productComparison.input?.trials
        && reference.runConfiguration?.seed === productComparison.input?.seed
        && reference.forecast?.reference === productComparison.input?.forecastReference,
      publicReadOnlyRun: publicQuery.run,
      guideEvidence: {
        sameSequenceStatementPresent: documentedSameSequence,
        initialSeedMeaningStatementPresent: documentedSeedMeaning,
        generatorFamilyNamedInSamplingGuide: documentedGeneratorFamily,
      },
    },
    partialInputContract: {
      status: 'distribution-definitions-crosschecked-not-trial-stream-confirmed',
      source: crosscheckPath,
      d11: { reference: 'Model!D11', candidate: 'Normal(mean=400, standardDeviation=20)', publicDistributionCheck: true },
      d12: { reference: 'Model!D12', candidate: 'Triangular(minimum=0.1, likeliest=0.3, maximum=0.4)', publicDistributionCheck: true },
      manualConfirmationRequired: true,
      limit: 'The public distribution check validates the visible candidate definitions. It does not identify per-trial assumption values, draw ordering, correlation, or RNG implementation.',
    },
    publicTrialInputAccess: {
      macro: 'GetAssumData',
      d11: { ...d11Data?.diagnostics, firstError: firstError(d11Data) },
      d12: { ...d12Data?.diagnostics, firstError: firstError(d12Data) },
      conclusion: 'A completed public read-only run exposed no D11 or D12 trial values, so no per-trial input contract was extracted.',
    },
    forecastOnlyIdentifiability: {
      status: 'not-identifiable',
      conditionalFormula: 'For D11 > 400, D15 = 155.01 + D11 * (0.08 * D12 - 0.4).',
      construction: 'For each observed D15 value y and any chosen D12 rate r in the shown support, D11 = (155.01 - y) / (0.4 - 0.08 * r). Two distinct rates within the visible triangular support yield two distinct valid high-branch D11 values for every captured forecast.',
      witnesses,
      conclusion: 'These are mathematical witnesses, not asserted Oracle inputs. They prove that the D15 sequence alone cannot distinguish an Oracle RNG stream from alternative D11/D12 input streams.',
    },
    rngElimination: {
      source: rngInvestigationPath,
      candidateCount: rngInvestigation.candidateMethod?.candidateCount,
      oracleExactMatchCount: rngInvestigation.productBaseline?.candidate?.oracleComparison?.exactMatchCount,
      formulaExactTrialCount: rngInvestigation.productBaseline?.formulaExactTrialCount,
      repeatabilityExactTrialCount: rngInvestigation.productBaseline?.repeatabilityExactTrialCount,
      conclusion: 'The tested candidates eliminate only those explicit candidates. They do not establish an Oracle generator or justify changing the product RNG.',
    },
    sequenceLocalization: {
      oracleForecast: {
        source: '公开 GetForeData 参考序列',
        trialCount: forecastValues.length,
        digestSha256: digestSequence(forecastValues),
      },
      productForecast: {
        source: productComparisonPath,
        trialCount: productForecastValues.length,
        digestSha256: digestSequence(productForecastValues),
      },
      comparisons: {
        productFormulaReplayExactTrials: formulaComparison?.exactMatchCount,
        productRepeatabilityExactTrials: repeatability?.exactMatchCount,
        oracleSequenceExactTrials: oracleSequence?.exactMatchCount,
        oracleSequencePearsonCorrelation: oracleSequence?.pearsonCorrelation,
        oracleSequenceRankCorrelation: oracleSequence?.rankCorrelation,
        outputDistributionStatus: distributionComparison?.status,
        outputDistributionCompatibleAt95: distributionComparison?.compatibleAt95,
        outputDistributionKsStatistic: distributionComparison?.ksStatistic,
        outputDistributionKsCriticalValue95: distributionComparison?.ksCriticalValue95,
      },
      excludedByCurrentEvidence: [
        '产品公式重算错误：1000/1000 个产品试验由可见公式精确回放。',
        '产品固定种子运行不确定：相同配置重复运行 1000/1000 个试验精确一致。',
        '仅由边际分布参数映射错误解释全部差异：公开 GetAssumPercent 与 D11/D12 可见候选定义逐项一致。',
      ],
      unresolvedCauses: [
        'Oracle 随机数生成器族及 seed-to-state 展开规则。',
        '假设单元格的抽样次序与每个分布消耗随机数的数量。',
        '正态与三角分布的随机数到样本变换实现。',
        '未由公开逐试验输入暴露的相关性或运行时抽样偏好。',
      ],
      conclusion: '现有证据把差异定位到“Oracle 假设逐试验流或其运行时抽样合同”这一边界，但 GetForeData 只有预测输出、GetAssumPercent 只有边际定义，无法在该边界内唯一归因。输出分布相容也不能替代逐试验一致。',
    },
    blockers: [
      {
        id: 'Q001-INPUT-001',
        category: 'INPUT',
        evidence: 'GetAssumData is unavailable for Model!D11 and Model!D12 in the completed public read-only query (0 values and 1000 errors for each reference).',
      },
      {
        id: 'Q001-RNG-004',
        category: 'ALG/STAT',
        evidence: 'The installed sampling guide confirms repeatability and seed intent but does not name a generator family, seed expansion, draw ordering, or inverse-distribution transform.',
      },
      {
        id: 'Q001-IDENT-001',
        category: 'INPUT',
        evidence: 'The forecast-only sequence is underdetermined by two sampled assumptions; the attached high-branch witnesses replay every captured D15 value with distinct valid input pairs.',
      },
      {
        id: 'Q001-PROV-001',
        category: 'LINEAGE',
        evidence: 'GetForeData 存在于公开采集脚本，但历史参考 JSON 未直接记录宏名称；必须共同保留采集脚本和参考工件才能审计来源。',
      },
    ],
    nextVerification: {
      requiredExternalEvidence: 'Obtain a documented, supported Oracle public export of D11/D12 trial values or an official generator and distribution-sampling contract. Do not infer either from CB_DATA_ or forecast values.',
      reproduceBlocker: 'pwsh -NoProfile -STA -File scripts/query-crystal-ball-public-assumptions.ps1 -WorkbookPath "C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx" -AssumptionReference Model!D11,Model!D12 -ForecastReference Model!D15 -Trials 1000 -Seed 999 -DataCount 1000 -TimeoutSeconds 60 -OutputPath artifacts/crystal-ball-public-assumption-query-cell-phone.json',
      rebuildEvidence: 'pnpm exec tsx scripts/build-cell-phone-input-contract-evidence.ts',
    },
  };
  const outputPath = argumentValue('--output', defaultOutputPath);
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, witnessCount: witnesses.length, trialCount: forecastValues.length })}\n`);
}

main();
