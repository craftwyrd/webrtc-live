import { request } from './http'

export function fetchSession() {
  return request('/api/auth/me', { session: false, fallback: '无法读取登录状态' })
}

/** @param {'login' | 'register'} mode */
export function submitCredentials(mode, username, password) {
  return request(`/api/auth/${mode}`, { method: 'POST', body: { username, password } })
}

export function logout() {
  return request('/api/auth/logout', { method: 'POST' })
}

export function updatePassword(currentPassword, newPassword) {
  return request('/api/auth/password', { method: 'PATCH', body: { currentPassword, newPassword } })
}
