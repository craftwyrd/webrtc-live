<script setup>
import { computed } from 'vue'
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'

const value = defineModel({ type: Number, default: 0 })

/** commit：松开拖动或用键盘调整后触发一次，适合拖完才生效的场景（如进度条） */
const emit = defineEmits(['commit'])

defineProps({
  label: { type: String, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 1 },
  step: { type: Number, default: 0.01 },
  /** light：深色背景（播放器）上使用 */
  light: { type: Boolean, default: false },
})

// Reka Slider 的值是数组
const values = computed({
  get: () => [value.value],
  set: (next) => {
    value.value = next[0]
  },
})
</script>

<template>
  <SliderRoot
    v-model="values"
    :min="min"
    :max="max"
    :step="step"
    class="relative flex h-5 w-full touch-none items-center select-none"
    @value-commit="emit('commit', $event[0])"
  >
    <SliderTrack :class="['relative h-1.5 grow overflow-hidden rounded-full', light ? 'bg-white/50' : 'bg-pink-100']">
      <SliderRange class="absolute h-full rounded-full bg-pink-400" />
    </SliderTrack>
    <SliderThumb
      :aria-label="label"
      class="block size-4 rounded-full border-2 border-pink-400 bg-white shadow-[0_2px_6px_rgb(245_122_174/0.4)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-pink-200"
    />
  </SliderRoot>
</template>
