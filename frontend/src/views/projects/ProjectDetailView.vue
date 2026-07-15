<template>
  <div class="project-detail">
    <el-page-header @back="$router.push('/projects')" :content="project?.name || '项目详情'" />

    <div class="project-info" v-if="project">
      <el-descriptions :column="2" border>
        <el-descriptions-item label="项目名称">{{ project.name }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ formatDateTime(project.created_at) }}</el-descriptions-item>
        <el-descriptions-item label="更新时间">{{ formatDateTime(project.updated_at) }}</el-descriptions-item>
        <el-descriptions-item label="描述">{{ project.description || '-' }}</el-descriptions-item>
      </el-descriptions>

      <div class="action-bar">
        <el-button type="primary" @click="goToModeler">
          <el-icon><Edit /></el-icon> 进入建模工作台
        </el-button>
        <el-button type="success" @click="goToSimulation" :disabled="!hasModel">
          <el-icon><VideoPlay /></el-icon> 运行模拟
        </el-button>
        <el-button @click="goToAnalytics" :disabled="!hasResults">
          <el-icon><DataAnalysis /></el-icon> 查看分析结果
        </el-button>
      </div>

      <h3>模拟历史</h3>
      <el-table :data="simulations" v-loading="loading" empty-text="暂无模拟记录">
        <el-table-column prop="task_id" label="任务ID" width="200" />
        <el-table-column prop="status" label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="statusType(row.status)">{{ row.status }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="trials_completed" label="试验次数" width="120" />
        <el-table-column label="完成时间" width="180">
          <template #default="{ row }">
            {{ row.completed_at ? formatDateTime(row.completed_at) : '-' }}
          </template>
        </el-table-column>
        <el-table-column label="操作">
          <template #default="{ row }">
            <el-button
              size="small"
              type="primary"
              :disabled="row.status !== 'completed'"
              @click="viewResult(row)"
            >
              查看结果
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-empty v-else description="项目不存在" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Edit, VideoPlay, DataAnalysis } from '@element-plus/icons-vue'
import { getProject, listSimulations } from '@/api/project'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import { formatDateTime } from '@/utils/format'
import type { Project } from '@/types'

const route = useRoute()
const router = useRouter()
const projectStore = useProjectStore()
const simulationStore = useSimulationStore()

const project = ref<Project | null>(null)
const simulations = ref<any[]>([])
const loading = ref(false)

const hasModel = computed(() => !!project.value)
const hasResults = computed(() => simulations.value.some((s: any) => s.status === 'completed'))

onMounted(async () => {
  const id = route.params.id as string
  if (!id) return
  try {
    project.value = await getProject(id)
    projectStore.setCurrentProject(project.value)
  } catch {
    project.value = null
  }
  loading.value = true
  try {
    simulations.value = await listSimulations(id)
  } finally {
    loading.value = false
  }
})

function goToModeler() {
  router.push('/modeler')
}

function goToSimulation() {
  router.push('/simulation')
}

function goToAnalytics() {
  router.push('/analytics')
}

function viewResult(row: any) {
  simulationStore.setResult(row)
  router.push('/analytics')
}

function statusType(status: string) {
  const map: Record<string, string> = {
    completed: 'success',
    running: 'warning',
    failed: 'danger',
    cancelled: 'info',
    pending: ''
  }
  return map[status] || ''
}
</script>

<style scoped lang="scss">
.project-detail {
  padding: 8px 0;
}

.project-info {
  margin-top: 20px;
}

.action-bar {
  margin: 20px 0;
  display: flex;
  gap: 12px;
}

h3 {
  margin: 24px 0 12px;
  font-size: 16px;
  font-weight: 600;
}
</style>
