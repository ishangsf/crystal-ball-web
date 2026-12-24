import { describe, expect, it, vi } from 'vitest';
import { analyzeDecisionTable, analyzeDecisionTableAsync, type DecisionTableDefinition } from '../src/engine/decisionTable';

const definition: DecisionTableDefinition = {
  id: 'incremental', name: '增量决策表', targetForecastId: 'f',
  variables: [{ id: 'x', name: 'X', values: [1, 2, 3] }, { id: 'y', name: 'Y', values: [4, 5] }],
};

describe('决策表可取消逐组计算', () => {
  it('与同步计算保持逐行一致，进度覆盖首尾', async () => {
    const progress: number[] = [];
    const evaluate = ({ x, y }: Record<string, number>) => ({ f: x * y });
    const run = await analyzeDecisionTableAsync(definition, evaluate, { onProgress: (p) => { progress.push(p.completedCombinations); } });
    expect(run.cancelled).toBe(false);
    expect(run.result).toEqual(analyzeDecisionTable(definition, evaluate));
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(6);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it.each([0, 2, 6])('在第 %s 组边界取消，无部分结果', async (stop) => {
    let completed = 0;
    const evaluate = vi.fn(({ x, y }: Record<string, number>) => ({ f: x + y }));
    const run = await analyzeDecisionTableAsync(definition, evaluate, {
      onProgress: (p) => { completed = p.completedCombinations; }, shouldCancel: () => completed >= stop,
    });
    expect(run).toEqual({ cancelled: true });
    expect(evaluate).toHaveBeenCalledTimes(stop);
  });

  it('公式错误和进度回调失败不能变成成功', async () => {
    await expect(analyzeDecisionTableAsync(definition, () => { throw new Error('公式除零'); })).rejects.toThrow('公式除零');
    await expect(analyzeDecisionTableAsync(definition, () => ({ f: 1 }), { onProgress: () => { throw new Error('进度写入失败'); } })).rejects.toThrow('进度写入失败');
  });
});
