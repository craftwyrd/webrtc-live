import { path, request } from './http'

export async function fetchRooms() {
  const result = await request('/api/rooms', { fallback: '读取直播间列表失败' })
  return result.rooms || []
}

/** @returns {Promise<{ rooms: object[], liveStatusAvailable: boolean }>} */
export function fetchDirectory() {
  return request('/api/directory', { timeout: 12000, fallback: '读取直播大厅失败' })
}

export function fetchRoom(app, stream) {
  return request(`/api/rooms/${path(app, stream)}`, { fallback: '读取直播间失败' })
}

export function saveRoom(app, stream, room) {
  return request(`/api/rooms/${path(app, stream)}`, { method: 'PUT', body: room })
}

/**
 * live 为 null 表示暂时无法确认是否在直播
 * @returns {Promise<{ canWatch: boolean, visibility: string, accessVersion?: string | number, live: boolean | null }>}
 */
export function fetchWatchAccess(app, stream) {
  const query = new URLSearchParams({ app, stream })
  return request(`/api/watch/access?${query}`, {
    timeout: 10000,
    fallback: '暂时无法确认观看权限，请重试',
  })
}

/** @returns {Promise<{ visibility: 'public' | 'private', allowedUsernames: string[] }>} */
export function fetchRoomAccess(app, stream) {
  return request(`/api/publish/rooms/${path(app, stream)}/access`, { session: true })
}

export function saveRoomAccess(app, stream, access) {
  return request(`/api/publish/rooms/${path(app, stream)}/access`, { method: 'PUT', body: access })
}
