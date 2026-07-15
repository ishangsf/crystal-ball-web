<template>
  <div class="spreadsheet-grid">
    <table class="spreadsheet-table">
      <thead>
        <tr>
          <th class="corner-cell"></th>
          <th v-for="col in cols" :key="col" class="col-header">{{ col }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row">
          <td class="row-header">{{ row }}</td>
          <td
            v-for="col in cols"
            :key="`${col}${row}`"
            class="cell"
            :class="getCellClass(`${col}${row}`)"
            :contenteditable="!readonly"
            @click="onCellClick(`${col}${row}`)"
            @blur="onCellBlur($event, `${col}${row}`)"
            @contextmenu.prevent="onContextMenu($event, `${col}${row}`)"
          >{{ getCellValue(`${col}${row}`) }}</td>
        </tr>
      </tbody>
    </table>

    <!-- 右键菜单 -->
    <div
      v-if="contextMenu.visible"
      class="context-menu"
      :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
    >
      <div class="context-menu-item" @click="setAssumption">
        <el-icon color="#409eff"><Plus /></el-icon>
        设为假设
      </div>
      <div class="context-menu-item" @click="setForecast">
        <el-icon color="#67c23a"><Plus /></el-icon>
        设为预测
      </div>
      <div class="context-menu-item danger" @click="clearCell">
        <el-icon color="#f56c6c"><Delete /></el-icon>
        清除
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import type { Model } from '@/types'
import { Plus, Delete } from '@element-plus/icons-vue'

interface Props {
  model: Model
  readonly?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  readonly: false
})

const emit = defineEmits<{
  cellClick: [cellRef: string]
  cellUpdate: [cellRef: string, value: string]
  setAssumption: [cellRef: string]
  setForecast: [cellRef: string]
  clearCell: [cellRef: string]
}>()

const rows = [1, 2, 3, 4, 5]
const cols = ['A', 'B', 'C', 'D', 'E']

/** 选中单元格 */
const selectedCell = ref<string>('')

/** 右键菜单状态 */
const contextMenu = ref({
  visible: false,
  x: 0,
  y: 0,
  cellRef: ''
})

/** 假设单元格集合 */
const assumptionCells = computed(() => {
  const set = new Set<string>()
  props.model.assumptions.forEach((a) => set.add(a.cell_ref))
  return set
})

/** 预测单���格集合 */
const forecastCells = computed(() => {
  const set = new Set<string>()
  props.model.forecasts.forEach((f) => set.add(f.cell_ref))
  return set
})

/** 获取单元格值 */
function getCellValue(cellRef: string): string {
  const data = props.model.spreadsheet_data as Record<string, unknown>
  const val = data?.[cellRef]
  if (val === undefined || val === null) return ''
  return String(val)
}

/** 获取单元格 CSS 类 */
function getCellClass(cellRef: string): Record<string, boolean> {
  return {
    selected: selectedCell.value === cellRef,
    assumption: assumptionCells.value.has(cellRef),
    forecast: forecastCells.value.has(cellRef)
  }
}

/** 单元格点击 */
function onCellClick(cellRef: string) {
  selectedCell.value = cellRef
  emit('cellClick', cellRef)
}

/** 单元格失焦（更新值） */
function onCellBlur(event: FocusEvent, cellRef: string) {
  const value = (event.target as HTMLElement).innerText.trim()
  const currentVal = getCellValue(cellRef)
  if (value !== currentVal) {
    emit('cellUpdate', cellRef, value)
  }
}

/** 右键菜单 */
function onContextMenu(event: MouseEvent, cellRef: string) {
  selectedCell.value = cellRef
  contextMenu.value = {
    visible: true,
    x: event.clientX,
    y: event.clientY,
    cellRef
  }
}

/** 设为假设 */
function setAssumption() {
  emit('setAssumption', contextMenu.value.cellRef)
  contextMenu.value.visible = false
}

/** 设为预测 */
function setForecast() {
  emit('setForecast', contextMenu.value.cellRef)
  contextMenu.value.visible = false
}

/** 清除单元格 */
function clearCell() {
  emit('clearCell', contextMenu.value.cellRef)
  contextMenu.value.visible = false
}

/** 点击外部关闭右键菜单 */
function closeContextMenu() {
  contextMenu.value.visible = false
}

onMounted(() => {
  document.addEventListener('click', closeContextMenu)
})

onUnmounted(() => {
  document.removeEventListener('click', closeContextMenu)
})
</script>

<style lang="scss" scoped>
.spreadsheet-grid {
  position: relative;
  overflow: auto;
}

.spreadsheet-table {
  border-collapse: collapse;
  width: 100%;
  font-size: 13px;
  user-select: none;

  .corner-cell,
  .col-header,
  .row-header {
    background: #f5f7fa;
    border: 1px solid #e4e7ed;
    text-align: center;
    font-weight: 600;
    color: #606266;
    padding: 6px 8px;
    min-width: 80px;
  }

  .col-header,
  .row-header {
    width: 40px;
  }

  .cell {
    border: 1px solid #e4e7ed;
    padding: 6px 8px;
    min-height: 28px;
    outline: none;
    transition: background 0.15s;
    cursor: cell;

    &:hover {
      background: #f5f7fa;
    }

    &.selected {
      background: #ecf5ff;
      border-color: #409eff;
      box-shadow: inset 0 0 0 1px #409eff;
    }

    &.assumption {
      border-color: #409eff;
      border-width: 2px;
      background: #f0f7ff;
    }

    &.forecast {
      border-color: #67c23a;
      border-width: 2px;
      background: #f0f9ff;
    }

    &:focus {
      background: #fff;
      border-color: #409eff;
    }
  }
}

.context-menu {
  position: fixed;
  z-index: 9999;
  background: #fff;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
  padding: 4px 0;
  min-width: 140px;

  .context-menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px;
    cursor: pointer;
    font-size: 13px;
    color: #303133;

    &:hover {
      background: #f5f7fa;
    }

    &.danger {
      color: #f56c6c;
    }
  }
}
</style>
