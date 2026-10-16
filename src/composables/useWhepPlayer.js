import { computed, onScopeDispose, reactive, ref } from 'vue'
import { useNatMap } from './useNatMap'
import { connectionLabel, waitForIceGathering } from './webrtc'
import { EMPTY_CONNECTION, readConnectionStats } from './connectionStats.mjs'

export function useWhepPlayer() {
  const { withCurrentEip } = useNatMap()
  const state = ref('idle')
  const message = ref('等待开始')
  const currentUrl = ref('')
  const stats = reactive({ bitrate: 0, fps: 0, resolution: '-', packetsLost: 0, rtt: '-' })
  const connection = reactive({ ...EMPTY_CONNECTION })
  let peerConnection = null
  let mediaStream = null
  let videoElement = null
  let statsTimer = null
  let connectionGeneration = 0
  let signalingController = null
  let previous = { bytes: 0, frames: 0, time: 0 }

  function attachVideo(element) {
    videoElement = element
    if (videoElement && mediaStream) videoElement.srcObject = mediaStream
  }

  async function start(baseUrl) {
    stop()
    const generation = connectionGeneration
    const controller = new AbortController()
    signalingController = controller
    state.value = 'connecting'
    message.value = '正在获取媒体地址'

    try {
      const resolvedUrl = await withCurrentEip(baseUrl)
      if (generation !== connectionGeneration) return
      currentUrl.value = resolvedUrl
      mediaStream = new MediaStream()
      const currentStream = mediaStream
      if (videoElement) videoElement.srcObject = mediaStream

      peerConnection = new RTCPeerConnection({ bundlePolicy: 'max-bundle' })
      const currentPeer = peerConnection
      currentPeer.addTransceiver('audio', { direction: 'recvonly' })
      currentPeer.addTransceiver('video', { direction: 'recvonly' })
      currentPeer.addEventListener('track', ({ track }) => {
        if (generation !== connectionGeneration) { track.stop(); return }
        if (!currentStream.getTracks().some((current) => current.id === track.id)) {
          currentStream.addTrack(track)
        }
        if (videoElement) videoElement.play().catch(() => {})
      })
      peerConnection.addEventListener('connectionstatechange', handleConnectionState)

      const offer = await currentPeer.createOffer()
      if (generation !== connectionGeneration) return
      await currentPeer.setLocalDescription(offer)
      if (generation !== connectionGeneration) return
      await waitForIceGathering(currentPeer)
      if (generation !== connectionGeneration) return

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
      if (generation !== connectionGeneration) return
      await currentPeer.setRemoteDescription({ type: 'answer', sdp })
      if (generation !== connectionGeneration) return
      startStats()
    } catch (error) {
      if (generation !== connectionGeneration) return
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
    previous = { bytes: 0, frames: 0, time: performance.now() }
    statsTimer = window.setInterval(readStats, 1000)
  }

  async function readStats() {
    if (!peerConnection) return
    const current = peerConnection
    let reports
    try { reports = await current.getStats() } catch { return }
    if (current !== peerConnection) return
    let inboundVideo
    reports.forEach((report) => {
      if (report.type === 'inbound-rtp' && report.kind === 'video') inboundVideo = report
    })

    if (inboundVideo) {
      const now = performance.now()
      const seconds = Math.max((now - previous.time) / 1000, 0.001)
      stats.bitrate = Math.max(0, Math.round(((inboundVideo.bytesReceived - previous.bytes) * 8) / seconds / 1000))
      const framesDecoded = inboundVideo.framesDecoded || 0
      stats.fps = Math.max(0, Math.round((framesDecoded - previous.frames) / seconds))
      stats.packetsLost = inboundVideo.packetsLost || 0
      previous = { bytes: inboundVideo.bytesReceived || 0, frames: framesDecoded, time: now }
    }
    if (videoElement?.videoWidth) stats.resolution = `${videoElement.videoWidth} × ${videoElement.videoHeight}`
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
    Object.assign(connection, EMPTY_CONNECTION)
    if (peerConnection) {
      peerConnection.removeEventListener('connectionstatechange', handleConnectionState)
      peerConnection.close()
    }
    peerConnection = null
    if (mediaStream) mediaStream.getTracks().forEach((track) => track.stop())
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
    stats,
    connection,
    active: computed(() => ['connecting', 'connected'].includes(state.value)),
    attachVideo,
    start,
    stop,
  }
}
