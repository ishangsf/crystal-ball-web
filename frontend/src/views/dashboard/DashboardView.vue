<template>
  <div class="dashboard-view">
    <!-- 统计卡片 -->
    <el-row :gutter="20" class="stats-row">
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <el-statistic title="项目数" :value="stats.projectCount">
            <template #prefix>
              <el-icon color="#409eff" :size="20"><FolderOpened /></el-icon>
            </template>
          </el-statistic>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <el-statistic title="模拟次数" :value="stats.simulationCount">
            <template #prefix>
              <el-icon color="#67c23a" :size="20"><VideoPlay /></el-icon>
            </template>
          </el-statistic>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <el-statistic title="优化次数" :value="stats.optimizerCount">
            <template #prefix>
              <el-icon color="#e6a23c" :size="20"><TrendCharts /></el-icon>
            </template>
          </el-statistic>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <el-statistic title="活跃模型" :value="stats.activeModels">
            <template #prefix>
              <el-icon color="#f56c6c" :size="20"><Edit /></el-icon>
            </template>
          </el-statistic>
        </el-card>
      </el-col>
    </el-row>

    <!-- 快速入口 -->
    <el-row :gutter="20" class="quick-actions-row">
      <el-col :span="8">
        <el-card shadow="hover" class="action-card" @click="router.push('/projects')">
          <el-icon :size="36" color="#409eff"><FolderAdd /></el-icon>
          <h3>新建项目</h3>
          <p>创建新的风险分析项目</p>
        </el-card>
      </el-col>
      <el-col :span="8">
        <el-card shadow="hover" class="action-card" @click="router.push('/modeler')">
          <el-icon :size="36" color="#67c23a"><Edit /></el-icon>
          <h3>打开建模工作台</h3>
          <p>定义假设变量与预测公式</p>
        </el-card>
      </el-col>
      <el-col :span="8">
        <el-card shadow="hover" class="action-card" @click="router.push('/simulation')">
          <el-icon :size="36" color="#e6a23c"><VideoPlay /></el-icon>
          <h3>运行模拟</h3>
          <p>执行蒙特卡洛模拟分析</p>
        </el-card>
      </el-col>
    </el-row>

    <!-- 最近项目 -->
    <el-card shadow="never" class="recent-projects-card">
      <template #header>
        <div class="card-header">
          <span>最近项目</span>
          <el-button text type="primary" @click="router.push('/projects')">查看全部</el-button>
        </div>
      </template>

      <el-table
        v-loading="loading"
        :data="recentProjects"
        style="width: 100%"
        @row-click="(row: Project) => openProject(row)"
      >
        <el-table-column prop="name" label="项目名称" min-width="160" />
        <el-table-column prop="description" label="描述" min-width="200" show-overflow-tooltip />
        <el-table-column prop="updated_at" label="更新时间" width="180">
          <template #default="{ row }">
            {{ formatDate(row.updated_at) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120" align="center">
          <template #default="{ row }">
            <el-button text type="primary" @click.stop="openProject(row)">进入</el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty description="暂无项目，点击「新建项目」开始" />
        </template>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useProjectStore } from '@/stores/project'
import { useModelStore } from '@/stores/model'
import type { Project } from '@/types'
import {
  FolderOpened, VideoPlay, TrendCharts, Edit,
  FolderAdd
} from '@element-plus/icons-vue'

const router = useRouter()
const projectStore = useProjectStore()
const modelStore = useModelStore()

const loading = ref(false)

/** 统计数据 */
const stats = computed(() => ({
  projectCount: projectStore.projectList.length,
  simulationCount: 0,
  optimizerCount: 0,
  activeModels: modelStore.currentModel.assumptions.length > 0 ? 1 : 0
}))

/** 最近项目（取前5个） */
const recentProjects = computed(() => projectStore.projectList.slice(0, 5))

/** 格式化日期 */
function formatDate(dateStr: string): string {
  if (!dateStr) return '-'
  const d = new Date(dateStr)
  return d.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** 打开项目 → 进入建模工作台 */
function openProject(project: Project) {
  projectStore.setCurrentProject(project)
  router.push('/modeler')
}

onMounted(async () => {
  loading.value = true
  try {
    await projectStore.loadProjects()
  } finally {
    loading.value = false
  }
})
</script>

<style lang="scss" scoped>
.dashboard-view {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.stats-row {
  margin-bottom: 0;

  .stat-card {
    border-radius: 8px;
  }
}

.quick-actions-row {
  .action-card {
    text-align: center;
    cursor: pointer;
    transition: transform 0.2s;
    border-radius: 8px;

    &:hover {
      transform: translateY(-4px);
    }

    h3 {
      margin: 12px 0 4px;
      font-size: 16px;
      color: #303133;
    }

    p {
      margin: 0;
      font-size: 13px;
      color: #909399;
    }
  }
}

.recent-projects-card {
  border-radius: 8px;

  .card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;

    span {
      font-size: 16px;
      font-weight: 600;
    }
  }

  :deep(.el-table__row) {
    cursor: pointer;
  }
}
</style>
