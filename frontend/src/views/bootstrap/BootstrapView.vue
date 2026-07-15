<template>
  <div class="bootstrap-view">
    <!-- 数据输入 -->
    <el-card shadow="never" class="section-card">
      <template #header><span class="section-title">数据输入</span></template>
      <el-input
        v-model="dataInput"
        type="textarea"
        :rows="8"
        placeholder="输入数值，每行一个&#10;例如：&#10;12.5&#10;15.3&#10;18.7&#10;..."
      />
      <div class="data-hint">当前已输入 {{ dataValues.length }} 个数值</div>
    </el-card>

    <!-- 参数配置 -->
    <el-card shadow="never" class="section-card">
      <template #header><span class="section-title">分析参数</span></template>
      <el-form label-width="120px">
        <el-row :gutter="20">
          <el-col :span="6">
            <el-form-item label="统计量">
              <el-select v-model="statistic" style="width: 100%">
                <el-option label="均值" value="mean" />
                <el-option label="中位数" value="median" />
                <el-option label="标准差" value="std" />
                <el-option label="方差" value="variance" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="重采样次数">
              <el-input-number v-model="resamples" :min="100" :max="100000" :step="100" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="置信水平">
              <el-input-number v-model="confidenceLevel" :min="0.5" :max="0.999" :step="0.01" :precision="3" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item>
              <el-button type="primary" :icon="VideoPlay" :loading="running" @click="handleRun">
                运行 Bootstrap
              </el-button>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>

      <el-progress
        v-if="running || progress > 0"
        :percentage="progress"
        :stroke-width="16"
        :text-inside="true"
        style="margin-top: 12px"
      />
    </el-card>

    <!-- 结果展示 -->
    <el-row :gutter="16" v-if="result">
      <el-col :span="12">
        <el-card shadow="never">
          <template #header><span class="section-title">分析结果</span></template>
          <el-descriptions :column="1" border>
            <el-descriptions-item label="原始估计">{{ result.originalEstimate.toFixed(4) }}</el-descriptions-item>
            <el-descriptions-item label="Bootstrap 均值">{{ result.bootstrapMean.toFixed(4) }}</el-descriptions-item>
            <el-descriptions-item label="标准误">{{ result.standardError.toFixed(4) }}</el-descriptions-item>
            <el-descriptions-item :label="`置信区间 (${(confidenceLevel * 100).toFixed(1)}%)`">
              [{{ result.ciLower.toFixed(4) }}, {{ result.ciUpper.toFixed(4) }}]
            </el-descriptions-item>
            <el-descriptions-item label="偏倚">{{ result.bias.toFixed(4) }}</el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-col>
      <el-col :span="12">
        <el-card shadow="never">
          <template #header><span class="section-title">Bootstrap 分布</span></template>
          <BaseChart :option="distributionChartOption" :height="320" />
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import BaseChart from '@/components/charts/BaseChart.vue'
import { ElMessage } from 'element-plus'
import { VideoPlay } from '@element-plus/icons-vue'
/** 图表选项类型 */
type ChartOption = Record<string, any>

const dataInput = ref('')
const statistic = ref('mean')
const resamples = ref(2000)
const confidenceLevel = ref(0.95)
const running = ref(false)
const progress = ref(0)

/** 解析输入数据 */
const dataValues = computed(() => {
  return dataInput.value
    .split('\n')
    .map((line) => parseFloat(line.trim()))
    .filter((n) => !isNaN(n))
})

/** Bootstrap 结果 */
const result = ref<{
  originalEstimate: number
  bootstrapMean: number
  standardError: number
  ciLower: number
  ciUpper: number
  bias: number
  bootstrapSamples: number[]
} | null>(null)

