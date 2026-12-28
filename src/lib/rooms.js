// 直播间的默认值与配色（与服务端 validateRoom 保持一致）

export const ROOM_COLORS = Object.freeze([
  { id: 'pink', label: '樱花粉' },
  { id: 'gold', label: '奶油黄' },
  { id: 'mint', label: '薄荷绿' },
  { id: 'lavender', label: '薰衣草' },
  { id: 'peach', label: '蜜桃橙' },
  { id: 'sky', label: '天空蓝' },
])

/** 服务端颜色 id → 样式主题类（见 styles/main.css 的 .t-*） */
const COLOR_THEMES = {
  pink: 't-pink',
  gold: 't-butter',
  mint: 't-mint',
  lavender: 't-lilac',
  peach: 't-peach',
  sky: 't-sky',
}

export function colorTheme(color) {
  return COLOR_THEMES[color] || COLOR_THEMES.pink
}

export function isRoomColor(color) {
  return ROOM_COLORS.some((option) => option.id === color)
}

export const DEFAULT_APP = 'live'
export const DEFAULT_STREAM = 'livestream'

export function roomKey(app, stream) {
  return `${String(app || '').trim()}/${String(stream || '').trim()}`
}

export function createDefaultRoom(app = DEFAULT_APP, stream = DEFAULT_STREAM) {
  const normalizedApp = String(app || DEFAULT_APP).trim()
  const normalizedStream = String(stream || DEFAULT_STREAM).trim()
  const id = roomKey(normalizedApp, normalizedStream)
  return {
    id,
    app: normalizedApp,
    stream: normalizedStream,
    title: `${normalizedStream} 的直播间`,
    description: '欢迎来到直播间',
    category: '游戏',
    capacity: 8,
    host: { id: `host:${id}`, name: '主播', avatar: '主', color: 'pink' },
    updatedAt: null,
    configured: false,
    visibility: 'public',
  }
}

/** 头像上显示的单个字 */
export function initial(name) {
  return Array.from(String(name || '').trim())[0] || '?'
}

/** 直播间链接 */
export function watchLocation(app, stream) {
  return { path: '/watch', query: { app, stream } }
}

/** 可以发给别人的完整观看链接 */
export function watchUrl(app, stream) {
  return `${window.location.origin}/watch?${new URLSearchParams({ app, stream })}`
}
