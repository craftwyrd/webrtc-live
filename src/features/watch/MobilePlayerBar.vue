<script setup>
import { Maximize, Minimize, Pause, Play, Radio } from '@lucide/vue'
import UiSlider from '@/components/ui/UiSlider.vue'

/** 手机直播间轻点画面后出现的操作条：左侧暂停、声音，中间回看进度，右侧全屏 */
const props = defineProps({
  /** usePlayerControls() 的返回值 */
  controls: { type: Object, required: true },
  /** 竖向直播已经铺满屏幕，不需要全屏按钮 */
  canFullscreen: { type: Boolean, default: true },
  fullscreen: { type: Boolean, default: false },
})

defineEmits(['toggleFullscreen'])

const {
  paused,
  silent,
  volumeIcon,
  togglePlay,
  toggleMute,
  timeshift,
  replaying,
  showTimeline,
  timelineValue,
  timelineLabel,
  commitTimeline,
} = props.controls
</script>

<template>
  <div class="flex items-center">
    <button type="button" class="bar-button" :aria-label="paused ? '播放' : '暂停'" @click="togglePlay">
      <Play v-if="paused" class="size-6" fill="currentColor" aria-hidden="true" />
      <Pause v-else class="size-6" fill="currentColor" aria-hidden="true" />
    </button>
    <button type="button" class="bar-button" :aria-label="silent ? '打开声音' : '静音'" @click="toggleMute">
      <component :is="volumeIcon" class="size-5" aria-hidden="true" />
    </button>
    <div class="flex min-w-0 flex-1 items-center gap-2.5 px-1.5">
      <template v-if="showTimeline">
        <UiSlider
          v-model="timelineValue"
          class="min-w-0 flex-1"
          light
          label="回看进度"
          :max="Math.max(1, timeshift.duration.value)"
          :step="1"
          @commit="commitTimeline"
        />
        <span class="min-w-12 flex-none text-right text-xs font-bold tabular-nums">{{ timelineLabel }}</span>
      </template>
      <button
        v-if="replaying"
        type="button"
        class="ml-auto flex h-11 flex-none items-center gap-1 text-xs font-bold text-pink-200"
        @click="timeshift.exit()"
      >
        <Radio class="size-3.5" aria-hidden="true" />回到直播
      </button>
    </div>
    <button
      v-if="canFullscreen"
      type="button"
      class="bar-button"
      :aria-label="fullscreen ? '退出全屏' : '全屏'"
      @click="$emit('toggleFullscreen')"
    >
      <Minimize v-if="fullscreen" class="size-5" aria-hidden="true" />
      <Maximize v-else class="size-5" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
@reference '../../styles/main.css';

.bar-button {
  @apply grid size-11 flex-none place-items-center rounded-full active:bg-white/20;
}
</style>
