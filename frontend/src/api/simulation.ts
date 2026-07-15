import request from './request'
import type { SimulationConfig, SimulationResult, TaskStatus, Model } from '@/types'

/** 启动模拟 */
export function startSimulation(projectId: string, model: Model, config: SimulationConfig): Promise<{ task_id: string }> {
  return request.post('/simulate', { project_id: projectId, model, config })
}

/** 获取任务状态 */
export function getTaskStatus(taskId: string): Promise<TaskStatus> {
  return request.get(`/tasks/${taskId}`)
}

/** 获取任务结果 */
export function getTaskResult(taskId: string): Promise<SimulationResult> {
  return request.get(`/tasks/${taskId}/result`)
}

/** 取消任务 */
export function cancelTask(taskId: string): Promise<void> {
  return request.post(`/tasks/${taskId}/cancel`)
}

/** 通过 SSE 流式获取任务进度 */
export function streamTaskProgress(
  taskId: string,
  onProgress: (data: { progress: number; status: string }) => void,
  onError: (error: Event) => void
): EventSource {
  const token = localStorage.getItem('token')
  const url = `/api/v1/tasks/${taskId}/stream?token=${token}`
  const eventSource = new EventSource(url)

  eventSource.onmessage = (event) => {
    const data = JSON.parse(event.data)
    onProgress(data)
  }

  eventSource.onerror = (event) => {
    onError(event)
    eventSource.close()
  }

  return eventSource
}
