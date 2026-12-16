<script setup>
import { computed } from 'vue'
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'

const model = defineModel({ type: Number, required: true })
const props = defineProps({
  label: { type: String, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 1 },
  step: { type: Number, default: 0.01 },
  /** 数值显示格式 */
  format: { type: Function, default: (value) => String(value) },
  compact: { type: Boolean, default: false },
})

const values = computed({
  get: () => [model.value],
  set: ([value]) => {
    model.value = value
  },
})
</script>

<template>
  <div :class="['grid items-center gap-x-3', compact ? 'grid-cols-[1fr_auto]' : 'grid-cols-[84px_1fr_44px]']">
    <span v-if="!compact" class="label">{{ label }}</span>
    <SliderRoot
      v-model="values"
      :min="min"
      :max="max"
      :step="step"
      class="relative flex h-5 w-full touch-none items-center"
      data-no-drag
    >
      <SliderTrack class="relative h-1.5 grow overflow-hidden rounded-full bg-white/12">
        <SliderRange class="absolute h-full rounded-full bg-gradient-to-r from-pink-400 to-pink-300" />
      </SliderTrack>
      <SliderThumb
        :aria-label="props.label"
        class="block size-3.5 cursor-grab rounded-full bg-white shadow-[0_0_0_3px_rgb(245_122_174/0.45)] outline-none focus-visible:shadow-[0_0_0_4px_rgb(255_181_210/0.8)]"
      />
    </SliderRoot>
    <span class="text-right font-mono text-[11px] text-muted tabular-nums">{{ format(model) }}</span>
  </div>
</template>
