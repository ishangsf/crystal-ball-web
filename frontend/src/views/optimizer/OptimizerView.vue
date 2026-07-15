<template>
  <div class="optimizer-view">
    <!-- 目标定义 -->
    <el-card shadow="never" class="section-card">
      <template #header><span class="section-title">优化目标</span></template>
      <el-form label-width="100px" label-position="right">
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="目标预测">
              <el-select v-model="optStore.config.objective.forecast_id" placeholder="选择预测" style="width: 100%">
                <el-option
                  v-for="f in modelStore.currentModel.forecasts"
                  :key="f.id"
                  :label="f.name"
                  :value="f.id"
                />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="方向">
              <el-select v-model="optStore.config.objective.type" style="width: 100%">
                <el-option label="最大化" value="maximize" />
                <el-option label="最小化" value="minimize" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="目标值">
              <el-input-number
                v-model="optStore.config.objective.target_value"
                :step="0.1"
                style="width: 100%"
                placeholder="可选"
              />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
    </el-card>

    <!-- 决策变量 -->
    <el-card shadow="never" class="section-card">
      <template #header>
        <div class="card-header-flex">
          <span class="section-title">决策变量</span>
          <el-button text type="primary" :icon="Plus" @click="addDecisionVariable">添加</el-button>
        </div>
      </template>
      <el-table :data="optStore.config.decision_variables" border size="small">
        <el-table-column label="关联假设" min-width="160">
          <template #default="{ row }">
            <el-select v-model="row.assumption_id" size="small" style="width: 100%">
              <el-option v-for="a in modelStore.currentModel.assumptions" :key="a.id" :label="a.name" :value="a.id" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="下限" width="140">
          <template #default="{ row }">
            <el-input-number v-model="row.lower_bound" size="small" :step="0.1" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column label="上限" width="140">
          <template #default="{ row }">
            <el-input-number v-model="row.upper_bound" size="small" :step="0.1" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column label="步长" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.step" size="small" :step="0.1" :min="0" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" align="center">
          <template #default="{ $index }">
            <el-button text type="danger" :icon="Delete" @click="optStore.config.decision_variables.splice($index, 1)" />
          </template>
        </el-table-column>
        <template #empty><el-empty description="暂无决策变量" :image-size="40" /></template>
      </el-table>
    </el-card>

    <!-- 约束条件 -->
    <el-card shadow="never" class="section-card">
      <template #header>
        <div class="card-header-flex">
          <span class="section-title">约束条件</span>
          <el-button text type="primary" :icon="Plus" @click="addConstraint">添加</el-button>
        </div>
      </template>
      <el-table :data="optStore.config.constraints" border size="small">
        <el-table-column label="类型" width="140">
          <template #default="{ row }">
            <el-select v-model="row.type" size="small" style="width: 100%">
              <el-option label="预测统计量" value="forecast_statistic" />
              <el-option label="百分位" value="percentile" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="预测" min-width="140">
          <template #default="{ row }">
            <el-select v-model="row.forecast_id" size="small" style="width: 100%">
              <el-option v-for="f in modelStore.currentModel.forecasts" :key="f.id" :label="f.name" :value="f.id" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="统计量/百分位" width="140">
          <template #default="{ row }">
            <el-input v-if="row.type === 'forecast_statistic'" v-model="row.statistic" size="small" placeholder="如 mean" />
            <el-input-number v-else v-model="row.percentile" size="small" :min="0" :max="100" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column label="运算符" width="100">
          <template #default="{ row }">
            <el-select v-model="row.operator" size="small" style="width: 100%">
              <el-option label="<=" value="<=" />
              <el-option label=">=" value=">=" />
              <el-option label="=" value="==" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="阈值" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.value" size="small" :step="0.1" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" align="center">
          <template #default="{ $index }">
            <el-button text type="danger" :icon="Delete" @click="optStore.config.constraints.splice($index, 1)" />
          </template>
        </el-table-column>
        <template #empty><el-empty description="暂无约束条件" :image-size="40" /></template>
      </el-table>
    </el-card>

    <!-- 需求列表 -->
    <el-card shadow="never" class="section-card">
      <template #header>
        <div class="card-header-flex">
          <span class="section-title">需求定义</span>
          <el-button text type="primary" :icon="Plus" @click="addRequirement">添加</el-button>
        </div>
      </template>
      <el-table :data="optStore.config.requirements" border size="small">
        <el-table-column label="预测" min-width="140">
          <template #default="{ row }">
            <el-select v-model="row.forecast_id" size="small" style="width: 100%">
              <el-option v-for="f in modelStore.currentModel.forecasts" :key="f.id" :label="f.name" :value="f.id" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="统计量" width="120">
          <template #default="{ row }">
            <el-input v-model="row.statistic" size="small" placeholder="如 mean" />
          </template>
        </el-table-column>
        <el-table-column label="运算符" width="100">
          <template #default="{ row }">
            <el-select v-model="row.operator" size="small" style="width: 100%">
              <el-option label="<=" value="<=" />
              <el-option label=">=" value=">=" />
              <el-option label="=" value="==" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="阈值" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.value" size="small" :step="0.1" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column label="置信水平" width="120">
          <template #default="{ row }">
            <el-input-number v-model="row.confidence_level" size="small" :min="0" :max="1" :step="0.05" style="width: 100%" />
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" align="center">
          <template #default="{ $index }">
            <el-button text type="danger" :icon="Delete" @click="optStore.config.requirements?.splice($index, 1)" />
          </template>
        </el-table-column>
        <template #empty><el-empty description="暂无需求" :image-size="40" /></template>
      </el-table>
    </el-card>

    <!-- 优化参数 -->
    <el-card shadow="never" class="section-card">
      <template #header><span class="section-title">优化参数</span></template>
      <el-form label-width="120px">
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="优化方法">
              <el-select v-model="optStore.config.method" style="width: 100%">
                <el-option label="OptQuest" value="optquest" />
                <el-option label="线性规划" value="linear" />
                <el-option label="遗传算法" value="genetic" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="最大迭代次数">
              <el-input-number v-model="optStore.config.max_trials" :min="1" :step="100" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="最大时间(秒)">
              <el-input-number v-model="optStore.config.max_time" :min="1" :step="10" style="width: 100%" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item>
          <el-switch v-model="optStore.config.auto_stop" active-text="自动停止" />
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 运行控制 -->
    <el-card shadow="never" class="section-card">
      <div class="run-bar">
        <el-button
          type="primary"
          size="large"
          :icon="VideoPlay"
          :loading="optStore.isRunning"
          @click="handleStart"
        >
          开始优化
        </el-button>
        <el-button
          v-if="optStore.isRunning"
          type="danger"
          size="large"
          :icon="VideoPause"
          @click="handleCancel"
        >
          取消优化
        </el-button>
      </div>

      <!-- 进度 -->
      <template v-if="optStore.taskStatus">
        <el-progress
          :percentage="optStore.taskStatus.progress"
          :status="optStore.taskStatus.status === 'completed' ? 'success' : optStore.taskStatus.status === 'failed' ? 'exception' : undefined"
          :stroke-width="16"
          :text-inside="true"
          style="margin-top: 16px"
        />
        <div class="progress-label">
          状态: {{ statusLabel }} |
          <span v-if="optStore.taskStatus.error" class="error-text">{{ optStore.taskStatus.error }}</span>
        </div>
      </template>
    </el-card>

    <!-- 收敛图 + 最优解 -->
    <el-row :gutter="16" v-if="optStore.currentResult">
      <el-col :span="14">
        <el-card shadow="never">
          <template #header><span class="section-title">收敛图</span></template>
          <BaseChart :option="convergenceChartOption" :height="300" />
        </el-card>
      </el-col>
      <el-col :span="10">
        <el-card shadow="never">
          <template #header><span class="section-title">最优解</span></template>
          <el-descriptions :column="1" border>
            <el-descriptions-item label="目标值">{{ optStore.currentResult.objective_value.toFixed(4) }}</el-descriptions-item>
            <el-descriptions-item label="迭代次数">{{ optStore.currentResult.iterations }}</el-descriptions-item>
            <el-descriptions-item label="耗时">{{ (optStore.currentResult.elapsed_time / 1000).toFixed(2) }} 秒</el-descriptions-item>
            <el-descriptions-item label="是否可行">
              <el-tag :type="optStore.currentResult.feasible ? 'success' : 'danger'">
                {{ optStore.currentResult.feasible ? '可行' : '不可行' }}
              </el-tag>
            </el-descriptions-item>
          </el-descriptions>

          <el-table :data="optStore.currentResult.optimal_solution" border size="small" style="margin-top: 12px">
            <el-table-column label="决策变量">
              <template #default="{ row }">
                {{ getAssumptionName(row.assumption_id) }}
              </template>
            </el-table-column>
            <el-table-column label="最优值" prop="value">
              <template #default="{ row }">{{ row.value.toFixed(4) }}</template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useOptimizerStore } from '@/stores/optimizer'
