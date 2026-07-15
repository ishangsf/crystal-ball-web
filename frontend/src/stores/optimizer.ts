import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { startOptimization as startOptApi } from '@/api/optimizer'
import { getTaskStatus, getTaskResult, cancelTask } from '@/api/simulation'
import { useModelStore } from './model'
import type { OptimizerConfig, OptimizationResult, TaskStatus } from '@/types'

export const useOptimizerStore = defineStore('optimizer', () => {
  const config = ref<OptimizerConfig>({
    method: 'optquest',
    objective: {
      type: 'maximize',
      forecast_id: ''
    },
    decision_variables: [],
    constraints: [],
    max_time: 300,
    max_trials: 1000,
    auto_stop: true
  })

  const currentResult = ref<OptimizationResult | null>(null)
  const taskStatus = ref<TaskStatus | null>(null)
  const isRunning = computed(() => taskStatus.value?.status === 'running' || taskStatus.value?.status === 'pending')

  let pollingTimer: ReturnType<typeof setInterval> | null = null

  /** 启动优化 */
  async function startOptimization(projectId: string) {
    const modelStore = useModelStore()
    const result = await startOptApi(projectId, modelStore.currentModel, config.value)
    taskStatus.value = { id: result.task_id, type: 'optimization', status: 'pending', progress: 0 } as TaskStatus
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
          currentResult.value = await getTaskResult(taskId) as unknown as OptimizationResult
        } else if (taskStatus.value.status === 'failed' || taskStatus.value.status === 'cancelled') {
          stopPolling()
        }
      } catch {
        stopPolling()
      }
    }, 1000)
  }

  /** 取消优化 */
  async function cancelOptimization() {
    if (taskStatus.value?.id) {
      await cancelTask(taskStatus.value.id)
    }
    stopPolling()
    taskStatus.value = null
  }

  function stopPolling() {
    if (pollingTimer) {
      clearInterval(pollingTimer)
      pollingTimer = null
    }
  }

  return {
    config,
    currentResult,
    taskStatus,
    isRunning,
    startOptimization,
    cancelOptimization
  }
})
