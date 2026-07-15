<template>
  <div class="simulation-view">
    <!-- 模拟配置区 -->
    <el-card shadow="never" class="config-card">
      <template #header>
        <span class="card-title">模拟配置</span>
      </template>

      <el-form :model="simStore.config" label-width="120px" label-position="right">
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="试验次数">
              <el-input-number
                v-model="simStore.config.iterations"
                :min="100"
                :max="1000000"
                :step="1000"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="随机种子">
              <el-input-number
                v-model="simStore.config.seed"
                :min="0"
                controls-position="right"
                style="width: 100%"
                placeholder="留空为随机"
              />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="抽样方法">
              <el-select v-model="simStore.config.sampling_method" style="width: 100%">
                <el-option label="蒙特卡洛" value="monte_carlo" />
                <el-option label="拉丁超立方" value="latin_hypercube" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="20">
          <el-col :span="6">
            <el-form-item label="精度控制">
              <el-switch v-model="simStore.config.precision_control" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="敏感度分析">
              <el-switch v-model="simStore.config.sensitivity_analysis" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="相关性">
              <el-switch v-model="simStore.config.correlation_enabled" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="收集全量数据">
              <el-switch v-model="simStore.config.collect_all_data" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item>
          <el-button
            type="primary"
            size="large"
            :icon="VideoPlay"
            :loading="simStore.isRunning"
            @click="handleStart"
          >
            运行模拟
          </el-button>
          <el-button
            v-if="simStore.isRunning"
            type="danger"
            size="large"
            :icon="VideoPause"
            @click="handleCancel"
          >
            取消模拟
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 进度区 -->
    <el-card shadow="never" class="progress-card" v-if="simStore.taskStatus">
      <template #header>
        <div class="card-header-with-status">
          <span class="card-title">运行状态</span>
          <el-tag :type="statusTagType" size="small">{{ statusLabel }}</el-tag>
        </div>
      </template>

      <el-progress
        :percentage="simStore.taskStatus.progress"
        :status="progressStatus"
        :stroke-width="20"
        :text-inside="true"
      />

      <div class="progress-info">
        <span>已完成: {{ Math.round(simStore.taskStatus.progress / 100 * simStore.config.iterations) }} / {{ simStore.config.iterations }}</span>
        <span v-if="simStore.taskStatus.error" class="error-text">{{ simStore.taskStatus.error }}</span>
      </div>
    </el-card>

    <!-- 完成后跳转 -->
    <el-card v-if="simStore.currentResult" shadow="never" class="result-card">
      <template #header>
        <span class="card-title">模拟结果</span>
      </template>

      <el-alert type="success" :closable="false" show-icon>
        模拟完成！耗时 {{ (simStore.currentResult.elapsed_time / 1000).toFixed(2) }} 秒，
        共 {{ simStore.currentResult.forecast_results.length }} 个预测结果。
      </el-alert>

      <div class="result-actions">
        <el-button type="primary" :icon="DataAnalysis" @click="router.push('/analytics')">
          查看分析结果
        </el-button>
      </div>
    </el-card>

    <!-- 无项目提示 -->
    <el-card v-if="!projectStore.currentProject" shadow="never">
      <el-empty description="请先选择一个项目">
        <el-button type="primary" @click="router.push('/projects')">选择项目</el-button>
      </el-empty>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useSimulationStore } from '@/stores/simulation'
import { useProjectStore } from '@/stores/project'
import { ElMessage, ElMessageBox } from 'element-plus'
import { VideoPlay, VideoPause, DataAnalysis } from '@element-plus/icons-vue'

const router = useRouter()
const simStore = useSimulationStore()
const projectStore = useProjectStore()

/** 状态标签类型 */
const statusTagType = computed(() => {
  const map: Record<string, string> = {
    pending: 'info',
    running: 'warning',
    completed: 'success',
    failed: 'danger',
    cancelled: 'info'
  }
  return map[simStore.taskStatus?.status || ''] || 'info'
})

/** 状态文字 */
const statusLabel = computed(() => {
  const map: Record<string, string> = {
    pending: '等待中',
    running: '运行中',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消'
  }
  return map[simStore.taskStatus?.status || ''] || '未知'
})

/** 进度条状态 */
const progressStatus = computed(() => {
  if (!simStore.taskStatus) return ''
  if (simStore.taskStatus.status === 'completed') return 'success'
  if (simStore.taskStatus.status === 'failed') return 'exception'
  return undefined
})

/** 启动模拟 */
async function handleStart() {
  if (!projectStore.currentProject) {
    ElMessage.warning('请先选择项目')
    router.push('/projects')
    return
  }
  try {
    await simStore.startSimulation(projectStore.currentProject.id)
    ElMessage.success('模拟已启动')
  } catch {
    ElMessage.error('启动模拟失败')
  }
}

/** 取消模拟 */
async function handleCancel() {
  try {
    await ElMessageBox.confirm('确定要取消当前模拟吗？', '取消确认', {
      type: 'warning'
    })
    await simStore.cancelSimulation()
    ElMessage.info('模拟已取消')
  } catch {
    // 用户取消操作
  }
}
</script>

<style lang="scss" scoped>
.simulation-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 1000px;
}

.config-card,
.progress-card,
.result-card {
  border-radius: 8px;
}

.card-title {
  font-size: 16px;
  font-weight: 600;
}

.card-header-with-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.progress-info {
  display: flex;
  justify-content: space-between;
  margin-top: 12px;
  font-size: 14px;
  color: #606266;

  .error-text {
    color: #f56c6c;
  }
}

.result-actions {
  margin-top: 16px;
}
</style>
