<template>
  <div class="project-list-view">
    <!-- 顶部操作栏 -->
    <el-card shadow="never" class="toolbar-card">
      <div class="toolbar">
        <el-input
          v-model="searchQuery"
          placeholder="搜索项目名称..."
          :prefix-icon="Search"
          clearable
          style="width: 300px"
        />
        <el-button type="primary" :icon="Plus" @click="openCreateDialog">
          新建项目
        </el-button>
      </div>
    </el-card>

    <!-- 项目列表 -->
    <el-card shadow="never" class="table-card">
      <el-table
        v-loading="loading"
        :data="paginatedProjects"
        style="width: 100%"
        @row-click="(row: Project) => enterProject(row)"
      >
        <el-table-column prop="name" label="项目名称" min-width="160" />
        <el-table-column prop="description" label="描述" min-width="200" show-overflow-tooltip />
        <el-table-column prop="created_at" label="创建时间" width="180">
          <template #default="{ row }">{{ formatDate(row.created_at) }}</template>
        </el-table-column>
        <el-table-column prop="updated_at" label="更新时间" width="180">
          <template #default="{ row }">{{ formatDate(row.updated_at) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="220" align="center" fixed="right">
          <template #default="{ row }">
            <el-button text type="primary" :icon="Edit" @click.stop="openEditDialog(row)">编辑</el-button>
            <el-button text type="danger" :icon="Delete" @click.stop="handleDelete(row)">删除</el-button>
            <el-button text type="success" :icon="Right" @click.stop="enterProject(row)">建模</el-button>
          </template>
        </el-table-column>

        <template #empty>
          <el-empty description="暂无项目" />
        </template>
      </el-table>

      <!-- 分页 -->
      <div class="pagination-wrapper">
        <el-pagination
          v-model:current-page="currentPage"
          v-model:page-size="pageSize"
          :total="filteredProjects.length"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next, jumper"
          background
        />
      </div>
    </el-card>

    <!-- 新建/编辑对话框 -->
    <el-dialog
      v-model="dialogVisible"
      :title="editingProject ? '编辑项目' : '新建项目'"
      width="500px"
    >
      <el-form
        ref="projectFormRef"
        :model="projectForm"
        :rules="projectRules"
        label-width="80px"
      >
        <el-form-item label="名称" prop="name">
          <el-input v-model="projectForm.name" placeholder="请输入项目名称" />
        </el-form-item>
        <el-form-item label="描述" prop="description">
          <el-input
            v-model="projectForm.description"
            type="textarea"
            :rows="3"
            placeholder="请输入项目描述（可选）"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useProjectStore } from '@/stores/project'
import { updateProject } from '@/api/project'
import type { Project } from '@/types'
import { ElMessageBox, ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { Search, Plus, Edit, Delete, Right } from '@element-plus/icons-vue'

const router = useRouter()
const projectStore = useProjectStore()

const loading = ref(false)
const submitting = ref(false)
const searchQuery = ref('')
const currentPage = ref(1)
const pageSize = ref(10)

const dialogVisible = ref(false)
const editingProject = ref<Project | null>(null)
const projectFormRef = ref<FormInstance>()

const projectForm = reactive({
  name: '',
  description: ''
})

const projectRules: FormRules = {
  name: [{ required: true, message: '请输入项目名称', trigger: 'blur' }]
}

/** 过滤后的项目列表 */
const filteredProjects = computed(() => {
  if (!searchQuery.value) return projectStore.projectList
  const q = searchQuery.value.toLowerCase()
  return projectStore.projectList.filter(
    (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
  )
})

/** 分页后的项目列表 */
const paginatedProjects = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredProjects.value.slice(start, start + pageSize.value)
})

/** 格式化日期 */
function formatDate(dateStr: string): string {
  if (!dateStr) return '-'
  return new Date(dateStr).toLocaleString('zh-CN')
}

/** 打开新建对话框 */
function openCreateDialog() {
  editingProject.value = null
  projectForm.name = ''
  projectForm.description = ''
  dialogVisible.value = true
}

/** 打开编辑对话框 */
function openEditDialog(project: Project) {
  editingProject.value = project
  projectForm.name = project.name
  projectForm.description = project.description
  dialogVisible.value = true
}

/** 提交新建/编辑 */
async function handleSubmit() {
  if (!projectFormRef.value) return
  await projectFormRef.value.validate(async (valid) => {
    if (!valid) return
    submitting.value = true
    try {
      if (editingProject.value) {
        await updateProject(editingProject.value.id, { name: projectForm.name, description: projectForm.description })
        ElMessage.success('项目更新成功')
      } else {
        await projectStore.createProject(projectForm.name, projectForm.description)
        ElMessage.success('项目创建成功')
      }
      dialogVisible.value = false
      await projectStore.loadProjects()
    } catch {
      ElMessage.error('操作失败')
    } finally {
      submitting.value = false
    }
  })
}

/** 删除项目 */
async function handleDelete(project: Project) {
  try {
    await ElMessageBox.confirm(`确定要删除项目「${project.name}」吗？`, '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
    await projectStore.deleteProject(project.id)
    ElMessage.success('项目已删除')
  } catch {
    // 用户取消
  }
}

/** 进入项目建模 */
function enterProject(project: Project) {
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
.project-list-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.toolbar-card {
  border-radius: 8px;

  .toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
}

.table-card {
  border-radius: 8px;

  :deep(.el-table__row) {
    cursor: pointer;
  }
}

.pagination-wrapper {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
