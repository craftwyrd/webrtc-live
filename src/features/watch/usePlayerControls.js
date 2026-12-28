import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Volume1, Volume2, VolumeX } from '@lucide/vue'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import { formatDuration } from '@/lib/format'
import { burstFrom } from '@/lib/fx'
import { useWatchContext } from './context'
import { useDanmu } from './useDanmu'
import { LIVE_EDGE_SECONDS, useTimeshift } from './useTimeshift'

const VOLUME_STORAGE_KEY = 'craftwyrd-live.player-volume'
const DANMU_STORAGE_KEY = 'craftwyrd-live.player-danmu'

/**
 * 播放器的控制逻辑，桌面播放器与手机直播间共用
 * @param {object} options
 * @param {import('vue').Ref<HTMLVideoElement>} options.video 直播画面
 * @param {import('vue').Ref<HTMLVideoElement>} options.replayVideo 时移回看画面
 * @param {() => boolean} [options.showDanmu] 当前布局是否显示飞行弹幕
 */
export function usePlayerControls({ video, replayVideo, showDanmu = () => true }) {
  const { room, player, playback } = useWatchContext()
  const { toast } = useToast()
  const { isAdmin } = useAuth()
  const isLive = playback.isLive

  const paused = ref(true)
  const volume = ref(readStoredVolume())
  const muted = ref(false)
  /** 因浏览器不允许有声自动播放而静音，不是用户自己关的声音 */
  const autoMuted = ref(false)
  const danmuEnabled = ref(readStoredDanmu())
  const hearts = ref([])
  /** 拖动进度条时的临时位置，松手后才真正跳转 */
  const scrubbing = ref(null)
  let heartId = 0

  const {
    items: danmuItems,
    remove: removeDanmu,
    clear: clearDanmu,
  } = useDanmu(room, () => danmuEnabled.value && isLive.value && showDanmu(), video)

  // 时移回看暂时只开放给管理员
  const timeshift = useTimeshift({
    app: playback.app,
    stream: playback.stream,
    enabled: computed(() => isAdmin.value && isLive.value),
    onError: (message) => toast.error(message),
  })
  const replaying = timeshift.active
  const showTimeline = computed(() => timeshift.available.value || replaying.value)
  const timelineValue = computed({
    get: () => scrubbing.value ?? timeshift.current.value,
    set: (value) => (scrubbing.value = value),
  })
  const timelineLabel = computed(() => {
    if (scrubbing.value !== null) {
      const behind = timeshift.duration.value - scrubbing.value
      return behind <= LIVE_EDGE_SECONDS ? '直播' : `-${formatDuration(behind)}`
    }
    return replaying.value ? `-${formatDuration(timeshift.behind.value)}` : '直播'
  })
  /** 正在出声、响应播放按钮的那个画面 */
  const activeVideo = computed(() => (replaying.value ? replayVideo.value : video.value))
  const showPausedOverlay = computed(() => isLive.value && paused.value)
  const silent = computed(() => muted.value || volume.value === 0)
  const volumeIcon = computed(() => (silent.value ? VolumeX : volume.value < 0.5 ? Volume1 : Volume2))
  const overlay = computed(() => {
    if (playback.offline.value) {
      return { title: '主播正在休息', text: '开播后会自动开始播放，先和大家聊聊天吧', kao: '(˘ω˘)zzZ' }
    }
    if (playback.isConnecting.value) {
      const title = playback.reconnecting.value ? '正在重新连接…' : '正在连接直播…'
      return { title, text: player.message.value, kao: '(っ˘ω˘ς )' }
    }
    if (playback.reconnecting.value) {
      return { title: '连接中断了', text: '正在自动重连，也可以马上重试', kao: '(｡•́︿•̀｡)', retry: true }
    }
    if (player.state.value === 'error' || playback.error.value) {
      return { title: '连接断开了', text: playback.error.value || player.message.value, kao: '(｡•́︿•̀｡)', retry: true }
    }
    if (['failed', 'disconnected'].includes(player.state.value)) {
      return { title: '信号不太好', text: '可以试试重新连接，或者换条线路', kao: '(｡•́︿•̀｡)', retry: true }
    }
    return { title: '准备好就开始吧', text: '点下面的按钮连接直播信号', kao: '(๑•̀ㅂ•́)و✧' }
  })

  watch(video, (element) => player.attachVideo(element))
  watch(isLive, (live) => {
    if (live) ensurePlaying()
  })
  watch(replaying, (active) => {
    // 回看时直播画面继续在底下接收，只是静音，回到直播时无需重连
    if (video.value) video.value.muted = active || muted.value
    if (!active && video.value?.paused) video.value.play().catch(() => {})
    paused.value = activeVideo.value?.paused ?? true
  })
  watch(volume, (value) => {
    if (video.value) video.value.volume = value
    if (replayVideo.value) replayVideo.value.volume = value
    if (value > 0 && muted.value) setMuted(false)
    store(VOLUME_STORAGE_KEY, value)
  })
  watch(danmuEnabled, (enabled) => {
    // 关掉时一起清空，重新打开后不会把旧弹幕再飞一遍
    if (!enabled) clearDanmu()
    store(DANMU_STORAGE_KEY, enabled ? 'on' : 'off')
  })

  onMounted(() => {
    player.attachVideo(video.value)
    video.value.volume = volume.value
    replayVideo.value.volume = volume.value
    timeshift.attach(replayVideo.value)
    // 进入房间直接开播，不用再点一次"连接直播"
    if (player.active.value) ensurePlaying()
    else playback.start()
  })

  /* ── 播放控制 ── */
  /** 浏览器不允许带声音自动播放时先静音播放，画面上会提示打开声音 */
  async function ensurePlaying() {
    await nextTick()
    if (!video.value?.paused) return
    try {
      await video.value.play()
    } catch (reason) {
      if (reason?.name !== 'NotAllowedError' || !video.value) return
      setMuted(true)
      autoMuted.value = true
      video.value.play().catch(() => {})
    }
  }

  function togglePlay() {
    const element = activeVideo.value
    if (!element) return
    if (element.paused) element.play().catch(() => toast.error('浏览器阻止了播放，请再点一次'))
    else element.pause()
  }

  /** 两个画面的播放事件都会到这里，只认当前显示的那个 */
  function syncPaused(event) {
    if (event.target === activeVideo.value) paused.value = event.target.paused
  }

  function setMuted(value) {
    muted.value = value
    autoMuted.value = false
    if (video.value) video.value.muted = value || replaying.value
    if (replayVideo.value) replayVideo.value.muted = value
  }

  function toggleMute() {
    if (silent.value) {
      if (volume.value === 0) volume.value = 0.5
      setMuted(false)
    } else {
      setMuted(true)
    }
  }

  /** 松开进度条后跳转 */
  function commitTimeline(value) {
    scrubbing.value = null
    timeshift.seek(value)
  }

  /** @param {HTMLElement} [origin] 从这个元素撒出小爱心 */
  function sendHeart(origin) {
    const id = heartId++
    hearts.value = [...hearts.value.slice(-11), { id, dx: `${Math.round((Math.random() - 0.5) * 120)}px` }]
    burstFrom(origin, { count: 6, kinds: ['heart'], spread: 40, up: 30 })
  }

  function removeHeart(id) {
    hearts.value = hearts.value.filter((heart) => heart.id !== id)
  }

  async function changeLine(value) {
    if (value === playback.line.value) return
    try {
      await playback.switchLine(value)
      toast.success(value === 'line2' ? '已切换到 IPv6 备用线路' : '已切换到默认线路')
    } catch (reason) {
      toast.error(reason?.message || String(reason))
    }
  }

  async function changeQuality(value) {
    if (value === playback.quality.value) return
    const live = player.active.value
    if (live && value !== 'source') toast('正在准备这个画质，首次切换需要几秒钟')
    await playback.switchQuality(value)
    if (!live) return
    if (playback.error.value) toast.error(playback.error.value)
    else toast.success(`已切换到${playback.qualityLabel.value}`)
  }

  return {
    volume,
    muted,
    autoMuted,
    /** 静音或音量为 0 */
    silent,
    volumeIcon,
    paused,
    showPausedOverlay,
    overlay,
    danmuEnabled,
    danmuItems,
    removeDanmu,
    clearDanmu,
    hearts,
    removeHeart,
    timeshift,
    replaying,
    showTimeline,
    timelineValue,
    timelineLabel,
    commitTimeline,
    togglePlay,
    syncPaused,
    setMuted,
    toggleMute,
    sendHeart,
    changeLine,
    changeQuality,
  }
}

function store(key, value) {
  try {
    window.localStorage.setItem(key, String(value))
  } catch {
    // 忽略存储失败
  }
}

function readStoredDanmu() {
  try {
    return window.localStorage.getItem(DANMU_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

function readStoredVolume() {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY)
    // Number(null) 是 0，没存过时不能当成静音
    if (raw === null) return 0.8
    const stored = Number(raw)
    return Number.isFinite(stored) && stored >= 0 && stored <= 1 ? stored : 0.8
  } catch {
    return 0.8
  }
}
