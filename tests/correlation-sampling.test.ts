import { describe, expect, it } from 'vitest';

import {
  applyGaussianCopula,
  factorCorrelationMatrix,
  validateCorrelationMatrix,
} from '../src/engine/correlation';
import { inverseSample, sampleCorrelatedAssumptions, sampleLatinHypercube } from '../src/engine/sampling';
import type { RuntimeAssumption, SamplingMethod } from '../src/engine/types';

const assumptions: RuntimeAssumption[] = [
  {
    id: 'demand',
    name: '需求量',
    address: 'B2',
    distribution: { type: 'normal', mean: 100, standardDeviation: 15 },
  },
  {
    id: 'price',
    name: '价格',
    address: 'B3',
    distribution: { type: 'normal', mean: 50, standardDeviation: 8 },
  },
  {
    id: 'cost',
    name: '成本',
    address: 'B4',
    distribution: { type: 'normal', mean: 30, standardDeviation: 5 },
  },
];

const validMatrix = [
  [1, 0.65, -0.25],
  [0.65, 1, -0.1],
  [-0.25, -0.1, 1],
];

const correlation = {
  ids: assumptions.map((assumption) => assumption.id),
  matrix: validMatrix,
};

const 新增分布假设: RuntimeAssumption[] = [
  {
    id: 'beta',
    name: '贝塔输入',
    address: 'C2',
    distribution: { type: 'beta', minimum: -2, maximum: 3, alpha: 0.5, beta: 2.5 },
  },
  {
    id: 'weibull',
    name: '威布尔输入',
    address: 'C3',
    distribution: { type: 'weibull', location: -5, scale: 2, shape: 0.75 },
  },
  {
    id: 'poisson',
    name: '泊松输入',
    address: 'C4',
    distribution: { type: 'poisson', lambda: 42 },
  },
];

const 新增分布相关矩阵 = {
  ids: 新增分布假设.map((assumption) => assumption.id),
  matrix: [
    [1, 0.4, -0.2],
    [0.4, 1, 0.15],
    [-0.2, 0.15, 1],
  ],
};

function pearson(first: readonly number[], second: readonly number[]) {
  expect(first).toHaveLength(second.length);
  const firstMean = first.reduce((sum, value) => sum + value, 0) / first.length;
  const secondMean = second.reduce((sum, value) => sum + value, 0) / second.length;
  let covariance = 0;
  let firstVariance = 0;
  let secondVariance = 0;
  for (let index = 0; index < first.length; index += 1) {
    const firstDelta = first[index] - firstMean;
    const secondDelta = second[index] - secondMean;
    covariance += firstDelta * secondDelta;
    firstVariance += firstDelta * firstDelta;
    secondVariance += secondDelta * secondDelta;
  }
  return covariance / Math.sqrt(firstVariance * secondVariance);
}

function expectFiniteSamples(samples: Record<string, number[]>, trials: number) {
  expect(Object.keys(samples).sort()).toEqual(assumptions.map((assumption) => assumption.id).sort());
  for (const assumption of assumptions) {
    expect(samples[assumption.id]).toHaveLength(trials);
    expect(samples[assumption.id].every(Number.isFinite)).toBe(true);
  }
}

function expect新增分布支持域(samples: Record<string, number[]>, trials: number) {
  expect(Object.keys(samples).sort()).toEqual(新增分布假设.map((assumption) => assumption.id).sort());
  expect(samples.beta).toHaveLength(trials);
  expect(samples.weibull).toHaveLength(trials);
  expect(samples.poisson).toHaveLength(trials);
  expect(samples.beta.every(Number.isFinite)).toBe(true);
  expect(samples.weibull.every(Number.isFinite)).toBe(true);
  expect(samples.poisson.every(Number.isFinite)).toBe(true);
  expect(samples.beta.every((value) => value >= -2 && value <= 3)).toBe(true);
  expect(samples.weibull.every((value) => value >= -5)).toBe(true);
  expect(samples.poisson.every((value) => value >= 0 && Number.isInteger(value))).toBe(true);
}

