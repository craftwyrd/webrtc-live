import { computed, onScopeDispose, reactive, ref } from 'vue'
import { useNatMap } from './useNatMap'
import { EMPTY_CONNECTION, readConnectionStats } from '@/lib/connectionStats.mjs'
import { connectionLabel, waitForIceGathering } from '@/lib/webrtc'

const STATS_INTERVAL = 1000
const WHIP_RESOURCE_PATH = /^\/rtc\/v1\/whip\/?$/
const SCREEN = '共享屏幕'
const CAMERA = '摄像头'
const MICROPHONE = '麦克风'
const CAMERA_OR_MICROPHONE = '摄像头或麦克风'

/**
 * @typedef {object} PublishOptions
 * @property {'screen' | 'camera'} source
 * @property {number} width
 * @property {number} height
 * @property {number} fps
 * @property {number} bitrate kbps
 * @property {boolean} systemAudio 共享屏幕时是否带系统声音
 * @property {boolean} microphone
 * @property {string} [cameraId]
 * @property {string} [microphoneId]
 * @property {string} [authorizationToken] WHIP Bearer 令牌
 */

/**
 * WHIP 推流：先 preview() 采集画面预览，再 start() 推到 SRS；不预览直接 start() 也可以。
 * 采集设置（来源、声音、设备）与预览时一致才复用预览画面，否则重新采集
 * @param {object} [hooks]
 * @param {(device: string) => void} [hooks.onDeviceLost] 用到一半时麦克风或摄像头断开了
 */
