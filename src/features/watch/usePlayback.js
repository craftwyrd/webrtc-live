import { computed, ref, watch } from 'vue'
import { loadAppConfig, useAppConfig } from '@/composables/useAppConfig'
import { useNatMap } from '@/composables/useNatMap'
import { isValidEip } from '@/lib/eip'
import { formatBitrate } from '@/lib/publish'
import { reconnectDelay } from '@/lib/reconnect'
import { buildSourceUrl, DEFAULT_WHEP_PATH, isCurrentSiteHost } from '@/lib/whepUrl'

const QUALITY_STORAGE_KEY = 'craftwyrd-live.playback-quality'
export const SOURCE_QUALITY = 'source'
/** WebRTC 短暂中断常常能自己恢复，先等一会儿再重连 */
const DISCONNECT_GRACE = 4000

/**
 * 观看页的播放源与线路：
 *   line1  默认线路，eip 取 NATMap 当前映射
 *   line2  IPv6 备用线路，eip 取站点配置的 srs.ipv6Eip
 *   custom 在"自定义播放源"里手动填写
 *
 * @param {object} deps
 * @param {ReturnType<typeof import('@/composables/useWhepPlayer').useWhepPlayer>} deps.player
 * @param {(app: string, stream: string) => Promise<boolean>} deps.checkAccess
 * @param {import('vue').Ref<boolean | null>} deps.live 主播是否正在直播，null 表示未知
 * @param {() => Promise<void>} deps.onAccessError 播放返回 401/403 时调用，用于重新检查权限
 */
