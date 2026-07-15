<template>
  <div class="simulation-2d-view">
    <!-- 假设分类区 -->
    <el-card shadow="never" class="section-card">
      <template #header><span class="section-title">假设变量分类</span></template>

      <el-row :gutter="16">
        <!-- 可选假设 -->
        <el-col :span="8">
          <div class="drop-zone-header">可选假设</div>
          <div class="drop-zone source-zone">
            <div
              v-for="a in availableAssumptions"
              :key="a.id"
              class="draggable-item"
              draggable="true"
              @dragstart="onDragStart(a.id, 'available')"
            >
              <el-icon color="#409eff"><DataLine /></el-icon>
              <span>{{ a.name }}</span>
            </div>
            <el-empty v-if="!availableAssumptions.length" description="暂无可用假设" :image-size="40" />
          </div>
        </el-col>

        <!-- 不确定性变量 -->
        <el-col :span="8">
          <div class="drop-zone-header uncertainty">不确定性变量</div>
          <div
            class="drop-zone target-zone"
            @dragover.prevent
            @drop="onDrop('uncertainty')"
          >
            <div
              v-for="a in uncertaintyAssumptions"
              :key="a.id"
              class="draggable-item"
              draggable="true"
              @dragstart="onDragStart(a.id, 'uncertainty')"
            >
              <el-icon color="#e6a23c"><Warning /></el-icon>
              <span>{{ a.name }}</span>
            </div>
            <el-empty v-if="!uncertaintyAssumptions.length" description="拖入假设" :image-size="40" />
          </div>
        </el-col>

        <!-- 可变性变量 -->
        <el-col :span="8">
          <div class="drop-zone-header variability">可变性变量</div>
          <div
            class="drop-zone target-zone"
            @dragover.prevent
            @drop="onDrop('variability')"
          >
            <div
              v-for="a in variabilityAssumptions"
              :key="a.id"
              class="draggable-item"
              draggable="true"
              @dragstart="onDragStart(a.id, 'variability')"
            >
              <el-icon color="#67c23a"><Refresh /></el-icon>
              <span>{{ a.name }}</span>
            </div>
            <el-empty v-if="!variabilityAssumptions.length" description="拖入假设" :image-size="40" />
          </div>
        </el-col>
      </el-row>
    </el-card>

    <!-- 参数配置 -->
    <el-card shadow="never" class="section-card">
      <template #header><span class="section-title">参数配置</span></template>
      <el-form label-width="120px">
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="外循环次数">
              <el-input-number v-model="outerIterations" :min="1" :max="10000" :step="10" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="内循环次数">
              <el-input-number v-model="innerIterations" :min="1" :max="10000" :step="10" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item>
              <el-button type="primary" :icon="VideoPlay" :loading="running" @click="handleRun">
                运行 2D 模拟
              </el-button>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>

      <!-- 进度 -->
      <el-progress
        v-if="running || progress > 0"
        :percentage="progress"
        :stroke-width="16"
        :text-inside="true"
        style="margin-top: 12px"
      />
    </el-card>

    <!-- 结果展示 -->
    <el-row :gutter="16" v-if="resultData.length">
      <el-col :span="14">
        <el-card shadow="never">
          <template #header><span class="section-title">外循环统计量分布</span></template>
          <el-table :data="resultData" border size="small">
            <el-table-column prop="metric" label="统计量" width="120" />
            <el-table-column prop="value" label="值">
              <template #default="{ row }">{{ row.value.toFixed(4) }}</template>
            </el-table-column>
            <el-table-column prop="description" label="说明" min-width="160" />
          </el-table>
        </el-card>
      </el-col>
      <el-col :span="10">
        <el-card shadow="never">
          <template #header><span class="section-title">均值分布图</span></template>
          <BaseChart :option="meanChartOption" :height="300" />
        </el-card>
      </el-col>
    </el-row>

    <!-- 无项目提示 -->
    <el-card v-if="!modelStore.currentModel.assumptions.length" shadow="never">
      <el-empty description="当前模型没有假设变量">
        <el-button type="primary" @click="router.push('/modeler')">前往建模</el-button>
      </el-empty>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useModelStore } from '@/stores/model'
import { useProjectStore } from '@/stores/project'
import BaseChart from '@/components/charts/BaseChart.vue'
import { ElMessage } from 'element-plus'
import { DataLine, Warning, Refresh, VideoPlay } from '@element-plus/icons-vue'
/** 图表选项类型 */
type ChartOption = Record<string, any>

const router = useRouter()
const modelStore = useModelStore()
const projectStore = useProjectStore()

const outerIterations = ref(100)
const innerIterations = ref(100)
const running = ref(false)
const progress = ref(0)

/** 假设分类状态 */
const uncertaintyIds = ref<Set<string>>(new Set())
const variabilityIds = ref<Set<string>>(new Set())

/** 拖拽信息 */
const dragInfo = ref<{ id: string; from: string }>({ id: '', from: '' })

/** 可选假设 */
const availableAssumptions = computed(() =>
  modelStore.currentModel.assumptions.filter(
    (a) => !uncertaintyIds.value.has(a.id) && !variabilityIds.value.has(a.id)
  )
)

