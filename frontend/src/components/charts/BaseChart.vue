<template>
  <div ref="chartContainer" class="base-chart" :style="{ height: chartHeight }">
    <div v-if="loading" class="chart-loading">
      <el-icon class="is-loading" :size="24"><Loading /></el-icon>
      <span>加载中...</span>
    </div>
    <div ref="chartEl" class="chart-instance" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch, computed, nextTick } from 'vue'
import * as echarts from 'echarts'
import { useSettingsStore } from '@/stores/settings'
import { Loading } from '@element-plus/icons-vue'

interface Props {
  option: Record<string, any>
  height?: number | string
  loading?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  height: 400,
  loading: false
})

const chartContainer = ref<HTMLElement>()
const chartEl = ref<HTMLElement>()
const settingsStore = useSettingsStore()

let chartInstance: echarts.ECharts | null = null

/** 图表高度 */
const chartHeight = computed(() => {
  return typeof props.height === 'number' ? `${props.height}px` : props.height
})

/** 获取暗色主题配置 */
const darkAxisConfig = {
  axisLine: { lineStyle: { color: '#3a3a52' } },
  axisLabel: { color: '#80868b' },
  splitLine: { lineStyle: { color: '#2a2a3d' } }
}

/** 应用主题到 option */
function applyTheme(option: Record<string, any>): Record<string, any> {
  if (settingsStore.theme === 'light') return option

  const themed: Record<string, any> = {
    ...option,
    backgroundColor: 'transparent',
    textStyle: { color: '#bdc1c6' }
  }

  // 处理 title
  if (option.title) {
    themed.title = Object.assign({}, option.title, {
      textStyle: { color: '#e8eaed' }
    })
  }

  // 处理 legend
  if (option.legend) {
    themed.legend = Object.assign({}, option.legend, {
      textStyle: { color: '#bdc1c6' }
    })
  }

  // 处理 xAxis
  if (option.xAxis) {
    themed.xAxis = Object.assign({}, option.xAxis as any, darkAxisConfig) as any
  }

  // 处理 yAxis
  if (option.yAxis) {
    themed.yAxis = Object.assign({}, option.yAxis as any, darkAxisConfig) as any
  }

  return themed
}

/** 初始化图表 */
function initChart() {
  if (!chartEl.value) return

  if (chartInstance) {
    chartInstance.dispose()
  }

  chartInstance = echarts.init(chartEl.value)
  const themedOption = applyTheme(props.option)
  chartInstance.setOption(themedOption, true)
}

/** 更新图表 */
function updateChart() {
  if (!chartInstance) {
    initChart()
    return
  }
  const themedOption = applyTheme(props.option)
  chartInstance.setOption(themedOption, true)
}

/** 响应式 resize */
function handleResize() {
  chartInstance?.resize()
}

// 监听 option 变化
watch(() => props.option, () => {
  nextTick(updateChart)
}, { deep: true })

// 监听主题变化
watch(() => settingsStore.theme, () => {
  updateChart()
})

onMounted(() => {
  nextTick(initChart)
  window.addEventListener('resize', handleResize)
})

onUnmounted(() => {
  window.removeEventListener('resize', handleResize)
  chartInstance?.dispose()
  chartInstance = null
})
</script>

<style lang="scss" scoped>
.base-chart {
  position: relative;
  width: 100%;

  .chart-loading {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.7);
    z-index: 10;
    border-radius: 8px;
    color: #5f6368;
    font-size: 14px;
    gap: 8px;
  }

  .chart-instance {
    width: 100%;
    height: 100%;
  }
}
</style>
