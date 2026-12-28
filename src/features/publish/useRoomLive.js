import { onBeforeUnmount, ref, watch } from 'vue'
import { fetchWatchAccess } from '@/api/rooms'

const CHECK_INTERVAL = 10000
const CHANGE_DELAY = 200
/** 停播后，服务器上的直播状态要晚几秒才更新，太早查会把自己刚才的直播当成别处在播 */
const SETTLE_DELAY = 8000
const STOPPED_STORAGE_KEY = 'craftwyrd-live.publish-stopped-at'

/**
 * 直播间是不是正由别处推流（OBS 或其他设备）。这个页面自己推流时不用查，固定为 false
 * @param {import('vue').Ref<string>} roomId 例如 live/xiaoyu，没有可用的直播间时为空
 * @param {import('vue').Ref<boolean>} onAir 这个页面正在推流
 */
export function useRoomLive(roomId, onAir) {
  const liveElsewhere = ref(false)
  let timer = null
  let version = 0

  function schedule(delay) {
    window.clearTimeout(timer)
    timer = window.setTimeout(check, delay)
  }

  async function check() {
    const current = version
    if (roomId.value && !onAir.value) {
      try {
        const { live } = await fetchWatchAccess(...roomId.value.split('/'))
        if (current !== version) return
        // 暂时查不到时沿用上次的结果
        if (typeof live === 'boolean') liveElsewhere.value = live
      } catch {
        if (current !== version) return
      }
    }
    schedule(CHECK_INTERVAL)
  }

  watch(
    [roomId, onAir],
    ([, isOnAir], [, wasOnAir]) => {
      version += 1
      liveElsewhere.value = false
      if (wasOnAir && !isOnAir) rememberStop()
      schedule(Math.max(CHANGE_DELAY, lastStop() + SETTLE_DELAY - Date.now()))
    },
    // 刷新页面时等不到下一轮更新，停播时间要当场记下
    { immediate: true, flush: 'sync' },
  )
  onBeforeUnmount(() => {
    version += 1
    window.clearTimeout(timer)
  })

  return liveElsewhere
}

/** 停播时间存在当前标签页里：刷新页面，或离开后马上回来，也要等服务器更新 */
function rememberStop() {
  try {
    window.sessionStorage.setItem(STOPPED_STORAGE_KEY, String(Date.now()))
  } catch {
    // 忽略存储失败
  }
}

function lastStop() {
  try {
    return Number(window.sessionStorage.getItem(STOPPED_STORAGE_KEY))
  } catch {
    return 0
  }
}
