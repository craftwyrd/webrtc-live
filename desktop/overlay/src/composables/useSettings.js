import { computed, reactive, watch } from 'vue'
import { load } from '@tauri-apps/plugin-store'

export const DEFAULTS = Object.freeze({
  serverUrl: '',
  app: 'live',
  stream: '',
  /** 网页推流页签发的房主令牌，只对导入时的服务器和房间有效 */
  token: '',
  siteName: '',
  voiceIdentity: '',
  voiceName: '主播',
  opacity: 0.55,
  /** 锁定后（玩游戏时）的背景浓度，默认全透明 */
  lockedOpacity: 0,
  /** 锁定后弹幕是否保留深色底，关掉只剩描边文字 */
  lockedBubbles: true,
  fontSize: 15,
  maxMessages: 40,
  /** 弹幕显示多少秒后淡出，0 表示一直保留 */
  fadeSeconds: 0,
  showSystem: false,
  showImages: true,
  /** 每条弹幕末尾的发送时间 */
  showTime: false,
  alwaysOnTop: true,
  locked: false,
  /** 锁定时鼠标穿透到下面的窗口（游戏），只能用快捷键或托盘解锁 */
  clickThrough: false,
  microphoneGain: 1,
  roomVolume: 1,
})

const RANGES = {
  opacity: [0, 0.95],
  lockedOpacity: [0, 0.95],
  fontSize: [12, 28],
  maxMessages: [5, 200],
  fadeSeconds: [0, 600],
  microphoneGain: [0, 2],
  roomVolume: [0, 1],
}

export const settings = reactive({ ...DEFAULTS })
export const isConfigured = computed(() => Boolean(settings.serverUrl && settings.app && settings.stream))

let store = null

function sanitize(saved) {
  const result = {}
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = saved?.[key]
    if (typeof value !== typeof fallback) continue
    if (typeof value === 'number') {
      const [min, max] = RANGES[key] || [-Infinity, Infinity]
      if (Number.isFinite(value)) result[key] = Math.min(max, Math.max(min, value))
    } else {
      result[key] = value
    }
  }
  return result
}

export async function loadSettings() {
  store = await load('settings.json', { defaults: {}, autoSave: 300 })
  Object.assign(settings, sanitize(await store.get('settings')))
  if (!/^overlay:[a-f0-9]{32}$/.test(settings.voiceIdentity)) {
    settings.voiceIdentity = `overlay:${crypto.randomUUID().replaceAll('-', '')}`
  }
  await store.set('settings', { ...settings })
  watch(settings, (value) => store.set('settings', { ...value }), { deep: true })
}
