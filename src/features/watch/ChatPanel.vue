<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Trash2 } from '@lucide/vue'
import { useImageLightbox } from '@/composables/useImageLightbox'
import { useToast } from '@/composables/useToast'
import UiButton from '@/components/ui/UiButton.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import UiTabs from '@/components/ui/UiTabs.vue'
import AudienceList from './AudienceList.vue'
import ChatComposer from './ChatComposer.vue'
import ChatMessage from './ChatMessage.vue'
import VoiceDock from './VoiceDock.vue'
import { useWatchContext } from './context'

/** chat · people */
const tab = defineModel('tab', { type: String, default: 'chat' })

const { room } = useWatchContext()
const { toast } = useToast()
const lightbox = useImageLightbox()
const messageList = ref(null)
const composer = ref(null)
const confirmClear = ref(false)
/** 用户往上翻看历史时不自动滚到底部 */
const stickToBottom = ref(true)

const tabs = computed(() => [
  { value: 'chat', label: '聊天' },
  { value: 'people', label: '观众', count: room.onlineUsers.value.length },
])

watch(
  () => room.messages.value.length,
  () => scrollToBottom(),
)
watch(tab, (value) => {
  if (value === 'chat') scrollToBottom(true)
})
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

function clearChat() {
  room.clearMessages()
  toast.success('聊天记录已清空')
}

/** 离开房间时清理待发送的图片和打开的预览 */
function reset() {
  composer.value?.clear()
  lightbox.close()
  confirmClear.value = false
}

defineExpose({ reset })
</script>

<template>
  <aside class="card stitch flex min-h-0 flex-col overflow-hidden" aria-label="聊天与观众">
    <UiTabs v-model="tab" :options="tabs" label="聊天面板" list-class="mx-4 mt-4 mb-2.5" stretch class="flex-1">
      <template #actions>
        <UiButton
          v-if="tab === 'chat'"
          icon
          size="sm"
          variant="plain"
          aria-label="清空本地聊天记录"
          title="清空本地聊天记录"
          @click="confirmClear = true"
        >
          <Trash2 class="size-4" aria-hidden="true" />
        </UiButton>
      </template>

      <template #chat>
        <VoiceDock />
        <div
          ref="messageList"
          class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-2 pb-3"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          @scroll.passive="handleScroll"
        >
          <UiEmpty
            v-if="!room.messages.value.length"
            title="还没有人说话"
            description="打个招呼吧，大家都在等第一句呢"
            kao="(｡･ω･｡)ﾉ♡"
          />
          <ChatMessage
            v-for="message in room.messages.value"
            :key="message.id"
            :message="message"
            :mine="message.authorId === room.viewerProfile.id"
            @preview="previewImage"
          />
        </div>
        <ChatComposer ref="composer" @sent="scrollToBottom(true)" />
      </template>

      <template #people>
        <AudienceList />
      </template>
    </UiTabs>

    <UiConfirm
      v-model:open="confirmClear"
      title="清空聊天记录？"
      description="只会清掉你这台设备上看到的消息，不影响房间里的其他人。"
      confirm-text="清空"
      danger
      @confirm="clearChat"
    />
  </aside>
</template>
