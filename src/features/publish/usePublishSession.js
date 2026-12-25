import { computed, inject, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import { createPublishCredentials } from '@/api/publish'
import { useAppConfig } from '@/composables/useAppConfig'
import { useAuth } from '@/composables/useAuth'
import { useNatMap } from '@/composables/useNatMap'
import { useToast } from '@/composables/useToast'
import { useWhipPublisher } from '@/composables/useWhipPublisher'
import { isValidEip } from '@/lib/eip'
import { reconnectDelay } from '@/lib/reconnect'
import { buildWhipUrl, DEFAULT_PRESET, QUALITY_PRESETS, SEGMENT_PATTERN } from '@/lib/publish'
import { usePublishGrants } from './usePublishGrants'

const SESSION = Symbol('publish-session')
/** WebRTC 短暂中断常常能自己恢复，先等一会儿再重新推流 */
const DISCONNECT_GRACE = 4000

/**
 * 开播页的全部状态：推流目标、授权、采集与画质设置、媒体线路、开播 / 停播
 */
export function providePublishSession() {
  const session = createPublishSession()
  provide(SESSION, session)
  return session
}

export function usePublishSession() {
  const session = inject(SESSION)
  if (!session) throw new Error('usePublishSession() 只能在开播页内使用')
  return session
}

function createPublishSession() {
  const config = useAppConfig()
  const natmap = useNatMap()
  const { toast } = useToast()
  const { user, isAdmin } = useAuth()
  const grants = usePublishGrants()
  const publisher = useWhipPublisher()

  const initialPreset = QUALITY_PRESETS.find((preset) => preset.id === DEFAULT_PRESET)
  const settings = reactive({
    source: 'screen',
    app: 'live',
    stream: user.value?.username || '',
    width: initialPreset.width,
    height: initialPreset.height,
    fps: initialPreset.fps,
    bitrate: initialPreset.bitrate,
    systemAudio: true,
    microphone: false,
    cameraId: '',
    microphoneId: '',
  })
  const preset = ref(DEFAULT_PRESET)
  /** default · ipv6 · custom */
  const line = ref('default')
  const eip = ref('')
  const codec = ref('')
  const starting = ref(false)
  const liveSince = ref(null)
  /** 直播中断后正在自动重新推流 */
  const reconnecting = ref(false)
  let retryTimer = null
  let retryAttempts = 0
  let disposed = false

  const live = computed(() => publisher.state.value === 'connected')
  /** 正在直播，或中断后正在自动恢复 */
  const onAir = computed(() => publisher.active.value || reconnecting.value)
  const locked = computed(() => starting.value || onAir.value)
  const validTarget = computed(() => [settings.app, settings.stream].every((value) => SEGMENT_PATTERN.test(value)))
  const sourceUrl = computed(() =>
    buildWhipUrl({ app: settings.app, stream: settings.stream, eip: eip.value, codec: codec.value }),
  )

  /** 当前推流目标对应的授权；管理员可以推任意目标 */
  const currentGrant = computed(() => {
    if (isAdmin.value) {
      if (!validTarget.value) return null
      const roomId = `${settings.app}/${settings.stream}`
      return {
        id: `admin:${roomId}`,
        app: settings.app,
        stream: settings.stream,
        roomId,
        effectiveStatus: 'approved',
        mode: 'permanent',
      }
    }
    return grants.approved.value.find((grant) => grant.app === settings.app && grant.stream === settings.stream) || null
  })
  const permitted = computed(() => Boolean(currentGrant.value))

  const checks = computed(() => {
    const grantCheck = (() => {
      if (!validTarget.value) return { ok: false, detail: '应用名和流名称需为 1–64 位字母、数字、点、下划线或连字符' }
      if (isAdmin.value) return { ok: true, detail: `${settings.app}/${settings.stream} · 管理员` }
      if (!grants.loaded.value) return { ok: false, detail: '正在读取直播间权限…' }
      if (permitted.value) {
        const grant = currentGrant.value
        return { ok: true, detail: `${grant.roomId} · ${grant.mode === 'temporary' ? '临时授权' : '长期授权'}` }
      }
      const status = grants.latest.value?.effectiveStatus
      if (status === 'pending') return { ok: false, detail: '申请正在审核，通过后就能开播' }
      if (grants.grants.value.length) return { ok: false, detail: '授权已失效，请重新申请' }
      return { ok: false, detail: '先申请一个直播间吧' }
    })()

    const lineCheck = (() => {
      if (natmap.loading.value && !eip.value) return { ok: false, detail: '正在检测媒体线路…' }
      if (!isValidEip(eip.value))
        return { ok: false, detail: natmap.error.value || '媒体地址无效，可以在高级设置里换条线路' }
      const label = { default: '默认线路', ipv6: 'IPv6 直连', custom: '自定义地址' }[line.value]
      return { ok: true, detail: `${label} · ${eip.value}` }
    })()

    const captureCheck = publisher.previewing.value
      ? { ok: true, detail: '画面已就绪，开播时直接使用' }
      : {
          ok: false,
          optional: true,
          detail:
            settings.source === 'screen'
              ? '开播时由浏览器弹窗选择，也可以先预览'
              : '开播时请求摄像头权限，也可以先预览',
        }

    return [
      { id: 'grant', title: '直播间已授权', ...grantCheck },
      { id: 'line', title: '媒体线路可用', ...lineCheck },
      { id: 'capture', title: settings.source === 'screen' ? '选择共享画面' : '打开摄像头', ...captureCheck },
    ]
  })
  const blockedReason = computed(() => checks.value.find((check) => !check.ok && !check.optional)?.detail || '')
  const canStart = computed(() => !locked.value && !blockedReason.value)

  /* ── 授权变化 ── */
  watch(grants.approved, (approved) => {
    if (isAdmin.value) return
    if (onAir.value && !permitted.value) {
      stop()
      toast.error('推流授权已失效，或被管理员暂停了')
    }
    // 没有选中有效目标时，自动选中第一个已批准的直播间
    if (!permitted.value && approved.length && !locked.value) {
      settings.app = approved[0].app
      settings.stream = approved[0].stream
    }
  })

  /* ── 直播中断后自动重新推流 ── */
  watch(publisher.state, (state) => {
    if (state === 'connected') {
      endReconnect()
      liveSince.value ||= Date.now()
    } else if (state === 'idle') {
      // 主播停止了共享或结束直播
      endReconnect()
      liveSince.value = null
    } else if (!liveSince.value || starting.value) {
      // 还没播起来就失败了，由 start() 提示原因
    } else if (state === 'disconnected') scheduleReconnect(DISCONNECT_GRACE)
    else if (state === 'failed' || state === 'closed') scheduleReconnect()
  })

  function scheduleReconnect(delay = reconnectDelay(retryAttempts++)) {
    if (disposed) return
    reconnecting.value = true
    window.clearTimeout(retryTimer)
    retryTimer = window.setTimeout(republish, delay)
  }

  function endReconnect() {
    window.clearTimeout(retryTimer)
    retryAttempts = 0
    reconnecting.value = false
  }

  /** 沿用已经采集的画面重新推流；画面已经没了就不再重试，避免突然弹出共享窗口 */
  async function republish() {
    if (disposed || !reconnecting.value) return
    if (!publisher.previewing.value) {
      stop()
      return
    }
    try {
      await publish()
    } catch (reason) {
      if (disposed || !reconnecting.value) return
      if (reason?.status === 401 || reason?.status === 403) {
        stop()
        toast.error(`直播已中断：${reason.message}`)
      } else {
        scheduleReconnect()
      }
    }
  }

  /* ── 画质 ── */
  function applyPreset(id) {
    preset.value = id
    const selected = QUALITY_PRESETS.find((item) => item.id === id)
    if (selected)
      Object.assign(settings, {
        width: selected.width,
        height: selected.height,
        fps: selected.fps,
        bitrate: selected.bitrate,
      })
  }

  /* ── 媒体线路 ── */
  async function refreshEndpoint() {
    try {
      eip.value = (await natmap.refresh()).eip
      line.value = 'default'
    } catch (reason) {
      toast.error(reason?.message || String(reason))
    }
  }

  async function changeLine(next) {
    line.value = next
    if (next === 'ipv6') eip.value = config.srs.ipv6Eip
    else if (next === 'default') await refreshEndpoint()
  }

  /* ── 采集与推流 ── */
  async function preview() {
    try {
      await publisher.preview({ ...settings })
    } catch (reason) {
      if (reason?.name !== 'NotAllowedError') toast.error(publisher.message.value || reason.message)
    }
  }

  async function start() {
    if (!canStart.value || disposed) return
    starting.value = true
    try {
      await publish()
      return !disposed
    } catch (reason) {
      if (reason?.name !== 'NotAllowedError') toast.error(reason?.message || String(reason))
      return false
    } finally {
      starting.value = false
    }
  }

  async function publish() {
    // 自动重连途中主播点了“结束直播”
    const retrying = reconnecting.value
    const cancelled = () => disposed || (retrying && !reconnecting.value)
    if (line.value === 'default') eip.value = (await natmap.refresh()).eip
    else if (line.value === 'ipv6') eip.value = config.srs.ipv6Eip
    if (cancelled()) return
    if (!isValidEip(eip.value)) throw new Error('需要有效的媒体 eip 才能开始推流')
    const options = { ...settings }
    const url = sourceUrl.value
    const credentials = await createPublishCredentials({ app: options.app, stream: options.stream })
    if (cancelled()) return
    await publisher.start(url, { ...options, authorizationToken: credentials.token })
  }

  function stop() {
    endReconnect()
    publisher.stop()
  }

  onMounted(async () => {
    await Promise.allSettled([refreshEndpoint(), publisher.enumerateDevices()])
  })
  onBeforeUnmount(() => {
    disposed = true
    window.clearTimeout(retryTimer)
  })

  return {
    config,
    isAdmin,
    grants,
    publisher,
    settings,
    preset,
    line,
    eip,
    codec,
    starting,
    reconnecting,
    onAir,
    live,
    liveSince,
    locked,
    validTarget,
    sourceUrl,
    currentGrant,
    permitted,
    checks,
    blockedReason,
    canStart,
    applyPreset,
    refreshEndpoint,
    changeLine,
    preview,
    start,
    stop,
  }
}
