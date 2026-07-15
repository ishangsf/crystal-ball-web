import request from './request'
import type { SensitivityResult, TaskStatus, ForecastResult } from '@/types'

/** 灵敏度分析 */
export function analyzeSensitivity(projectId: number): Promise<SensitivityResult[]> {
  return request.post(`/projects/${projectId}/analysis/sensitivity`)
}

/** Tornado 图分析 */
export function analyzeTornado(projectId: number): Promise<SensitivityResult[]> {
  return request.post(`/projects/${projectId}/analysis/tornado`)
}

/** 运行 2D 模拟 */
export function run2dSimulation(
  projectId: number,
  params: { assumption_id_1: string; assumption_id_2: string; iterations: number }
): Promise<TaskStatus> {
  return request.post(`/projects/${projectId}/analysis/2d-simulation`, params)
}

/** 运行 Bootstrap 分析 */
export function runBootstrap(
  projectId: number,
  params: { forecast_id: string; sample_size: number; resamples: number }
): Promise<ForecastResult> {
  return request.post(`/projects/${projectId}/analysis/bootstrap`, params)
}