describe('相关矩阵校验合同', () => {
  it('接受维度匹配、对称、单位对角线且范围有效的相关矩阵', () => {
    expect(validateCorrelationMatrix(correlation.ids, validMatrix)).toEqual([]);
  });

  it('分别诊断维度、对称性、对角线和系数范围错误', () => {
    const dimensionErrors = validateCorrelationMatrix(['a', 'b'], [[1, 0.2]]);
    expect(dimensionErrors.length).toBeGreaterThan(0);
    expect(dimensionErrors.join(' ')).toMatch(/维度|方阵|行|列/);

    const symmetryErrors = validateCorrelationMatrix(['a', 'b'], [[1, 0.2], [0.3, 1]]);
    expect(symmetryErrors.length).toBeGreaterThan(0);
    expect(symmetryErrors.join(' ')).toMatch(/对称/);

    const diagonalErrors = validateCorrelationMatrix(['a', 'b'], [[0.9, 0.2], [0.2, 1]]);
    expect(diagonalErrors.length).toBeGreaterThan(0);
    expect(diagonalErrors.join(' ')).toMatch(/对角线|1/);

    const rangeErrors = validateCorrelationMatrix(['a', 'b'], [[1, 1.01], [1.01, 1]]);
    expect(rangeErrors.length).toBeGreaterThan(0);
    expect(rangeErrors.join(' ')).toMatch(/-1|1|范围|介于/);
  });
});

describe('相关矩阵分解与修复策略', () => {
  it('有效正定矩阵无需修复，并返回可用于 copula 的下三角因子', () => {
    const result = factorCorrelationMatrix(validMatrix);
    expect(result.repaired).toBe(false);
    expect(result.matrix).toEqual(validMatrix);
    expect(result.factor).toHaveLength(3);
    result.factor.forEach((row) => expect(row).toHaveLength(3));
    for (let row = 0; row < result.factor.length; row += 1) {
      expect(result.factor[row][row]).toBeGreaterThan(0);
      for (let column = row + 1; column < result.factor.length; column += 1) {
        expect(result.factor[row][column]).toBeCloseTo(0, 12);
      }
    }
  });

  it('非正定矩阵在默认策略下明确失败，repair=true 时返回有效修复矩阵', () => {
    const nonPositiveDefinite = [
      [1, 0.9, 0.9],
      [0.9, 1, -0.9],
      [0.9, -0.9, 1],
    ];

    expect(() => factorCorrelationMatrix(nonPositiveDefinite)).toThrow(/正定|分解|矩阵/);
    const repaired = factorCorrelationMatrix(nonPositiveDefinite, { repair: true });
    expect(repaired.repaired).toBe(true);
    expect(validateCorrelationMatrix(['a', 'b', 'c'], repaired.matrix)).toEqual([]);
    expect(repaired.factor).toHaveLength(3);
    for (let row = 0; row < repaired.factor.length; row += 1) {
      expect(repaired.factor[row][row]).toBeGreaterThan(0);
    }
  });
});

describe('Gaussian copula 合同', () => {
  it('接收 trials×dimensions 概率矩阵并返回同形状的开放区间概率', () => {
    const factor = factorCorrelationMatrix([[1, 0.5], [0.5, 1]]).factor;
    const probabilities = [
      [0.1, 0.9],
      [0.25, 0.75],
      [0.5, 0.5],
      [0.75, 0.25],
      [0.9, 0.1],
    ];
    const correlated = applyGaussianCopula(probabilities, factor);

    expect(correlated).toHaveLength(probabilities.length);
    correlated.forEach((trial) => {
      expect(trial).toHaveLength(2);
      expect(trial.every((value) => Number.isFinite(value) && value > 0 && value < 1)).toBe(true);
    });
  });
});

