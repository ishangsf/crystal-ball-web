import { describe, expect, it } from 'vitest';
import { forecastMultipleLinearRegression, forecastTimeSeries } from '../src/engine/timeSeries';

describe('时间序列预测', () => {
  const values = [10, 12, 14, 16, 18, 20, 22, 24];

  it('Holt 的 80% 与 95% 预测区间按标准正态分位缩放', () => {
    const width = (confidenceLevel: number) => {
      const result = forecastTimeSeries({ id: 'holt-level', name: '区间', values: [5, 7, 8, 8, 12, 13, 15, 18], horizon: 1, method: 'holt', confidenceLevel });
      return result.forecasts[0].upper - result.forecasts[0].lower;
    };
    expect(width(0.8) / width(0.95)).toBeCloseTo(1.28155 / 1.95996, 5);
  });

  it('线性趋势方法生成可复现预测和回测指标', () => {
    const result = forecastTimeSeries({ id: 'ts-1', name: '趋势测试', values, horizon: 3, method: 'linear-trend' });
    expect(result.selectedMethod).toBe('linear-trend');
    expect(result.source.range).toBe('ts-1');
    expect(result.runId).toMatch(/^predictor-[0-9a-f]{16}-\d{4}$/);
    expect(result.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(result.resultVersion).toBe('1.0.0');
    expect(result.engineVersion).toBe('0.2.0');
    expect(Number.isNaN(Date.parse(result.createdAt))).toBe(false);
    expect(result.forecasts.map((item) => item.value)).toEqual([26, 28, 30]);
    expect(result.metrics.observations).toBe(values.length - 1);
    expect(result.forecasts[0].lower).toBeLessThan(result.forecasts[0].value);
    expect(result.forecasts[0].upper).toBeGreaterThan(result.forecasts[0].value);
  });

  it('自动比较方法并识别季节性朴素法', () => {
    const seasonal = [10, 20, 11, 21, 10, 20, 11, 21];
    const result = forecastTimeSeries({ id: 'ts-2', name: '季节测试', values: seasonal, horizon: 4, method: 'auto', seasonLength: 4 });
    expect(result.selectedMethod).toBe('seasonal-naive');
    expect(result.seasonalDetected).toBe(true);
    expect(result.forecasts.map((item) => item.value)).toEqual([10, 20, 11, 21]);
  });

  it('自动比较时保留实际选中的 ARIMA 阶数到结果谱系', () => {
    const trending = Array.from({ length: 28 }, (_, index) => 100 + index * 2 + Math.sin(index) * 0.2);
    const result = forecastTimeSeries({ id: 'ts-auto-arima', name: '自动 ARIMA', values: trending, horizon: 3, method: 'auto' });
    if (result.selectedMethod === 'arima') {
      expect(result.definition.arimaOrder).toBeDefined();
      expect(result.definition.arimaOrder).toMatchObject({ p: expect.any(Number), d: expect.any(Number), q: expect.any(Number) });
    }
    expect(result.runId).toMatch(/^predictor-/);
  });

  it('拒绝不足样本、无效周期和无效预测周期', () => {
    expect(() => forecastTimeSeries({ id: 'bad', name: '坏序列', values: [1, 2], horizon: 1, method: 'naive' })).toThrow('至少需要 3 个');
    expect(() => forecastTimeSeries({ id: 'bad-season', name: '坏季节', values, horizon: 1, method: 'seasonal-naive', seasonLength: 1 })).toThrow('季节周期');
    expect(() => forecastTimeSeries({ id: 'bad-horizon', name: '坏周期', values, horizon: 0, method: 'naive' })).toThrow('预测周期');
  });

  it('保留预测来源和目标序列标识，供趋势图谱系绑定', () => {
    const result = forecastTimeSeries({
      id: 'ts-source',
      name: '绑定预测',
      values,
      horizon: 2,
      method: 'naive',
      source: { workbookId: 'model-1', sheet: '预测', range: '预测!C5:C12', seriesId: 'forecast-1', unit: '件' },
    });
    expect(result.source).toEqual({ workbookId: 'model-1', sheet: '预测', range: '预测!C5:C12', seriesId: 'forecast-1', unit: '件' });
    expect(result.seriesId).toBe('forecast-1');
  });

  it('保留可见历史期间标签，并拒绝与观测不一致的标签', () => {
    const result = forecastTimeSeries({
      id: 'ts-periods',
      name: '期间标签预测',
      values,
      horizon: 2,
      method: 'naive',
      source: { periodLabels: ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08'] },
    });
    expect(result.source.periodLabels).toEqual(['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08']);
    expect(() => forecastTimeSeries({ id: 'ts-periods-invalid', name: '无效期间标签', values, horizon: 1, method: 'naive', source: { periodLabels: ['2025-01'] } })).toThrow('期间标签必须与历史数值一一对应');
  });

  it('使用受限 ARIMA(1,0,0) 恢复确定性 AR(1) 序列并生成递推预测区间', () => {
    const arOne = [0, 2, 3, 3.5, 3.75, 3.875, 3.9375, 3.96875];
    const result = forecastTimeSeries({
      id: 'arima-1',
      name: 'AR 一阶序列',
      values: arOne,
      horizon: 3,
      method: 'arima',
      arimaOrder: { p: 1, d: 0, q: 0 },
    });

    expect(result.selectedMethod).toBe('arima');
    result.fittedValues.slice(1).forEach((value, index) => expect(value).toBeCloseTo(arOne[index + 1], 12));
    expect(result.residuals.every((value) => Math.abs(value) < 1e-12)).toBe(true);
    result.forecasts.map((point) => point.value).forEach((value, index) => expect(value).toBeCloseTo([3.984375, 3.9921875, 3.99609375][index], 12));
    expect(result.forecasts[0].upper - result.forecasts[0].lower).toBeLessThan(result.forecasts[2].upper - result.forecasts[2].lower);
  });

  it('支持 ARIMA(2,0,0) 的确定性拟合、递推预测和有限区间', () => {
    const arTwo = [2, 3];
    for (let index = 2; index < 24; index += 1) arTwo.push(1 + 0.45 * arTwo[index - 1] - 0.2 * arTwo[index - 2]);
    const first = forecastTimeSeries({ id: 'arima-200', name: 'AR 二阶序列', values: arTwo, horizon: 4, method: 'arima', arimaOrder: { p: 2, d: 0, q: 0 } });
    const second = forecastTimeSeries({ id: 'arima-200', name: 'AR 二阶序列', values: arTwo, horizon: 4, method: 'arima', arimaOrder: { p: 2, d: 0, q: 0 } });
    expect(first.definition.arimaOrder).toEqual({ p: 2, d: 0, q: 0 });
    expect(first.metrics.rmse).toBeLessThan(1e-10);
    expect(first.forecasts.map((point) => point.value)).toEqual(second.forecasts.map((point) => point.value));
    expect(first.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.upper > point.value)).toBe(true);
    expect(first.forecasts[3].upper - first.forecasts[3].lower).toBeGreaterThan(first.forecasts[0].upper - first.forecasts[0].lower);
  });

  it('支持通用 ARIMA 阶数并拒绝超出自主实现上限的阶数', () => {
    expect(() => forecastTimeSeries({ id: 'arima-order', name: '阶数错误', values, horizon: 1, method: 'arima', arimaOrder: { p: 3, d: 0, q: 0 } })).toThrow('仅支持非季节性 ARIMA');
    expect(() => forecastTimeSeries({ id: 'arima-small', name: '样本不足', values: [1, 2, 3, 4, 5], horizon: 1, method: 'arima' })).toThrow('至少需要 6 个');
    expect(() => forecastTimeSeries({ id: 'arima-flat', name: '无法估计', values: [3, 3, 3, 3, 3, 3], horizon: 1, method: 'arima' })).toThrow('缺少可估计的变化');

    const genericValues = Array.from({ length: 32 }, (_, index) => 100 + index * 2 + Math.sin(index / 2) * 3);
    for (const order of [{ p: 2, d: 1, q: 0 }, { p: 0, d: 0, q: 2 }] as const) {
      const result = forecastTimeSeries({ id: `arima-generic-${order.p}-${order.d}-${order.q}`, name: '通用 ARIMA', values: genericValues, horizon: 4, method: 'arima', arimaOrder: order });
      expect(result.definition.arimaOrder).toEqual(order);
      expect(result.forecasts).toHaveLength(4);
      expect(result.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.upper > point.value)).toBe(true);
      expect(result.fittedValues.every(Number.isFinite)).toBe(true);
    }
  });

  it('支持 ARIMA(1,1,2) 的确定性拟合和稳定递推预测', () => {
    const innovations = [0.4, -0.2, 0.3, 0.1, -0.1, 0.2, -0.3, 0.15, 0.05, -0.12, 0.08, -0.04, 0.1, -0.06, 0.03, -0.02, 0.04, -0.03, 0.02, -0.01, 0.02, -0.01, 0.01, -0.01, 0.01, -0.01, 0.01, -0.01, 0.01, -0.01];
    const differences: number[] = [];
    const values = [100];
    for (let index = 0; index < innovations.length; index += 1) {
      differences.push(0.5 + 0.4 * (differences[index - 1] ?? 0) + 0.3 * (innovations[index - 1] ?? 0) - 0.2 * (innovations[index - 2] ?? 0) + innovations[index]);
      values.push(values[index] + differences[index]);
    }
    const result = forecastTimeSeries({ id: 'arima-112', name: '差分 ARIMA', values, horizon: 4, method: 'arima', arimaOrder: { p: 1, d: 1, q: 2 } });

    expect(result.selectedMethod).toBe('arima');
    expect(result.metrics.mae).toBeLessThan(0.2);
    expect(result.metrics.rmse).toBeLessThan(0.25);
    expect(result.forecasts).toHaveLength(4);
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.upper > point.value)).toBe(true);
    expect(result.forecasts[3].upper - result.forecasts[3].lower).toBeGreaterThan(result.forecasts[0].upper - result.forecasts[0].lower);
  });

  it('支持 ARIMA(0,1,1) 的确定性差分拟合和预测区间', () => {
    const innovations = [0.4, -0.2, 0.3, 0.1, -0.1, 0.2, -0.3, 0.15, 0.05, -0.12, 0.08, -0.04, 0.1, -0.06, 0.03, -0.02, 0.04, -0.03];
    const differences: number[] = [];
    const values = [100];
    for (let index = 0; index < innovations.length; index += 1) {
      differences.push(0.5 + 0.35 * (innovations[index - 1] ?? 0) + innovations[index]);
      values.push(values[index] + differences[index]);
    }
    const result = forecastTimeSeries({ id: 'arima-011', name: '一阶 MA 差分序列', values, horizon: 3, method: 'arima', arimaOrder: { p: 0, d: 1, q: 1 } });

    expect(result.selectedMethod).toBe('arima');
    expect(result.definition.arimaOrder).toEqual({ p: 0, d: 1, q: 1 });
    expect(result.forecasts).toHaveLength(3);
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.upper > point.value)).toBe(true);
    expect(result.forecasts[2].upper - result.forecasts[2].lower).toBeGreaterThan(result.forecasts[0].upper - result.forecasts[0].lower);
  });

  it('拒绝 ARIMA(1,1,2) 的不足样本', () => {
    expect(() => forecastTimeSeries({ id: 'arima-112-small', name: '差分样本不足', values: Array.from({ length: 11 }, (_, index) => index + 1), horizon: 1, method: 'arima', arimaOrder: { p: 1, d: 1, q: 2 } })).toThrow('ARIMA(1,1,2) 至少需要 12 个');
  });

  it('支持受限季节 ARIMA 并保留预测谱系与区间', () => {
    const seasonalValues = Array.from({ length: 24 }, (_, index) => 100 + (index % 4) * 12 + Math.floor(index / 4) * 3);
    const result = forecastTimeSeries({
      id: 'sarima-100-100-4',
      name: '季节 ARIMA 测试',
      values: seasonalValues,
      horizon: 4,
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 4 },
      confidenceLevel: 0.95,
    });
    expect(result.selectedMethod).toBe('seasonal-arima');
    expect(result.runId).toMatch(/^predictor-/);
    expect(result.modelHash).toMatch(/^fnv1a64:/);
    expect(result.forecasts).toHaveLength(4);
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.upper > point.value)).toBe(true);
    expect(result.forecasts[3].upper - result.forecasts[3].lower).toBeGreaterThanOrEqual(result.forecasts[0].upper - result.forecasts[0].lower);
  });

  it('支持季节差分 SARIMA(1,0,0)(1,1,0)[s] 并还原季节水平', () => {
    const seasonalDifferenceValues = Array.from({ length: 32 }, (_, index) => 100 + (index % 4) * 10 + Math.floor(index / 4) * 4);
    const result = forecastTimeSeries({
      id: 'sarima-seasonal-difference',
      name: '季节差分测试',
      values: seasonalDifferenceValues,
      horizon: 4,
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 1, seasonalQ: 0, seasonLength: 4, includeConstant: true },
    });
    expect(result.selectedMethod).toBe('seasonal-arima');
    expect(result.definition.seasonalArimaOrder?.seasonalD).toBe(1);
    expect(result.forecasts.map((point) => point.value)).toEqual([132, 142, 152, 162]);
    expect(result.forecasts.every((point) => point.lower < point.value && point.upper > point.value)).toBe(true);
  });

  it('支持一阶季节 MA SARIMA(1,0,0)(1,0,1)[s] 并保持确定性输出', () => {
    const seasonalValues = Array.from({ length: 32 }, (_, index) => 100 + (index % 4) * 10 + Math.floor(index / 4) * 4);
    const result = forecastTimeSeries({
      id: 'sarima-seasonal-ma',
      name: '季节 MA 测试',
      values: seasonalValues,
      horizon: 3,
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 4 },
    });
    expect(result.selectedMethod).toBe('seasonal-arima');
    expect(result.definition.seasonalArimaOrder?.seasonalQ).toBe(1);
    expect(result.forecasts).toHaveLength(3);
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.upper > point.value)).toBe(true);
  });

  it('拒绝季节 ARIMA 缺少阶数和周期不足，并支持通用季节阶数', () => {
    const seasonalValues = Array.from({ length: 12 }, (_, index) => 10 + (index % 4));
    expect(() => forecastTimeSeries({ id: 'sarima-missing', name: '缺少阶数', values: seasonalValues, horizon: 1, method: 'seasonal-arima' })).toThrow('必须指定季节性阶数');
    expect(() => forecastTimeSeries({ id: 'sarima-short', name: '周期不足', values: [1, 2, 3, 4, 5, 6], horizon: 1, method: 'seasonal-arima', seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 4 } })).toThrow('样本至少包含两个完整季节');
    expect(() => forecastTimeSeries({ id: 'sarima-seasonal-difference-short', name: '季节差分样本不足', values: Array.from({ length: 12 }, (_, index) => index), horizon: 1, method: 'seasonal-arima', seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 1, seasonalQ: 0, seasonLength: 6 } })).toThrow('季节差分后样本至少包含两个完整季节');

    const genericSeasonalValues = Array.from({ length: 40 }, (_, index) => 100 + (index % 4) * 10 + Math.floor(index / 4) * 3 + Math.sin(index / 3));
    const generic = forecastTimeSeries({ id: 'sarima-generic', name: '通用季节 ARIMA', values: genericSeasonalValues, horizon: 4, method: 'seasonal-arima', seasonalArimaOrder: { p: 2, d: 0, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 4 } });
    expect(generic.forecasts).toHaveLength(4);
    expect(generic.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.upper > point.value)).toBe(true);
  });
});

