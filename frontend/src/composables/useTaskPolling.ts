import { ref, onUnmounted } from 'vue'
import { getTaskStatus, cancelTask } from '@/api/simulation'
import type { TaskStatus } from '@/types'

/**
 * 任务轮询 composable
 * 用于模拟/优化等长时间运行任务的进度跟踪
 */
export function useTaskPolling() {
  const status = ref<TaskStatus | null>(null)
  const polling = ref(false)
  const error = ref<string | null>(null)

  let timer: ReturnType<typeof setInterval> | null = null

  /** 开始轮询任务状态 */
  function pollTask(taskId: string, interval = 1000) {
    stopPolling()
    polling.value = true
    error.value = null

    timer = setInterval(async () => {
      try {
        status.value = await getTaskStatus(taskId)
        polling.value = status.value.status === 'running' || status.value.status === 'pending'

        if (!polling.value) {
          stopPolling()
        }
      } catch (e: any) {
        error.value = e.message || '轮询失败'
        stopPolling()
      }
    }, interval)
  }

  /** 停止轮询 */
  function stopPolling() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    polling.value = false
  }

  /** 取消任务 */
  async function cancel(taskId: string) {
    try {
      await cancelTask(taskId)
      stopPolling()
      if (status.value) {
        status.value.status = 'cancelled'
      }
    } catch (e: any) {
      error.value = e.message || '取消失败'
    }
  }

  // 组件卸载时自动停止轮询
  onUnmounted(() => {
    stopPolling()
  })

  return {
    status,
    polling,
    error,
    pollTask,
    stopPolling,
    cancel
  }
}
