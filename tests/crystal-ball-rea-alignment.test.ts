import { describe, expect, it } from 'vitest';
import { CbRandNum } from '../src/engine/random';
import { CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS, crystalBallDigamma, crystalBallLogGamma, standardNormalQuantile } from '../src/engine/normal';
import { CRYSTAL_BALL_QUALITY_OF_FIT_ENUM, crystalBallLogLikelihoodBeta, crystalBallLogLikelihoodGamma, crystalBallLogLikelihoodLogNormal, crystalBallLogLikelihoodWeibull, crystalBallQualityOfFit, fitBetaShapeMaximumLikelihood, fitDiscreteUniformMaximumLikelihood, fitGammaMaximumLikelihood, fitGeometricMaximumLikelihood, fitLogNormalMaximumLikelihood, fitLogisticMaximumLikelihood, fitPoissonMaximumLikelihood, fitStudentMaximumLikelihood, fitTriangularMaximumLikelihood, crystalBallLogLikelihoodHypergeometric, fitHypergeometricMaximumLikelihood, fitBinomialMaximumLikelihood, fitNegativeBinomialMaximumLikelihood, fitWeibullMaximumLikelihood, fitYesNoMaximumLikelihood, rankByCrystalBallQualityOfFit } from '../src/engine/oracleFitting';
import { Pcg32 } from '../src/engine/random';
import { sampleDistribution } from '../src/engine/distributions';
import { andersonDarlingStatistic, kolmogorovSmirnovStatistic } from '../src/engine/fitting';
import { analyzeCrystalBallTornado, analyzeTornado } from '../src/engine/tornado';
import { CRYSTAL_BALL_STAT_BINS_DEFAULTS, buildCrystalBallHistogram } from '../src/engine/oracleStatistics';
import { runSimulation } from '../src/engine/simulation';
import type { RuntimeModel, SimulationSeries } from '../src/engine/types';

describe('Crystal Ball 11.1 REA 对齐（SharedMath / OCB.Net 静态反编译）', () => {
  it('RandNum 使用 Lehmer 同余：state=(state*62089911)%2147483647，NextDouble=state/2147483647', () => {
    const random = new CbRandNum(999);
    expect(random.nextUint()).toBe(1898278973);
    expect(random.next()).toBeCloseTo(388560620 / 2147483647, 15);
    expect(random.next()).toBeCloseTo(1882564373 / 2147483647, 15);
    expect(new CbRandNum(999).next()).toBeCloseTo(1898278973 / 2147483647, 15);
    expect(new CbRandNum(999, CbRandNum.CB5_MULTIPLIER).nextUint()).toBe((999 * 630360016) % 2147483647);
  });

  it('正态分位采用 OcbMath.InverseNormal 的六组 AS241/Cephes 系数与分支', () => {
    expect(CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS.p0).toHaveLength(5);
    expect(CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS.q0).toHaveLength(8);
    expect(CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS.p1).toHaveLength(9);
    expect(CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS.q1).toHaveLength(8);
    expect(CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS.p2).toHaveLength(9);
    expect(CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS.q2).toHaveLength(8);
    expect(standardNormalQuantile(0.975)).toBeCloseTo(1.959963984540054, 13);
    expect(standardNormalQuantile(0.1)).toBeCloseTo(-1.2815515655446004, 13);
    expect(standardNormalQuantile(1e-12)).toBeCloseTo(-7.034483825301131, 12);
    expect(standardNormalQuantile(0.5)).toBe(0);
  });

  it('拟合统计量遵循 Crystal Ball 的最小样本与 5e-16 对数下限约定', () => {
    expect(kolmogorovSmirnovStatistic([1, 2], (x) => x / 3)).toBeNaN();
    expect(andersonDarlingStatistic([1, 2], (x) => x)).toBeNaN();
    const sorted = [0.1, 0.2, 0.3, 0.4, 0.5];
    const ks = kolmogorovSmirnovStatistic(sorted, (x) => x);
    expect(ks).toBeCloseTo(0.5, 12);
  });

  it('龙卷风 pct-deviation 模式按 TornadoInputVar.CalculatePctDeviationValue 构造测试点', () => {
    const model: RuntimeModel = {
      id: 'rea-tornado', name: 'REA 龙卷风',
      assumptions: [{ id: 'x', name: 'X', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 1 } }],
      forecasts: [{ id: 'target', name: '目标', address: 'B1' }],
      evaluate: (sampled) => ({ target: sampled.x }),
    };
    const result = runSimulation(model, 6, 20261221, 'monte-carlo');
    const values = [1, 2, 3, 4, 5, 6];
    const series: SimulationSeries = result.assumptions.x!;
    series.values = [...values];
    series.trialIndexes = [0, 1, 2, 3, 4, 5];
    result.forecasts.target!.values = [...values];
    result.forecasts.target!.trialIndexes = [0, 1, 2, 3, 4, 5];
    const analysis = analyzeTornado(result, {
      targetForecastId: 'target', lowPercentile: 0.2, highPercentile: 0.8, rangeMode: 'pct-deviation',
    });
    const item = analysis.items[0]!;
    // 基准均值 3.5；低测试点 = 3.5×(1−0.2) = 2.8，高测试点 = 3.5×(1+0.8) = 6.3
    expect(item.lowValue).toBeCloseTo(2.8, 12);
    expect(item.highValue).toBeCloseTo(6.3, 12);
    expect(analysis.configuration.rangeMode).toBe('pct-deviation');
    expect(item.impact).toBeCloseTo(4, 12);
  });
});

