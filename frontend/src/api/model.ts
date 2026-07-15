import request from './request'
import type { Model } from '@/types'

interface ValidationResult {
  valid: boolean
  errors: string[]
  warnings: string[]
}

/** 获取模型 */
export function getModel(projectId: string): Promise<Model> {
  return request.get(`/projects/${projectId}/model`)
}

/** 保存模型 */
export function saveModel(projectId: string, model: Model): Promise<Model> {
  return request.put(`/projects/${projectId}/model`, model)
}

/** 验证模型 */
export function validateModel(projectId: string, model: Model): Promise<ValidationResult> {
  return request.post(`/projects/${projectId}/model/validate`, model)
}