import { useModelStore } from '@/stores/model'
import { useProjectStore } from '@/stores/project'
import BaseChart from '@/components/charts/BaseChart.vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Delete, VideoPlay, VideoPause } from '@element-plus/icons-vue'
/** 图表选项类型 */
type ChartOption = Record<string, any>

const router = useRouter()
const optStore = useOptimizerStore()
const modelStore = useModelStore()
const projectStore = useProjectStore()

/** 收敛图模拟数据 */
const convergenceData = ref<{ iteration: number; value: number }[]>([])

/** 添加决策变量 */
function addDecisionVariable() {
  optStore.config.decision_variables.push({
    assumption_id: modelStore.currentModel.assumptions[0]?.id || '',
    lower_bound: 0,
    upper_bound: 100,
    step: 1
  })
}

/** 添加约束 */
function addConstraint() {
  optStore.config.constraints.push({
    type: 'forecast_statistic',
    forecast_id: modelStore.currentModel.forecasts[0]?.id || '',
    statistic: 'mean',
    operator: '<=',
    value: 0
  })
}

/** 添加需求 */
function addRequirement() {
  if (!optStore.config.requirements) optStore.config.requirements = []
  optStore.config.requirements.push({
    forecast_id: modelStore.currentModel.forecasts[0]?.id || '',
    statistic: 'mean',
    operator: '>=',
    value: 0,
    confidence_level: 0.95
  })
}

