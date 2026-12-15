import { onScopeDispose, watch } from 'vue'

const REPORT_INTERVAL = 5000

/**
 * 播放期间每 5 秒把播放指标经房间连接上报给服务器，
 * 管理员可以在后台"负载监控"里看到每位观众的实际流畅度。
 */
export function usePlaybackReport({ room, player, playback }) {
  let timer = null
  let startedAt = 0

  function send() {
    const stats = player.stats
    const rtt = Number.parseInt(player.connection.rtt, 10)
    room.sendPlaybackStats({
      quality: playback.quality.value,
      state: player.state.value,
      bitrate: stats.bitrate,
      fps: stats.fps,
      width: stats.width,
      height: stats.height,
      lossRate: stats.lossRate,
      jitter: stats.jitter,
      rtt: Number.isFinite(rtt) ? rtt : null,
      jitterBuffer: stats.jitterBuffer,
      freezeCount: stats.freezeCount,
      freezeSeconds: stats.freezeSeconds,
      framesDropped: stats.framesDropped,
      codec: stats.codec,
      decoder: stats.decoder,
      transport: player.connection.transport,
      relay: player.connection.relay,
      watchSeconds: Math.round((Date.now() - startedAt) / 1000),
    })
  }

  function stop() {
    if (timer) window.clearInterval(timer)
    timer = null
  }

  watch(
    () => player.state.value === 'connected',
    (connected) => {
      stop()
      if (!connected) return
      startedAt = Date.now()
      timer = window.setInterval(send, REPORT_INTERVAL)
    },
  )

  onScopeDispose(stop)
}
