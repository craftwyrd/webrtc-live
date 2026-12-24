import { nextTick, onBeforeUnmount, ref } from 'vue'
import { useToast } from '@/composables/useToast'

/**
 * 聊天输入框：文字、待发送图片与发送
 * @param {object} room useWatchRoom()
 * @param {() => void} onSent 发送成功后调用
 */
export function useChatComposer(room, onSent) {
  const { toast } = useToast()
  const text = ref('')
  const imageDraft = ref(null)
  const busy = ref(false)
  const textInput = ref(null)
  const fileInput = ref(null)

  onBeforeUnmount(clearImageDraft)

  function clearImageDraft() {
    if (imageDraft.value?.previewUrl) URL.revokeObjectURL(imageDraft.value.previewUrl)
    imageDraft.value = null
  }

  async function stageImage(file) {
    if (!file || busy.value) return
    busy.value = true
    try {
      const image = await room.prepareImage(file)
      clearImageDraft()
      imageDraft.value = { ...image, previewUrl: URL.createObjectURL(image.blob) }
      await nextTick()
      textInput.value?.focus()
    } catch (reason) {
      toast.error(reason?.message || String(reason))
    } finally {
      busy.value = false
    }
  }

  function pickImage(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    stageImage(file)
  }

  function pasteImage(event) {
    const item = Array.from(event.clipboardData?.items || []).find((entry) => entry.type.startsWith('image/'))
    const file = item?.getAsFile()
    if (!file) return
    event.preventDefault()
    stageImage(file)
  }

  async function submit() {
    if (busy.value) return
    if (imageDraft.value) {
      busy.value = true
      try {
        await room.sendImage(imageDraft.value, text.value)
        clearImageDraft()
        text.value = ''
        onSent()
      } catch (reason) {
        toast.error(reason?.message || String(reason))
      } finally {
        busy.value = false
      }
      return
    }
    if (!text.value.trim()) return
    if (!room.sendMessage(text.value)) {
      toast.error('房间还在连接中，稍等一下哦')
      return
    }
    text.value = ''
    onSent()
  }

  return {
    text,
    imageDraft,
    busy,
    textInput,
    fileInput,
    clearImageDraft,
    pickImage,
    pasteImage,
    submit,
  }
}
