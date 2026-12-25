import { computed, onScopeDispose, reactive, ref } from 'vue'
import { useNatMap } from './useNatMap'
import { EMPTY_CONNECTION, readConnectionStats } from '@/lib/connectionStats.mjs'
import { connectionLabel, waitForIceGathering } from '@/lib/webrtc'

const STATS_INTERVAL = 1000
const WHIP_RESOURCE_PATH = /^\/rtc\/v1\/whip\/?$/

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
 */
export function useWhipPublisher() {
  const { withCurrentEip } = useNatMap()
  const state = ref('idle')
  const message = ref('等待开始')
  const currentUrl = ref('')
  const previewing = ref(false)
  const devices = reactive({ cameras: [], microphones: [] })
  const stats = reactive({ bitrate: 0, fps: 0, resolution: '-', packetsSent: 0, rtt: '-' })
  const connection = reactive({ ...EMPTY_CONNECTION })

  let peerConnection = null
  let previewElement = null
  let media = null // { stream, source, signature, captured: MediaStream[], audioContext }
  let statsTimer = null
  let resourceUrl = ''
  let previous = { bytes: 0, frames: 0, time: 0 }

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

  async function requestDeviceLabels() {
    const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
    permissionStream.getTracks().forEach((track) => track.stop())
    return enumerateDevices()
  }

  /** 采集画面并显示在预览里，不推流 */
  async function preview(options) {
    if (peerConnection) throw new Error('正在直播中')
    releaseMedia()
    message.value = options.source === 'screen' ? '正在选择共享内容' : '正在打开摄像头'
    try {
      await captureMedia(options)
      message.value = '预览中'
    } catch (error) {
      releaseMedia()
      message.value = readableMediaError(error)
      throw error
    }
  }

  async function start(baseUrl, options) {
    closePeerConnection()
    resetStats()
    state.value = 'connecting'

    try {
      currentUrl.value = await withCurrentEip(baseUrl)
      if (new URL(currentUrl.value, window.location.href).origin !== window.location.origin) {
        throw new Error('推流凭证只能用于本站')
      }
      if (media?.signature === captureSignature(options)) {
        await applyVideoConstraints(options)
      } else {
        releaseMedia()
        message.value = options.source === 'screen' ? '正在选择共享内容' : '正在打开摄像头'
        await captureMedia(options)
      }

      peerConnection = new RTCPeerConnection({ bundlePolicy: 'max-bundle' })
      peerConnection.addEventListener('connectionstatechange', handleConnectionState)
      for (const track of media.stream.getTracks()) {
        const sender = peerConnection.addTrack(track, media.stream)
        if (track.kind === 'video') await setVideoBitrate(sender, options.bitrate)
      }

      await peerConnection.setLocalDescription(await peerConnection.createOffer())
      await waitForIceGathering(peerConnection)

      message.value = '正在与 SRS 协商'
      const response = await fetch(currentUrl.value, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Accept: 'application/sdp',
          Authorization: `Bearer ${options.authorizationToken}`,
        },
        redirect: 'error',
        body: peerConnection.localDescription.sdp,
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw Object.assign(new Error(body.error || `SRS 返回 ${response.status}`), { status: response.status })
      }

      const location = response.headers.get('Location')
      if (location) {
        const resource = new URL(location, new URL(currentUrl.value, window.location.href))
        if (resource.origin === window.location.origin && WHIP_RESOURCE_PATH.test(resource.pathname)) {
          resourceUrl = resource.toString()
        }
      }
      await peerConnection.setRemoteDescription({ type: 'answer', sdp: await response.text() })
      await enumerateDevices()
      startStats()
    } catch (error) {
      // 保留已采集的预览画面，主播修正问题后可以直接重试
      closePeerConnection()
      state.value = 'error'
      message.value = readableMediaError(error)
      throw error
    }
  }

  async function captureMedia(options) {
    const captured = []
    const context = { audioContext: null }
    try {
      const stream =
        options.source === 'screen'
          ? await captureScreen(options, captured, context)
          : await captureCamera(options, captured, context)
      media = {
        stream,
        source: options.source,
        signature: captureSignature(options),
        captured,
        audioContext: context.audioContext,
      }
    } catch (error) {
      captured.forEach(stopStream)
      context.audioContext?.close().catch(() => {})
      throw error
    }

    const videoTrack = media.stream.getVideoTracks()[0]
    // 用户在浏览器自带的"停止共享"按钮结束屏幕共享
    if (options.source === 'screen') videoTrack?.addEventListener('ended', stop, { once: true })
    previewing.value = true
    if (previewElement) {
      previewElement.srcObject = media.stream
      await previewElement.play().catch(() => {})
    }
  }

  async function captureScreen(options, captured, context) {
    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: videoConstraints(options),
      audio: Boolean(options.systemAudio),
    })
    captured.push(displayStream)

    let microphoneStream = null
    if (options.microphone) {
      microphoneStream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: audioConstraints(options.microphoneId),
      })
      captured.push(microphoneStream)
    }

    const audioTracks = [...displayStream.getAudioTracks(), ...(microphoneStream?.getAudioTracks() || [])]
    const audioTrack = await combineAudioTracks(audioTracks, context)
    return new MediaStream([displayStream.getVideoTracks()[0], audioTrack])
  }

  async function captureCamera(options, captured, context) {
    const cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        ...videoConstraints(options),
        ...(options.cameraId ? { deviceId: { exact: options.cameraId } } : {}),
      },
      audio: options.microphone ? audioConstraints(options.microphoneId) : false,
    })
    captured.push(cameraStream)
    const audioTrack = cameraStream.getAudioTracks()[0] || (await createSilentAudioTrack(context))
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
    stopStats()
    Object.assign(connection, EMPTY_CONNECTION)
    if (resourceUrl) fetch(resourceUrl, { method: 'DELETE', keepalive: true }).catch(() => {})
    resourceUrl = ''
    if (peerConnection) {
      peerConnection.removeEventListener('connectionstatechange', handleConnectionState)
      peerConnection.close()
    }
    peerConnection = null
  }

  function releaseMedia() {
    if (media) {
      media.captured.forEach(stopStream)
      stopStream(media.stream)
      media.audioContext?.close().catch(() => {})
    }
    media = null
    previewing.value = false
    if (previewElement) previewElement.srcObject = null
  }

  /** 停止推流并释放采集设备 */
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
    active: computed(() => ['connecting', 'connected'].includes(state.value)),
    attachPreview,
    enumerateDevices,
    requestDeviceLabels,
    preview,
    releasePreview: releaseMedia,
    start,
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

function createAudioContext() {
  return new (window.AudioContext || window.webkitAudioContext)()
}

function stopStream(stream) {
  stream.getTracks().forEach((track) => track.stop())
}

function readableMediaError(error) {
  if (error?.name === 'NotAllowedError') return '没有拿到媒体权限，或取消了共享'
  if (error?.name === 'NotFoundError') return '没有找到可用的设备'
  if (error?.name === 'NotReadableError') return '设备正被其他程序占用'
  return error?.message || String(error)
}
