<template>
  <div class="modeler-view">
    <!-- 顶部工具栏 -->
    <div class="modeler-toolbar">
      <div class="toolbar-left">
        <el-button text :icon="ArrowLeft" @click="router.push('/projects')">返回</el-button>
        <el-divider direction="vertical" />
        <span class="project-name">{{ projectName }}</span>
        <el-tag v-if="modelStore.currentModel.assumptions.length" size="small" type="primary">
          {{ modelStore.currentModel.assumptions.length }} 个假设
        </el-tag>
        <el-tag v-if="modelStore.currentModel.forecasts.length" size="small" type="success">
          {{ modelStore.currentModel.forecasts.length }} 个预测
        </el-tag>
      </div>
      <div class="toolbar-right">
        <el-button :icon="Connection" @click="correlationDialogVisible = true">相关性矩阵</el-button>
        <el-button :icon="Plus" type="primary" plain @click="quickAddAssumption">新建假设</el-button>
        <el-button :icon="Plus" type="success" plain @click="quickAddForecast">新建预测</el-button>
        <el-button :icon="CircleCheck" @click="handleValidate">验证</el-button>
        <el-button :icon="Document" type="primary" :loading="saving" @click="handleSave">保存</el-button>
      </div>
    </div>

    <!-- 主体三栏布局 -->
    <div class="modeler-body">
      <!-- 左侧面板：假设列表 -->
      <div class="left-panel">
        <div class="panel-header">
          <span>假设变量</span>
          <el-button text :icon="Plus" @click="quickAddAssumption" />
        </div>
        <div class="panel-content">
          <div
            v-for="(assumption, index) in modelStore.currentModel.assumptions"
            :key="assumption.id"
            class="assumption-card"
            :class="{ active: selectedAssumptionId === assumption.id }"
            draggable="true"
            @dragstart="onDragStart(index)"
            @dragover.prevent="onDragOver(index)"
            @drop="onDrop(index)"
            @click="selectAssumption(assumption)"
          >
            <div class="card-header">
              <el-icon color="#409eff"><DataLine /></el-icon>
              <span class="card-title">{{ assumption.name }}</span>
            </div>
            <div class="card-info">
              <el-tag size="small" type="info">{{ assumption.cell_ref }}</el-tag>
              <el-tag size="small">{{ distributionLabel(assumption.distribution.type) }}</el-tag>
            </div>
          </div>

          <el-divider content-position="center">预测变量</el-divider>

          <div
            v-for="forecast in modelStore.currentModel.forecasts"
            :key="forecast.id"
            class="forecast-card"
            :class="{ active: selectedForecastId === forecast.id }"
            @click="selectForecast(forecast)"
          >
            <div class="card-header">
              <el-icon color="#67c23a"><TrendCharts /></el-icon>
              <span class="card-title">{{ forecast.name }}</span>
            </div>
            <div class="card-info">
              <el-tag size="small" type="info">{{ forecast.cell_ref }}</el-tag>
              <span class="formula-preview">{{ forecast.formula }}</span>
            </div>
          </div>

          <el-empty
            v-if="!modelStore.currentModel.assumptions.length && !modelStore.currentModel.forecasts.length"
            description="暂无假设和预测"
            :image-size="60"
          />
        </div>
      </div>

      <!-- 中间区域：电子表格 -->
      <div class="center-panel">
        <div class="panel-header">
          <span>电子表格</span>
          <el-tooltip content="蓝色边框=假设，绿色边框=预测" placement="left">
            <el-icon class="help-icon"><QuestionFilled /></el-icon>
          </el-tooltip>
        </div>
        <div class="panel-content">
          <SpreadsheetGrid
            :model="modelStore.currentModel"
            @cell-click="onCellClick"
            @cell-update="onCellUpdate"
            @set-assumption="onSetAssumption"
            @set-forecast="onSetForecast"
            @clear-cell="onClearCell"
          />
        </div>
      </div>

      <!-- 右侧面板：编辑器 -->
      <div class="right-panel">
        <div class="panel-header">
          <span>{{ rightPanelTitle }}</span>
        </div>
        <div class="panel-content">
          <!-- 假设编辑模式 -->
          <AssumptionEditor
            v-if="selectedAssumption"
            :assumption="selectedAssumption"
            @save="onAssumptionSave"
            @delete="onAssumptionDelete"
          />
          <!-- 预测编辑模式 -->
          <ForecastEditor
            v-else-if="selectedForecast"
            :forecast="selectedForecast"
            @save="onForecastSave"
            @delete="onForecastDelete"
          />
          <!-- 空选择模式 -->
          <div v-else class="empty-editor">
            <el-empty description="点击单元格编辑假设或预测" :image-size="80" />
          </div>
        </div>
      </div>
    </div>

    <!-- 相关性矩阵弹窗 -->
    <CorrelationMatrixDialog
      v-model="correlationDialogVisible"
      :assumptions="modelStore.currentModel.assumptions"
      :correlations="modelStore.currentModel.correlations"
      @save="onCorrelationSave"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useModelStore } from '@/stores/model'
