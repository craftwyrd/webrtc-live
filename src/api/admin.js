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

/** 负载监控：系统、网络、转码进程与观众播放指标 */
export function fetchMonitor() {
  return request('/api/admin/monitor', { session: true })
}

/** 画质档位开放设置：{ enabled, tiers: [{ id, height, fps, bitrate, enabled }] } */
export function fetchTranscodeSettings() {
  return request('/api/admin/transcode', { session: true })
}

export function saveTranscodeSettings(settings) {
  return request('/api/admin/transcode', { method: 'PUT', body: settings })
}

export function kickStream(app, stream) {
  return request('/api/admin/streams/kick', { method: 'POST', body: { app, stream } })
}

export async function fetchUsers() {
  const result = await request('/api/admin/users', { session: true })
  return result.users || []
}

/** 单独读取某个账号的密码（每次查看都会记入审计日志） */
export async function fetchUserPassword(id) {
  const result = await request(`/api/admin/users/${path(id)}/password`, { session: true })
  return result.password
}

/** @param {{ password?: string, disabled?: boolean }} changes */
export function updateUser(id, changes) {
  return request(`/api/admin/users/${path(id)}`, { method: 'PATCH', body: changes })
}

/** 永久删除账号及其直播间授权，正在进行的直播会被断开 */
export function deleteUser(id) {
  return request(`/api/admin/users/${path(id)}`, { method: 'DELETE' })
}

/** 开播记录，按开播时间倒序：{ broadcasts, nextBefore } */
export function fetchBroadcasts({ room = '', before = '', limit = 30 } = {}) {
  const query = new URLSearchParams({ limit: String(limit) })
  if (room) query.set('room', room)
  if (before) query.set('before', before)
  return request(`/api/admin/broadcasts?${query}`, { session: true })
}

export function deleteRecording(id) {
  return request(`/api/admin/broadcasts/${path(id)}/recording`, { method: 'DELETE' })
}

/** 录像回放的 HLS 列表地址（登录 Cookie 鉴权） */
export function recordingPlaylistUrl(id) {
  return `/api/admin/broadcasts/${path(id)}/media/index.m3u8`
}

/** 录制设置：{ retentionDays, storage: { usedBytes, freeBytes }, rooms: [{ id, app, stream, title, owner, enabled }] } */
/** 观看页时移：房间当前直播的录像进度，没在直播时 broadcast 为 null */
export function fetchTimeshift(app, stream) {
  return request(`/api/admin/rooms/${path(app)}/${path(stream)}/timeshift`, { session: true })
}

export function fetchRecordingSettings() {
  return request('/api/admin/recording', { session: true })
}

export function saveRecordingSettings(settings) {
  return request('/api/admin/recording', { method: 'PUT', body: settings })
}

export function setRoomRecording(app, stream, enabled) {
  return request(`/api/admin/recording/rooms/${path(app)}/${path(stream)}`, { method: 'PUT', body: { enabled } })
}
