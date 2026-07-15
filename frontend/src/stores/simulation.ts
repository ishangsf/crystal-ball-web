import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { startSimulation as startSimApi, getTaskStatus, getTaskResult, cancelTask } from '@/api/simulation'
import { useModelStore } from './model'
import type { SimulationConfig, SimulationResult, TaskStatus } from '@/types'

export const useSimulationStore = defineStore('simulation', () => {
  const config = ref<SimulationConfig>({
    iterations: 10000,
    sampling_method: 'latin_hypercube',
    precision_control: true,
    sensitivity_analysis: true,
    correlation_enabled: true,
    collect_all_data: false
  })

  const currentResult = ref<SimulationResult | null>(null)
  const taskStatus = ref<TaskStatus | null>(null)
  const isRunning = computed(() => taskStatus.value?.status === 'running' || taskStatus.value?.status === 'pending')

  let pollingTimer: ReturnType<typeof setInterval> | null = null

  /** 启动模拟 */
  async function startSimulation(projectId: string) {
    const modelStore = useModelStore()
    const result = await startSimApi(projectId, modelStore.currentModel, config.value)
    taskStatus.value = { id: result.task_id, type: 'simulation', status: 'pending', progress: 0 } as TaskStatus
    if (result.task_id) {
      pollTaskStatus(result.task_id)
    }
    return taskStatus.value
  }

  /** 轮询任务状态 */
  function pollTaskStatus(taskId: string) {
    stopPolling()

    pollingTimer = setInterval(async () => {
      try {
        taskStatus.value = await getTaskStatus(taskId)

        if (taskStatus.value.status === 'completed') {
          stopPolling()
          const result = await getTaskResult(taskId)
          currentResult.value = result
        } else if (taskStatus.value.status === 'failed' || taskStatus.value.status === 'cancelled') {
          stopPolling()
        }
      } catch {
        stopPolling()
      }
    }, 1000)
  }

  /** 取消模拟 */
  async function cancelSimulation() {
    if (taskStatus.value?.id) {
      await cancelTask(taskStatus.value.id)
    }
    stopPolling()
    taskStatus.value = null
  }

  /** 停止轮询 */
  function stopPolling() {
    if (pollingTimer) {
      clearInterval(pollingTimer)
      pollingTimer = null
    }
  }

  /** 直接设置结果（用于从历史加载） */
  function setResult(result: SimulationResult | null) {
    currentResult.value = result
  }

  return {
    config,
    currentResult,
    taskStatus,
    isRunning,
    startSimulation,
    pollTaskStatus,
    cancelSimulation,
    setResult
  }
})
