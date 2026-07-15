<template>
  <div class="assumption-editor">
    <el-form label-position="top" size="small">
      <!-- 假设名称 -->
      <el-form-item label="假设名称">
        <el-input v-model="localAssumption.name" placeholder="例如：销售量" />
      </el-form-item>

      <!-- 单元格引用 -->
      <el-form-item label="单元格引用">
        <el-input v-model="localAssumption.cell_ref" placeholder="例如：A1" disabled />
      </el-form-item>

      <!-- 分布类型选择 -->
      <el-form-item label="分布类型">
        <el-select
          v-model="localAssumption.distribution.type"
          placeholder="选择分布类型"
          style="width: 100%"
          @change="onDistributionChange"
        >
          <el-option
            v-for="d in distributions"
            :key="d.value"
            :label="d.label"
            :value="d.value"
          />
        </el-select>
      </el-form-item>

      <!-- 动态参数表单 -->
      <el-divider content-position="left">分布参数</el-divider>
      <el-form-item
        v-for="param in currentParams"
        :key="param.name"
        :label="param.label"
      >
        <el-input-number
          v-model="localAssumption.distribution.params[param.name]"
          :min="param.min"
          :max="param.max"
          :step="0.1"
          controls-position="right"
          style="width: 100%"
        />
        <div class="param-hint">{{ param.description }}</div>
      </el-form-item>

      <!-- 分布预览图 -->
      <el-divider content-position="left">分布预览</el-divider>
      <div ref="previewChartEl" class="preview-chart"></div>

      <!-- 操作按钮 -->
      <div class="editor-actions">
        <el-button type="primary" :icon="Check" @click="handleSave">保存</el-button>
        <el-button type="danger" :icon="Delete" @click="handleDelete">删除</el-button>
      </div>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, watch, computed, onMounted, onUnmounted, nextTick } from 'vue'
import * as echarts from 'echarts'
import type { Assumption, DistributionType } from '@/types'
import { Check, Delete } from '@element-plus/icons-vue'