describe('多元线性回归预测', () => {
  it('保留回归期间标签并拒绝数量不一致的标签', () => {
    const first = [1, 2, 3, 4, 5, 6];
    const second = [2, 3, 2, 3, 2, 3];
    const dependent = first.map((value, index) => 10 + value * 2 + second[index]);
    const result = forecastMultipleLinearRegression({
      id: 'mlr-periods',
      name: '回归期间标签',
      dependent: { id: 'target', name: '目标', values: dependent },
      predictors: [{ id: 'first', name: '第一变量', values: first }, { id: 'second', name: '第二变量', values: second }],
      horizon: 2,
      source: { periodLabels: ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06'] },
    });
    expect(result.source.periodLabels).toEqual(['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06']);
    expect(() => forecastMultipleLinearRegression({
      id: 'mlr-periods-invalid',
      name: '无效回归期间标签',
      dependent: { id: 'target', name: '目标', values: dependent },
      predictors: [{ id: 'first', name: '第一变量', values: first }, { id: 'second', name: '第二变量', values: second }],
      horizon: 1,
      source: { periodLabels: ['2025-01'] },
    })).toThrow('回归期间标签必须与观测值一一对应');
  });

  it('恢复已知系数并使用明确的自变量未来值生成预测和区间', () => {
    const first = [1, 2, 3, 4, 5, 6, 7, 8];
    const second = [2, 0, 1, 3, 2, 5, 4, 1];
    const dependent = first.map((value, index) => 5 + 2 * value - 3 * second[index] + (index % 2 ? 0.2 : -0.2));
    const result = forecastMultipleLinearRegression({
      id: 'mlr-known',
      name: '已知系数回归',
      dependent: { id: 'target', name: '目标', values: dependent },
      predictors: [
        { id: 'first', name: '第一个自变量', values: first, futureValues: [9, 10] },
        { id: 'second', name: '第二个自变量', values: second, futureValues: [2, 4] },
      ],
      horizon: 2,
      confidenceLevel: 0.95,
    });

    expect(result.coefficients.map((item) => item.predictorId)).toEqual(['intercept', 'first', 'second']);
    expect(result.coefficients[0].value).toBeCloseTo(5, 0);
    expect(result.coefficients[1].value).toBeCloseTo(2, 1);
    expect(result.coefficients[2].value).toBeCloseTo(-3, 1);
    expect(result.metrics.observations).toBe(dependent.length);
    expect(result.degreesOfFreedom).toBe(5);
    expect(result.rSquared).toBeGreaterThan(0.99);
    expect(result.forecasts[0].value).toBeCloseTo(17, 0);
    expect(result.forecasts[1].value).toBeCloseTo(13, 0);
    expect(result.forecasts.every((point) => point.lower < point.value && point.upper > point.value)).toBe(true);
    expect(result.predictorForecasts.first.map((point) => point.value)).toEqual([9, 10]);
    expect(result.predictorMethods).toEqual({ first: { source: 'provided' }, second: { source: 'provided' } });
  });

  it('先自主预测独立变量，再计算依赖变量的未来值', () => {
    const predictor = [1, 2, 3, 4, 5, 6, 7, 8];
    const result = forecastMultipleLinearRegression({
      id: 'mlr-hypercast',
      name: '独立变量预测链路',
      dependent: { id: 'target', name: '目标', values: predictor.map((value) => 4 + 3 * value) },
      predictors: [{ id: 'driver', name: '驱动变量', values: predictor, method: 'linear-trend' }],
      horizon: 2,
    });

    expect(result.predictorForecasts.driver.map((point) => point.value)).toEqual([9, 10]);
    expect(result.predictorMethods.driver).toEqual({ source: 'forecast', selectedMethod: 'linear-trend' });
    expect(result.forecasts[0].value).toBeCloseTo(31, 12);
    expect(result.forecasts[1].value).toBeCloseTo(34, 12);
    expect(result.rSquared).toBeCloseTo(1, 12);
  });

  it('拒绝长度不一致、样本不足和完全共线的输入', () => {
    expect(() => forecastMultipleLinearRegression({
      id: 'bad-length',
      name: '长度错误',
      dependent: { id: 'target', name: '目标', values: [1, 2, 3, 4] },
      predictors: [{ id: 'driver', name: '驱动变量', values: [1, 2, 3], futureValues: [4] }],
      horizon: 1,
    })).toThrow('相同数量');
    expect(() => forecastMultipleLinearRegression({
      id: 'too-small',
      name: '样本不足',
      dependent: { id: 'target', name: '目标', values: [1, 2] },
      predictors: [{ id: 'driver', name: '驱动变量', values: [1, 2], futureValues: [3] }],
      horizon: 1,
    })).toThrow('至少需要 3 行');
    expect(() => forecastMultipleLinearRegression({
      id: 'singular',
      name: '完全共线',
      dependent: { id: 'target', name: '目标', values: [1, 2, 3, 4, 5] },
      predictors: [
        { id: 'first', name: '第一列', values: [1, 2, 3, 4, 5], futureValues: [6] },
        { id: 'second', name: '第二列', values: [2, 4, 6, 8, 10], futureValues: [12] },
      ],
      horizon: 1,
    })).toThrow('完全共线或数值奇异');
  });

  it('自由度为 1 的小样本仍生成有限且有序的 Student-t 回归区间', () => {
    const result = forecastMultipleLinearRegression({
      id: 'mlr-small-interval',
      name: '极小样本区间',
      dependent: { id: 'target', name: '目标', values: [3, 5, 8] },
      predictors: [{ id: 'driver', name: '驱动变量', values: [1, 2, 4], futureValues: [3] }],
      horizon: 1,
      confidenceLevel: 0.95,
    });
    const [point] = result.forecasts;
    expect(Number.isFinite(point.lower)).toBe(true);
    expect(Number.isFinite(point.value)).toBe(true);
    expect(Number.isFinite(point.upper)).toBe(true);
    expect(point.lower).toBeLessThan(point.value);
    expect(point.value).toBeLessThan(point.upper);
    expect(point.upper - point.lower).toBeGreaterThan(0);
  });
});