/** 计算统计量 */
function computeStatistic(data: number[], type: string): number {
  switch (type) {
    case 'mean':
      return data.reduce((a, b) => a + b, 0) / data.length
    case 'median': {
      const sorted = [...data].sort((a, b) => a - b)
      const mid = Math.floor(sorted.length / 2)
      return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
    }
    case 'std': {
      const mean = data.reduce((a, b) => a + b, 0) / data.length
      return Math.sqrt(data.reduce((a, b) => a + (b - mean) ** 2, 0) / data.length)
    }
    case 'variance': {
      const mean = data.reduce((a, b) => a + b, 0) / data.length
      return data.reduce((a, b) => a + (b - mean) ** 2, 0) / data.length
    }
    default:
      return 0
  }
}

/** 运行 Bootstrap */
async function handleRun() {
  if (dataValues.value.length < 2) {
    ElMessage.warning('请至少输入 2 个数值')
    return
  }

  running.value = true
  progress.value = 0

  const data = dataValues.value
  const n = data.length
  const originalEstimate = computeStatistic(data, statistic.value)
  const bootstrapSamples: number[] = []
  const batchSize = Math.floor(resamples.value / 20)

  // 分批模拟以显示进度
  let count = 0
  const timer = setInterval(() => {
    for (let i = 0; i < batchSize && count < resamples.value; i++) {
      // 重采样（有放回）
      const resampled: number[] = []
      for (let j = 0; j < n; j++) {
        resampled.push(data[Math.floor(Math.random() * n)])
      }
      bootstrapSamples.push(computeStatistic(resampled, statistic.value))
      count++
    }

    progress.value = Math.min(100, Math.round((count / resamples.value) * 100))

    if (count >= resamples.value) {
      clearInterval(timer)
      running.value = false

      // 计算结果
      const sorted = [...bootstrapSamples].sort((a, b) => a - b)
      const bootstrapMean = bootstrapSamples.reduce((a, b) => a + b, 0) / bootstrapSamples.length
      const stdErr = Math.sqrt(
        bootstrapSamples.reduce((a, b) => a + (b - bootstrapMean) ** 2, 0) / bootstrapSamples.length
      )

      const alpha = 1 - confidenceLevel.value
      const ciLower = sorted[Math.floor(sorted.length * (alpha / 2))]
      const ciUpper = sorted[Math.floor(sorted.length * (1 - alpha / 2))]
      const bias = bootstrapMean - originalEstimate

      result.value = {
        originalEstimate,
        bootstrapMean,
        standardError: stdErr,
        ciLower,
        ciUpper,
        bias,
        bootstrapSamples
      }

      ElMessage.success('Bootstrap 分析完成')
    }
  }, 100)
}

/** 分布图配置 */
const distributionChartOption = computed<ChartOption>(() => {
  if (!result.value) return {}

  const samples = result.value.bootstrapSamples
  const min = Math.min(...samples)
  const max = Math.max(...samples)
  const binCount = 30
  const binWidth = (max - min) / binCount || 1
  const bins = new Array(binCount).fill(0)

  samples.forEach((s) => {
    let idx = Math.floor((s - min) / binWidth)
    if (idx >= binCount) idx = binCount - 1
    bins[idx]++
  })

  return {
    tooltip: { trigger: 'axis' },
    grid: { left: 50, right: 20, top: 20, bottom: 40 },
    xAxis: { type: 'category', data: bins.map((_, i) => (min + i * binWidth).toFixed(2)) },
    yAxis: { type: 'value' },
    series: [{
      type: 'bar',
      data: bins,
      barWidth: '90%',
      itemStyle: { color: '#409eff', borderRadius: [2, 2, 0, 0] }
    }],
    markLine: {
      data: [
        { yAxis: result.value.ciLower, lineStyle: { color: '#f56c6c' }, label: { formatter: 'CI 下限' } },
        { yAxis: result.value.ciUpper, lineStyle: { color: '#f56c6c' }, label: { formatter: 'CI 上限' } }
      ]
    }
  }
})
</script>

<style lang="scss" scoped>
.bootstrap-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 1100px;
}

.section-card {
  border-radius: 8px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
}

.data-hint {
  margin-top: 8px;
  font-size: 13px;
  color: #909399;
}
</style>