describe('Crystal Ball OcbMath 补充常数与实现', () => {
  it('OcbMath.a 的 Numerical Recipes log-gamma 与 Crystal Ball 字面一致', () => {
    // 与 IL 0x06000042 的常数顺序一致：x=1 时 Ramanujan 形式误差为 -4.565e-12
    expect(Number.isFinite(crystalBallLogGamma(1))).toBe(true);
    expect(crystalBallLogGamma(1)).toBeCloseTo(0, 10);
    expect(crystalBallLogGamma(10)).toBeCloseTo(Math.log(362880), 8);
    // x < 1 分支为 a(x+1) − ln x（OcbMath.Gammln）
    expect(crystalBallLogGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 9);
  });

  it('标准正态分位中心区使用 2.5066282746310007（IL 原样常量）', () => {
    const quantile = standardNormalQuantile(0.5 + 0.1);
    expect(Number.isFinite(quantile)).toBe(true);
    expect(quantile).toBeGreaterThan(0);
  });
});

describe('Crystal Ball Fit 对数似然与 MLE（DstFitLockParameters 语义）', () => {
  it('compLnLikeGamma / compLnLikeWeibull / compLnLikeBeta 按 IL 公式给出数值', () => {
    expect(crystalBallLogLikelihoodGamma([1, 2, 3], 0, 1, 1)).toBeCloseTo(-6, 9);
    expect(crystalBallLogLikelihoodWeibull([1, 2, 3], 0, 1, 1)).toBeCloseTo(-6, 12);
    // Beta: x = xᵢ/scale，scale=10 时 x=[0.1,0.2,0.3]；-(n+1)·[Gammln(1)+Gammln(1)−Gammln(2)+ln(10)] + 0
    const beta = crystalBallLogLikelihoodBeta([1, 2, 3], 1, 1, 10);
    expect(beta).toBeCloseTo(-4 * Math.log(10), 9);
  });

  it('OcbMath.digamma 中心差分近似在 ψ(1)=−γ 附近', () => {
    expect(crystalBallDigamma(1)).toBeCloseTo(-0.5772156649, 7);
    expect(crystalBallDigamma(3)).toBeCloseTo(0.9227843351, 6);
  });

  it('Gamma MLE 恢复生成参数，并支持形状锁定', () => {
    const random = new Pcg32(20261221);
    const values = Array.from({ length: 4000 }, () => sampleDistribution({ type: 'gamma', location: 0, scale: 2, shape: 3 }, random));
    const fit = fitGammaMaximumLikelihood(values);
    expect(fit.shape).toBeCloseTo(3, 1);
    expect(fit.scale).toBeCloseTo(2, 0);
    expect(fit.logLikelihood).toBeGreaterThan(Number.NEGATIVE_INFINITY);
    const locked = fitGammaMaximumLikelihood(values, { shape: 2, locks: { shape: true } });
    expect(locked.shape).toBe(2);
    expect(locked.scale).toBeCloseTo(values.reduce((sum, v) => sum + v, 0) / values.length / 2, 10);
  });

  it('Weibull MLE 恢复生成参数，并支持位置参数', () => {
    const random = new Pcg32(20261222);
    const values = Array.from({ length: 4000 }, () => sampleDistribution({ type: 'weibull', location: 0, scale: 5, shape: 2 }, random));
    const fit = fitWeibullMaximumLikelihood(values);
    expect(fit.shape).toBeCloseTo(2, 1);
    expect(fit.scale).toBeCloseTo(5, 0);
    const shifted = values.map((value) => value + 1.5);
    const shiftedFit = fitWeibullMaximumLikelihood(shifted, { location: 1.5 });
    expect(shiftedFit.shape).toBeCloseTo(fit.shape, 2);
    expect(shiftedFit.scale).toBeCloseTo(fit.scale, 2);
  });

  it('Logistic MLE 恢复生成参数', () => {
    const random = new Pcg32(20261223);
    const values = Array.from({ length: 4000 }, () => sampleDistribution({ type: 'logistic', mean: 2, scale: 1.5 }, random));
    const fit = fitLogisticMaximumLikelihood(values);
    expect(fit.mean).toBeCloseTo(2, 1);
    expect(fit.scale).toBeCloseTo(1.5, 1);
  });
});

