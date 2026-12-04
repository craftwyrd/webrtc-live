/** 授权到期时间等：为空表示长期有效 */
export function formatDateTime(value, empty = '长期有效') {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : empty
}

/** 聊天消息时间：HH:mm */
export function formatClock(value) {
  return value ? new Date(value).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''
}

/** 秒数 → 00:00 / 0:00:00 */
export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (value) => String(value).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

export const GRANT_LABELS = Object.freeze({
  pending: '等待审批',
  approved: '可以开播',
  rejected: '申请未通过',
  suspended: '已暂停',
  expired: '授权已到期',
})

/** 授权状态 → UiBadge 配色 */
export const GRANT_TONES = Object.freeze({
  pending: 'butter',
  approved: 'mint',
  rejected: 'danger',
  suspended: 'peach',
  expired: 'sky',
})
