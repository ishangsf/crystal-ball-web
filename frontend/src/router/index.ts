import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

/** 路由配置 */
const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/views/auth/LoginView.vue'),
    meta: { title: '登录', noAuth: true }
  },
  {
    path: '/',
    component: () => import('@/layouts/MainLayout.vue'),
    redirect: '/dashboard',
    children: [
      {
        path: 'dashboard',
        name: 'Dashboard',
        component: () => import('@/views/dashboard/DashboardView.vue'),
        meta: { title: '仪表盘', icon: 'Odometer' }
      },
      {
        path: 'projects',
        name: 'Projects',
        component: () => import('@/views/projects/ProjectListView.vue'),
        meta: { title: '项目管理', icon: 'FolderOpened' }
      },
      {
        path: 'projects/:id',
        name: 'ProjectDetail',
        component: () => import('@/views/projects/ProjectDetailView.vue'),
        meta: { title: '项目详情', icon: 'Folder' }
      },
      {
        path: 'modeler',
        name: 'Modeler',
        component: () => import('@/views/modeler/ModelerView.vue'),
        meta: { title: '建模工作台', icon: 'Edit' }
      },
      {
        path: 'simulation',
        name: 'Simulation',
        component: () => import('@/views/simulation/SimulationView.vue'),
        meta: { title: '模拟运行', icon: 'VideoPlay' }
      },
      {
        path: 'analytics',
        name: 'Analytics',
        component: () => import('@/views/analytics/AnalyticsView.vue'),
        meta: { title: '结果分析', icon: 'DataAnalysis' }
      },
      {
        path: 'optimizer',
        name: 'Optimizer',
        component: () => import('@/views/optimizer/OptimizerView.vue'),
        meta: { title: '优化器', icon: 'TrendCharts' }
      },
      {
        path: 'simulation2d',
        name: 'Simulation2D',
        component: () => import('@/views/simulation2d/Simulation2DView.vue'),
        meta: { title: '2D 模拟', icon: 'Grid' }
      },
      {
        path: 'bootstrap',
        name: 'Bootstrap',
        component: () => import('@/views/bootstrap/BootstrapView.vue'),
        meta: { title: 'Bootstrap 分析', icon: 'Connection' }
      },
      {
        path: 'settings',
        name: 'Settings',
        component: () => import('@/views/settings/SettingsView.vue'),
        meta: { title: '系统设置', icon: 'Setting' }
      }
    ]
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

/** 路由守卫：未认证跳 /login */
router.beforeEach((to, _from, next) => {
  const authStore = useAuthStore()

  // 设置页面标题
  document.title = `${to.meta.title || 'Crystal Ball'} - 风险分析平台`

  // 无需认证的页面直接放行
  if (to.meta.noAuth) {
    next()
    return
  }

  // 未认证则跳转登录页
  if (!authStore.isAuthenticated) {
    next({ path: '/login', query: { redirect: to.fullPath } })
    return
  }

  next()
})

export default router
