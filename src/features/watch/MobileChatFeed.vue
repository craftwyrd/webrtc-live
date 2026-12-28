<script setup>
import ChatUnreadButton from './ChatUnreadButton.vue'
import { useWatchContext } from './context'
import { useChatFeed } from './useChatFeed'

/** 手机直播间里浮在画面上的聊天 */
const { room } = useWatchContext()
const { messages, roomMeta, viewerProfile } = room
const { messageList, unread, scrollToBottom, handleScroll, previewImage, closePreview } = useChatFeed(messages)

defineExpose({ scrollToBottom, closePreview })
</script>

<template>
  <div class="relative flex min-h-0 flex-col">
    <div
      ref="messageList"
      class="feed flex min-h-0 flex-col gap-1.5 overflow-y-auto overscroll-contain pt-6 text-sm leading-normal"
      role="log"
      aria-label="聊天"
      aria-live="polite"
      aria-relevant="additions"
      @scroll.passive="handleScroll"
    >
      <p class="bubble mt-auto text-pink-200">{{ roomMeta.description }}</p>
      <template v-for="message in messages" :key="message.id">
        <p v-if="message.type === 'system'" class="bubble text-white/70">{{ message.text }}</p>
        <div v-else class="bubble">
          <span v-if="message.host" class="mr-1 rounded-full bg-pink-300 px-1.5 py-px text-[11px] font-bold text-candy"
            >主播</span
          >
          <span :class="['font-bold', message.authorId === viewerProfile.id ? 'text-pink-300' : 'text-pink-200']">{{
            message.name
          }}</span><span class="text-pink-200">：</span>
          <span v-if="message.text">{{ message.text }}</span>
          <button
            v-if="message.contentType === 'image'"
            type="button"
            class="mt-1 mb-0.5 block overflow-hidden rounded-xl"
            :aria-label="`查看 ${message.name} 发送的图片`"
            @click="previewImage(message)"
          >
            <img
              :src="message.imageUrl"
              :alt="`${message.name} 发送的图片`"
              loading="lazy"
              class="size-24 object-cover"
            />
          </button>
        </div>
      </template>
    </div>
    <ChatUnreadButton :count="unread" @click="scrollToBottom(true)" />
  </div>
</template>

<style scoped>
@reference '../../styles/main.css';

.feed {
  scrollbar-width: none;
  /* 顶部渐隐，旧消息慢慢消失在画面里 */
  mask-image: linear-gradient(to bottom, transparent, #000 32px);
}

.bubble {
  @apply max-w-full flex-none self-start rounded-2xl bg-black/35 px-2.5 py-1 break-words;
}
</style>