export function useWhipPublisher({ onDeviceLost } = {}) {
  const { withCurrentEip } = useNatMap()
  const state = ref('idle')
  const message = ref('等待开始')
  const currentUrl = ref('')
  const previewing = ref(false)
  const devices = reactive({ cameras: [], microphones: [] })
  const stats = reactive({ bitrate: 0, fps: 0, resolution: '-', packetsSent: 0, rtt: '-' })
  const connection = reactive({ ...EMPTY_CONNECTION })
  /**
   * 正在采集的声音：'none' 没采集到或中途断开、'on' 有声音、'muted' 临时关掉。
   * 临时关掉不改采集设置，自动重连时才能继续用原来的画面
   */
  const audio = reactive({ systemAudio: 'none', microphone: 'none' })
  /** 手机浏览器没有共享屏幕的接口 */
  const screenSupported = Boolean(navigator.mediaDevices?.getDisplayMedia)

  let peerConnection = null
  let previewElement = null
  let media = null // { stream, source, signature, audioContext, audioTracks }
  /** 浏览器给的原始画面和声音。选好画面、还在等麦克风授权时就停播，也要能马上释放 */
  let captured = []
  let statsTimer = null
  let resourceUrl = ''
  let previous = { bytes: 0, frames: 0, time: 0 }
  /** 停止、关闭预览或重新开始时加一。选画面和协商可能要等很久，等完时对不上就是已经作废的那次 */
  let attempt = 0

  function nextAttempt() {
    const current = ++attempt
    return () => current === attempt
  }

  function attachPreview(element) {
    previewElement = element
    if (previewElement && media) previewElement.srcObject = media.stream
  }

  async function enumerateDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return devices
    const available = await navigator.mediaDevices.enumerateDevices()
    devices.cameras = available
      .filter((device) => device.kind === 'videoinput')
      .map((device, index) => ({ id: device.deviceId, label: device.label || `摄像头 ${index + 1}` }))
    devices.microphones = available
      .filter((device) => device.kind === 'audioinput')
      .map((device, index) => ({ id: device.deviceId, label: device.label || `麦克风 ${index + 1}` }))
    return devices
  }

  /** 浏览器授权前设备名是空的，先请求一次权限；用不到摄像头时不要连带申请 */
  async function requestDeviceLabels({ camera = false } = {}) {
    stopStream(await openDevice({ audio: true, video: camera }, camera ? CAMERA_OR_MICROPHONE : MICROPHONE))
    return enumerateDevices()
  }

  /** 采集画面并显示在预览里，不推流 */
  async function preview(options) {
    if (peerConnection) throw new Error('正在直播中')
    releaseMedia()
    const isCurrent = nextAttempt()
    message.value = options.source === 'screen' ? '正在选择共享内容' : '正在打开摄像头'
    try {
      await captureMedia(options, isCurrent)
      message.value = '预览中'
    } catch (error) {
      if (!isCurrent()) throw cancelledError()
      message.value = error.message
      throw error
    }
  }

  function releasePreview() {
    attempt += 1
    releaseMedia()
  }

  async function start(baseUrl, options) {
    closePeerConnection()
    const isCurrent = nextAttempt()
    resetStats()
    state.value = 'connecting'

    try {
      const url = await withCurrentEip(baseUrl)
      if (!isCurrent()) throw cancelledError()
      if (new URL(url, window.location.href).origin !== window.location.origin) {
        throw new Error('推流凭证只能用于本站')
      }
      currentUrl.value = url
      if (media?.signature === captureSignature(options)) {
        await applyVideoConstraints(options)
      } else {
        releaseMedia()
        message.value = options.source === 'screen' ? '正在选择共享内容' : '正在打开摄像头'
        await captureMedia(options, isCurrent)
      }
      if (!isCurrent()) throw cancelledError()

      const peer = new RTCPeerConnection({ bundlePolicy: 'max-bundle' })
      peerConnection = peer
      peer.addEventListener('connectionstatechange', handleConnectionState)
      for (const track of media.stream.getTracks()) {
        const sender = peer.addTrack(track, media.stream)
        if (track.kind === 'video') await setVideoBitrate(sender, options.bitrate)
      }

      await peer.setLocalDescription(await peer.createOffer())
      await waitForIceGathering(peer)
      if (!isCurrent()) throw cancelledError()

      message.value = '正在与 SRS 协商'
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Accept: 'application/sdp',
          Authorization: `Bearer ${options.authorizationToken}`,
        },
        redirect: 'error',
        body: peer.localDescription.sdp,
      }).catch(() => {
        throw new Error('连不上直播服务器，请检查网络后重试')
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw Object.assign(new Error(body.error || refusedReason(response.status)), { status: response.status })
      }

      const resource = whipResource(response.headers.get('Location'), url)
      if (!isCurrent()) {
        // 协商期间已经停播，服务器刚建好的这一路要关掉，否则马上重新开播会提示流被占用
        deleteResource(resource)
        throw cancelledError()
      }
      resourceUrl = resource
      await peer.setRemoteDescription({ type: 'answer', sdp: await response.text() })
      startStats()
      // 授权之后才读得到设备名；读取失败不影响直播
      enumerateDevices().catch(() => {})
    } catch (error) {
      // 等待期间已经停止或重新开始，画面和状态都不归这一次管了
      if (!isCurrent()) throw cancelledError()
      // 保留已采集的预览画面，主播修正问题后可以直接重试
      closePeerConnection()
      state.value = 'error'
      message.value = error.message
      throw error
    }
  }

  async function captureMedia(options, isCurrent) {
    const streams = []
    captured = streams
    const context = { audioContext: null, audioTracks: { systemAudio: [], microphone: [] } }
    try {
      const stream =
        options.source === 'screen'
          ? await captureScreen(options, streams, context)
          : await captureCamera(options, streams, context)
      // 等麦克风授权时，主播可能已经停播，或在浏览器里停止了共享
      if (!isCurrent() || stream.getVideoTracks()[0].readyState === 'ended') throw cancelledError()
      media = { stream, source: options.source, signature: captureSignature(options), ...context }
      for (const source of Object.keys(audio)) audio[source] = media.audioTracks[source].length ? 'on' : 'none'
    } catch (error) {
      streams.forEach(stopStream)
      context.audioContext?.close().catch(() => {})
      throw error
    }

    watchTracks(media)
    previewing.value = true
    if (previewElement) {
      previewElement.srcObject = media.stream
      await previewElement.play().catch(() => {})
    }
  }

  /** 画面或声音中途断开；自己停掉的不会触发 ended */
  function watchTracks(current) {
    const onEnded = (track, handler) =>
      track.addEventListener('ended', () => {
        if (media === current) handler()
      })
    // 屏幕共享结束，是主播点了浏览器自带的"停止共享"
    onEnded(current.stream.getVideoTracks()[0], current.source === 'screen' ? stop : () => onDeviceLost?.(CAMERA))
    for (const track of current.audioTracks.systemAudio) onEnded(track, () => (audio.systemAudio = 'none'))
    for (const track of current.audioTracks.microphone)
      onEnded(track, () => {
        audio.microphone = 'none'
        onDeviceLost?.(MICROPHONE)
      })
  }

  async function captureScreen(options, streams, context) {
    const displayStream = await navigator.mediaDevices
      .getDisplayMedia({ video: videoConstraints(options), audio: Boolean(options.systemAudio) })
      .catch((error) => {
        throw captureError(error, SCREEN)
      })
    streams.push(displayStream)

    let microphoneStream = null
    if (options.microphone) {
      microphoneStream = await openDevice({ video: false, audio: audioConstraints(options.microphoneId) }, MICROPHONE)
      streams.push(microphoneStream)
    }

    context.audioTracks.systemAudio = displayStream.getAudioTracks()
    context.audioTracks.microphone = microphoneStream?.getAudioTracks() || []
    const audioTrack = await combineAudioTracks(Object.values(context.audioTracks).flat(), context)
    return new MediaStream([displayStream.getVideoTracks()[0], audioTrack])
  }

  async function captureCamera(options, streams, context) {
    const cameraStream = await openDevice(
      {
        video: {
          ...videoConstraints(options),
          ...(options.cameraId ? { deviceId: { exact: options.cameraId } } : {}),
        },
        audio: options.microphone ? audioConstraints(options.microphoneId) : false,
      },
      options.microphone ? CAMERA_OR_MICROPHONE : CAMERA,
    )
    streams.push(cameraStream)
    context.audioTracks.microphone = cameraStream.getAudioTracks()
    const audioTrack = context.audioTracks.microphone[0] || (await createSilentAudioTrack(context))
    return new MediaStream([cameraStream.getVideoTracks()[0], audioTrack])
  }

  async function applyVideoConstraints(options) {
    const track = media?.stream.getVideoTracks()[0]
    await track?.applyConstraints(videoConstraints(options)).catch(() => {})
  }

  async function combineAudioTracks(tracks, context) {
    if (!tracks.length) return createSilentAudioTrack(context)
    if (tracks.length === 1) return tracks[0]

    context.audioContext = createAudioContext()
    const destination = context.audioContext.createMediaStreamDestination()
    for (const track of tracks) {
      context.audioContext.createMediaStreamSource(new MediaStream([track])).connect(destination)
    }
    await context.audioContext.resume()
    return destination.stream.getAudioTracks()[0]
  }

  /** SRS 要求音视频都有，没有声音来源时推一条静音轨 */
  async function createSilentAudioTrack(context) {
    context.audioContext ||= createAudioContext()
    const audioContext = context.audioContext
    const oscillator = audioContext.createOscillator()
    const gain = audioContext.createGain()
    const destination = audioContext.createMediaStreamDestination()
    gain.gain.value = 0
    oscillator.connect(gain).connect(destination)
    oscillator.start()
    await audioContext.resume()
    return destination.stream.getAudioTracks()[0]
  }

  /** @param {'systemAudio' | 'microphone'} source */
  function setMuted(source, muted) {
    if (audio[source] === 'none') return
    audio[source] = muted ? 'muted' : 'on'
    for (const track of media.audioTracks[source]) track.enabled = !muted
  }

  async function setVideoBitrate(sender, bitrateKbps) {
    const parameters = sender.getParameters()
    parameters.encodings = parameters.encodings?.length ? parameters.encodings : [{}]
    parameters.encodings[0].maxBitrate = Number(bitrateKbps) * 1000
    await sender.setParameters(parameters)
  }

  function handleConnectionState() {
    if (!peerConnection) return
    const next = peerConnection.connectionState
    state.value = next
    message.value = connectionLabel(next)
    if (next === 'failed' || next === 'closed') stopStats()
  }

  function startStats() {
    stopStats()
    previous = { bytes: 0, frames: 0, time: performance.now() }
    statsTimer = window.setInterval(readStats, STATS_INTERVAL)
  }

  async function readStats() {
    const current = peerConnection
    if (!current) return
    let reports
    try {
      reports = await current.getStats()
    } catch {
      return
    }
    if (current !== peerConnection) return

    let outboundVideo
    reports.forEach((report) => {
      if (report.type === 'outbound-rtp' && report.kind === 'video') outboundVideo = report
    })
    if (outboundVideo) {
      const now = performance.now()
      const seconds = Math.max((now - previous.time) / 1000, 0.001)
      const framesEncoded = outboundVideo.framesEncoded || 0
      stats.bitrate = Math.max(0, Math.round(((outboundVideo.bytesSent - previous.bytes) * 8) / seconds / 1000))
      stats.fps = Math.max(0, Math.round((framesEncoded - previous.frames) / seconds))
      stats.packetsSent = outboundVideo.packetsSent || 0
      previous = { bytes: outboundVideo.bytesSent || 0, frames: framesEncoded, time: now }
    }
    const settings = media?.stream.getVideoTracks()[0]?.getSettings()
    stats.resolution = settings?.width ? `${settings.width} × ${settings.height}` : '-'
    Object.assign(connection, readConnectionStats(reports))
    stats.rtt = connection.rtt
  }

  function stopStats() {
    if (statsTimer) window.clearInterval(statsTimer)
    statsTimer = null
  }

  function resetStats() {
    Object.assign(stats, { bitrate: 0, fps: 0, resolution: '-', packetsSent: 0, rtt: '-' })
  }

  function closePeerConnection() {
    attempt += 1
    stopStats()
    Object.assign(connection, EMPTY_CONNECTION)
    deleteResource(resourceUrl)
    resourceUrl = ''
    if (peerConnection) {
      peerConnection.removeEventListener('connectionstatechange', handleConnectionState)
      peerConnection.close()
    }
    peerConnection = null
  }

  function releaseMedia() {
    captured.forEach(stopStream)
    captured = []
    if (media) {
      stopStream(media.stream)
      media.audioContext?.close().catch(() => {})
    }
    media = null
    Object.assign(audio, { systemAudio: 'none', microphone: 'none' })
    previewing.value = false
    if (previewElement) previewElement.srcObject = null
  }

  /** 停止推流并释放采集设备；只断开连接、保留画面用 disconnect() */
  function stop() {
    closePeerConnection()
    releaseMedia()
    resetStats()
    state.value = 'idle'
    message.value = '已停止'
    currentUrl.value = ''
  }

  onScopeDispose(() => {
    closePeerConnection()
    releaseMedia()
  })

  return {
    state,
    message,
    currentUrl,
    previewing,
    devices,
    stats,
    connection,
    audio,
    screenSupported,
    active: computed(() => ['connecting', 'connected'].includes(state.value)),
    attachPreview,
    enumerateDevices,
    requestDeviceLabels,
    preview,
    releasePreview,
    start,
    disconnect: closePeerConnection,
    setMuted,
    stop,
  }
}

