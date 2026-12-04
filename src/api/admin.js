import { path, request } from './http'

export async function fetchAdminRequests() {
  const result = await request('/api/admin/requests', { session: true })
  return result.requests || []
}

/** @param {{ decision: string, mode?: string, hours?: number, note?: string }} review */
export function reviewRequest(id, review) {
  return request(`/api/admin/requests/${path(id)}`, { method: 'PATCH', body: review })
}

export async function fetchActiveStreams() {
  const result = await request('/api/admin/streams', { session: true })
  return result.streams || []
}

export function kickStream(app, stream) {
  return request('/api/admin/streams/kick', { method: 'POST', body: { app, stream } })
}

export async function fetchUsers() {
  const result = await request('/api/admin/users', { session: true })
  return result.users || []
}

/** @param {{ password?: string, disabled?: boolean }} changes */
export function updateUser(id, changes) {
  return request(`/api/admin/users/${path(id)}`, { method: 'PATCH', body: changes })
}