import { useProjectStore } from '@/stores/project'
import type { Assumption, Forecast, Correlation } from '@/types'
import SpreadsheetGrid from './components/SpreadsheetGrid.vue'
import AssumptionEditor from './components/AssumptionEditor.vue'
import ForecastEditor from './components/ForecastEditor.vue'
import CorrelationMatrixDialog from './components/CorrelationMatrixDialog.vue'
import { ElMessage } from 'element-plus'
import {
  ArrowLeft, Plus, CircleCheck, Document, Connection,
  DataLine, TrendCharts, QuestionFilled
} from '@element-plus/icons-vue'

const router = useRouter()
const route = useRoute()
const modelStore = useModelStore()
const projectStore = useProjectStore()

const saving = ref(false)
const correlationDialogVisible = ref(false)
const selectedAssumptionId = ref<string>('')
const selectedForecastId = ref<string>('')

/** 拖拽索引 */
const dragIndex = ref<number>(-1)

/** 项目名称 */
const projectName = computed(() => projectStore.currentProject?.name || '未选择项目')

/** 右侧面板标题 */
const rightPanelTitle = computed(() => {
  if (selectedAssumption.value) return '编辑假设'
  if (selectedForecast.value) return '编辑预测'
  return '属性面板'
})

/** 选中的假设 */
const selectedAssumption = computed(() =>
  modelStore.currentModel.assumptions.find((a) => a.id === selectedAssumptionId.value)
)

/** 选中的预测 */
const selectedForecast = computed(() =>
  modelStore.currentModel.forecasts.find((f) => f.id === selectedForecastId.value)
)

/** 分布类型中文标签 */
function distributionLabel(type: string): string {
  const labels: Record<string, string> = {
    normal: '正态',
    lognormal: '对数正态',
    uniform: '均匀',
    triangular: '三角',
    beta: 'Beta',
    betaPert: 'PERT',
    gamma: 'Gamma',
    weibull: 'Weibull',
    exponential: '指数',
    poisson: '泊松',
    binomial: '二项',
    discrete: '离散',
    custom: '自定义'
  }
  return labels[type] || type
}

