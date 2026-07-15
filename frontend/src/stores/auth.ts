import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { login as loginApi, logout as logoutApi, getCurrentUser } from '@/api/auth'

interface User {
  id: number
  username: string
  email: string
  role: string
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string>(localStorage.getItem('token') || '')
  const storedUser = localStorage.getItem('user')
  const user = ref<User | null>(storedUser ? JSON.parse(storedUser) : null)

  /** 是否已认证 */
  const isAuthenticated = computed(() => !!token.value)

  /** 登录 */
  async function login(username: string, password: string) {
    const result = await loginApi({ username, password })
    token.value = result.access_token
    user.value = result.user

    localStorage.setItem('token', result.access_token)
    localStorage.setItem('user', JSON.stringify(result.user))
  }

  /** 登出 */
  async function logout() {
    try {
      await logoutApi()
    } finally {
      token.value = ''
      user.value = null
      localStorage.removeItem('token')
      localStorage.removeItem('user')
    }
  }

  /** 刷新用户信息 */
  async function fetchUser() {
    if (!token.value) return
    try {
      user.value = await getCurrentUser()
      localStorage.setItem('user', JSON.stringify(user.value))
    } catch {
      logout()
    }
  }

  return {
    token,
    user,
    isAuthenticated,
    login,
    logout,
    fetchUser
  }
})
