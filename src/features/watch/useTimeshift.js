import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { fetchTimeshift, recordingPlaylistUrl } from '@/api/admin'

const POLL_INTERVAL = 10000
// 录像按 6 秒切片，最新的画面总会落后实时直播一点；拖到离末尾这么近就直接回到直播
export const LIVE_EDGE_SECONDS = 10

/**
 * 观看页时移回看（目前只开放给管理员）：
 * 直播时拖动进度条，改为播放这场直播正在录制的 HLS 录像，可以随时回到直播。
 *
 * @param {object} options
 * @param {import('vue').Ref<string>} options.app
 * @param {import('vue').Ref<string>} options.stream
 * @param {import('vue').Ref<boolean>} options.enabled 管理员且正在看直播时为 true
 * @param {(message: string) => void} options.onError
 */
export function useTimeshift({ app, stream, enabled, onError }) {
  const broadcast = ref(null)
  const fetchedAt = ref(0)
  const now = ref(Date.now())
  const active = ref(false)
  const position = ref(0)
  const bufferedEnd = ref(0)
  let element = null
  let hls = null
  let generation = 0
  let pollTimer = null
  let tickTimer = null

  const available = computed(
    () => enabled.value && broadcast.value?.recording === 'recording' && broadcast.value.seconds > 0,
  )
  /** 录像总长：回看时取播放器的可拖动范围，直播时按上次查询结果往后推算 */
  const duration = computed(() => {
    if (active.value && bufferedEnd.value > 0) return Math.max(bufferedEnd.value, position.value)
    if (!broadcast.value) return 0
    return broadcast.value.seconds + Math.max(0, (now.value - fetchedAt.value) / 1000)
  })
  /** 进度条位置：直播时在最右端 */
  const current = computed(() => (active.value ? position.value : duration.value))
  const behind = computed(() => (active.value ? Math.max(0, duration.value - position.value) : 0))

  watch(
    enabled,
    (on) => {
      window.clearInterval(pollTimer)
      window.clearInterval(tickTimer)
      if (!on) {
        broadcast.value = null
        exit()
        return
      }
      refresh()
      pollTimer = window.setInterval(refresh, POLL_INTERVAL)
      tickTimer = window.setInterval(() => (now.value = Date.now()), 1000)
    },
    { immediate: true },
  )
  watch([app, stream], () => {
    exit()
    broadcast.value = null
    if (enabled.value) refresh()
  })

  onBeforeUnmount(() => {
    window.clearInterval(pollTimer)
    window.clearInterval(tickTimer)
    exit()
  })

  async function refresh() {
    const roomKey = `${app.value}/${stream.value}`
    try {
      const result = await fetchTimeshift(app.value, stream.value)
      if (!enabled.value || roomKey !== `${app.value}/${stream.value}`) return
      // 换了一场直播（主播断线重推），正在回看的旧录像也就不对应当前进度条了
      if (active.value && result.broadcast?.id !== broadcast.value?.id) exit()
      broadcast.value = result.broadcast
      fetchedAt.value = Date.now()
      now.value = fetchedAt.value
    } catch {
      // 查询失败只是暂时不能拖动，不打扰观看
    }
  }

  function attach(video) {
    element = video
  }

  /** 拖动到某一秒；靠近末尾时回到直播 */
  async function seek(seconds) {
    if (!available.value && !active.value) return
    if (seconds >= duration.value - LIVE_EDGE_SECONDS) {
      exit()
      return
    }
    const target = Math.max(0, seconds)
    position.value = target
    if (active.value && element) {
      element.currentTime = target
      return
    }
    await enter(target)
  }

  async function enter(start) {
    if (!element || !broadcast.value) return
    const current = ++generation
    active.value = true
    bufferedEnd.value = 0
    const url = recordingPlaylistUrl(broadcast.value.id)
    element.addEventListener('timeupdate', sync)
    element.addEventListener('durationchange', sync)
    element.addEventListener('progress', sync)
    // 优先用 hls.js：新版 Chrome 也自带 HLS，但会把录制中的列表当纯直播，跳不到指定位置；
    // 只有不支持 MSE 的浏览器（iPhone Safari）才用原生播放
    const { default: Hls } = await import('hls.js')
    if (current !== generation) return
    if (!Hls.isSupported()) {
      if (!element.canPlayType('application/vnd.apple.mpegurl')) {
        exit()
        onError('当前浏览器不支持回看，请换用新版 Chrome、Edge 或 Safari')
        return
      }
      element.addEventListener('loadedmetadata', () => (element.currentTime = start), { once: true })
      element.src = url
      play()
      return
    }
    hls = new Hls({ startPosition: start })
    hls.on(Hls.Events.ERROR, (event, data) => {
      if (!data.fatal || current !== generation) return
      exit()
      onError(data.response?.code === 404 ? '这段录像已被删除，已回到直播' : `回看出错（${data.details}），已回到直播`)
    })
    hls.loadSource(url)
    hls.attachMedia(element)
    play()
  }

  function play() {
    element?.play().catch(() => {
      // 浏览器阻止自动播放时保持暂停，界面上会显示播放按钮
    })
  }

  function sync() {
    if (!element) return
    position.value = element.currentTime
    const { seekable } = element
    if (seekable.length) bufferedEnd.value = seekable.end(seekable.length - 1)
    else if (Number.isFinite(element.duration)) bufferedEnd.value = element.duration
  }

  /** 停止回看，回到实时直播 */
  function exit() {
    generation += 1
    hls?.destroy()
    hls = null
    if (element) {
      element.removeEventListener('timeupdate', sync)
      element.removeEventListener('durationchange', sync)
      element.removeEventListener('progress', sync)
      element.pause()
      element.removeAttribute('src')
      element.load()
    }
    active.value = false
    position.value = 0
    bufferedEnd.value = 0
  }

  return { broadcast, available, active, duration, current, behind, attach, seek, exit }
}
