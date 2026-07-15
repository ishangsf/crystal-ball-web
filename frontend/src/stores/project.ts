import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { listProjects, createProject as createProjectApi, deleteProject as deleteProjectApi, getProject as getProjectApi } from '@/api/project'
import type { Project } from '@/types'

export const useProjectStore = defineStore('project', () => {
  const currentProject = ref<Project | null>(null)
  const projectList = ref<Project[]>([])

  /** 设置当前项目 */
  function setCurrentProject(project: Project | null) {
    currentProject.value = project
  }

  /** 加载项目列表 */
  async function loadProjects() {
    projectList.value = await listProjects()
  }

  /** 创建项目 */
  async function createProject(name: string, description?: string) {
    const project = await createProjectApi({ name, description })
    projectList.value.unshift(project)
    return project
  }

  /** 删除项目 */
  async function deleteProject(id: string) {
    await deleteProjectApi(id)
    projectList.value = projectList.value.filter((p) => p.id !== id)
    if (currentProject.value?.id === id) {
      currentProject.value = null
    }
  }

  /** 获取项目详情 */
  async function fetchProject(id: string) {
    const project = await getProjectApi(id)
    currentProject.value = project
    return project
  }

  return {
    currentProject,
    projectList,
    setCurrentProject,
    loadProjects,
    createProject,
    deleteProject,
    fetchProject
  }
})