export function usePlayback({ player, checkAccess, live, onAccessError }, initialApp, initialStream) {
  const config = useAppConfig()
  const natmap = useNatMap()
  const ipv6Eip = computed(() => config.srs.ipv6Eip)
  const tiers = computed(() => (config.transcode.enabled ? config.transcode.tiers : []))

  const app = ref(initialApp)
  const stream = ref(initialStream)
  const eip = ref('')
  const codec = ref('h264')
  const protocol = ref(window.location.protocol)
  const host = ref('')
  const rawUrl = ref(DEFAULT_WHEP_PATH)
  const line = ref('line1')
  /** 'source' 为原画，其余为服务端转码档位 id（如 1080p60b5000） */
  const quality = ref(readStoredQuality())
  const starting = ref(false)
  const error = ref('')
  /** 播放中断后正在自动重连（包括等待下一次尝试的间隔） */
  const reconnecting = ref(false)
  let generation = 0
  let retryTimer = null
  let retryAttempts = 0
  /** 这次播放成功连上过；一开始就连不上时不自动重试，直接显示原因 */
  let established = false
  let disposed = false

  const sourceUrl = computed(() =>
    buildSourceUrl({
      rawUrl: rawUrl.value,
      protocol: protocol.value,
      host: host.value,
      app: app.value,
      stream: playStream.value,
      eip: eip.value,
      // 转码档位固定为 H.264，避免 HEVC 原流的观众无法播放
      codec: activeQuality.value === SOURCE_QUALITY ? codec.value : 'h264',
    }),
  )
  /** 站点没开转码或档位已下线时回到原画 */
  const activeQuality = computed(() =>
    tiers.value.some((tier) => tier.id === quality.value) ? quality.value : SOURCE_QUALITY,
  )
  const playStream = computed(() =>
    activeQuality.value === SOURCE_QUALITY ? stream.value : `${stream.value}-q${activeQuality.value}`,
  )
  const qualityOptions = computed(() => [
    { value: SOURCE_QUALITY, label: '原画', detail: '主播推流画质，延迟最低' },
    ...tiers.value.map((tier) => ({
      value: tier.id,
      label: `${tier.height}P${tier.fps}`,
      detail: formatBitrate(tier.bitrate),
    })),
  ])
  /** 同一分辨率可能有多个码率档位，按钮上带上码率才分得清 */
  const qualityLabel = computed(() => {
    const option = qualityOptions.value.find((item) => item.value === activeQuality.value)
    if (!option || option.value === SOURCE_QUALITY) return '原画'
    return `${option.label} · ${option.detail}`
  })
  const lineOptions = computed(() => [
    { value: 'line1', label: '默认线路' },
    ...(ipv6Eip.value ? [{ value: 'line2', label: 'IPv6 备用' }] : []),
    ...(line.value === 'custom' ? [{ value: 'custom', label: '自定义' }] : []),
  ])
  const lineLabel = computed(() => lineOptions.value.find((option) => option.value === line.value)?.label || '')
  const isLive = computed(() => player.state.value === 'connected')
  /** 主播没在直播。SRS 对没有推流的房间也能连上，只是没画面，所以不能只看连接状态；其他站点的源无从得知 */
  const offline = computed(() => live.value === false && isCurrentSiteHost(host.value))
  const isConnecting = computed(() => starting.value || player.state.value === 'connecting')
  const canStart = computed(() => Boolean(sourceUrl.value && app.value && stream.value && isValidEip(eip.value)))

  watch(player.state, (state) => {
    if (state === 'connected') {
      established = true
      retryAttempts = 0
      reconnecting.value = false
      window.clearTimeout(retryTimer)
    } else if (established && !starting.value) {
      if (state === 'disconnected') scheduleReconnect(DISCONNECT_GRACE)
      else if (state === 'failed' || state === 'closed') scheduleReconnect()
    }
  })
  watch(player.stalled, (stalled) => {
    if (stalled && established) scheduleReconnect(0)
  })

  watch(offline, (value) => {
    if (value) stop()
  })
  // 主播开播后自动开始播放
  watch(live, (value, previous) => {
    if (value && previous === false && !player.active.value) start()
  })

  function scheduleReconnect(delay = reconnectDelay(retryAttempts++)) {
    if (disposed) return
    reconnecting.value = true
    window.clearTimeout(retryTimer)
    retryTimer = window.setTimeout(connect, delay)
  }

  function endReconnect() {
    window.clearTimeout(retryTimer)
    retryAttempts = 0
    established = false
    reconnecting.value = false
  }

  async function resolveEndpointForLine(target) {
    if (target === 'line2') {
      if (!ipv6Eip.value) throw new Error('IPv6 备用线路未配置')
      return { eip: ipv6Eip.value, source: 'ipv6' }
    }
    return { ...(await natmap.refresh()), source: 'current' }
  }

  /** 根据地址配置判断属于哪条线路 */
  function lineFor(source) {
    if (!isCurrentSiteHost(source.host)) return 'custom'
    if (ipv6Eip.value && source.eip === ipv6Eip.value) return 'line2'
    return source.eip === natmap.mapping.value?.eip ? 'line1' : 'custom'
  }

  /** 切换到预设线路；正在播放时自动重连 */
  async function switchLine(target) {
    error.value = ''
    const mapping = await resolveEndpointForLine(target)
    line.value = target
    protocol.value = window.location.protocol
    host.value = ''
    rawUrl.value = DEFAULT_WHEP_PATH
    eip.value = mapping.eip
    if (player.active.value || reconnecting.value) await start()
  }

  /** 切换画质；正在播放时重新拉流 */
  async function switchQuality(target) {
    quality.value = target
    try {
      window.localStorage.setItem(QUALITY_STORAGE_KEY, target)
    } catch {
      // 隐私模式下无法保存，不影响本次播放
    }
    if (player.active.value || reconnecting.value) await start()
  }

  async function start() {
    if (isConnecting.value || disposed) return
    // 自动重连途中手动点"重新连接"，失败后仍继续自动重连
    if (!reconnecting.value) endReconnect()
    await connect()
  }

  async function connect() {
    window.clearTimeout(retryTimer)
    const current = ++generation
    const stale = () => disposed || current !== generation
    starting.value = true
    error.value = ''
    try {
      if (!(await checkAccess(app.value, stream.value)) || stale()) return
      if (offline.value) {
        endReconnect()
        return
      }
      if (line.value !== 'custom') eip.value = (await resolveEndpointForLine(line.value)).eip
      // 站点配置可能比页面晚到，那时还没有画质档位，会错按原画拉流
      if (quality.value !== SOURCE_QUALITY) await loadAppConfig()
      if (stale()) return
      if (!isValidEip(eip.value)) throw new Error('需要有效的 IP 或域名 eip 才能开始播放')
      if (!sourceUrl.value) throw new Error('拉流地址格式无效')
      await player.start(sourceUrl.value)
    } catch (reason) {
      if (stale()) return
      error.value = reason?.message || String(reason)
      if (reason?.status === 401 || reason?.status === 403) {
        endReconnect()
        await onAccessError()
      } else if (established) {
        scheduleReconnect()
      }
    } finally {
      if (current === generation) starting.value = false
    }
  }

  function stop() {
    generation += 1
    endReconnect()
    starting.value = false
    error.value = ''
    player.stop()
  }

  /** 应用"自定义播放源"里保存的配置 */
  function applySource(source) {
    app.value = source.app
    stream.value = source.stream
    eip.value = source.eip
    codec.value = source.codec
    protocol.value = source.protocol
    host.value = source.host
    rawUrl.value = source.rawUrl || DEFAULT_WHEP_PATH
    line.value = lineFor(source)
  }

  function setRoom(nextApp, nextStream) {
    app.value = nextApp
    stream.value = nextStream
  }

  function dispose() {
    disposed = true
    stop()
  }

  return {
    app,
    stream,
    eip,
    codec,
    protocol,
    host,
    rawUrl,
    line,
    quality: activeQuality,
    qualityOptions,
    qualityLabel,
    switchQuality,
    lineOptions,
    lineLabel,
    sourceUrl,
    starting,
    reconnecting,
    error,
    isLive,
    offline,
    isConnecting,
    canStart,
    resolveEndpointForLine,
    switchLine,
    start,
    stop,
    applySource,
    setRoom,
    dispose,
  }
}

function readStoredQuality() {
  try {
    return window.localStorage.getItem(QUALITY_STORAGE_KEY) || SOURCE_QUALITY
  } catch {
    return SOURCE_QUALITY
  }
}
