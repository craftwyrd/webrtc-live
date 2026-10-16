import { authRequest } from './useAuth'

export const roomColors = Object.freeze([
  { id: 'pink', label: '樱花粉' },
  { id: 'gold', label: '奶油黄' },
  { id: 'mint', label: '薄荷绿' },
  { id: 'lavender', label: '薰衣草' },
  { id: 'peach', label: '蜜桃橙' },
  { id: 'sky', label: '天空蓝' },
])

export function roomKey(app, stream) {
  return `${String(app || '').trim()}/${String(stream || '').trim()}`
}

export function createDefaultRoom(app = 'live', stream = 'livestream') {
  const normalizedApp = String(app || 'live').trim()
  const normalizedStream = String(stream || 'livestream').trim()
  return {
    id: roomKey(normalizedApp, normalizedStream),
    app: normalizedApp,
    stream: normalizedStream,
    title: `${normalizedStream} 的直播间`,
    description: '欢迎来到直播间',
    category: '游戏',
    capacity: 8,
    host: {
      id: `host:${roomKey(normalizedApp, normalizedStream)}`,
      name: '主播',
      avatar: '主',
      color: 'pink',
    },
    updatedAt: null,
    configured: false,
    visibility: 'public',
  }
}

export async function fetchRooms() {
  const response = await fetch('/api/rooms', { cache: 'no-store', headers: { Accept: 'application/json' } })
  if (!response.ok) throw await responseError(response, '读取直播间列表失败')
  return (await response.json()).rooms || []
}

export async function fetchDirectory() {
  const response = await fetch('/api/directory', { cache: 'no-store', signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw await responseError(response, '读取直播大厅失败')
  return response.json()
}

export async function fetchRoom(app, stream) {
  const response = await fetch(roomEndpoint(app, stream), { cache: 'no-store', headers: { Accept: 'application/json' } })
  if (!response.ok) throw await responseError(response, '读取直播间失败')
  return response.json()
}

export async function fetchWatchAccess(app, stream) {
  const query = new URLSearchParams({ app, stream })
  const response = await fetch(`/api/watch/access?${query}`, {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw await responseError(response, '暂时无法确认观看权限，请重试')
  return response.json()
}

export async function saveRoom(app, stream, room) {
  return authRequest(roomEndpoint(app, stream), { method: 'PUT', body: room })
}

function roomEndpoint(app, stream) {
  return `/api/rooms/${encodeURIComponent(String(app || '').trim())}/${encodeURIComponent(String(stream || '').trim())}`
}

async function responseError(response, fallback) {
  let message = `${fallback} (${response.status})`
  try {
    const body = await response.json()
    message = body.error || message
  } catch {}
  return Object.assign(new Error(message), { status: response.status })
}
