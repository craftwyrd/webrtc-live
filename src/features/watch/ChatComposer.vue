<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { ImagePlus, LoaderCircle, Send, X } from '@lucide/vue'
import { CHAT_TEXT_MAX_LENGTH } from '@/composables/useWatchRoom'
import { useToast } from '@/composables/useToast'
import UiButton from '@/components/ui/UiButton.vue'
import { useWatchContext } from './context'

const emit = defineEmits(['sent'])

const { room } = useWatchContext()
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
      emit('sent')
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
  emit('sent')
}

defineExpose({ clear: clearImageDraft })
</script>

<template>
  <form class="border-t-2 border-dashed border-line px-4 pt-3 pb-4" @submit.prevent="submit">
    <div v-if="imageDraft" class="mb-2.5 flex items-center gap-3 rounded-2xl bg-pink-50 p-2">
      <img :src="imageDraft.previewUrl" alt="待发送的图片" class="size-14 rounded-xl object-cover" />
      <div class="min-w-0 flex-1 text-xs">
        <p class="font-bold text-ink">待发送的图片</p>
        <p class="text-muted">{{ imageDraft.width }} × {{ imageDraft.height }} · 可以再配一句话</p>
      </div>
      <UiButton icon size="sm" variant="plain" aria-label="移除待发送的图片" @click="clearImageDraft">
        <X class="size-4" aria-hidden="true" />
      </UiButton>
    </div>
    <div class="flex items-center gap-2">
      <UiButton
        icon
        variant="soft"
        aria-label="发送图片"
        title="发送图片（也可以直接粘贴）"
        :disabled="busy"
        @click="fileInput?.click()"
      >
        <LoaderCircle v-if="busy" class="size-[18px] animate-spin" aria-hidden="true" />
        <ImagePlus v-else class="size-[18px]" aria-hidden="true" />
      </UiButton>
      <input
        ref="fileInput"
        type="file"
        class="hidden"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        @change="pickImage"
      />
      <input
        ref="textInput"
        v-model="text"
        type="text"
        :maxlength="CHAT_TEXT_MAX_LENGTH"
        autocomplete="off"
        aria-label="聊天消息"
        :placeholder="imageDraft ? '给图片配句话（可不填）' : '和大家说点什么吧～'"
        class="field-input min-w-0 flex-1 !rounded-full"
        @paste="pasteImage"
      />
      <UiButton type="submit" variant="candy" class="!px-[18px]" :disabled="busy || (!text.trim() && !imageDraft)">
        <Send class="size-4" aria-hidden="true" />
        <span class="max-sm:sr-only">发送</span>
      </UiButton>
    </div>
  </form>
</template>
