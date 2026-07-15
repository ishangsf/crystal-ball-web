import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getModel as getModelApi, saveModel as saveModelApi, validateModel as validateModelApi } from '@/api/model'
import type { Model, Assumption, Forecast, Correlation } from '@/types'

export const useModelStore = defineStore('model', () => {
  const currentModel = ref<Model>({
    assumptions: [],
    forecasts: [],
    correlations: [],
    spreadsheet_data: {}
  })

  /** 添加假设变量 */
  function addAssumption(assumption: Assumption) {
    currentModel.value.assumptions.push(assumption)
  }

  /** 更新假设变量 */
  function updateAssumption(id: string, updates: Partial<Assumption>) {
    const index = currentModel.value.assumptions.findIndex((a) => a.id === id)
    if (index !== -1) {
      currentModel.value.assumptions[index] = { ...currentModel.value.assumptions[index], ...updates }
    }
  }

  /** 删除假设变量 */
  function removeAssumption(id: string) {
    currentModel.value.assumptions = currentModel.value.assumptions.filter((a) => a.id !== id)
    // 同步删除相关相关性
    currentModel.value.correlations = currentModel.value.correlations.filter(
      (c) => c.assumption1_id !== id && c.assumption2_id !== id
    )
  }

  /** 添加预测变量 */
  function addForecast(forecast: Forecast) {
    currentModel.value.forecasts.push(forecast)
  }

  /** 更新预测变量 */
  function updateForecast(id: string, updates: Partial<Forecast>) {
    const index = currentModel.value.forecasts.findIndex((f) => f.id === id)
    if (index !== -1) {
      currentModel.value.forecasts[index] = { ...currentModel.value.forecasts[index], ...updates }
    }
  }

  /** 删除预测变量 */
  function removeForecast(id: string) {
    currentModel.value.forecasts = currentModel.value.forecasts.filter((f) => f.id !== id)
  }

  /** 更新相关性列表 */
  function updateCorrelations(correlations: Correlation[]) {
    currentModel.value.correlations = correlations
  }

  /** 加载模型 */
  async function loadModel(projectId: string) {
    currentModel.value = await getModelApi(projectId)
  }

  /** 保存模型 */
  async function saveModel(projectId: string) {
    currentModel.value = await saveModelApi(projectId, currentModel.value)
  }

  /** 验证模型 */
  async function validateModel(projectId: string) {
    return await validateModelApi(projectId, currentModel.value)
  }

  return {
    currentModel,
    addAssumption,
    updateAssumption,
    removeAssumption,
    addForecast,
    updateForecast,
    removeForecast,
    updateCorrelations,
    loadModel,
    saveModel,
    validateModel
  }
})
