<template>
  <el-dialog
    v-model="visible"
    title="相关性矩阵"
    width="700px"
    @close="handleClose"
  >
    <div class="correlation-matrix-wrapper">
      <el-empty v-if="assumptions.length < 2" description="至少需要 2 个假设变量才能设置相关性" />

      <template v-else>
        <table class="correlation-matrix">
          <thead>
            <tr>
              <th></th>
              <th v-for="a in assumptions" :key="a.id" class="matrix-header">
                {{ a.name }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(rowA, i) in assumptions" :key="rowA.id">
              <td class="matrix-row-header">{{ rowA.name }}</td>
              <td v-for="(rowB, j) in assumptions" :key="rowB.id" class="matrix-cell">
                <!-- 对角线固定 1.0 -->
                <span v-if="i === j" class="diagonal-value">1.00</span>
                <el-input-number
                  v-else
                  v-model="matrix[i][j]"
                  :min="-1"
                  :max="1"
                  :step="0.1"
                  :precision="2"
                  size="small"
                  controls-position="right"
                  style="width: 100px"
                  @change="onCellChange(i, j)"
                />
              </td>
            </tr>
          </tbody>
        </table>

        <el-alert
          type="info"
          :closable="false"
          class="matrix-hint"
          title="对角线固定为 1.0，矩阵自动对称（修改上三角自动填充下三角）"
        />
      </template>
    </div>

    <template #footer>
      <el-button @click="handleClose">取消</el-button>
      <el-button type="primary" :disabled="assumptions.length < 2" @click="handleSave">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import type { Assumption, Correlation } from '@/types'

interface Props {
  modelValue: boolean
  assumptions: Assumption[]
  correlations: Correlation[]
}

const props = defineProps<Props>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [correlations: Correlation[]]
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (val) => emit('update:modelValue', val)
})

/** 矩阵数据 */
const matrix = ref<number[][]>([])

/** 初始化矩阵 */
function initMatrix() {
  const n = props.assumptions.length
  const m: number[][] = []

  for (let i = 0; i < n; i++) {
    m.push(new Array(n).fill(0))
  }

  // 对角线设为 1
  for (let i = 0; i < n; i++) {
    m[i][i] = 1
  }

  // 从 correlations 填充
  props.correlations.forEach((c) => {
    const i = props.assumptions.findIndex((a) => a.id === c.assumption1_id)
    const j = props.assumptions.findIndex((a) => a.id === c.assumption2_id)
    if (i !== -1 && j !== -1) {
      m[i][j] = c.coefficient
      m[j][i] = c.coefficient
    }
  })

  matrix.value = m
}

/** 单元格变化时对称填充 */
function onCellChange(i: number, j: number) {
  matrix.value[j][i] = matrix.value[i][j]
}

/** 保存 */
function handleSave() {
  const n = props.assumptions.length
  const correlations: Correlation[] = []

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      correlations.push({
        assumption1_id: props.assumptions[i].id,
        assumption2_id: props.assumptions[j].id,
        coefficient: matrix.value[i][j]
      })
    }
  }

  emit('save', correlations)
  visible.value = false
}

/** 关闭 */
function handleClose() {
  visible.value = false
}

watch(() => props.modelValue, (val) => {
  if (val) {
    initMatrix()
  }
})
</script>

<style lang="scss" scoped>
.correlation-matrix-wrapper {
  overflow-x: auto;
}

.correlation-matrix {
  border-collapse: collapse;
  width: 100%;
  font-size: 13px;

  .matrix-header,
  .matrix-row-header {
    background: #f5f7fa;
    border: 1px solid #e4e7ed;
    padding: 8px 12px;
    text-align: center;
    font-weight: 600;
    color: #606266;
    white-space: nowrap;
  }

  .matrix-cell {
    border: 1px solid #e4e7ed;
    padding: 6px;
    text-align: center;
  }

  .diagonal-value {
    font-weight: 600;
    color: #909399;
  }
}

.matrix-hint {
  margin-top: 12px;
}
</style>
