import { describe, expect, it } from 'vitest';
import {
  distributionDensityAt,
  expectedDistributionValue,
  fromDistributionDefinition,
  getDistributionDefinitionDiagnostic,
  toDistributionDefinition,
} from '../src/App';
import type { DistributionDefinition } from '../src/engine/types';

describe('分布 UI 合同', () => {
  it('piecewise 任意三元组分段无损往返', () => {
    const parameters = ['-2', '1', '2', '0', '4', '3', '10', '20', '5'];
    const expected = {
      type: 'piecewise-uniform-mixture',
      components: [
        { minimum: -2, maximum: 1, weight: 2 },
        { minimum: 0, maximum: 4, weight: 3 },
        { minimum: 10, maximum: 20, weight: 5 },
      ],
    };
    const definition = toDistributionDefinition('piecewise-uniform-mixture', parameters);
    expect(definition).toEqual(expected);
    expect(fromDistributionDefinition(expected as DistributionDefinition)).toEqual(parameters);
  });

  it('piecewise 期望值按权重归一化，重叠区间密度为各段密度之和', () => {
    const loan = { type: 'piecewise-uniform-mixture', components: [{ minimum: 16, maximum: 32, weight: 0.8 }, { minimum: 32, maximum: 48, weight: 0.2 }] } as DistributionDefinition;
    const overlapping = { type: 'piecewise-uniform-mixture', components: [{ minimum: 0, maximum: 2, weight: 1 }, { minimum: 1, maximum: 3, weight: 1 }] } as DistributionDefinition;
    expect(expectedDistributionValue(loan)).toBeCloseTo(27.2, 12);
    expect(distributionDensityAt(loan, 20)).toBeCloseTo(0.05, 12);
    expect(distributionDensityAt(loan, 40)).toBeCloseTo(0.0125, 12);
    expect(distributionDensityAt(overlapping, 1.5)).toBeCloseTo(0.5, 12);
  });

  it('piecewise 非完整三元组、非有限、反向区间与非正权重返回中文诊断', () => {
    for (const [parameters, diagnostic] of [
      [[], /至少.*一段/],
      [['0', '1'], /每段.*最小值.*最大值.*权重/],
      [['NaN', '1', '1'], /有限/],
      [['2', '1', '1'], /最小值.*小于.*最大值/],
      [['0', '1', '0'], /权重.*大于 0/],
    ] as const) {
      expect(getDistributionDefinitionDiagnostic('piecewise-uniform-mixture', parameters)).toMatch(diagnostic);
      expect(toDistributionDefinition('piecewise-uniform-mixture', parameters)).toBeUndefined();
    }
  });

  it.each([
    ['beta', ['-2', '3', '2', '3'], { type: 'beta', minimum: -2, maximum: 3, alpha: 2, beta: 3 }],
    ['weibull', ['1', '2', '2'], { type: 'weibull', location: 1, scale: 2, shape: 2 }],
    ['poisson', ['7.5'], { type: 'poisson', lambda: 7.5 }],
  ] as const)('%s 参数映射往返不静默回退为其他分布', (id, parameters, expected) => {
    const definition = toDistributionDefinition(id, parameters);

    expect(definition).toEqual(expected);
    expect(definition?.type).toBe(id);
    expect(fromDistributionDefinition(definition as DistributionDefinition)).toEqual(parameters);
    expect(toDistributionDefinition(id, fromDistributionDefinition(definition as DistributionDefinition))).toEqual(expected);
  });

  it('normal 参数映射保持既有往返合同', () => {
    const definition = toDistributionDefinition('normal', ['10', '2']);

    expect(definition).toEqual({ type: 'normal', mean: 10, standardDeviation: 2 });
    expect(fromDistributionDefinition(definition as DistributionDefinition)).toEqual(['10', '2']);
    expect(toDistributionDefinition('normal', fromDistributionDefinition(definition as DistributionDefinition))).toEqual(definition);
  });

  it('Beta、Weibull 和 Poisson 的期望值遵循各自公式', () => {
    const beta: DistributionDefinition = { type: 'beta', minimum: -2, maximum: 3, alpha: 2, beta: 3 };
    const weibull: DistributionDefinition = { type: 'weibull', location: 1, scale: 2, shape: 2 };
    const poisson: DistributionDefinition = { type: 'poisson', lambda: 7.5 };

    expect(expectedDistributionValue(beta)).toBeCloseTo(0, 12);
    expect(expectedDistributionValue(weibull)).toBeCloseTo(1 + Math.sqrt(Math.PI), 12);
    expect(expectedDistributionValue(poisson)).toBe(7.5);
  });

  it('Beta、Weibull 和 Poisson 的密度或质量在有效点有限，非有限输入明确不可用', () => {
    const beta: DistributionDefinition = { type: 'beta', minimum: -2, maximum: 3, alpha: 2, beta: 3 };
    const weibull: DistributionDefinition = { type: 'weibull', location: 1, scale: 2, shape: 2 };
    const poisson: DistributionDefinition = { type: 'poisson', lambda: 7.5 };
    const values = [
      distributionDensityAt(beta, 0),
      distributionDensityAt(weibull, 2),
      distributionDensityAt(poisson, 7),
    ];

    expect(values.every((value) => typeof value === 'number' && Number.isFinite(value))).toBe(true);
    expect(distributionDensityAt(poisson, 7.5)).toBe(0);
    expect(distributionDensityAt(beta, Number.NaN)).toBeUndefined();
  });

  it('新增分布的非法参数返回中文诊断且不会生成静默回退定义', () => {
    expect(getDistributionDefinitionDiagnostic('beta', ['0', '1', '0', '2'])).toBe('阿尔法参数必须大于 0。');
    expect(toDistributionDefinition('beta', ['0', '1', '0', '2'])).toBeUndefined();
    expect(getDistributionDefinitionDiagnostic('weibull', ['0', '0', '2'])).toBe('尺度必须大于 0。');
    expect(toDistributionDefinition('weibull', ['0', '0', '2'])).toBeUndefined();
    expect(getDistributionDefinitionDiagnostic('poisson', ['-1'])).toBe('发生率必须大于或等于 0。');
    expect(toDistributionDefinition('poisson', ['-1'])).toBeUndefined();
  });
});