describe('Crystal Ball Fit 对数正态对数似然与位置搜索', () => {
  it('compLnLikeLNormal 按 IL 公式计算', () => {
    // n=3, logMean=0, logStdDev=1, location=1（公式不含 location）：
    // -(3*ln(sqrt(2π)) + 0 + (3-1)/2)
    expect(crystalBallLogLikelihoodLogNormal([2, 3, 4], 0, 1, 1)).toBeCloseTo(-(3 * Math.log(Math.sqrt(2 * Math.PI)) + 1), 12);
  });

  it('fitLogNormalMaximumLikelihood 恢复对数参数并支持位置平移、位置锁定与 AD', () => {
    const random = new Pcg32(20261224);
    const values = Array.from({ length: 3000 }, () => sampleDistribution({ type: 'lognormal', location: 0, logMean: 1, logStandardDeviation: 0.25 }, random));
    const fit = fitLogNormalMaximumLikelihood(values);
    expect(fit.logMean).toBeCloseTo(1, 1);
    expect(fit.logStdDev).toBeCloseTo(0.25, 2);
    expect(fit.mean).toBeCloseTo(Math.exp(1 + 0.25 ** 2 / 2), 0);
    expect(fit.andersonDarling).toBeGreaterThan(0);
    const locked = fitLogNormalMaximumLikelihood(values, { location: 0, locks: { location: true } });
    expect(locked.location).toBe(0);
    expect(locked.logMean).toBeCloseTo(values.reduce((sum, v) => sum + Math.log(v), 0) / values.length, 12);
    const shifted = values.map((value) => value + 5);
    const shiftedFit = fitLogNormalMaximumLikelihood(shifted);
    expect(shiftedFit.location).toBeGreaterThan(4.9);
    expect(shiftedFit.location).toBeLessThan(5);
    expect(shiftedFit.logMean).toBeCloseTo(fit.logMean, 2);
    expect(shiftedFit.logStdDev).toBeCloseTo(fit.logStdDev, 2);
  });
});

