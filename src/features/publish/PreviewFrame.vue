<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Eye, Heart, X } from '@lucide/vue'
import { formatDuration } from '@/lib/format'
import { formatBitrate } from '@/lib/publish'
import UiButton from '@/components/ui/UiButton.vue'
import { usePublishSession } from './usePublishSession'

const session = usePublishSession()
const { publisher, settings } = session
const video = ref(null)
const now = ref(Date.now())
let clock = null

const live = session.live
const connecting = computed(() => session.starting.value || publisher.state.value === 'connecting')
const elapsed = computed(() =>
  session.liveSince.value ? formatDuration((now.value - session.liveSince.value) / 1000) : '00:00',
)
const stats = computed(() => [
  { label: '已播', value: elapsed.value },
  { label: '发送码率', value: formatBitrate(publisher.stats.bitrate) },
  { label: '画面', value: `${publisher.stats.resolution} · ${publisher.stats.fps} fps` },
  { label: 'RTT', value: publisher.stats.rtt },
])
const idleHint = computed(() =>
  settings.source === 'screen'
    ? '可以先预览，也可以直接开播，浏览器会请你选择要共享的窗口'
    : '可以先预览一下镜头里的自己哦',
)

onMounted(() => {
  publisher.attachPreview(video.value)
  clock = window.setInterval(() => {
    now.value = Date.now()
  }, 1000)
})
onBeforeUnmount(() => {
  window.clearInterval(clock)
  publisher.attachPreview(null)
})
</script>

<template>
  <div
    :class="[
      'relative rounded-[34px] border-2 border-line bg-white p-3 shadow-float outline-2 -outline-offset-[7px] outline-stitch outline-dashed transition-shadow duration-300',
      live && '!shadow-[0_0_0_8px_rgb(255_181_210/0.35),var(--shadow-float)]',
    ]"
  >
    <div
      :class="[
        'relative grid aspect-video place-items-center overflow-hidden rounded-3xl bg-[linear-gradient(135deg,#fff0f6,#f4edff)] text-center text-muted',
        // 手机上 16:9 装不下引导文字和按钮
        !publisher.previewing.value && 'max-sm:aspect-auto max-sm:pt-12 max-sm:pb-7',
      ]"
    >
      <video
        ref="video"
        muted
        playsinline
        autoplay
        :class="['absolute inset-0 size-full bg-[#2e1e2a] object-contain', !publisher.previewing.value && 'invisible']"
      />

      <!-- 未采集 -->
      <div v-if="!publisher.previewing.value" class="relative grid justify-items-center gap-1 px-6">
        <svg width="72" height="62" viewBox="0 0 220 190" aria-hidden="true">
          <path d="M48 70 L58 18 L96 50 Z" fill="#FFE6F0" stroke="#FFB5D2" stroke-width="6" stroke-linejoin="round" />
          <path
            d="M172 70 L162 18 L124 50 Z"
            fill="#FFE6F0"
            stroke="#FFB5D2"
            stroke-width="6"
            stroke-linejoin="round"
          />
          <ellipse cx="110" cy="100" rx="76" ry="64" fill="#fff" stroke="#FFB5D2" stroke-width="6" />
          <path
            d="M70 98 q12 -10 24 0M126 98 q12 -10 24 0"
            fill="none"
            stroke="#6B3A55"
            stroke-width="6"
            stroke-linecap="round"
          />
          <ellipse cx="68" cy="122" rx="12" ry="7" fill="#FFC2DB" />
          <ellipse cx="152" cy="122" rx="12" ry="7" fill="#FFC2DB" />
          <path d="M100 118 q5 6 10 0 q5 6 10 0" fill="none" stroke="#6B3A55" stroke-width="5" stroke-linecap="round" />
        </svg>
        <p class="mt-2.5 font-display text-[22px] text-pink-ink">
          {{ connecting ? '正在准备…' : '准备好就可以开播啦' }}
        </p>
        <p class="text-[13px]">{{ connecting ? publisher.message.value : idleHint }}</p>
        <UiButton v-if="!connecting" size="sm" variant="ghost" class="mt-3" @click="session.preview()">
          <Eye class="size-4" aria-hidden="true" />先预览一下
        </UiButton>
      </div>

      <!-- 状态角标 -->
      <span v-if="live" class="live-pill absolute top-4 left-4">
        <Heart class="size-3 animate-beat" fill="currentColor" aria-hidden="true" />直播中
      </span>
      <span
        v-else-if="session.reconnecting.value"
        class="absolute top-4 left-4 rounded-full bg-white px-3 py-1 text-xs font-bold text-pink-ink"
        role="status"
      >
        连接中断，正在自动恢复直播…
      </span>
      <span v-else class="absolute top-4 left-4 rounded-full bg-white px-3 py-1 text-xs font-bold text-muted">
        {{ publisher.previewing.value ? '预览中 · 未开播' : '未开播' }}
      </span>
      <UiButton
        v-if="publisher.previewing.value && !session.locked.value"
        size="sm"
        variant="ghost"
        class="!absolute top-3 right-3"
        @click="publisher.releasePreview()"
      >
        <X class="size-4" aria-hidden="true" />关闭预览
      </UiButton>

      <!-- 直播数据 -->
      <dl
        v-if="live"
        class="absolute inset-x-3 bottom-3 flex flex-wrap gap-x-6 gap-y-2 rounded-[22px] bg-white/90 px-5 py-3 text-left backdrop-blur-md"
      >
        <div v-for="item in stats" :key="item.label">
          <dt class="text-xs text-muted">{{ item.label }}</dt>
          <dd class="mt-0.5 text-base font-bold text-ink tabular-nums">{{ item.value }}</dd>
        </div>
      </dl>
    </div>
  </div>
</template>
