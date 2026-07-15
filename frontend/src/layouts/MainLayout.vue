<template>
  <el-container class="main-layout" :class="{ 'sidebar-collapsed': settingsStore.sidebarCollapsed }">
    <!-- 左侧导航栏 -->
    <el-aside :width="sidebarWidth" class="layout-aside">
      <div class="aside-logo">
        <el-icon :size="28" color="#1a73e8">
          <MagicStick />
        </el-icon>
        <span v-show="!settingsStore.sidebarCollapsed" class="logo-text">Crystal Ball</span>
      </div>

      <el-menu
        :default-active="activeMenu"
        :collapse="settingsStore.sidebarCollapsed"
        :router="true"
        class="aside-menu"
        background-color="transparent"
      >
        <el-menu-item index="/dashboard">
          <el-icon><Odometer /></el-icon>
          <span>仪表盘</span>
        </el-menu-item>
        <el-menu-item index="/projects">
          <el-icon><FolderOpened /></el-icon>
          <span>项目管理</span>
        </el-menu-item>
        <el-menu-item index="/modeler">
          <el-icon><Edit /></el-icon>
          <span>建模工作台</span>
        </el-menu-item>
        <el-menu-item index="/simulation">
          <el-icon><VideoPlay /></el-icon>
          <span>模拟运行</span>
        </el-menu-item>
        <el-menu-item index="/analytics">
          <el-icon><DataAnalysis /></el-icon>
          <span>结果分析</span>
        </el-menu-item>
        <el-menu-item index="/optimizer">
          <el-icon><TrendCharts /></el-icon>
          <span>优化器</span>
        </el-menu-item>
        <el-menu-item index="/simulation2d">
          <el-icon><Grid /></el-icon>
          <span>2D 模拟</span>
        </el-menu-item>
        <el-menu-item index="/bootstrap">
          <el-icon><Connection /></el-icon>
          <span>Bootstrap</span>
        </el-menu-item>
        <el-menu-item index="/settings">
          <el-icon><Setting /></el-icon>
          <span>系统设置</span>
        </el-menu-item>
      </el-menu>
    </el-aside>

    <!-- 右侧主体 -->
    <el-container class="layout-main">
      <!-- 顶部栏 -->
      <el-header class="layout-header">
        <div class="header-left">
          <el-button
            text
            :icon="settingsStore.sidebarCollapsed ? Expand : Fold"
            @click="settingsStore.toggleSidebar()"
          />
          <el-breadcrumb separator="/" class="header-breadcrumb">
            <el-breadcrumb-item :to="{ path: '/dashboard' }">首页</el-breadcrumb-item>
            <el-breadcrumb-item v-if="route.meta.title">
              {{ route.meta.title }}
            </el-breadcrumb-item>
          </el-breadcrumb>
        </div>

        <div class="header-right">
          <span v-if="projectStore.currentProject" class="current-project">
            <el-icon><Folder /></el-icon>
            {{ projectStore.currentProject.name }}
          </span>

          <el-dropdown trigger="click" @command="handleUserCommand">
            <div class="user-avatar">
              <el-avatar :size="32" :icon="UserFilled" />
              <span class="username">{{ authStore.user?.username || '管理员' }}</span>
              <el-icon><ArrowDown /></el-icon>
            </div>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="profile">
                  <el-icon><User /></el-icon>
                  个人信息
                </el-dropdown-item>
                <el-dropdown-item command="settings">
                  <el-icon><Setting /></el-icon>
                  系统设置
                </el-dropdown-item>
                <el-dropdown-item divided command="logout">
                  <el-icon><SwitchButton /></el-icon>
                  退出登录
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </el-header>

      <!-- 内容区 -->
      <el-main class="layout-content">
        <router-view v-slot="{ Component }">
          <transition name="fade-slide" mode="out-in">
            <component :is="Component" />
          </transition>
        </router-view>
      </el-main>
    </el-container>
  </el-container>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useProjectStore } from '@/stores/project'