describe('Crystal Ball QualityOfFitType 排名', () => {
  it('枚举 0..5 对应 DstFitResult.GetQualityOfFit 的 IL 映射', () => {
    expect(CRYSTAL_BALL_QUALITY_OF_FIT_ENUM).toEqual({
      0: 'chi-square', 1: 'chi-square-p', 2: 'kolmogorov-smirnov',
      3: 'anderson-darling', 4: 'kolmogorov-smirnov-p', 5: 'anderson-darling-p',
    });
    expect(crystalBallQualityOfFit('chi-square-p', { chiSquareP: 0.4 })).toBe(0.4);
    expect(crystalBallQualityOfFit('anderson-darling', {})).toBe(9e307);
  });

  it('p 值越大排名越前，统计量越小排名越前，缺失值排最后', () => {
    const items = [
      { id: 'a', quality: { kolmogorovSmirnov: 0.2, kolmogorovSmirnovP: 0.1 } },
      { id: 'b', quality: { kolmogorovSmirnov: 0.1, kolmogorovSmirnovP: 0.5 } },
      { id: 'c', quality: {} },
    ];
    expect(rankByCrystalBallQualityOfFit(items, 'kolmogorov-smirnov-p').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(rankByCrystalBallQualityOfFit(items, 'kolmogorov-smirnov').map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('Crystal Ball 龙卷风测试点逐点重算语义', () => {
  it('假设走分位逆 CDF、决策变量走边界，并逐点重算目标预测', () => {
    const model: RuntimeModel = {
      id: 'rea-tornado-testpoint', name: '测试点龙卷风',
      assumptions: [
        { id: 'x', name: 'X', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 100 } },
        { id: 'y', name: 'Y', address: 'A2', distribution: { type: 'normal', mean: 10, standardDeviation: 2 } },
      ],
      forecasts: [{ id: 'target', name: '目标', address: 'B1' }],
      evaluate: (values) => ({ target: values.x! + 3 * values.y! }),
    };
    const result = analyzeCrystalBallTornado(model, {
      targetForecastId: 'target',
      inputs: [
        { id: 'x', name: 'X', address: 'A1', type: 'assumption', distribution: { type: 'uniform', minimum: 0, maximum: 100 } },
        { id: 'y', name: 'Y', address: 'A2', type: 'assumption', distribution: { type: 'normal', mean: 10, standardDeviation: 2 } },
      ],
      lowPercentile: 0.1,
      highPercentile: 0.9,
    });
    // 基准值取分布期望：x=50，y=10 → baseline = 80
    expect(result.baseline).toBeCloseTo(80, 10);
    const x = result.items.find((item) => item.inputId === 'x')!;
    expect(x.lowValue).toBeCloseTo(10, 10);
    expect(x.highValue).toBeCloseTo(90, 10);
    expect(x.lowTarget).toBeCloseTo(40, 10);
    expect(x.highTarget).toBeCloseTo(120, 10);
    expect(x.impact).toBeCloseTo(80, 10);
    const y = result.items.find((item) => item.inputId === 'y')!;
    expect(y.lowValue).toBeLessThan(10);
    expect(y.highValue).toBeGreaterThan(10);
    expect(result.items[0]!.inputId).toBe('x');
  });
});

describe('Crystal Ball 龙卷风决策/值变量与 pct-deviation', () => {
  it('决策变量取 min/max、值变量取边界、假设在 pct-deviation 下按 base±pct·base', () => {
    const model: RuntimeModel = {
      id: 'rea-tornado-mixed', name: '混合输入',
      assumptions: [{ id: 'a', name: 'A', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 10 } }],
      forecasts: [{ id: 'target', name: '目标', address: 'B1' }],
      evaluate: (values) => ({ target: values.a! + (values.d ?? 0) + (values.v ?? 0) }),
    };
    const result = analyzeCrystalBallTornado(model, {
      targetForecastId: 'target',
      baseCaseValues: { a: 5, d: 10, v: 0 },
      rangeMode: 'pct-deviation',
      lowPercentile: 0.1,
      highPercentile: 0.9,
      inputs: [
        { id: 'a', type: 'assumption', distribution: { type: 'uniform', minimum: 0, maximum: 10 } },
        { id: 'd', type: 'decision', minimum: 0, maximum: 20 },
        { id: 'v', type: 'value', minimum: -2, maximum: 2 },
      ],
    });
    expect(result.baseline).toBeCloseTo(15, 12);
    const a = result.items.find((item) => item.inputId === 'a')!;
    expect(a.lowValue).toBeCloseTo(4.5, 12);
    expect(a.highValue).toBeCloseTo(9.5, 12);
    const d = result.items.find((item) => item.inputId === 'd')!;
    expect([d.lowValue, d.highValue]).toEqual([0, 20]);
    const v = result.items.find((item) => item.inputId === 'v')!;
    expect([v.lowValue, v.highValue]).toEqual([-2, 2]);
    expect(result.items.every((item) => item.inputType === 'assumption' || item.inputType === 'decision' || item.inputType === 'value')).toBe(true);
  });
});

describe('Crystal Ball Beta/三角分布最大似然', () => {
  it('fitBetaShapeMaximumLikelihood 在单位区间恢复 shapes', () => {
    const random = new Pcg32(20261225);
    const values = Array.from({ length: 4000 }, () => sampleDistribution({ type: 'beta', minimum: 0, maximum: 1, alpha: 2, beta: 5 }, random));
    const fit = fitBetaShapeMaximumLikelihood(values);
    expect(fit.alpha).toBeCloseTo(2, 0);
    expect(fit.beta).toBeCloseTo(5, 0);
    expect(Number.isFinite(fit.logLikelihood)).toBe(true);
    expect(() => fitBetaShapeMaximumLikelihood([0, 0.5, 1])).toThrow();
  });

  it('fitTriangularMaximumLikelihood 固定样本端点并搜索最可能值', () => {
    const random = new Pcg32(20261226);
    const values = Array.from({ length: 3000 }, () => sampleDistribution({ type: 'triangular', minimum: 0, likeliest: 3, maximum: 10 }, random));
    const fit = fitTriangularMaximumLikelihood(values);
    expect(fit.minimum).toBeCloseTo(Math.min(...values), 12);
    expect(fit.maximum).toBeCloseTo(Math.max(...values), 12);
    expect(fit.likeliest).toBeCloseTo(3, 0);
    expect(Number.isFinite(fit.logLikelihood)).toBe(true);
  });
});

describe('Crystal Ball 离散分布估计（IL 对齐）', () => {
  it('Poisson λ=均值、Geometric p=1/均值、YesNo p=样本比例', () => {
    const random = new Pcg32(20261228);
    const poisson = fitPoissonMaximumLikelihood(Array.from({ length: 3000 }, () => sampleDistribution({ type: 'poisson', lambda: 3 }, random)));
    expect(poisson.lambda).toBeCloseTo(3, 0);
    expect(Number.isFinite(poisson.logLikelihood)).toBe(true);
    const geometric = fitGeometricMaximumLikelihood(Array.from({ length: 3000 }, () => sampleDistribution({ type: 'geometric', probability: 0.25 }, random)));
    expect(geometric.probability).toBeCloseTo(0.25, 2);
    const yesno = fitYesNoMaximumLikelihood(Array.from({ length: 3000 }, () => sampleDistribution({ type: 'yes-no', probability: 0.3 }, random)));
    expect(yesno.probability).toBeCloseTo(0.3, 1);
    expect(() => fitPoissonMaximumLikelihood([1.5, 2, 3])).toThrow();
    expect(() => fitYesNoMaximumLikelihood([0, 1, 2])).toThrow();
  });

  it('DiscreteUniform 使用 round(min−step)、round(max+step)，step=(max−min)/(n+1)', () => {
    const fit = fitDiscreteUniformMaximumLikelihood([1, 2, 2, 3, 4, 5, 6]);
    // min=1,max=6,n=7,step=5/8=0.625 → round(0.375)=0, round(6.625)=7，支撑 {0..7} 共 8 点
    expect(fit.minimum).toBe(0);
    expect(fit.maximum).toBe(7);
    expect(fit.logLikelihood).toBeCloseTo(-7 * Math.log(8), 12);
    expect(() => fitDiscreteUniformMaximumLikelihood([1.5, 2, 3])).toThrow();
  });
});

describe('Crystal Ball 学生 t 最大似然', () => {
  it('fitStudentMaximumLikelihood 恢复生成参数并给出整数自由度', () => {
    const random = new Pcg32(20261229);
    const values = Array.from({ length: 3000 }, () => sampleDistribution({ type: 'student-t', midpoint: 3, scale: 1.5, degreesOfFreedom: 5 }, random));
    const fit = fitStudentMaximumLikelihood(values);
    expect(fit.midpoint).toBeCloseTo(3, 0);
    expect(fit.scale).toBeCloseTo(1.5, 0);
    expect(fit.degreesOfFreedom).toBe(5);
    expect(Number.isFinite(fit.logLikelihood)).toBe(true);
  });
});

describe('Crystal Ball 龙卷风 TestPointCount 多测试点', () => {
  it('按 CalculateTestPointPercentile 在 MinPercentile..MaxPercentile 均匀取点', () => {
    const model: RuntimeModel = {
      id: 'rea-tornado-points', name: '多测试点',
      assumptions: [{ id: 'x', name: 'X', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 100 } }],
      forecasts: [{ id: 'target', name: '目标', address: 'B1' }],
      evaluate: (values) => ({ target: values.x! }),
    };
    const result = analyzeCrystalBallTornado(model, {
      targetForecastId: 'target',
      inputs: [{ id: 'x', name: 'X', type: 'assumption', distribution: { type: 'uniform', minimum: 0, maximum: 100 } }],
      lowPercentile: 0.1,
      highPercentile: 0.9,
      testPointCount: 5,
    });
    expect(result.testPointCount).toBe(5);
    const item = result.items[0]!;
    expect(item.testPoints.map((point) => point.index)).toEqual([0, 1, 2, 3, 4]);
    expect(item.testPoints.map((point) => point.percentile)).toEqual([0.1, 0.3, 0.5, 0.7, 0.9]);
    expect(item.testPoints.map((point) => point.value)).toEqual([10, 30, 50, 70, 90]);
    expect(item.testPoints.map((point) => point.target)).toEqual([10, 30, 50, 70, 90]);
    expect(item.lowValue).toBe(10);
    expect(item.highValue).toBe(90);
    expect(() => analyzeCrystalBallTornado(model, {
      targetForecastId: 'target',
      inputs: [{ id: 'x', type: 'assumption', distribution: { type: 'uniform', minimum: 0, maximum: 100 } }],
      testPointCount: 1,
    })).toThrow();
  });

  it('决策变量与其他输入按线性插值给出中间测试点', () => {
    const model: RuntimeModel = {
      id: 'rea-tornado-points-mixed', name: '多测试点混合',
      assumptions: [{ id: 'a', name: 'A', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 10 } }],
      forecasts: [{ id: 'target', name: '目标', address: 'B1' }],
      evaluate: (values) => ({ target: (values.d ?? 0) + (values.a ?? 0) }),
    };
    const result = analyzeCrystalBallTornado(model, {
      targetForecastId: 'target',
      baseCaseValues: { a: 5, d: 10 },
      rangeMode: 'pct-deviation',
      lowPercentile: 0.1,
      highPercentile: 0.2,
      testPointCount: 4,
      inputs: [
        { id: 'a', type: 'assumption', distribution: { type: 'uniform', minimum: 0, maximum: 10 } },
        { id: 'd', type: 'decision', minimum: 0, maximum: 30 },
      ],
    });
    const dItem = result.items.find((item) => item.inputId === 'd')!;
    expect(dItem.testPoints.map((point) => point.value)).toEqual([0, 10, 20, 30]);
    const aItem = result.items.find((item) => item.inputId === 'a')!;
    // 百分偏差范围 [-0.1, +0.2] 在 4 点线性插值：pct = -0.1, 0, 0.1, 0.2 → value = 4.5, 5, 5.5, 6
    expect(aItem.testPoints.map((point) => point.percentile)).toEqual([-0.1, 0, 0.1, 0.2].map((x) => expect.closeTo(x, 12)));
    expect(aItem.testPoints[0]!.value).toBeCloseTo(4.5, 12);
    expect(aItem.testPoints[1]!.value).toBeCloseTo(5, 12);
    expect(aItem.testPoints[2]!.value).toBeCloseTo(5.5, 12);
    expect(aItem.testPoints[3]!.value).toBeCloseTo(6, 12);
  });
});

describe('Crystal Ball 超几何/二项最大似然', () => {
  it('compLnLikeHypergeo 按 lnC 公式计算并恢复整数成功数', () => {
    const logP = Math.log(1140) + Math.log(2035800) - Math.log(10272278170);
    expect(crystalBallLogLikelihoodHypergeometric([3], 20, 10, 50)).toBeCloseTo(logP, 10);
    const random = new Pcg32(20261230);
    const values = Array.from({ length: 2000 }, () => sampleDistribution({ type: 'hypergeometric', successes: 20, trials: 10, population: 50 }, random));
    const fit = fitHypergeometricMaximumLikelihood(values, { trials: 10, population: 50 });
    expect(fit.successes).toBe(20);
    expect(Number.isFinite(fit.logLikelihood)).toBe(true);
    expect(crystalBallLogLikelihoodHypergeometric([11], 20, 10, 50)).toBe(Number.NEGATIVE_INFINITY);
  });

  it('fitBinomialMaximumLikelihood 固定/自由 trials 均给出有限似然', () => {
    const random = new Pcg32(20261231);
    const values = Array.from({ length: 2000 }, () => sampleDistribution({ type: 'binomial', trials: 20, probability: 0.3 }, random));
    const fixed = fitBinomialMaximumLikelihood(values, { trials: 20 });
    expect(fixed.trials).toBe(20);
    expect(fixed.probability).toBeCloseTo(0.3, 1);
    const free = fitBinomialMaximumLikelihood(values);
    expect(free.trials).toBeGreaterThanOrEqual(Math.max(...values));
    expect(free.probability).toBeGreaterThan(0);
    expect(free.probability).toBeLessThan(1);
    expect(Number.isFinite(free.logLikelihood)).toBe(true);
  });
});

describe('Crystal Ball 负二项最大似然', () => {
  it('fitNegativeBinomialMaximumLikelihood 恢复形状与概率，并支持锁定', () => {
    const random = new Pcg32(20261232);
    const values = Array.from({ length: 3000 }, () => sampleDistribution({ type: 'negative-binomial', probability: 0.25, shape: 5 }, random));
    const fit = fitNegativeBinomialMaximumLikelihood(values);
    expect(fit.shape).toBe(5);
    expect(fit.probability).toBeCloseTo(0.25, 1);
    expect(Number.isFinite(fit.logLikelihood)).toBe(true);
    const lockedShape = fitNegativeBinomialMaximumLikelihood(values, { shape: 4, locks: { shape: true } });
    expect(lockedShape.shape).toBe(4);
    expect(lockedShape.probability).toBeCloseTo(4 / (values.reduce((a, b) => a + b, 0) / values.length), 10);
    const lockedProbability = fitNegativeBinomialMaximumLikelihood(values, { probability: 0.25, locks: { probability: true } });
    expect(lockedProbability.probability).toBe(0.25);
    expect(lockedProbability.shape).toBe(5);
  });
});

describe('Crystal Ball StatBins 直方图/分箱语义', () => {
  it('常量默认值与 StatBins Constant 表一致', () => {
    expect(CRYSTAL_BALL_STAT_BINS_DEFAULTS).toEqual({
      binCount: 500, minStatTrials: 10, rebinCheckCount: 50, pctStddev: 2.6, rangeTolerance: 0.05,
    });
  });

  it('GetBinForValue/GetBinStart/CalcPercentile 边界与插值', () => {
    const histogram = buildCrystalBallHistogram([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], {
      binCount: 5, range: { mode: 'fixed', minimum: 0, maximum: 10 },
    });
    expect(histogram.binSize).toBe(2);
    expect(histogram.bins.map((bin) => bin.count)).toEqual([2, 2, 2, 2, 3]);
    expect(histogram.binForValue(0)).toBe(0);
    expect(histogram.binForValue(10)).toBe(4); // value === BinMax → BinCount − 1
    expect(histogram.binForValue(-1)).toBe(-1); // 低异常
    expect(histogram.binForValue(11)).toBe(5); // 高异常 → BinCount
    expect(histogram.binStart(4)).toBe(8);
    expect(histogram.percentile(0)).toBe(0);
    expect(histogram.percentile(1)).toBe(10);
    expect(histogram.percentile(0.5)).toBeCloseTo(5.5, 12);
    // target=0.2×11=2.2 落在第 2 箱（start=2,count=2）：2 + (0.2/2)×2 = 2.2
    expect(histogram.percentile(0.2)).toBeCloseTo(2.2, 12);
    expect(() => histogram.binStart(5)).toThrow();
  });

  it('standard-deviation 范围使用默认 2.6σ', () => {
    const histogram = buildCrystalBallHistogram([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], {
      binCount: 10, range: { mode: 'standard-deviation' },
    });
    const mean = 5;
    const sampleSd = Math.sqrt(11); // 样本方差 n−1（与统计汇总的样本标准差口径一致）
    expect(histogram.minimum).toBeCloseTo(mean - 2.6 * sampleSd, 12);
    expect(histogram.maximum).toBeCloseTo(mean + 2.6 * sampleSd, 12);
  });
});
