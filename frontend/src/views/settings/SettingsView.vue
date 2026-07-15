<template>
  <div class="settings-view">
    <!-- 主题设置 -->
    <el-card shadow="never" class="settings-card">
      <template #header><span class="section-title">外观设置</span></template>
      <el-form label-width="120px">
        <el-form-item label="主题模式">
          <el-radio-group v-model="themeMode" @change="onThemeChange">
            <el-radio-button value="light">
              <el-icon><Sunny /></el-icon>
              浅色
            </el-radio-button>
            <el-radio-button value="dark">
              <el-icon><Moon /></el-icon>
              暗色
            </el-radio-button>
            <el-radio-button value="auto">
              <el-icon><Monitor /></el-icon>
              跟随系统
            </el-radio-button>
          </el-radio-group>
        </el-form-item>

        <el-form-item label="侧边栏">
          <el-switch v-model="sidebarCollapsed" @change="onSidebarChange" active-text="折叠" inactive-text="展开" />
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 语言设置 -->
    <el-card shadow="never" class="settings-card">
      <template #header><span class="section-title">语言与区域</span></template>
      <el-form label-width="120px">
        <el-form-item label="界面语言">
          <el-select v-model="language" style="width: 200px" disabled>
            <el-option label="简体中文" value="zh-CN" />
            <el-option label="English" value="en-US" />
          </el-select>
          <el-tag type="info" size="small" class="coming-soon">即将支持</el-tag>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 关于信息 -->
    <el-card shadow="never" class="settings-card">
      <template #header><span class="section-title">关于</span></template>
      <el-descriptions :column="1" border>
        <el-descriptions-item label="应用名称">Crystal Ball 风险分析平台</el-descriptions-item>
        <el-descriptions-item label="版本号">
          <el-tag size="small">v1.0.0</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="技术栈">Vue 3 + TypeScript + Element Plus + ECharts</el-descriptions-item>
        <el-descriptions-item label="对标产品">Oracle Crystal Ball</el-descriptions-item>
        <el-descriptions-item label="开源许可">MIT License</el-descriptions-item>
      </el-descriptions>
    </el-card>

    <!-- 账户操作 -->
    <el-card shadow="never" class="settings-card">
      <template #header><span class="section-title">账户</span></template>
      <div class="account-info">
        <el-avatar :size="48" :icon="UserFilled" />
        <div class="account-detail">
          <div class="username">{{ authStore.user?.username || '未登录' }}</div>
          <div class="role">{{ authStore.user?.role || '-' }}</div>
        </div>
        <el-button type="danger" plain :icon="SwitchButton" @click="handleLogout">
          退出登录
        </el-button>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useSettingsStore } from '@/stores/settings'
import { useAuthStore } from '@/stores/auth'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Sunny, Moon, Monitor, UserFilled, SwitchButton } from '@element-plus/icons-vue'

const router = useRouter()
const settingsStore = useSettingsStore()
const authStore = useAuthStore()

const themeMode = ref(settingsStore.theme === 'dark' ? 'dark' : 'light')
const sidebarCollapsed = ref(settingsStore.sidebarCollapsed)
const language = ref('zh-CN')

/** 主题切换 */
function onThemeChange(val: string) {
  if (val === 'auto') {
    // 跟随系统：检测 prefers-color-scheme
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    if (prefersDark !== (settingsStore.theme === 'dark')) {
      settingsStore.toggleTheme()
    }
  } else {
    const targetTheme = val as 'light' | 'dark'
    if (settingsStore.theme !== targetTheme) {
      settingsStore.toggleTheme()
    }
  }
  ElMessage.success('主题已切换')
}

/** 侧边栏切换 */
function onSidebarChange(val: boolean) {
  if (settingsStore.sidebarCollapsed !== val) {
    settingsStore.toggleSidebar()
  }
}

/** 退出登录 */
async function handleLogout() {
  try {
    await ElMessageBox.confirm('确定要退出登录吗？', '退出确认', {
      type: 'warning',
      confirmButtonText: '退出',
      cancelButtonText: '取消'
    })
    await authStore.logout()
    ElMessage.success('已退出登录')
    router.push('/login')
  } catch {
    // 用户取消
  }
}
</script>

<style lang="scss" scoped>
.settings-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 800px;
}

.settings-card {
  border-radius: 8px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
}

.coming-soon {
  margin-left: 8px;
}

.account-info {
  display: flex;
  align-items: center;
  gap: 16px;

  .account-detail {
    flex: 1;

    .username {
      font-size: 16px;
      font-weight: 600;
      color: #303133;
    }

    .role {
      font-size: 13px;
      color: #909399;
      margin-top: 2px;
    }
  }
}
</style>