import { useSettingsStore } from '@/stores/settings'
import {
  MagicStick, Odometer, FolderOpened, Edit, VideoPlay, DataAnalysis,
  TrendCharts, Grid, Connection, Setting, Expand, Fold, Folder,
  UserFilled, ArrowDown, User, SwitchButton
} from '@element-plus/icons-vue'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const projectStore = useProjectStore()
const settingsStore = useSettingsStore()

/** 当前激活菜单 */
const activeMenu = computed(() => route.path)

/** 侧边栏宽度 */
const sidebarWidth = computed(() =>
  settingsStore.sidebarCollapsed ? '64px' : '240px'
)

/** 用户菜单命令处理 */
function handleUserCommand(command: string) {
  switch (command) {
    case 'profile':
      break
    case 'settings':
      router.push('/settings')
      break
    case 'logout':
      authStore.logout()
      router.push('/login')
      break
  }
}
</script>

<style lang="scss" scoped>
.main-layout {
  height: 100vh;
  overflow: hidden;

  .layout-aside {
    background-color: #fff;
    border-right: 1px solid #e8eaed;
    transition: width 0.3s ease;
    display: flex;
    flex-direction: column;
    overflow: hidden;

    .aside-logo {
      height: 56px;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0 16px;
      border-bottom: 1px solid #e8eaed;
      flex-shrink: 0;

      .logo-text {
        font-size: 18px;
        font-weight: 700;
        color: #202124;
        white-space: nowrap;
        overflow: hidden;
      }
    }

    .aside-menu {
      flex: 1;
      overflow-y: auto;
      overflow-x: hidden;
      border-right: none;

      :deep(.el-menu-item) {
        margin: 2px 8px;
        border-radius: 8px;

        &.is-active {
          background-color: rgba(26, 115, 232, 0.1);
          color: #1a73e8;
        }
      }
    }
  }

  .layout-main {
    display: flex;
    flex-direction: column;
    overflow: hidden;

    .layout-header {
      height: 56px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 20px;
      background-color: #fff;
      border-bottom: 1px solid #e8eaed;
      flex-shrink: 0;

      .header-left {
        display: flex;
        align-items: center;
        gap: 12px;

        .header-breadcrumb {
          font-size: 14px;
        }
      }

      .header-right {
        display: flex;
        align-items: center;
        gap: 16px;

        .current-project {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 13px;
          color: #5f6368;
          padding: 4px 12px;
          background: #f1f3f4;
          border-radius: 8px;
        }

        .user-avatar {
          display: flex;
          align-items: center;
          gap: 8px;
          cursor: pointer;
          padding: 4px 8px;
          border-radius: 8px;
          transition: background 0.15s;

          &:hover {
            background: #f1f3f4;
          }

          .username {
            font-size: 14px;
            color: #202124;
          }
        }
      }
    }

    .layout-content {
      flex: 1;
      overflow: auto;
      background-color: #f8f9fa;
      padding: 24px;
    }
  }

  // 暗色主题适配
  &.sidebar-collapsed {
    .layout-aside {
      .aside-logo {
        justify-content: center;
        padding: 0 8px;
      }
    }
  }
}

// 过渡动画
.fade-slide-enter-active,
.fade-slide-leave-active {
  transition: all 0.25s ease;
}

.fade-slide-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.fade-slide-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

// 暗色主题
html.dark .main-layout {
  .layout-aside {
    background-color: #1e1e2e;
    border-right-color: #3a3a52;

    .aside-logo {
      border-bottom-color: #3a3a52;

      .logo-text {
        color: #e8eaed;
      }
    }
  }

  .layout-main {
    .layout-header {
      background-color: #1e1e2e;
      border-bottom-color: #3a3a52;

      .header-right .current-project {
        background: #2a2a3d;
        color: #bdc1c6;
      }

      .user-avatar:hover {
        background: #2a2a3d;
      }

      .username {
        color: #e8eaed;
      }
    }

    .layout-content {
      background-color: #16162a;
    }
  }
}
</style>