/** 采集相关的设置；不同时需要重新采集，相同时可以复用预览画面 */
function captureSignature(options) {
  const screen = options.source === 'screen'
  return JSON.stringify([
    options.source,
    screen && Boolean(options.systemAudio),
    Boolean(options.microphone),
    options.microphone ? options.microphoneId || '' : '',
    screen ? '' : options.cameraId || '',
  ])
}

function videoConstraints(options) {
  return {
    width: { ideal: Number(options.width) },
    height: { ideal: Number(options.height) },
    frameRate: { ideal: Number(options.fps), max: Number(options.fps) },
  }
}

function audioConstraints(deviceId) {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  }
}

/** 服务器返回的会话地址，结束推流时用它通知服务器；不是本站的 WHIP 地址就不用 */
function whipResource(location, requestUrl) {
  if (!location) return ''
  const resource = new URL(location, new URL(requestUrl, window.location.href))
  return resource.origin === window.location.origin && WHIP_RESOURCE_PATH.test(resource.pathname) ? resource.href : ''
}

function deleteResource(url) {
  if (url) fetch(url, { method: 'DELETE', keepalive: true }).catch(() => {})
}

function createAudioContext() {
  return new (window.AudioContext || window.webkitAudioContext)()
}

function stopStream(stream) {
  stream.getTracks().forEach((track) => track.stop())
}

