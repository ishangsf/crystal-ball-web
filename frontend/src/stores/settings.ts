import { defineStore } from 'pinia'
import { ref } from 'vue'

type Theme = 'light' | 'dark'

export const useSettingsStore = defineStore('settings', () => {
  const theme = ref<Theme>((localStorage.getItem('theme') as Theme) || 'light')
  const sidebarCollapsed = ref(localStorage.getItem('sidebarCollapsed') === 'true')

  /** 切换主题 */
  function toggleTheme() {
    theme.value = theme.value === 'light' ? 'dark' : 'light'
    localStorage.setItem('theme', theme.value)
    applyTheme()
  }

  /** 切换侧边栏折叠 */
  function toggleSidebar() {
    sidebarCollapsed.value = !sidebarCollapsed.value
    localStorage.setItem('sidebarCollapsed', String(sidebarCollapsed.value))
  }

  /** 应用主题到 DOM */
  function applyTheme() {
    document.documentElement.classList.toggle('dark', theme.value === 'dark')
  }

  // 初始化时应用主题
  applyTheme()

  return {
    theme,
    sidebarCollapsed,
    toggleTheme,
    toggleSidebar
  }
})
