import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useImageLightbox } from '@/composables/useImageLightbox'

/** 离底部不到这么远（px）就算在看最新消息 */
const BOTTOM_TOLERANCE = 48

/**
 * 聊天消息列表的滚动、新消息计数与图片预览
 * @param {import('vue').Ref<object[]>} messages
 */
export function useChatFeed(messages) {
  const lightbox = useImageLightbox()
  const messageList = ref(null)
  /** 用户往上翻看历史时不自动滚到底部 */
  const stickToBottom = ref(true)
  /** 开始往上翻时的最后一条消息，后面的都算新消息 */
  const lastReadId = ref(null)
  let listHeight = 0

  /** 翻看历史期间来了几条新消息，进出房间的提示不算 */
  const unread = computed(() => {
    if (stickToBottom.value) return 0
    const lastRead = messages.value.findIndex((message) => message.id === lastReadId.value)
    return messages.value.slice(lastRead + 1).filter((message) => message.type !== 'system').length
  })

  watch(
    () => [messages.value, messages.value.length],
    ([, length], [, previousLength]) => {
      // 清空了聊天或换了房间，从头开始看
      if (length < previousLength) stickToBottom.value = true
      scrollToBottom()
    },
  )

  // 弹出键盘、调整窗口都会改变列表高度：看着最新消息时跟着滚到底，翻看历史时留在原处
  const resizeObserver = new ResizeObserver(() => {
    listHeight = messageList.value?.clientHeight || 0
    if (stickToBottom.value) alignBottom()
    else handleScroll()
  })
  watch(messageList, (element) => {
    resizeObserver.disconnect()
    if (element) resizeObserver.observe(element)
  })
  onBeforeUnmount(() => resizeObserver.disconnect())

  function alignBottom() {
    if (messageList.value) messageList.value.scrollTop = messageList.value.scrollHeight
  }

  async function scrollToBottom(force = false) {
    if (force) stickToBottom.value = true
    if (!stickToBottom.value) return
    await nextTick()
    alignBottom()
  }

  function handleScroll() {
    const element = messageList.value
    // 列表隐藏时（手机横屏）量不出位置
    if (!element?.clientHeight || !listHeight) return
    // 高度刚变、还没重新对齐时按变化前后较高的算，免得把弹出键盘当成用户往上翻
    const height = Math.max(listHeight, element.clientHeight)
    const atBottom = element.scrollHeight - element.scrollTop - height < BOTTOM_TOLERANCE
    if (stickToBottom.value && !atBottom) lastReadId.value = messages.value.at(-1)?.id
    stickToBottom.value = atBottom
  }

  function previewImage(message) {
    lightbox.open({
      src: message.imageUrl,
      width: message.width,
      height: message.height,
      alt: `${message.name} 发送的图片`,
    })
  }

  return { messageList, unread, scrollToBottom, handleScroll, previewImage, closePreview: lightbox.close }
}
