<script setup>
import { computed } from 'vue'
import { ArrowUpRight, Users } from '@lucide/vue'
import { watchLocation } from '@/lib/rooms'
import UiButton from '@/components/ui/UiButton.vue'
import ChatMessage from '@/features/watch/ChatMessage.vue'
import { useChatFeed } from '@/features/watch/useChatFeed'
import { usePublishSession } from './usePublishSession'
import { useRoomFeed } from './useRoomFeed'

/** 直播时在开播页看弹幕和人数，不用另开观看页 */
const { currentGrant } = usePublishSession()
const { viewers, messages, connected } = useRoomFeed(computed(() => currentGrant.value?.roomId || ''))
const { messageList, handleScroll, previewImage } = useChatFeed(messages)
</script>

<template>
  <section class="card px-5 pt-5 pb-3" aria-label="弹幕和在线人数">
    <header class="flex items-center justify-between gap-3 px-1">
      <h2 class="sticker-text text-[22px]">弹幕</h2>
      <p class="flex items-center gap-1.5 text-sm text-muted">
        <Users class="size-4 text-pink-400" aria-hidden="true" />
        <span
          ><strong class="text-ink tabular-nums">{{ viewers }}</strong> 人在看</span
        >
      </p>
    </header>
    <div
      ref="messageList"
      class="mt-3 flex h-[300px] flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl bg-pink-50/60 p-3"
      role="log"
      aria-label="弹幕"
      aria-live="polite"
      aria-relevant="additions"
      tabindex="0"
      @scroll.passive="handleScroll"
    >
      <p v-if="!messages.length" class="m-auto text-[13px] text-muted">
        {{ connected ? '还没有弹幕，观众发言会显示在这里' : '正在连接弹幕…' }}
      </p>
      <ChatMessage v-for="message in messages" :key="message.id" :message="message" @preview="previewImage" />
    </div>
    <UiButton
      v-if="currentGrant"
      size="sm"
      variant="plain"
      class="mt-1.5"
      :to="watchLocation(currentGrant.app, currentGrant.stream)"
      target="_blank"
    >
      去直播间回复<ArrowUpRight class="size-4" aria-hidden="true" />
    </UiButton>
  </section>
</template>
