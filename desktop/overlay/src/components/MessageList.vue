<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
  locked: { type: Boolean, default: false },
})

const list = ref(null)
const following = ref(true)
const unread = ref(0)
/** 上次滚动时列表的大小 */
let seenSize = ''

function onScroll() {
  const element = list.value
  if (!element) return
  if (element.scrollHeight - element.scrollTop - element.clientHeight < 24) {
    following.value = true
    unread.value = 0
  } else if (sizeOf(element) === seenSize) {
    // 缩放窗口也会触发滚动事件，列表大小没变才算主播在翻旧弹幕
    following.value = false
  }
  seenSize = sizeOf(element)
}

function sizeOf(element) {
  return `${element.clientWidth}x${element.clientHeight}`
}

function scrollToEnd(smooth = false) {
  const element = list.value
  if (!element) return
  element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  seenSize = sizeOf(element)
  unread.value = 0
  following.value = true
}

// 看旧弹幕时不打断，只提示有几条新的
watch(
  () => props.messages.at(-1)?.id,
  async (id, previous) => {
    if (!id) {
      // 清屏后没有旧弹幕可看，重新跟着最新的走
      following.value = true
      unread.value = 0
      return
    }
    if (id === previous) return
    if (following.value) {
      await nextTick()
      scrollToEnd()
    } else {
      unread.value += 1
    }
  },
  { flush: 'post' },
)

// 调大字号、显示图片和时间、缩小窗口、上面冒出提示条都会把最新的弹幕挤到看不见的地方
function keepAtEnd() {
  if (following.value) scrollToEnd()
}
// 锁定后可能点不到「N 条新弹幕」，直接回到最新的
watch(
  () => props.locked,
  (locked) => locked && scrollToEnd(),
  { flush: 'post' },
)
watch(() => [props.fontSize, props.showImages, props.showTime], keepAtEnd, { flush: 'post' })
const resizeObserver = new ResizeObserver(keepAtEnd)
onMounted(() => resizeObserver.observe(list.value))
onBeforeUnmount(() => resizeObserver.disconnect())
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
            <!-- 最高 9rem（max-h-36）。按图片宽高先占好位置，否则加载完会把最新的弹幕顶出去，还会被当成主播在翻旧弹幕 -->
            <img
              v-if="message.contentType === 'image' && showImages"
              :src="resolveAsset(serverUrl, message.imageUrl)"
              :width="message.width"
              :height="message.height"
              :style="{ width: `min(${message.width}px, ${(9 * message.width) / message.height}rem)` }"
              class="mt-1 block h-auto max-h-36 max-w-full rounded-xl object-contain"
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
