<template>
  <div class="forecast-editor">
    <el-form label-position="top" size="small">
      <!-- 预测名称 -->
      <el-form-item label="预测名称">
        <el-input v-model="localForecast.name" placeholder="例如：总利润" />
      </el-form-item>

      <!-- 单元格引用 -->
      <el-form-item label="单元格引用">
        <el-input v-model="localForecast.cell_ref" placeholder="例如：E5" disabled />
      </el-form-item>

      <!-- 公式输入 -->
      <el-form-item label="公式">
        <el-input
          v-model="localForecast.formula"
          type="textarea"
          :rows="3"
          placeholder="例如：=A1*B1-C1"
        />
      </el-form-item>

      <!-- 可用单元格引用快捷按钮 -->
      <el-form-item label="可用单元格引用">
        <div class="cell-ref-buttons">
          <el-button
            v-for="cell in availableCells"
            :key="cell"
            size="small"
            @click="insertCellRef(cell)"
          >
            {{ cell }}
          </el-button>
        </div>
      </el-form-item>

      <!-- 公式验证 -->
      <el-form-item>
        <el-button :icon="CircleCheck" @click="validateFormula">
          验证公式
        </el-button>
        <el-tag v-if="validationResult !== null" :type="validationResult ? 'success' : 'danger'" class="validation-tag">
          {{ validationResult ? '公式有效' : '公式无效' }}
        </el-tag>
      </el-form-item>

      <!-- 操作按钮 -->
      <div class="editor-actions">
        <el-button type="primary" :icon="Check" @click="handleSave">保存</el-button>
        <el-button type="danger" :icon="Delete" @click="handleDelete">删除</el-button>
      </div>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, watch } from 'vue'
import type { Forecast } from '@/types'
import { Check, Delete, CircleCheck } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'

interface Props {
  forecast: Forecast
  modelValue?: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{
  save: [forecast: Forecast]
  delete: [id: string]
}>()

/** 本地副本 */
const localForecast = reactive<Forecast>({ ...props.forecast })

/** 公式验证结果 */
const validationResult = ref<boolean | null>(null)

/** 可用单元格引用 */
const availableCells = [
  'A1', 'B1', 'C1', 'D1', 'E1',
  'A2', 'B2', 'C2', 'D2', 'E2',
  'A3', 'B3', 'C3', 'D3', 'E3',
  'A4', 'B4', 'C4', 'D4', 'E4',
  'A5', 'B5', 'C5', 'D5', 'E5'
]

/** 插入单元格引用 */
function insertCellRef(cell: string) {
  localForecast.formula = (localForecast.formula || '') + cell
}

/** 验证公式（简单检查） */
function validateFormula() {
  if (!localForecast.formula) {
    ElMessage.warning('请先输入公式')
    validationResult.value = false
    return
  }

  // 简单验证：非空且包含合法字符
  const pattern = /^[=+\-*/().A-Z0-9\s]+$/
  validationResult.value = pattern.test(localForecast.formula)

  if (validationResult.value) {
    ElMessage.success('公式格式验证通过')
  } else {
    ElMessage.error('公式包含非法字符')
  }
}

/** 保存 */
function handleSave() {
  emit('save', { ...localForecast })
}

/** 删除 */
function handleDelete() {
  emit('delete', localForecast.id)
}

/** 监听外部变化 */
watch(() => props.forecast, (newVal) => {
  Object.assign(localForecast, newVal)
  validationResult.value = null
}, { deep: true })
</script>

<style lang="scss" scoped>
.forecast-editor {
  .cell-ref-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;

    .el-button {
      margin: 0;
      padding: 4px 10px;
      font-size: 12px;
      font-family: monospace;
    }
  }

  .validation-tag {
    margin-left: 8px;
  }

  .editor-actions {
    display: flex;
    gap: 8px;
    margin-top: 16px;

    .el-button {
      flex: 1;
    }
  }
}
</style>
