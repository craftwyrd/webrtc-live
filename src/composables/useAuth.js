import { computed, reactive, readonly } from 'vue'
import { fetchSession, logout, submitCredentials, updatePassword } from '@/api/auth'
import { configureHttp } from '@/api/http'

const state = reactive({ user: null, csrf: '', loaded: false })
let pending = null

function reset(loaded) {
  Object.assign(state, { user: null, csrf: '', loaded })
}

/** 读取登录状态；并发调用共享同一个请求 */
export function loadAuth(force = false) {
  if (pending) return pending
  if (state.loaded && !force) return Promise.resolve(state)
  pending = fetchSession()
    .then((session) => {
      Object.assign(state, { user: session.user || null, csrf: session.csrf || '', loaded: true })
      return state
    })
    .finally(() => {
      pending = null
    })
  return pending
}

configureHttp({
  prepare: () => loadAuth(),
  csrf: () => state.csrf,
  unauthorized: () => reset(false),
})

export async function signIn(mode, username, password) {
  const session = await submitCredentials(mode, username, password)
  Object.assign(state, { user: session.user, csrf: session.csrf, loaded: true })
}

export async function signOut() {
  await logout()
  reset(true)
}

export async function changePassword(currentPassword, newPassword) {
  const result = await updatePassword(currentPassword, newPassword)
  reset(true)
  return result
}

export function useAuth() {
  return {
    auth: readonly(state),
    user: computed(() => state.user),
    isAdmin: computed(() => state.user?.role === 'admin'),
  }
}
