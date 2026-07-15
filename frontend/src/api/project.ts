import request from './request'
import type { Project, Model, SimulationResult, SimulationConfig, TaskStatus } from '@/types'

interface CreateProjectParams {
  name: string
  description?: string
}

interface UpdateProjectParams {
  name?: string
  description?: string
}

interface ScenarioParams {
  name: string
  model: Model
  config?: SimulationConfig
}

/** 获取项目列表 */
export function listProjects(): Promise<Project[]> {
  return request.get('/projects').then((res: any) => {
    // 后端返回分页结构 {items, total, page, page_size}，提取 items
    if (res && Array.isArray(res.items)) {
      return res.items as Project[]
    }
    // 兼容直接返回数组的情况
    if (Array.isArray(res)) {
      return res as Project[]
    }
    return []
  })
}

/** 创建项目 */
export function createProject(params: CreateProjectParams): Promise<Project> {
  return request.post('/projects', params)
}

/** 获取项目详情 */
export function getProject(id: string): Promise<Project> {
  return request.get(`/projects/${id}`)
}

/** 更新项目 */
export function updateProject(id: string, params: UpdateProjectParams): Promise<Project> {
  return request.put(`/projects/${id}`, params)
}

/** 删除项目 */
export function deleteProject(id: string): Promise<void> {
  return request.delete(`/projects/${id}`)
}

/** 获取场景列表 */
export function listScenarios(projectId: string): Promise<ScenarioParams[]> {
  return request.get(`/projects/${projectId}/scenarios`)
}

/** 保存场景 */
export function saveScenario(projectId: string, params: ScenarioParams): Promise<void> {
  return request.post(`/projects/${projectId}/scenarios`, params)
}

/** 删除场景 */
export function deleteScenario(projectId: string, scenarioId: string): Promise<void> {
  return request.delete(`/projects/${projectId}/scenarios/${scenarioId}`)
}

/** 获取模拟历史列表 */
export function listSimulations(projectId: string): Promise<Array<TaskStatus & { result: SimulationResult }>> {
  return request.get(`/projects/${projectId}/simulations`)
}
