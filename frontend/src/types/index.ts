/** 分布类型 */
export type DistributionType =
  | 'normal'
  | 'lognormal'
  | 'uniform'
  | 'triangular'
  | 'beta'
  | 'betaPert'
  | 'gamma'
  | 'weibull'
  | 'exponential'
  | 'poisson'
  | 'binomial'
  | 'discrete'
  | 'custom'

/** 分布定义 */
export interface Distribution {
  type: DistributionType
  params: Record<string, number>
}

/** 假设变量 */
export interface Assumption {
  id: string
  cell_ref: string
  name: string
  distribution: Distribution
}

/** 预测变量 */
export interface Forecast {
  id: string
  cell_ref: string
  name: string
  formula: string
}

/** 相关性定义 */
export interface Correlation {
  assumption1_id: string
  assumption2_id: string
  coefficient: number
}

/** 模型 */
export interface Model {
  assumptions: Assumption[]
  forecasts: Forecast[]
  correlations: Correlation[]
  spreadsheet_data: Record<string, unknown>
}

/** 模拟配置 */
export interface SimulationConfig {
  iterations: number
  seed?: number
  sampling_method: 'monte_carlo' | 'latin_hypercube'
  precision_control: boolean
  sensitivity_analysis: boolean
  correlation_enabled: boolean
  collect_all_data: boolean
}

/** 预测统计 */
export interface ForecastStatistics {
  mean: number
  median: number
  std: number
  variance: number
  skewness: number
  kurtosis: number
  min: number
  max: number
  range: number
  mode: number
  percentiles?: Record<string, number>
}

/** 直方图数据 */
export interface HistogramData {
  bins: number[]
  counts: number[]
}

/** 单个预测结果 */
export interface ForecastResult {
  forecast_id: string
  forecast_name: string
  statistics: ForecastStatistics
  histogram: HistogramData
  values?: number[]
}

/** 灵敏度分析结果 */
export interface SensitivityResult {
  forecast_name: string
  rank_correlations: Array<{
    assumption_name: string
    coefficient: number
    rank: number
  }>
  contribution_to_variance: Array<{
    assumption_name: string
    contribution: number
  }>
}

/** 模拟结果 */
export interface SimulationResult {
  config: SimulationConfig
  forecast_results: ForecastResult[]
  sensitivity?: SensitivityResult[]
  elapsed_time: number
  convergence?: boolean
  error_message?: string
}

/** 优化目标 */
export interface Objective {
  type: 'maximize' | 'minimize'
  forecast_id: string
  target_value?: number
}

/** 决策变量 */
export interface DecisionVariable {
  assumption_id: string
  lower_bound: number
  upper_bound: number
  step?: number
}

/** 约束条件 */
export interface Constraint {
  type: 'forecast_statistic' | 'percentile'
  forecast_id: string
  statistic?: string
  percentile?: number
  operator: '<=' | '>=' | '=='
  value: number
}

/** 需求定义 */
export interface Requirement {
  forecast_id: string
  statistic: string
  operator: '<=' | '>=' | '=='
  value: number
  confidence_level: number
}

/** 优化器配置 */
export interface OptimizerConfig {
  method: 'optquest' | 'linear' | 'genetic'
  objective: Objective
  decision_variables: DecisionVariable[]
  constraints: Constraint[]
  requirements?: Requirement[]
  max_time?: number
  max_trials?: number
  auto_stop?: boolean
}

/** 优化结果 */
export interface OptimizationResult {
  optimal_solution: Array<{
    assumption_id: string
    value: number
  }>
  objective_value: number
  iterations: number
  elapsed_time: number
  feasible: boolean
}

/** 项目 */
export interface Project {
  id: string
  name: string
  description: string
  created_at: string
  updated_at: string
}

/** 任务状态 */
export interface TaskStatus {
  id: string
  type: 'simulation' | 'optimization' | 'sensitivity' | 'bootstrap'
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'
  progress: number
  result?: SimulationResult | OptimizationResult | SensitivityResult[]
  error?: string
}

/** 统一 API 响应 */
export interface ApiResponse<T = unknown> {
  code: number
  message: string
  data: T
}