interface Props {
  assumption: Assumption
  modelValue?: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{
  save: [assumption: Assumption]
  delete: [id: string]
}>()

/** 分布类型列表 */
const distributions = [
  { value: 'normal', label: '正态分布 (Normal)' },
  { value: 'lognormal', label: '对数正态分布 (Lognormal)' },
  { value: 'uniform', label: '均匀分布 (Uniform)' },
  { value: 'triangular', label: '三角分布 (Triangular)' },
  { value: 'beta', label: 'Beta 分布' },
  { value: 'betaPert', label: 'Beta-PERT 分布' },
  { value: 'gamma', label: 'Gamma 分布' },
  { value: 'weibull', label: 'Weibull 分布' },
  { value: 'exponential', label: '指数分布 (Exponential)' },
  { value: 'poisson', label: '泊松分布 (Poisson)' },
  { value: 'binomial', label: '二项分布 (Binomial)' },
  { value: 'discrete', label: '离散分布 (Discrete)' },
  { value: 'custom', label: '自定义分布 (Custom)' }
]

/** 各分布参数定义 */
const distributionParams: Record<string, Array<{ name: string; label: string; min?: number; max?: number; default: number; description: string }>> = {
  normal: [
    { name: 'mean', label: '均值 (μ)', default: 0, description: '分布的中心位置' },
    { name: 'std', label: '标准差 (σ)', min: 0, default: 1, description: '分布的离散程度' }
  ],
  lognormal: [
    { name: 'mean', label: '对数均值 (μ)', default: 0, description: '对数空间的均值' },
    { name: 'std', label: '对数标准差 (σ)', min: 0, default: 1, description: '对数空间的标准差' }
  ],
  uniform: [
    { name: 'min', label: '最小值', default: 0, description: '均匀分布下界' },
    { name: 'max', label: '最大值', default: 1, description: '均匀分布上界' }
  ],
  triangular: [
    { name: 'min', label: '最小值', default: 0, description: '三角分布下界' },
    { name: 'mode', label: '众数', default: 0.5, description: '最可能值' },
    { name: 'max', label: '最大值', default: 1, description: '三角分布上界' }
  ],
  beta: [
    { name: 'alpha', label: 'Alpha (α)', min: 0, default: 2, description: '形状参数 α' },
    { name: 'beta', label: 'Beta (β)', min: 0, default: 2, description: '形状参数 β' },
    { name: 'min', label: '最小值', default: 0, description: '位置参数下界' },
    { name: 'max', label: '最大值', default: 1, description: '位置参数上界' }
  ],
  betaPert: [
    { name: 'min', label: '最小值', default: 0, description: 'PERT 最小值' },
    { name: 'mode', label: '众数', default: 0.5, description: '最可能值' },
    { name: 'max', label: '最大值', default: 1, description: 'PERT 最大值' },
    { name: 'lambda', label: 'Lambda (λ)', default: 4, description: 'PERT 形状参数' }
  ],
  gamma: [
    { name: 'shape', label: '形状 (k)', min: 0, default: 2, description: '形状参数 k' },
    { name: 'scale', label: '尺度 (θ)', min: 0, default: 1, description: '尺度参数 θ' }
  ],
  weibull: [
    { name: 'shape', label: '形状 (k)', min: 0, default: 1.5, description: '形状参数 k' },
    { name: 'scale', label: '尺度 (λ)', min: 0, default: 1, description: '尺度参数 λ' }
  ],
  exponential: [
    { name: 'rate', label: '速率 (λ)', min: 0, default: 1, description: '速率参数 λ' }
  ],
  poisson: [
    { name: 'lambda', label: 'Lambda (λ)', min: 0, default: 5, description: '事件发生率 λ' }
  ],
  binomial: [
    { name: 'n', label: '试验次数 (n)', min: 0, default: 10, description: '试验总次数' },
    { name: 'p', label: '概率 (p)', min: 0, max: 1, default: 0.5, description: '单次成功概率' }
  ],
  discrete: [
    { name: 'min', label: '最小值', default: 0, description: '离散最小值' },
    { name: 'max', label: '最大值', default: 10, description: '离散最大值' },
    { name: 'step', label: '步长', min: 0, default: 1, description: '离散步长' }
  ],
  custom: [
    { name: 'min', label: '最小值', default: 0, description: '自定义分布下界' },
    { name: 'max', label: '最大值', default: 1, description: '自定义分布上界' }
  ]
}

/** 本地副本 */
const localAssumption = reactive<Assumption>({ ...props.assumption, distribution: { ...props.assumption.distribution, params: { ...props.assumption.distribution.params } } })

/** 当前分布参数定义 */
const currentParams = computed(() => distributionParams[localAssumption.distribution.type] || [])

/** 预览图表 */
const previewChartEl = ref<HTMLElement>()
let chartInstance: echarts.ECharts | null = null

/** 分布切换时重置参数 */
function onDistributionChange(type: DistributionType) {
  const params = distributionParams[type]
  if (params) {
    const newParams: Record<string, number> = {}
    params.forEach((p) => {
      newParams[p.name] = localAssumption.distribution.params[p.name] ?? p.default
    })
    localAssumption.distribution.params = newParams
  }
  nextTick(updatePreviewChart)
}

/** 近似采样生成直方图数据 */
function generateSamples(): number[] {
  const { type, params } = localAssumption.distribution
  const samples: number[] = []
  const N = 500

  for (let i = 0; i < N; i++) {
    const u1 = Math.random()
    const u2 = Math.random()
    let val = 0

    switch (type) {
      case 'normal': {
        const mean = params.mean ?? 0
        const std = params.std ?? 1
        val = mean + std * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
        break
      }
      case 'lognormal': {
        const mean = params.mean ?? 0
        const std = params.std ?? 1
        const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
        val = Math.exp(mean + std * z)
        break
      }
      case 'uniform': {
        const min = params.min ?? 0
        const max = params.max ?? 1
        val = min + (max - min) * u1
        break
      }
      case 'triangular': {
        const min = params.min ?? 0
        const mode = params.mode ?? 0.5
        const max = params.max ?? 1
        const fc = (mode - min) / (max - min)
        val = u1 < fc ? min + Math.sqrt(u1 * (max - min) * (mode - min)) : max - Math.sqrt((1 - u1) * (max - min) * (max - mode))
        break
      }
      case 'beta': {
        const alpha = params.alpha ?? 2
        const beta = params.beta ?? 2
        const minX = params.min ?? 0
        const maxX = params.max ?? 1
        const gamma1 = sampleGamma(alpha, u1, u2)
        const gamma2 = sampleGamma(beta, u1, u2)
        val = minX + (maxX - minX) * (gamma1 / (gamma1 + gamma2))
        break
      }
      case 'gamma': {
        const shape = params.shape ?? 2
        const scale = params.scale ?? 1
        val = sampleGamma(shape, u1, u2) * scale
        break
      }
      case 'exponential': {
        const rate = params.rate ?? 1
        val = -Math.log(u1) / rate
        break
      }
      case 'weibull': {
        const shape = params.shape ?? 1.5
        const scale = params.scale ?? 1
        val = scale * Math.pow(-Math.log(u1), 1 / shape)
        break
      }
      case 'poisson': {
        const lambda = params.lambda ?? 5
        let L = Math.exp(-lambda)
        let k = 0
        let p = 1
        do {
          k++
          p *= Math.random()
        } while (p > L)
        val = k - 1
        break
      }
      case 'binomial': {
        const n = Math.floor(params.n ?? 10)
        const p = params.p ?? 0.5
        let successes = 0
        for (let j = 0; j < n; j++) {
          if (Math.random() < p) successes++
        }
        val = successes
        break
      }
      case 'betaPert': {
        const min = params.min ?? 0
        const mode = params.mode ?? 0.5
        const max = params.max ?? 1
        const lambda = params.lambda ?? 4
        const alpha = 1 + lambda * (mode - min) / (max - min)
        const beta = 1 + lambda * (max - mode) / (max - min)
        const g1 = sampleGamma(alpha, u1, u2)
        const g2 = sampleGamma(beta, u1, u2)
        val = min + (max - min) * (g1 / (g1 + g2))
        break
      }
      default: {
        const min = params.min ?? 0
        const max = params.max ?? 1
        val = min + (max - min) * u1
        break
      }
    }
    samples.push(val)
  }
  return samples
}

/** Gamma 分布采样（Marsaglia-Tsang 方法） */
function sampleGamma(shape: number, _u1: number, _u2: number): number {
  if (shape < 1) {
    const u = Math.random()
    return sampleGamma(shape + 1, _u1, _u2) * Math.pow(u, 1 / shape)
  }
  const d = shape - 1 / 3
  const c = 1 / Math.sqrt(9 * d)
  while (true) {
    let x = 0, v = 0
    do {
      x = Math.sqrt(-2 * Math.log(Math.random())) * Math.cos(2 * Math.PI * Math.random())
      v = 1 + c * x
    } while (v <= 0)
    v = v * v * v
    const u = Math.random()
    if (u < 1 - 0.0331 * x * x * x * x) return d * v
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v
  }
}

/** 更新预览图 */
function updatePreviewChart() {
  if (!previewChartEl.value) return

  if (!chartInstance) {
    chartInstance = echarts.init(previewChartEl.value)
  }

  const samples = generateSamples()
  const min = Math.min(...samples)
  const max = Math.max(...samples)
  const binCount = 30
  const binWidth = (max - min) / binCount || 1
  const bins: number[] = new Array(binCount).fill(0)

  samples.forEach((s) => {
    let idx = Math.floor((s - min) / binWidth)
    if (idx >= binCount) idx = binCount - 1
    if (idx < 0) idx = 0
    bins[idx]++
  })

  const xData = bins.map((_, i) => (min + i * binWidth).toFixed(2))

  chartInstance.setOption({
    grid: { left: 40, right: 10, top: 20, bottom: 30 },
    xAxis: { type: 'category', data: xData, axisLabel: { fontSize: 10 } },
    yAxis: { type: 'value', axisLabel: { fontSize: 10 } },
    series: [{
      type: 'bar',
      data: bins,
      barWidth: '90%',
      itemStyle: { color: '#409eff', borderRadius: [2, 2, 0, 0] }
    }],
    tooltip: { trigger: 'axis' }
  }, true)
}

/** 保存 */
function handleSave() {
  emit('save', { ...localAssumption, distribution: { ...localAssumption.distribution, params: { ...localAssumption.distribution.params } } })
}

/** 删除 */
function handleDelete() {
  emit('delete', localAssumption.id)
}

/** 监听外部 assumption 变化 */
watch(() => props.assumption, (newVal) => {
  Object.assign(localAssumption, newVal)
  localAssumption.distribution = { ...newVal.distribution, params: { ...newVal.distribution.params } }
  nextTick(updatePreviewChart)
}, { deep: true })

/** 监听参数变化更新预览 */
watch(() => localAssumption.distribution, () => {
  nextTick(updatePreviewChart)
}, { deep: true })

onMounted(() => {
  nextTick(updatePreviewChart)
  window.addEventListener('resize', handleResize)
})

onUnmounted(() => {
  window.removeEventListener('resize', handleResize)
  chartInstance?.dispose()
})

function handleResize() {
  chartInstance?.resize()
}
</script>

<style lang="scss" scoped>
.assumption-editor {
  .param-hint {
    font-size: 11px;
    color: #909399;
    margin-top: 2px;
  }

  .preview-chart {
    width: 100%;
    height: 180px;
  }

  .editor-actions {
    display: flex;
    gap: 8px;
    margin-top: 16px;

    .el-button {
      flex: 1;
    }
  }

  :deep(.el-divider__text) {
    font-size: 13px;
    font-weight: 600;
  }
}
</style>
