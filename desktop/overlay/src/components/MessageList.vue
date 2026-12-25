<script setup>
import { nextTick, ref, watch } from 'vue'
import { ArrowDown } from '@lucide/vue'
import { formatTime, initial, nameColor } from '@/lib/format'
import { resolveAsset } from '@/lib/server'

const props = defineProps({
  messages: { type: Array, required: true },
  fontSize: { type: Number, default: 15 },
  showImages: { type: Boolean, default: true },
  showTime: { type: Boolean, default: false },
  serverUrl: { type: String, default: '' },
  /** 弹幕深色底；锁定玩游戏时可以关掉，只留描边文字 */
  bubbles: { type: Boolean, default: true },
})

const list = ref(null)
const following = ref(true)
const unread = ref(0)

function onScroll() {
  const element = list.value
  if (!element) return
  following.value = element.scrollHeight - element.scrollTop - element.clientHeight < 24
  if (following.value) unread.value = 0
}

function scrollToEnd(smooth = false) {
  const element = list.value
  if (!element) return
  element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  unread.value = 0
  following.value = true
}

// 看旧弹幕时不打断，只提示有几条新的
watch(
  () => props.messages.at(-1)?.id,
  async (id, previous) => {
    if (!id || id === previous) return
    if (following.value) {
      await nextTick()
      scrollToEnd()
    } else {
      unread.value += 1
    }
  },
  { flush: 'post' },
)
</script>

<template>
  <div class="relative min-h-0 flex-1">
    <ol
      ref="list"
      class="scroll-thin flex h-full flex-col gap-1.5 overflow-y-auto px-2.5 pt-1 pb-2"
      :style="{ fontSize: `${fontSize}px` }"
      aria-live="polite"
      aria-label="弹幕"
      @scroll.passive="onScroll"
    >
      <li class="flex-1" aria-hidden="true" />
      <TransitionGroup
        enter-active-class="animate-rise"
        leave-active-class="transition-opacity duration-500"
        leave-to-class="opacity-0"
      >
        <li
          v-for="message in messages"
          :key="message.id"
          :class="[
            'w-fit max-w-full rounded-2xl px-2.5 py-1.5 leading-[1.45]',
            message.type === 'system'
              ? 'self-center bg-transparent py-0.5 text-[0.78em] text-muted'
              : bubbles
                ? 'bg-black/30'
                : 'bg-transparent',
          ]"
        >
          <template v-if="message.type === 'system'">{{ message.text }}</template>
          <template v-else>
            <span
              class="mr-1.5 inline-grid size-[1.35em] translate-y-[-0.08em] place-items-center rounded-full align-middle text-[0.72em] font-bold text-[#2a1020]"
              :style="{ background: nameColor(message.color) }"
              aria-hidden="true"
              >{{ initial(message.name) }}</span
            >
            <span class="font-bold text-outline" :style="{ color: nameColor(message.color) }">{{ message.name }}</span>
            <span class="mx-1 text-faint" aria-hidden="true">·</span>
            <span class="break-words text-ink text-outline">{{ message.text }}</span>
            <img
              v-if="message.contentType === 'image' && showImages"
              :src="resolveAsset(serverUrl, message.imageUrl)"
              :width="message.width"
              :height="message.height"
              class="mt-1 block h-auto max-h-36 w-auto max-w-full rounded-xl object-contain"
              alt="观众发送的图片"
              loading="lazy"
              draggable="false"
            />
            <span v-else-if="message.contentType === 'image'" class="text-muted">[图片]</span>
            <time v-if="showTime" class="ml-1.5 align-baseline font-mono text-[0.68em] text-faint">{{
              formatTime(message.sentAt)
            }}</time>
          </template>
        </li>
      </TransitionGroup>
    </ol>
    <button
      v-if="unread > 0"
      type="button"
      class="pill-btn pill-primary absolute bottom-2 left-1/2 h-7 -translate-x-1/2 px-3 text-xs animate-rise"
      @click="scrollToEnd(true)"
    >
      <ArrowDown class="size-3.5" aria-hidden="true" />{{ unread }} 条新弹幕
    </button>
  </div>
</template>