/** 生成唯一 ID */
function genId(): string {
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/** 选择假设 */
function selectAssumption(assumption: Assumption) {
  selectedAssumptionId.value = assumption.id
  selectedForecastId.value = ''
}

/** 选择预测 */
function selectForecast(forecast: Forecast) {
  selectedForecastId.value = forecast.id
  selectedAssumptionId.value = ''
}

/** 单元格点击 */
function onCellClick(cellRef: string) {
  const assumption = modelStore.currentModel.assumptions.find((a) => a.cell_ref === cellRef)
  if (assumption) {
    selectAssumption(assumption)
    return
  }
  const forecast = modelStore.currentModel.forecasts.find((f) => f.cell_ref === cellRef)
  if (forecast) {
    selectForecast(forecast)
  }
}

/** 单元格值更新 */
function onCellUpdate(cellRef: string, value: string) {
  if (!modelStore.currentModel.spreadsheet_data) {
    modelStore.currentModel.spreadsheet_data = {}
  }
  ;(modelStore.currentModel.spreadsheet_data as Record<string, unknown>)[cellRef] = value
}

/** 右键设为假设 */
function onSetAssumption(cellRef: string) {
  // 检查是否已存在
  const existing = modelStore.currentModel.assumptions.find((a) => a.cell_ref === cellRef)
  if (existing) {
    selectAssumption(existing)
    return
  }

  const newAssumption: Assumption = {
    id: genId(),
    cell_ref: cellRef,
    name: `假设_${cellRef}`,
    distribution: {
      type: 'normal',
      params: { mean: 0, std: 1 }
    }
  }
  modelStore.addAssumption(newAssumption)
  selectAssumption(newAssumption)
  ElMessage.success(`已将 ${cellRef} 设为假设`)
}

/** 右键设为预测 */
function onSetForecast(cellRef: string) {
  const existing = modelStore.currentModel.forecasts.find((f) => f.cell_ref === cellRef)
  if (existing) {
    selectForecast(existing)
    return
  }

  const newForecast: Forecast = {
    id: genId(),
    cell_ref: cellRef,
    name: `预测_${cellRef}`,
    formula: `=${cellRef}`
  }
  modelStore.addForecast(newForecast)
  selectForecast(newForecast)
  ElMessage.success(`已将 ${cellRef} 设为预测`)
}

/** 清除单元格 */
function onClearCell(cellRef: string) {
  // 删除关联假设
  const assumption = modelStore.currentModel.assumptions.find((a) => a.cell_ref === cellRef)
  if (assumption) {
    modelStore.removeAssumption(assumption.id)
    if (selectedAssumptionId.value === assumption.id) {
      selectedAssumptionId.value = ''
    }
  }
  // 删除关联预测
  const forecast = modelStore.currentModel.forecasts.find((f) => f.cell_ref === cellRef)
  if (forecast) {
    modelStore.removeForecast(forecast.id)
    if (selectedForecastId.value === forecast.id) {
      selectedForecastId.value = ''
    }
  }
  // 清除值
  if (modelStore.currentModel.spreadsheet_data) {
    delete (modelStore.currentModel.spreadsheet_data as Record<string, unknown>)[cellRef]
  }
  ElMessage.success(`已清除 ${cellRef}`)
}

/** 快速新建假设 */
function quickAddAssumption() {
  // 找一个空闲单元格
  const cells = ['A1', 'B1', 'C1', 'D1', 'A2', 'B2', 'C2', 'D2', 'A3', 'B3']
  const usedCells = new Set([
    ...modelStore.currentModel.assumptions.map((a) => a.cell_ref),
    ...modelStore.currentModel.forecasts.map((f) => f.cell_ref)
  ])
  const freeCell = cells.find((c) => !usedCells.has(c)) || `A${modelStore.currentModel.assumptions.length + 1}`
  onSetAssumption(freeCell)
}

/** 快速新建预测 */
function quickAddForecast() {
  const cells = ['E1', 'E2', 'E3', 'E4', 'E5', 'D5', 'C5', 'B5']
  const usedCells = new Set([
    ...modelStore.currentModel.assumptions.map((a) => a.cell_ref),
    ...modelStore.currentModel.forecasts.map((f) => f.cell_ref)
  ])
  const freeCell = cells.find((c) => !usedCells.has(c)) || `E${modelStore.currentModel.forecasts.length + 1}`
  onSetForecast(freeCell)
}

/** 假设保存 */
function onAssumptionSave(updated: Assumption) {
  modelStore.updateAssumption(updated.id, updated)
  ElMessage.success('假设已更新')
}

/** 假设删除 */
function onAssumptionDelete(id: string) {
  modelStore.removeAssumption(id)
  selectedAssumptionId.value = ''
  ElMessage.success('假设已删除')
}

/** 预测保存 */
function onForecastSave(updated: Forecast) {
  modelStore.updateForecast(updated.id, updated)
  ElMessage.success('预测已更新')
}

/** 预测删除 */
function onForecastDelete(id: string) {
  modelStore.removeForecast(id)
  selectedForecastId.value = ''
  ElMessage.success('预测已删除')
}

/** 相关性保存 */
function onCorrelationSave(correlations: Correlation[]) {
  modelStore.updateCorrelations(correlations)
  ElMessage.success('相关性矩阵已保存')
}

/** 拖拽排序 */
function onDragStart(index: number) {
  dragIndex.value = index
}

function onDragOver(_index: number) {
  // 允许拖放
}

function onDrop(index: number) {
  if (dragIndex.value === -1 || dragIndex.value === index) return
  const assumptions = [...modelStore.currentModel.assumptions]
  const [moved] = assumptions.splice(dragIndex.value, 1)
  assumptions.splice(index, 0, moved)
  modelStore.currentModel.assumptions = assumptions
  dragIndex.value = -1
}

/** 保存模型 */
async function handleSave() {
  const projectId = projectStore.currentProject?.id
  if (!projectId) {
    ElMessage.warning('请先选择项目')
    router.push('/projects')
    return
  }
  saving.value = true
  try {
    await modelStore.saveModel(projectId)
    ElMessage.success('模型保存成功')
  } catch {
    ElMessage.error('保存失败')
  } finally {
    saving.value = false
  }
}

/** 验证模型 */
async function handleValidate() {
  const projectId = projectStore.currentProject?.id
  if (!projectId) {
    ElMessage.warning('请先选择项目')
    return
  }
  try {
    const result = await modelStore.validateModel(projectId)
    if (result.valid) {
      ElMessage.success('模型验证通过')
    } else {
      ElMessage.warning(`验证失败：${result.errors.join('; ')}`)
    }
  } catch {
    ElMessage.error('验证请求失败')
  }
}

onMounted(async () => {
  // 如果 URL 中有项目 ID，加载模型
  const projectId = (route.query.projectId as string) || projectStore.currentProject?.id
  if (projectId) {
    if (!projectStore.currentProject) {
      await projectStore.fetchProject(projectId)
    }
    try {
      await modelStore.loadModel(projectId)
    } catch {
      // 模型可能还不存在，使用空模型
    }
  }
})
</script>

<style lang="scss" scoped>
.modeler-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: #f0f2f5;
}