/** 状态标签 */
const statusLabel = computed(() => {
  const map: Record<string, string> = {
    pending: '等待中', running: '运行中', completed: '已完成', failed: '失败', cancelled: '已取消'
  }
  return map[optStore.taskStatus?.status || ''] || '未知'
})

/** 获取假设名称 */
function getAssumptionName(id: string): string {
  return modelStore.currentModel.assumptions.find((a) => a.id === id)?.name || id
}

/** 开始优化 */
async function handleStart() {
  if (!projectStore.currentProject) {
    ElMessage.warning('请先选择项目')
    router.push('/projects')
    return
  }
  // 生成模拟收敛数据
  convergenceData.value = Array.from({ length: 50 }, (_, i) => ({
    iteration: i + 1,
    value: 100 * Math.exp(-i / 15) + Math.random() * 5
  }))
  try {
    await optStore.startOptimization(projectStore.currentProject.id)
    ElMessage.success('优化已启动')
  } catch {
    ElMessage.error('启动优化失败')
  }
}

/** 取消优化 */
async function handleCancel() {
  try {
    await ElMessageBox.confirm('确定要取消当前优化吗？', '取消确认', { type: 'warning' })
    await optStore.cancelOptimization()
    ElMessage.info('优化已取消')
  } catch { /* 用户取消 */ }
}

/** 收敛图配置 */
const convergenceChartOption = computed<ChartOption>(() => {
  if (!convergenceData.value.length && !optStore.currentResult) return {}
  const data = convergenceData.value.length
    ? convergenceData.value
    : [{ iteration: 1, value: 0 }]

  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 50, right: 20, top: 20, bottom: 40 },
    xAxis: { type: 'value', name: '迭代' },
    yAxis: { type: 'value', name: '目标值' },
    series: [{
      type: 'line',
      data: data.map((d) => [d.iteration, d.value]),
      smooth: true,
      symbol: 'none',
      lineStyle: { color: '#409eff', width: 2 },
      areaStyle: { color: 'rgba(64, 158, 255, 0.1)' }
    }]
  }
})
</script>

<style lang="scss" scoped>
.optimizer-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.section-card {
  border-radius: 8px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
}

.card-header-flex {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.run-bar {
  display: flex;
  gap: 12px;
}

.progress-label {
  margin-top: 8px;
  font-size: 13px;
  color: #606266;

  .error-text {
    color: #f56c6c;
  }
}
</style>
