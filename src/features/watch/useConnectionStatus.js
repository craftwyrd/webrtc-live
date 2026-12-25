import { computed } from 'vue'
import { connectionTone } from '@/lib/webrtc'
import { useWatchContext } from './context'

/** 播放连接的一句话状态与圆点颜色，桌面连接卡片和手机设置面板共用 */
export function useConnectionStatus() {
  const { player, playback } = useWatchContext()

  const headline = computed(() => {
    if (playback.isLive.value) return '连接正常'
    if (playback.offline.value) return '主播正在休息'
    if (playback.isConnecting.value) return '正在连接…'
    if (playback.reconnecting.value) return '正在自动重连…'
    if (player.state.value === 'error') return '连接失败'
    return '还没开始播放'
  })
  const tone = computed(() => (playback.starting.value ? 'connecting' : connectionTone(player.state.value)))

  return { headline, tone }
}