.modeler-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  background: #fff;
  border-bottom: 1px solid #e4e7ed;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);

  .toolbar-left {
    display: flex;
    align-items: center;
    gap: 8px;

    .project-name {
      font-size: 16px;
      font-weight: 600;
      color: #303133;
    }
  }

  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

.modeler-body {
  display: flex;
  flex: 1;
  gap: 1px;
  background: #e4e7ed;
  overflow: hidden;
}

.left-panel,
.center-panel,
.right-panel {
  display: flex;
  flex-direction: column;
  background: #fff;
}

.left-panel {
  width: 280px;
  flex-shrink: 0;
}

.center-panel {
  flex: 1;
  overflow: hidden;
}

.right-panel {
  width: 340px;
  flex-shrink: 0;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  font-size: 14px;
  font-weight: 600;
  color: #303133;
  border-bottom: 1px solid #f0f0f0;
  background: #fafafa;

  .help-icon {
    cursor: pointer;
    color: #909399;
  }
}

.panel-content {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
}

/* 假设卡片 */
.assumption-card,
.forecast-card {
  padding: 10px 12px;
  margin-bottom: 8px;
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    border-color: #c0c4cc;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
  }

  &.active {
    border-color: #409eff;
    background: #ecf5ff;
  }

  .card-header {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;

    .card-title {
      font-size: 13px;
      font-weight: 600;
      color: #303133;
    }
  }

  .card-info {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;

    .formula-preview {
      font-size: 11px;
      color: #909399;
      font-family: monospace;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
}

.forecast-card {
  &.active {
    border-color: #67c23a;
    background: #f0f9ff;
  }
}

.empty-editor {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}
</style>
