import { reactive } from 'vue'

const auth = reactive({ user: null, csrf: '', loaded: false })
let pending

export function useAuth() { return auth }

export async function loadAuth(force = false) {
  if (pending) return pending
  if (auth.loaded && !force) return auth
  pending = fetch('/api/auth/me', { cache: 'no-store' }).then(async (response) => {
    if (!response.ok) throw new Error('无法读取登录状态，请重试')
    Object.assign(auth, await response.json(), { loaded: true })
    return auth
  }).finally(() => { pending = null })
  return pending
}

export async function authRequest(url, options = {}) {
  await loadAuth()
  const response = await fetch(url, {
    ...options,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': auth.csrf, ...options.headers },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401) Object.assign(auth, { user: null, csrf: '', loaded: false })
    throw new Error(body.error || `请求失败 (${response.status})`)
  }
  return body
}

export async function signIn(mode, username, password) {
  const result = await authRequest(`/api/auth/${mode}`, { method: 'POST', body: { username, password } })
  Object.assign(auth, result, { loaded: true })
}

export async function signOut() {
  await authRequest('/api/auth/logout', { method: 'POST' })
  Object.assign(auth, { user: null, csrf: '', loaded: true })
}

export async function changePassword(currentPassword, newPassword) {
  const result = await authRequest('/api/auth/password', { method: 'PATCH', body: { currentPassword, newPassword } })
  Object.assign(auth, { user: null, csrf: '', loaded: true })
  return result
}

export const grantLabels = { pending: '等待审批', approved: '可以开播', rejected: '申请未通过', suspended: '已暂停', expired: '授权已到期' }
export const formatTime = (value) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '长期有效'
