import { path, request } from './http'

export async function fetchPublishRequests() {
  const result = await request('/api/publish/requests', { session: true })
  return result.requests || []
}

export function applyForPublish(reason) {
  return request('/api/publish/requests', { method: 'POST', body: { reason } })
}

/**
 * 申请推流凭据。网页推流不带 purpose；OBS 推流传 purpose: 'obs'，rotate 为 true 时重新生成。
 * @param {{ app: string, stream: string, purpose?: 'obs', rotate?: boolean }} options
 */
export function createPublishCredentials(options) {
  return request('/api/publish/credentials', { method: 'POST', body: options })
}

/** 桌面弹幕助手令牌：{ tokens: [{ id, label, createdAt }] } */
export function fetchOverlayTokens(app, stream) {
  return request(`/api/publish/rooms/${path(app, stream)}/overlay-tokens`, { session: true })
}

/** 签发新令牌，返回的 token 原文只出现这一次 */
export function createOverlayToken(app, stream, label) {
  return request(`/api/publish/rooms/${path(app, stream)}/overlay-tokens`, { method: 'POST', body: { label } })
}

export function revokeOverlayToken(app, stream, id) {
  return request(`/api/publish/rooms/${path(app, stream)}/overlay-tokens/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}
