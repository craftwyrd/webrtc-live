import { nextTick, onMounted, ref, watch } from 'vue'
import { useImageLightbox } from '@/composables/useImageLightbox'

/**
 * 聊天消息列表的滚动与图片预览
 * @param {import('vue').Ref<object[]>} messages
 */
export function useChatFeed(messages) {
  const lightbox = useImageLightbox()
  const messageList = ref(null)
  /** 用户往上翻看历史时不自动滚到底部 */
  const stickToBottom = ref(true)

  watch(
    () => messages.value.length,
    () => scrollToBottom(),
  )
  onMounted(() => scrollToBottom(true))

  async function scrollToBottom(force = false) {
    if (!force && !stickToBottom.value) return
    await nextTick()
    if (messageList.value) messageList.value.scrollTop = messageList.value.scrollHeight
  }

  function handleScroll() {
    const element = messageList.value
    stickToBottom.value = element.scrollHeight - element.scrollTop - element.clientHeight < 48
  }

  function previewImage(message) {
    lightbox.open({
      src: message.imageUrl,
      width: message.width,
      height: message.height,
      alt: `${message.name} 发送的图片`,
    })
  }

  return { messageList, scrollToBottom, handleScroll, previewImage, closePreview: lightbox.close }
}
