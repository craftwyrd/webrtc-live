import { computed, onScopeDispose, reactive, ref } from 'vue'
import { useNatMap } from './useNatMap'
import { EMPTY_CONNECTION, readConnectionStats } from '@/lib/connectionStats.mjs'
import { connectionLabel, waitForIceGathering } from '@/lib/webrtc'

const STATS_INTERVAL = 1000
/** 收到过画面后这么久没有新数据，就认为连接已经失效 */
const STALL_TIMEOUT = 8000
const EMPTY_STATS = Object.freeze({
  bitrate: 0,
  fps: 0,
  resolution: '-',
  width: 0,
  height: 0,
  packetsLost: 0,
  rtt: '-',
  /** 最近一秒的丢包率（%） */
  lossRate: 0,
  jitter: 0,
  /** 抖动缓冲平均时延（ms），可近似看作播放端额外延迟 */
  jitterBuffer: 0,
  freezeCount: 0,
  freezeSeconds: 0,
  framesDropped: 0,
  codec: '',
  decoder: '',
})

/**
 * WHEP 播放：向 SRS 发起只收不发的 WebRTC 连接
 */
export function useWhepPlayer() {
  const { withCurrentEip } = useNatMap()
  const state = ref('idle')
  const message = ref('等待开始')
  const currentUrl = ref('')
  /** 连接还在，但收不到数据了（例如服务重启后转码停止、被 SRS 断开） */
  const stalled = ref(false)
  const stats = reactive({ ...EMPTY_STATS })
  const connection = reactive({ ...EMPTY_CONNECTION })

  let peerConnection = null
  let mediaStream = null
  let videoElement = null
  let statsTimer = null
  let connectionGeneration = 0
  let signalingController = null
  let previous = emptySample()
  let received = { bytes: 0, at: 0 }

  function attachVideo(element) {
    videoElement = element
    if (videoElement && mediaStream) videoElement.srcObject = mediaStream
  }

  async function start(baseUrl) {
    stop()
    const generation = connectionGeneration
    const isCurrent = () => generation === connectionGeneration
    const controller = new AbortController()
    signalingController = controller
    state.value = 'connecting'
    message.value = '正在获取媒体地址'

    try {
      const resolvedUrl = await withCurrentEip(baseUrl)
      if (!isCurrent()) return
      currentUrl.value = resolvedUrl
      mediaStream = new MediaStream()
      const currentStream = mediaStream
      if (videoElement) videoElement.srcObject = mediaStream

      peerConnection = new RTCPeerConnection({ bundlePolicy: 'max-bundle' })
      const currentPeer = peerConnection
      currentPeer.addTransceiver('audio', { direction: 'recvonly' })
      currentPeer.addTransceiver('video', { direction: 'recvonly' })
      currentPeer.addEventListener('track', ({ track }) => {
        if (!isCurrent()) {
          track.stop()
          return
        }
        if (!currentStream.getTracks().some((current) => current.id === track.id)) currentStream.addTrack(track)
        videoElement?.play().catch(() => {})
      })
      currentPeer.addEventListener('connectionstatechange', handleConnectionState)

      await currentPeer.setLocalDescription(await currentPeer.createOffer())
      if (!isCurrent()) return
      await waitForIceGathering(currentPeer)
      if (!isCurrent()) return

      message.value = '正在与 SRS 协商'
      const response = await fetch(currentUrl.value, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/sdp', Accept: 'application/sdp' },
        body: currentPeer.localDescription.sdp,
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        throw Object.assign(new Error(payload.error || `播放服务返回 ${response.status}`), { status: response.status })
      }

      const sdp = await response.text()
      if (!isCurrent()) return
      await currentPeer.setRemoteDescription({ type: 'answer', sdp })
      if (!isCurrent()) return
      startStats()
    } catch (error) {
      if (!isCurrent()) return
      state.value = 'error'
      message.value = error.message || String(error)
      closePeerConnection()
      throw error
    }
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
    Object.assign(stats, EMPTY_STATS)
    previous = { ...emptySample(), time: performance.now() }
    received = { bytes: 0, at: performance.now() }
    stalled.value = false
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

    let inboundVideo
    let bytes = 0
    reports.forEach((report) => {
      if (report.type === 'inbound-rtp') bytes += report.bytesReceived || 0
      if (report.type === 'inbound-rtp' && report.kind === 'video') inboundVideo = report
    })
    if (bytes !== received.bytes) {
      received = { bytes, at: performance.now() }
      stalled.value = false
    } else if (bytes > 0 && performance.now() - received.at > STALL_TIMEOUT) {
      stalled.value = true
    }
    if (inboundVideo) {
      const now = performance.now()
      const seconds = Math.max((now - previous.time) / 1000, 0.001)
      const framesDecoded = inboundVideo.framesDecoded || 0
      stats.bitrate = Math.max(0, Math.round(((inboundVideo.bytesReceived - previous.bytes) * 8) / seconds / 1000))
      stats.fps = Math.max(0, Math.round((framesDecoded - previous.frames) / seconds))
      stats.packetsLost = inboundVideo.packetsLost || 0
      const received = (inboundVideo.packetsReceived || 0) - previous.received
      const lost = stats.packetsLost - previous.lost
      stats.lossRate = received + lost > 0 ? Math.round((Math.max(0, lost) / (received + lost)) * 1000) / 10 : 0
      stats.jitter = Math.round((inboundVideo.jitter || 0) * 1000)
      const emitted = (inboundVideo.jitterBufferEmittedCount || 0) - previous.emitted
      const delay = (inboundVideo.jitterBufferDelay || 0) - previous.delay
      if (emitted > 0) stats.jitterBuffer = Math.round((delay / emitted) * 1000)
      stats.freezeCount = inboundVideo.freezeCount || 0
      stats.freezeSeconds = Math.round((inboundVideo.totalFreezesDuration || 0) * 10) / 10
      stats.framesDropped = inboundVideo.framesDropped || 0
      stats.decoder = inboundVideo.decoderImplementation || ''
      const codec = inboundVideo.codecId && reports.get(inboundVideo.codecId)
      stats.codec = codec?.mimeType?.replace(/^video\//, '') || ''
      previous = {
        bytes: inboundVideo.bytesReceived || 0,
        frames: framesDecoded,
        received: inboundVideo.packetsReceived || 0,
        lost: stats.packetsLost,
        emitted: inboundVideo.jitterBufferEmittedCount || 0,
        delay: inboundVideo.jitterBufferDelay || 0,
        time: now,
      }
    }
    if (videoElement?.videoWidth) {
      stats.width = videoElement.videoWidth
      stats.height = videoElement.videoHeight
      stats.resolution = `${videoElement.videoWidth} × ${videoElement.videoHeight}`
    }
    Object.assign(connection, readConnectionStats(reports))
    stats.rtt = connection.rtt
  }

  function stopStats() {
    if (statsTimer) window.clearInterval(statsTimer)
    statsTimer = null
  }

  function closePeerConnection() {
    connectionGeneration += 1
    signalingController?.abort()
    signalingController = null
    stopStats()
    stalled.value = false
    Object.assign(connection, EMPTY_CONNECTION)
    if (peerConnection) {
      peerConnection.removeEventListener('connectionstatechange', handleConnectionState)
      peerConnection.close()
    }
    peerConnection = null
    mediaStream?.getTracks().forEach((track) => track.stop())
    mediaStream = null
    if (videoElement) videoElement.srcObject = null
  }

  function stop() {
    closePeerConnection()
    state.value = 'idle'
    message.value = '已停止'
    currentUrl.value = ''
  }

  onScopeDispose(closePeerConnection)

  return {
    state,
    message,
    currentUrl,
    stalled,
    stats,
    connection,
    active: computed(() => ['connecting', 'connected'].includes(state.value)),
    attachVideo,
    start,
    stop,
  }
}

function emptySample() {
  return { bytes: 0, frames: 0, received: 0, lost: 0, emitted: 0, delay: 0, time: 0 }
}