/** 打开摄像头或麦克风，device 是出错提示里的设备名 */
async function openDevice(constraints, device) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(`浏览器只在 HTTPS 网址上开放${device}，请换成 https 开头的地址`)
  }
  try {
    return await navigator.mediaDevices.getUserMedia(constraints)
  } catch (error) {
    throw captureError(error, device)
  }
}

/** 服务器没有接受推流又没说明原因时，按状态码给主播一个看得懂的说法 */
function refusedReason(status) {
  // SRS 里同一个直播间只能有一路画面
  if (status === 409) return '这个直播间已经有一路直播，先停掉那一路；如果是刚断开的，等半分钟再试'
  if (status >= 502) return '直播服务器暂时连不上，请稍后再试'
  return `直播服务器没有接受这次开播，请稍后再试（${status}）`
}

/** cancelled 表示主播自己取消的，不算出错，不用提示 */
function cancelledError() {
  return Object.assign(new Error('已取消'), { cancelled: true })
}

/** 把浏览器的采集错误换成主播看得懂的原因；主播自己关掉选择共享内容的窗口时带 cancelled */
function captureError(error, device) {
  const screen = device === SCREEN
  // 被系统禁止时浏览器不会弹窗询问，看不出是哪里拦住了
  const blockedBySystem = error?.name === 'NotAllowedError' && /by system/i.test(error.message)
  const reasons = {
    NotAllowedError: blockedBySystem
      ? `系统没有允许浏览器${screen ? '录制屏幕' : `使用${device}`}，请在系统的隐私设置里打开`
      : `浏览器没有${device}权限，点地址栏左侧的图标允许后再试`,
    NotFoundError: screen ? '没有找到可以共享的画面' : `没有找到${device}，接好后再试一次`,
    NotReadableError: screen ? '选中的画面读取失败，换一个窗口再试' : `${device}正被其他程序占用，关掉后再试`,
    OverconstrainedError: `选中的${device}已经不能用了，换一个再试`,
    // 点击后隔太久才请求时，浏览器不允许弹出共享窗口
    InvalidStateError: `没能打开${device}，请再点一次`,
    // 设备一直没有启动起来，多半是被别的程序占着
    AbortError: screen ? `没能打开${device}，请再点一次` : `${device}没有反应，关掉占用它的程序或重新接好后再试`,
  }
  return Object.assign(new Error(reasons[error?.name] || `没能打开${device}，请重试（${error?.name || error}）`), {
    cancelled: screen && error?.name === 'NotAllowedError' && !blockedBySystem,
  })
}
