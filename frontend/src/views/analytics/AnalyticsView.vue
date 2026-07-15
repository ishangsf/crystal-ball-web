<template>
  <div class="analytics-view">
    <!-- 无数据提示 -->
    <el-card v-if="!simStore.currentResult || !simStore.currentResult.forecast_results.length" shadow="never">
      <el-empty description="暂无模拟结果，请先运行模拟">
        <el-button type="primary" @click="router.push('/simulation')">前往模拟</el-button>
      </el-empty>
    </el-card>

    <template v-else>
      <div class="analytics-layout">
        <!-- 左侧预测选择列表 -->
        <div class="forecast-selector">
          <div class="selector-header">预测列表</div>
          <div
            v-for="fr in simStore.currentResult.forecast_results"
            :key="fr.forecast_id"
            class="forecast-item"
            :class="{ active: selectedForecastId === fr.forecast_id }"
            @click="selectedForecastId = fr.forecast_id"
          >
            <el-icon color="#67c23a"><TrendCharts /></el-icon>
            <span>{{ fr.forecast_name }}</span>
          </div>
        </div>

        <!-- 右侧 Tab 区域 -->
        <div class="analytics-content">
          <el-tabs v-model="activeTab" type="border-card">
            <!-- Tab 1: 预测图 -->
            <el-tab-pane label="预测图" name="forecast">
              <BaseChart :option="forecastChartOption" :height="450" />
              <div class="certainty-control">
                <span>确定性区间: {{ certaintyRange[0] }}% - {{ certaintyRange[1] }}%</span>
                <el-slider
                  v-model="certaintyRange"
                  range
                  :min="0"
                  :max="100"
                  :step="1"
                  @change="updateForecastChart"
                />
              </div>
            </el-tab-pane>

            <!-- Tab 2: 统计摘要 -->
            <el-tab-pane label="统计摘要" name="statistics">
              <el-descriptions :column="3" border>
                <el-descriptions-item label="均值">{{ stats?.mean.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="中位数">{{ stats?.median.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="标准差">{{ stats?.std.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="方差">{{ stats?.variance.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="偏度">{{ stats?.skewness.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="峰度">{{ stats?.kurtosis.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="最小值">{{ stats?.min.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="最大值">{{ stats?.max.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="极差">{{ stats?.range.toFixed(4) }}</el-descriptions-item>
                <el-descriptions-item label="众数">{{ stats?.mode.toFixed(4) }}</el-descriptions-item>
              </el-descriptions>

              <el-table v-if="percentileData.length" :data="percentileData" border style="margin-top: 16px">
                <el-table-column prop="percentile" label="百分位" width="120" />
                <el-table-column prop="value" label="值">
                  <template #default="{ row }">{{ row.value.toFixed(4) }}</template>
                </el-table-column>
              </el-table>
            </el-tab-pane>

            <!-- Tab 3: 敏感度图 -->
            <el-tab-pane label="敏感度图" name="sensitivity">
              <BaseChart :option="sensitivityChartOption" :height="450" />
            </el-tab-pane>

            <!-- Tab 4: 龙卷风图 -->
            <el-tab-pane label="龙卷风图" name="tornado">
              <BaseChart :option="tornadoChartOption" :height="450" />
            </el-tab-pane>

            <!-- Tab 5: 覆盖图 -->
            <el-tab-pane label="覆盖图" name="overlay">
              <BaseChart :option="overlayChartOption" :height="450" />
            </el-tab-pane>

            <!-- Tab 6: 趋势图 -->
            <el-tab-pane label="趋势图" name="trend">
              <BaseChart :option="trendChartOption" :height="450" />
            </el-tab-pane>
          </el-tabs>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useSimulationStore } from '@/stores/simulation'
import BaseChart from '@/components/charts/BaseChart.vue'
import { TrendCharts } from '@element-plus/icons-vue'
/** 图表选项类型（放宽以兼容 ECharts 内部类型） */
type ChartOption = Record<string, any>

const router = useRouter()
const simStore = useSimulationStore()

const activeTab = ref('forecast')
const selectedForecastId = ref('')
const certaintyRange = ref([5, 95])

/** 当前选中的预测结果 */
const currentForecast = computed(() => {
  if (!simStore.currentResult) return null
  if (!selectedForecastId.value && simStore.currentResult.forecast_results.length) {
    selectedForecastId.value = simStore.currentResult.forecast_results[0].forecast_id
  }
  return simStore.currentResult.forecast_results.find((f) => f.forecast_id === selectedForecastId.value)
})

/** 统计数据 */
const stats = computed(() => currentForecast.value?.statistics)

/** 百分位表格数据 */
const percentileData = computed(() => {
  if (!stats.value?.percentiles) return []
  return Object.entries(stats.value.percentiles).map(([k, v]) => ({
    percentile: k,
    value: v
  }))
})

// ============ Tab 1: 预测图（直方图 + 累积S曲线） ============
const forecastChartOption = ref<ChartOption>({})

function updateForecastChart() {
  if (!currentForecast.value) return
  const { histogram } = currentForecast.value
  const total = histogram.counts.reduce((a, b) => a + b, 0) || 1

  // 累积百分比
  let cumulative = 0
  const cumulativeData = histogram.counts.map((c) => {
    cumulative += c
    return (cumulative / total) * 100
  })

  // 确定性区间
  const lowIdx = Math.floor((certaintyRange.value[0] / 100) * histogram.bins.length)
  const highIdx = Math.ceil((certaintyRange.value[1] / 100) * histogram.bins.length)
  const lowVal = histogram.bins[lowIdx] || 0
  const highVal = histogram.bins[highIdx] || histogram.bins[histogram.bins.length - 1] || 0

  forecastChartOption.value = {
    title: { text: `${currentForecast.value.forecast_name} - 预测图`, left: 'center' },
    tooltip: { trigger: 'axis' },
    legend: { data: ['频次', '累积概率'], bottom: 0 },
    grid: { left: 60, right: 60, top: 60, bottom: 60 },
    xAxis: [
      { type: 'category', data: histogram.bins.map((b) => b.toFixed(2)), name: '值', axisLabel: { fontSize: 10 } }
    ],
    yAxis: [
      { type: 'value', name: '频次' },
      { type: 'value', name: '累积概率 (%)', max: 100, axisLabel: { formatter: '{value}%' } }
    ],
    series: [
      {
        name: '频次',
        type: 'bar',
        data: histogram.counts,
        itemStyle: {
          color: (params: { dataIndex: number }) => {
            return params.dataIndex >= lowIdx && params.dataIndex <= highIdx ? '#409eff' : '#a0cfff'
          }
        },
        barWidth: '90%'
      },
      {
        name: '累积概率',
        type: 'line',
        yAxisIndex: 1,
        data: cumulativeData,
        smooth: true,
        symbol: 'none',
        lineStyle: { color: '#e6a23c', width: 2 },
        markLine: {
          data: [
            { xAxis: lowIdx, label: { formatter: `P${certaintyRange.value[0]}` }, lineStyle: { color: '#f56c6c' } },
            { xAxis: highIdx, label: { formatter: `P${certaintyRange.value[1]}` }, lineStyle: { color: '#f56c6c' } }
          ]
        }
      }
    ],
    graphic: [
      {
        type: 'text',
        left: 'center',
        top: 30,
        style: { text: `确定性区间 [${lowVal.toFixed(2)}, ${highVal.toFixed(2)}]`, fontSize: 12, fill: '#909399' }
      }
    ]
  }
}

// ============ Tab 2: 统计摘要 (无需图表) ============

// ============ Tab 3: 敏感度图 ============
const sensitivityChartOption = computed<ChartOption>(() => {
  if (!simStore.currentResult?.sensitivity) return {}
  const sensitivity = simStore.currentResult.sensitivity.find(
    (s) => s.forecast_name === currentForecast.value?.forecast_name
  )
  if (!sensitivity) return {}

  const sorted = [...sensitivity.rank_correlations].sort((a, b) => b.coefficient - a.coefficient)
  const names = sorted.map((r) => r.assumption_name)
  const values = sorted.map((r) => r.coefficient)

  return {
    title: { text: '敏感度分析（秩相关系数）', left: 'center' },
    tooltip: { trigger: 'axis' },
    grid: { left: 120, right: 40, top: 60, bottom: 40 },
    xAxis: { type: 'value', name: '相关系数' },
    yAxis: { type: 'category', data: names, inverse: true },
    series: [{
      type: 'bar',
      data: values.map((v) => ({
        value: v,
        itemStyle: { color: v >= 0 ? '#409eff' : '#e6a23c' }
      })),
      label: { show: true, formatter: '{c}', position: 'right' }
    }]
  }
})

// ============ Tab 4: 龙卷风图 ============
const tornadoChartOption = computed<ChartOption>(() => {
  if (!simStore.currentResult?.sensitivity) return {}
  const sensitivity = simStore.currentResult.sensitivity.find(
    (s) => s.forecast_name === currentForecast.value?.forecast_name
  )
  if (!sensitivity) return {}

  const sorted = [...sensitivity.rank_correlations].sort((a, b) => Math.abs(b.coefficient) - Math.abs(a.coefficient))
  const names = sorted.map((r) => r.assumption_name)
  const lowerData = sorted.map((r) => -Math.abs(r.coefficient))
  const upperData = sorted.map((r) => Math.abs(r.coefficient))

  return {
    title: { text: '龙卷风图', left: 'center' },
    tooltip: { trigger: 'axis' },
    legend: { data: ['下限影响', '上限影响'], bottom: 0 },
    grid: { left: 120, right: 40, top: 60, bottom: 60 },
    xAxis: { type: 'value', name: '变动影响' },
    yAxis: { type: 'category', data: names, inverse: true },
    series: [
      {
        name: '下限影响',
        type: 'bar',
        stack: 'tornado',
        data: lowerData,
        itemStyle: { color: '#e6a23c' }
      },
      {
        name: '上限影响',
        type: 'bar',
        stack: 'tornado',
        data: upperData,
        itemStyle: { color: '#409eff' }
      }
    ]
  }
})

// ============ Tab 5: 覆盖图 ============
const overlayChartOption = computed<ChartOption>(() => {
  if (!simStore.currentResult) return {}
  const results = simStore.currentResult.forecast_results

  const series = results.map((fr) => {
    const total = fr.histogram.counts.reduce((a, b) => a + b, 0) || 1
    let cumulative = 0
    return {
      name: fr.forecast_name,
      type: 'line',
      data: fr.histogram.bins.map((bin, i) => {
        cumulative += fr.histogram.counts[i]
        return [bin.toFixed(2), (cumulative / total) * 100]
      }),
      smooth: true,
      symbol: 'none',
      lineStyle: { width: 2 }
    }
  })

  return {
    title: { text: '覆盖图（多预测累积对比）', left: 'center' },
    tooltip: { trigger: 'axis' },
    legend: { bottom: 0 },
    grid: { left: 60, right: 40, top: 60, bottom: 60 },
    xAxis: { type: 'value', name: '值' },
    yAxis: { type: 'value', name: '累积概率 (%)', max: 100 },
    series
  }
})

// ============ Tab 6: 趋势图 ============
const trendChartOption = computed<ChartOption>(() => {
  if (!currentForecast.value) return {}
  const { histogram, statistics } = currentForecast.value
  const bins = histogram.bins
  const total = histogram.counts.reduce((a, b) => a + b, 0) || 1

  // 计算各概率带
  let cumulative = 0
  const cumArr = histogram.counts.map((c) => {
    cumulative += c
    return cumulative / total
  })

  const findBinForPercentile = (p: number): number => {
    for (let i = 0; i < cumArr.length; i++) {
      if (cumArr[i] >= p) return bins[i]
    }
    return bins[bins.length - 1]
  }

  const p5 = findBinForPercentile(0.05)
  const p25 = findBinForPercentile(0.25)
  const p50 = findBinForPercentile(0.50)
  const p75 = findBinForPercentile(0.75)
  const p95 = findBinForPercentile(0.95)

  const xData = Array.from({ length: bins.length }, (_, i) => bins[i].toFixed(2))

  return {
    title: { text: '概率带趋势图', left: 'center' },
    tooltip: { trigger: 'axis' },
    legend: { data: ['P5', 'P25', 'P50', 'P75', 'P95'], bottom: 0 },
    grid: { left: 60, right: 40, top: 60, bottom: 60 },
    xAxis: { type: 'category', data: xData, name: '值' },
    yAxis: { type: 'value' },
    series: [
      {
        name: 'P5',
        type: 'line',
        data: xData.map(() => p5),
        lineStyle: { width: 0 },
        stack: 'band',
        symbol: 'none',
        areaStyle: { opacity: 0 }
      },
      {
        name: 'P25',
        type: 'line',
        data: xData.map(() => p25 - p5),
        lineStyle: { width: 0 },
        stack: 'band',
        symbol: 'none',
        areaStyle: { color: 'rgba(64, 158, 255, 0.15)' }
      },
      {
        name: 'P50',
        type: 'line',
        data: xData.map(() => p50 - p25),
        lineStyle: { width: 0 },
        stack: 'band',
        symbol: 'none',
        areaStyle: { color: 'rgba(64, 158, 255, 0.3)' }
      },
      {
        name: 'P75',
        type: 'line',
        data: xData.map(() => p75 - p50),
        lineStyle: { width: 0 },
        stack: 'band',
        symbol: 'none',
        areaStyle: { color: 'rgba(64, 158, 255, 0.3)' }
      },
      {
        name: 'P95',
        type: 'line',
        data: xData.map(() => p95 - p75),
        lineStyle: { width: 0 },
        stack: 'band',
        symbol: 'none',
        areaStyle: { color: 'rgba(64, 158, 255, 0.15)' }
      }
    ]
  }
})

/** 监听选中变化更新图表 */
watch([currentForecast, certaintyRange], () => {
  updateForecastChart()
}, { immediate: true })
</script>

<style lang="scss" scoped>
.analytics-view {
  height: 100%;
}

.analytics-layout {
  display: flex;
  gap: 16px;
  height: 100%;
}

.forecast-selector {
  width: 200px;
  flex-shrink: 0;
  background: #fff;
  border-radius: 8px;
  border: 1px solid #e4e7ed;
  overflow-y: auto;

  .selector-header {
    padding: 12px 16px;
    font-size: 14px;
    font-weight: 600;
    border-bottom: 1px solid #f0f0f0;
    background: #fafafa;
    border-radius: 8px 8px 0 0;
  }

  .forecast-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    cursor: pointer;
    transition: background 0.15s;
    font-size: 13px;

    &:hover {
      background: #f5f7fa;
    }

    &.active {
      background: #ecf5ff;
      color: #409eff;
      font-weight: 600;
      border-right: 3px solid #409eff;
    }
  }
}

.analytics-content {
  flex: 1;
  overflow: hidden;

  :deep(.el-tabs) {
    height: 100%;
  }

  :deep(.el-tabs__content) {
    padding: 16px;
  }
}

.certainty-control {
  margin-top: 12px;
  padding: 12px 16px;
  background: #f5f7fa;
  border-radius: 8px;

  span {
    font-size: 13px;
    color: #606266;
    margin-bottom: 8px;
    display: block;
  }
}
</style>
