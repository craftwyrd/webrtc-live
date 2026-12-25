import { fetch } from '@tauri-apps/plugin-http'

/** 规范化用户填写的服务器地址：补全协议、去掉路径 */
export function normalizeServer(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
    if (url.protocol === 'ws:') url.protocol = 'http:'
    if (url.protocol === 'wss:') url.protocol = 'https:'
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : ''
  } catch {
    return ''
  }
}

export function presenceUrl({ serverUrl, app, stream }) {
  const url = new URL('/ws/presence', normalizeServer(serverUrl))
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.search = new URLSearchParams({
    app,
    stream,
    connectionId: `overlay:${crypto.randomUUID()}`,
    role: 'observer',
  }).toString()
  return url.toString()
}

export function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** 聊天图片等相对地址转成完整地址 */
export function resolveAsset(serverUrl, path) {
  try {
    return new URL(path, normalizeServer(serverUrl)).toString()
  } catch {
    return ''
  }
}

const ERRORS = {
  401: '这是私密直播间，请在网页推流页重新导入',
  403: '没有权限，请确认令牌仍然有效',
  503: '服务器没有开启语音功能',
}

/** 走 Tauri 的 HTTP 插件（不受 CORS 限制），失败时抛出中文错误 */
export async function apiPost(target, path, body) {
  const server = normalizeServer(target.serverUrl)
  if (!server) throw new Error('服务器地址无效')
  let response
  try {
    response = await fetch(new URL(path, server).toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(target.token) },
      body: JSON.stringify(body),
      connectTimeout: 10000,
    })
  } catch {
    throw new Error('无法连接服务器')
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = ERRORS[response.status] || payload.error || `服务器返回 ${response.status}`
    throw Object.assign(new Error(message), { status: response.status })
  }
  return payload
}
