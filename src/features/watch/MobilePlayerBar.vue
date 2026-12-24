<script setup>
import { Maximize, Pause, Play } from '@lucide/vue'
import MobileTimeline from './MobileTimeline.vue'

/** 竖屏轻点画面后出现的操作条：左侧暂停、声音，中间回看进度，右侧全屏 */
const props = defineProps({
  /** usePlayerControls() 的返回值 */
  controls: { type: Object, required: true },
  /** 竖向直播已经铺满屏幕，不需要全屏按钮 */
  canFullscreen: { type: Boolean, default: true },
})

defineEmits(['toggleFullscreen'])

const { paused, silent, volumeIcon, togglePlay, toggleMute, showTimeline } = props.controls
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
    <MobileTimeline v-if="showTimeline" :controls="controls" class="min-w-0 flex-1 px-1.5" />
    <button
      v-if="canFullscreen"
      type="button"
      class="bar-button ml-auto"
      aria-label="全屏"
      @click="$emit('toggleFullscreen')"
    >
      <Maximize class="size-5" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
@reference '../../styles/main.css';

.bar-button {
  @apply grid size-11 flex-none place-items-center rounded-full active:bg-white/20;
}
</style>
