/** 观众昵称颜色，与网页端的六种房间配色对应 */
const NAME_COLORS = {
  pink: '#ff8fba',
  gold: '#ffc94d',
  mint: '#6ee0ab',
  lavender: '#c2a8ff',
  peach: '#ffa27a',
  sky: '#7cc8f2',
}

export function nameColor(color) {
  return NAME_COLORS[color] || NAME_COLORS.pink
}

/** 取昵称首个字符（兼容 emoji） */
export function initial(name) {
  const [first] = new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(String(name || '?'))
  return first?.segment || '?'
}

export function formatTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}
