import { ref, watch } from 'vue'

export const DANMU_LANES = 6
const MAX_ACTIVE = 30

/**
 * 把新到的聊天消息转成弹幕。历史消息（chat_history 整体替换）不生成弹幕
 * @param {import('vue').Ref<object[]>} messages
 * @param {() => boolean} enabled
 */
export function useDanmu(messages, enabled) {
  const items = ref([])
  let lane = 0

  watch(
    () => [messages.value, messages.value.length],
    ([list, length], [previousList, previousLength] = []) => {
      if (list !== previousList || !enabled()) return
      for (const message of list.slice(previousLength, length)) {
        if (message.type === 'system') continue
        const text =
          message.contentType === 'image' ? (message.text ? `[图片] ${message.text}` : '[图片]') : message.text
        if (!text) continue
        items.value = [...items.value.slice(-MAX_ACTIVE + 1), { key: `${message.id}-${lane}`, message, text, lane }]
        lane = (lane + 1) % DANMU_LANES
      }
    },
  )

  function remove(key) {
    items.value = items.value.filter((item) => item.key !== key)
  }

  function clear() {
    items.value = []
  }

  return { items, remove, clear }
}
