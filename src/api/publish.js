import { request } from './http'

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
