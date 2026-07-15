import request from './request'
import type { OptimizerConfig, Model } from '@/types'

/** 启动优化 */
export function startOptimization(projectId: string, model: Model, config: OptimizerConfig): Promise<{ task_id: string }> {
  return request.post('/optimize', { project_id: projectId, model, config })
}