/** 不确定性变量 */
const uncertaintyAssumptions = computed(() =>
  modelStore.currentModel.assumptions.filter((a) => uncertaintyIds.value.has(a.id))
)

/** 可变性变量 */
const variabilityAssumptions = computed(() =>
  modelStore.currentModel.assumptions.filter((a) => variabilityIds.value.has(a.id))
)

/** 拖拽开始 */
function onDragStart(id: string, from: string) {
  dragInfo.value = { id, from }
}

/** 拖拽放置 */
function onDrop(target: string) {
  const { id, from } = dragInfo.value
  if (!id) return

  // 从来源移除
  if (from === 'uncertainty') uncertaintyIds.value.delete(id)
  if (from === 'variability') variabilityIds.value.delete(id)

  // 添加到目标
  if (target === 'uncertainty') uncertaintyIds.value.add(id)
  if (target === 'variability') variabilityIds.value.add(id)

  // 触发响应式
  uncertaintyIds.value = new Set(uncertaintyIds.value)
  variabilityIds.value = new Set(variabilityIds.value)

  dragInfo.value = { id: '', from: '' }
}

/** 结果数据 */
const resultData = ref<Array<{ metric: string; value: number; description: string }>>([])
const meanDistribution = ref<number[]>([])

/** 运行 2D 模拟 */
async function handleRun() {
  if (!projectStore.currentProject) {
    ElMessage.warning('请先选择项目')
    return
  }
  if (!uncertaintyAssumptions.value.length && !variabilityAssumptions.value.length) {
    ElMessage.warning('请至少将一个假设分类为不确定性或可变性变量')
    return
  }

  running.value = true
  progress.value = 0

  // 模拟进度
  const timer = setInterval(() => {
    progress.value += 10
    if (progress.value >= 100) {
      clearInterval(timer)
      progress.value = 100
      running.value = false

      // 生成模拟结果
      const means: number[] = []
      for (let i = 0; i < outerIterations.value; i++) {
        means.push(Math.random() * 100 + 50)
      }

      meanDistribution.value = means
      const sortedMeans = [...means].sort((a, b) => a - b)
      const sum = means.reduce((a, b) => a + b, 0)
      const mean = sum / means.length
      const std = Math.sqrt(means.reduce((a, b) => a + (b - mean) ** 2, 0) / means.length)

      resultData.value = [
        { metric: '均值', value: mean, description: '外循环均值的平均' },
        { metric: '中位数', value: sortedMeans[Math.floor(sortedMeans.length / 2)], description: '50% 百分位' },
        { metric: '标准差', value: std, description: '不确定性导致的离散程度' },
        { metric: 'P5', value: sortedMeans[Math.floor(sortedMeans.length * 0.05)], description: '5% 百分位' },
        { metric: 'P95', value: sortedMeans[Math.floor(sortedMeans.length * 0.95)], description: '95% 百分位' },
        { metric: '最小值', value: sortedMeans[0], description: '最小外循环均值' },
        { metric: '最大值', value: sortedMeans[sortedMeans.length - 1], description: '最大外循环均值' }
      ]

      ElMessage.success('2D 模拟完成')
    }
  }, 300)
}

/** 均值分布图配置 */
const meanChartOption = computed<ChartOption>(() => {
  if (!meanDistribution.value.length) return {}

  const min = Math.min(...meanDistribution.value)
  const max = Math.max(...meanDistribution.value)
  const binCount = 20
  const binWidth = (max - min) / binCount || 1
  const bins = new Array(binCount).fill(0)

  meanDistribution.value.forEach((v) => {
    let idx = Math.floor((v - min) / binWidth)
    if (idx >= binCount) idx = binCount - 1
    bins[idx]++
  })

  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 40, right: 20, top: 20, bottom: 30 },
    xAxis: { type: 'category', data: bins.map((_, i) => (min + i * binWidth).toFixed(1)) },
    yAxis: { type: 'value' },
    series: [{
      type: 'bar',
      data: bins,
      barWidth: '90%',
      itemStyle: { color: '#67c23a', borderRadius: [2, 2, 0, 0] }
    }]
  }
})
</script>

<style lang="scss" scoped>
.simulation-2d-view {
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

.drop-zone-header {
  font-size: 13px;
  font-weight: 600;
  padding: 6px 12px;
  border-radius: 8px 8px 0 0;
  color: #fff;

  &.uncertainty { background: #e6a23c; }
  &.variability { background: #67c23a; }
  &:not(.uncertainty):not(.variability) { background: #409eff; }
}

.drop-zone {
  min-height: 200px;
  padding: 12px;
  border: 2px dashed #dcdfe6;
  border-radius: 0 0 8px 8px;
  background: #fafafa;

  &.target-zone {
    transition: border-color 0.2s;

    &:hover {
      border-color: #409eff;
    }
  }
}

.draggable-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  margin-bottom: 6px;
  background: #fff;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  cursor: move;
  font-size: 13px;

  &:hover {
    border-color: #c0c4cc;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.06);
  }
}
</style>
