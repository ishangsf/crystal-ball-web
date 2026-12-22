export const MAX_SIMULATION_TRIALS = 1_000_000;
export const MAX_RETAINED_SIMULATION_VALUES = 10_000_000;

export function assertSimulationBudget(trials: number, seriesCount: number): void {
  if (trials > MAX_SIMULATION_TRIALS) throw new Error(`仿真次数不能超过 ${MAX_SIMULATION_TRIALS.toLocaleString('zh-CN')}。`);
  if (trials * Math.max(1, seriesCount) > MAX_RETAINED_SIMULATION_VALUES) throw new Error('仿真试验数与变量数的乘积超过 10,000,000 个保留数值的资源上限。');
}
