/** 等待 ICE 候选收集完成，超时后直接继续（SRS 不依赖 trickle ICE） */
export async function waitForIceGathering(peerConnection, timeoutMs = 2500) {
  if (peerConnection.iceGatheringState === 'complete') return

  await new Promise((resolve) => {
    const timeout = window.setTimeout(done, timeoutMs)
    function done() {
      window.clearTimeout(timeout)
      peerConnection.removeEventListener('icegatheringstatechange', handleChange)
      resolve()
    }
    function handleChange() {
      if (peerConnection.iceGatheringState === 'complete') done()
    }
    peerConnection.addEventListener('icegatheringstatechange', handleChange)
  })
}

const CONNECTION_LABELS = {
  idle: '未连接',
  new: '准备连接',
  connecting: '正在连接',
  connected: '连接正常',
  disconnected: '连接中断',
  failed: '连接失败',
  closed: '已停止',
}

export function connectionLabel(state) {
  return CONNECTION_LABELS[state] || state
}

/** 连接状态 → StatusDot 的色调 */
export function connectionTone(state) {
  if (state === 'connected') return 'connected'
  if (state === 'connecting' || state === 'new') return 'connecting'
  if (state === 'failed' || state === 'disconnected' || state === 'error') return 'error'
  return 'idle'
}
