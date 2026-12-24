<script setup>
import { Radio } from '@lucide/vue'
import UiSlider from '@/components/ui/UiSlider.vue'

/** 回看进度条，正在回看时右侧多一个"回到直播" */
const props = defineProps({
  /** usePlayerControls() 的返回值 */
  controls: { type: Object, required: true },
})

const { timeshift, replaying, timelineValue, timelineLabel, commitTimeline } = props.controls
</script>

<template>
  <div class="flex items-center gap-2.5">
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
    <button
      v-if="replaying"
      type="button"
      class="-my-3 flex h-11 flex-none items-center gap-1 text-xs font-bold text-pink-200"
      @click="timeshift.exit()"
    >
      <Radio class="size-3.5" aria-hidden="true" />回到直播
    </button>
  </div>
</template>
