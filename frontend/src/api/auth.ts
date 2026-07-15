import request from './request'

interface LoginParams {
  username: string
  password: string
}

interface LoginResult {
  access_token: string
  token_type: string
  user: {
    id: number
    username: string
    email: string
    role: string
  }
}

/** 用户登录 */
export function login(params: LoginParams): Promise<LoginResult> {
  return request.post('/auth/login', params)
}

/** 用户登出 */
export function logout(): Promise<void> {
  return request.post('/auth/logout')
}

/** 获取当前用户信息 */
export function getCurrentUser(): Promise<LoginResult['user']> {
  return request.get('/auth/me')
}