describe('联合相关抽样', () => {
  it('固定种子对 Monte Carlo 和 LHS 均完全可复现', () => {
    for (const method of ['monte-carlo', 'latin-hypercube'] satisfies SamplingMethod[]) {
      const first = sampleCorrelatedAssumptions(assumptions, 512, 20260811, method, correlation);
      const second = sampleCorrelatedAssumptions(assumptions, 512, 20260811, method, correlation);
      expect(first).toEqual(second);
      expectFiniteSamples(first, 512);
    }
  });

  it.each(['monte-carlo', 'latin-hypercube'] satisfies SamplingMethod[])(
    '%s 联合样本的 Pearson 相关接近目标矩阵',
    (method) => {
      const samples = sampleCorrelatedAssumptions(assumptions, 20_000, 314159, method, correlation);
      expectFiniteSamples(samples, 20_000);
      expect(pearson(samples.demand, samples.price)).toBeCloseTo(0.65, 1);
      expect(pearson(samples.demand, samples.cost)).toBeCloseTo(-0.25, 1);
      expect(pearson(samples.price, samples.cost)).toBeCloseTo(-0.1, 1);
    },
  );

  it('拒绝相关 ids 与假设不一致，并可按 repair 策略处理非正定矩阵', () => {
    expect(() => sampleCorrelatedAssumptions(assumptions, 10, 1, 'monte-carlo', {
      ids: ['demand', 'price', 'missing'],
      matrix: validMatrix,
    })).toThrow(/id|假设|相关/);

    const nonPositiveDefinite = {
      ids: correlation.ids,
      matrix: [
        [1, 0.9, 0.9],
        [0.9, 1, -0.9],
        [0.9, -0.9, 1],
      ],
    };
    expect(() => sampleCorrelatedAssumptions(
      assumptions,
      20,
      1,
      'latin-hypercube',
      nonPositiveDefinite,
    )).toThrow(/正定|分解|矩阵/);

    const repaired = sampleCorrelatedAssumptions(
      assumptions,
      20,
      1,
      'latin-hypercube',
      { ...nonPositiveDefinite, repair: true },
    );
    expectFiniteSamples(repaired, 20);
  });
});

describe('LHS 分层抽样合同', () => {
  it('均匀边际在每个分层恰好产生一个概率样本且固定种子可复现', () => {
    const trials = 256;
    const lhsAssumptions: RuntimeAssumption[] = [{
      id: 'uniform',
      name: '均匀输入',
      address: 'D2',
      distribution: { type: 'uniform', minimum: 0, maximum: 1 },
    }];
    const first = sampleLatinHypercube(lhsAssumptions, trials, 20_260_810).uniform;
    const second = sampleLatinHypercube(lhsAssumptions, trials, 20_260_810).uniform;
    expect(first).toEqual(second);
    expect(first).toHaveLength(trials);
    expect(first.every((value) => value >= 0 && value < 1 && Number.isFinite(value))).toBe(true);
    const strata = first.map((value) => Math.floor(value * trials)).sort((left, right) => left - right);
    expect(strata).toEqual(Array.from({ length: trials }, (_, index) => index));
  });
});

describe('新增分布的分层与联合抽样', () => {
  it('Beta、Weibull 和 Poisson 的拉丁超立方抽样固定种子可复现且符合支持域', () => {
    const first = sampleLatinHypercube(新增分布假设, 96, 20260814);
    const second = sampleLatinHypercube(新增分布假设, 96, 20260814);

    expect(second).toEqual(first);
    expect新增分布支持域(first, 96);
  });

  it.each(['monte-carlo', 'latin-hypercube'] satisfies SamplingMethod[])(
    '%s 联合相关抽样对新增分布固定种子可复现且符合支持域',
    (method) => {
      const first = sampleCorrelatedAssumptions(
        新增分布假设,
        96,
        20260814,
        method,
        新增分布相关矩阵,
      );
      const second = sampleCorrelatedAssumptions(
        新增分布假设,
        96,
        20260814,
        method,
        新增分布相关矩阵,
      );

      expect(second).toEqual(first);
      expect新增分布支持域(first, 96);
    },
  );

  it('公开逆采样接口明确拒绝非法概率或分位输入', () => {
    expect(() => inverseSample(
      { type: 'beta', minimum: -2, maximum: 3, alpha: 0.5, beta: 2.5 },
      -0.001,
    )).toThrow('抽样概率必须是介于 0 与 1 的有限数值。');
    expect(() => inverseSample(
      { type: 'weibull', location: -5, scale: 2, shape: 0.75 },
      Number.NaN,
    )).toThrow('抽样概率必须是介于 0 与 1 的有限数值。');
    expect(() => inverseSample(
      { type: 'poisson', lambda: 42 },
      1.001,
    )).toThrow('抽样概率必须是介于 0 与 1 的有限数值。');
  });
});
