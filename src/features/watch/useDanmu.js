import { onScopeDispose, shallowRef, watch } from 'vue'
import { useMediaQuery } from '@/composables/useMediaQuery'

export const DANMU_LANES = 8
/** 飞过一个画面宽度的时间。所有弹幕速度相同，同一轨道里后面的就追不上前面的 */
const CROSS_TIME = 7500
/** 系统要求减少动态效果时弹幕不飞行，在原位停留这么久 */
const HOLD_TIME = 4000
/** 同一轨道前后两条的间距（px），也容纳自己发的弹幕外框和量字宽的误差 */
const GAP = 60
/** 轨道都占着时排队等；等太久就不再补飞，免得和画面对不上，聊天里仍然能看到 */
const MAX_WAIT = 4000

const measure = document.createElement('canvas').getContext('2d')

/** 字号和字重与 StageEffects 的弹幕样式一致 */
function textWidth(text, stageWidth) {
  const size = Math.min(22, Math.max(14, stageWidth * 0.024))
  measure.font = `700 ${size}px ${window.getComputedStyle(document.body).fontFamily}`
  return measure.measureText(text).width
}

/**
 * 把新到的聊天消息转成弹幕，从上往下找空闲的轨道放。历史消息（chat_history 整体替换）不生成弹幕
 * @param {ReturnType<typeof import('@/composables/useWatchRoom').useWatchRoom>} room
 * @param {() => boolean} enabled
 * @param {import('vue').Ref<HTMLElement>} stage 弹幕飞过的画面
 */
export function useDanmu({ messages, viewerProfile }, enabled, stage) {
  const items = shallowRef([])
  const still = useMediaQuery('(prefers-reduced-motion: reduce)')
  /** 每条轨道从什么时候起可以放下一条，还说不准时是 Infinity */
  const freeAt = new Array(DANMU_LANES).fill(0)
  let width = 0
  let waiting = []
  let timer = null

  const observer = new ResizeObserver(([{ contentRect }]) => {
    // 画面变窄时字不会等比缩小，飞着的弹幕会挤到一起，清掉重新开始；变宽不受影响
    if (contentRect.width < width) clear()
    width = contentRect.width
  })
  watch(
    stage,
    (element) => {
      observer.disconnect()
      if (element) observer.observe(element)
    },
    { immediate: true },
  )

  watch(
    () => [messages.value, messages.value.length],
    ([list, length], [previousList, previousLength] = []) => {
      // 页面在后台时动画不走，弹幕只会越积越多
      if (list !== previousList || !enabled() || document.hidden) return
      for (const message of list.slice(previousLength, length)) {
        if (message.type === 'system') continue
        const text =
          message.contentType === 'image' ? (message.text ? `[图片] ${message.text}` : '[图片]') : message.text
        if (!text) continue
        const entry = { message, text, since: performance.now() }
        // 自己发的排在最前面，弹幕再密也能看到它飞出来
        if (message.authorId === viewerProfile.id) waiting.unshift(entry)
        else waiting.push(entry)
      }
      launch()
    },
  )
  onScopeDispose(() => {
    observer.disconnect()
    clear()
  })

  function launch() {
    window.clearTimeout(timer)
    const now = performance.now()
    waiting = width ? waiting.filter((entry) => now - entry.since < MAX_WAIT) : []
    while (waiting.length) {
      const lane = freeAt.findIndex((time) => time <= now)
      if (lane < 0) {
        timer = window.setTimeout(launch, Math.min(...freeAt, now + MAX_WAIT) - now)
        return
      }
      const { message, text } = waiting.shift()
      const length = textWidth(text, width)
      const hold = still.value
      const duration = hold ? HOLD_TIME : CROSS_TIME * (1 + length / width)
      const occupied = (CROSS_TIME * (length + GAP)) / width
      /** 由 StageEffects 在动画真正起步时调用：机器忙的时候会晚不少，要从这时起算才不会追尾 */
      const started = (time) => {
        if (hold || !items.value.includes(item)) return
        freeAt[lane] = time + occupied
        launch()
      }
      const item = { key: message.id, message, text, lane, duration, hold, started }
      freeAt[lane] = Infinity
      items.value = [...items.value, item]
    }
  }

  function remove(key) {
    const item = items.value.find((entry) => entry.key === key)
    items.value = items.value.filter((entry) => entry !== item)
    // 停着不动的弹幕，消失后才让出位置
    if (item?.hold) {
      freeAt[item.lane] = 0
      launch()
    }
  }

  function clear() {
    window.clearTimeout(timer)
    waiting = []
    freeAt.fill(0)
    items.value = []
  }

  return { items, remove, clear }
}
