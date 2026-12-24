import { describe, expect, it } from 'vitest';
import {
  boxCoxInverse,
  boxCoxTransform,
  estimateBoxCoxLambda,
  fitDampedTrend,
  fitDoubleMovingAverage,
  fitHoltWinters,
  fitSingleExponentialSmoothing,
} from '../src/engine/classicForecasting';

describe('单指数平滑', () => {
  it('固定 α 时水平递推与预测为常数水平', () => {
    const fit = fitSingleExponentialSmoothing([1, 3, 5], 2, 0.5);
    // ℓ0=1, fitted1=1, ℓ1=0.5·3+0.5·1=2, fitted2=2, ℓ2=0.5·5+0.5·2=3.5
    expect(fit.level).toEqual([1, 2, 3.5]);
    expect(fit.forecast).toEqual([3.5, 3.5]);
  });
});

describe('双重移动平均', () => {
  it('线性序列外推斜率与理论值一致', () => {
    const fit = fitDoubleMovingAverage([1, 2, 3, 4, 5, 6], 3, 2);
    // MA1=[2,3,4,5], MA2=[3,4], a=2·5-4=6, slope=(2/2)(5-4)=1
    expect(fit.forecast).toEqual([7, 8]);
  });
});

describe('Holt-Winters', () => {
  it('加法/乘法变体均返回有效参数与有限预测', () => {
    // 合成：线性趋势 + 周期 4 的加法季节
    const values = Array.from({ length: 24 }, (_, index) => 10 + index + [2, -1, 0, 1][index % 4]!);
    for (const variant of ['additive', 'multiplicative'] as const) {
      const fit = fitHoltWinters(values, 4, variant, 6);
      expect(fit.alpha).toBeGreaterThanOrEqual(0);
      expect(fit.alpha).toBeLessThanOrEqual(1);
      expect(fit.beta).toBeGreaterThanOrEqual(0);
      expect(fit.gamma).toBeGreaterThanOrEqual(0);
      expect(fit.forecast).toHaveLength(6);
      expect(fit.forecast.every(Number.isFinite)).toBe(true);
      expect(Number.isFinite(fit.sse)).toBe(true);
    }
  });
});

describe('阻尼趋势', () => {
  it('参数在界内且预测收敛有限', () => {
    const values = [10, 12, 15, 19, 24, 30, 37];
    const fit = fitDampedTrend(values, 4);
    expect(fit.phi).toBeGreaterThanOrEqual(0);
    expect(fit.phi).toBeLessThanOrEqual(1);
    expect(fit.forecast).toHaveLength(4);
    expect(fit.forecast.every(Number.isFinite)).toBe(true);
  });
});

describe('Box-Cox 变换', () => {
  it('λ=0 退化为对数，λ=1 为平移', () => {
    expect(boxCoxTransform(4, 0)).toBeCloseTo(Math.log(4), 10);
    expect(boxCoxTransform(4, 1)).toBeCloseTo(3, 10);
  });

  it('变换与逆变换往返还原', () => {
    for (const lambda of [-0.5, 0, 0.5, 1, 2]) {
      expect(boxCoxInverse(boxCoxTransform(5, lambda), lambda)).toBeCloseTo(5, 8);
    }
  });

  it('几何序列估计 λ 接近 0，逆 Box-Cox(λ=0.5) 数据恢复 λ 接近 0.5', () => {
    const geometric = estimateBoxCoxLambda([1, 2, 4, 8, 16, 32]);
    expect(Math.abs(geometric)).toBeLessThanOrEqual(0.15);
    // z=[1..5] 经 λ=0.5 逆变换得到的数据，MLE 应回到 λ≈0.5。
    const fromHalf = [1, 2, 3, 4, 5].map((z) => boxCoxInverse(z, 0.5));
    const recovered = estimateBoxCoxLambda(fromHalf);
    expect(Math.abs(recovered - 0.5)).toBeLessThanOrEqual(0.2);
  });
});
