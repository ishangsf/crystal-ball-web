import { describe, expect, it } from 'vitest';
import { getRunResultDiagnostic } from '../src/App';

describe('结果图运行门禁', () => {
  it('计算错误数大于零时返回中文错误诊断', () => {
    const 诊断 = getRunResultDiagnostic({
      calculationErrors: 2,
      completedTrials: 10,
      requestedTrials: 10,
    });

    expect(诊断).toBe('当前运行出现 2 个计算错误，不能展示数值图形。请在控制面板中重置后重新启动计算。');
  });

  it('完成试验数不足时返回中文未完成诊断', () => {
    const 诊断 = getRunResultDiagnostic({
      calculationErrors: 0,
      completedTrials: 8,
      requestedTrials: 10,
    });

    expect(诊断).toBe('当前运行仅完成 8 / 10 次试验，不能展示数值图形。请在控制面板中继续运行，或重置后重新启动计算。');
  });

  it('完整且零错误的运行不返回诊断', () => {
    const 诊断 = getRunResultDiagnostic({
      calculationErrors: 0,
      completedTrials: 10,
      requestedTrials: 10,
    });

    expect(诊断).toBeUndefined();
  });

  it('零错误且完成数恰好等于请求数的边界不被误拦截', () => {
    const 诊断 = getRunResultDiagnostic({
      calculationErrors: 0,
      completedTrials: 0,
      requestedTrials: 0,
    });

    expect(诊断).toBeUndefined();
  });
});
