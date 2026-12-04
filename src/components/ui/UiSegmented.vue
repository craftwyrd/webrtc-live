<script setup>
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'

const value = defineModel({ type: [String, Number], default: '' })

defineProps({
  /** [{ value, label, icon? }] */
  options: { type: Array, required: true },
  label: { type: String, required: true },
  size: { type: String, default: 'md' },
})
</script>

<template>
  <RadioGroupRoot
    v-model="value"
    :aria-label="label"
    orientation="horizontal"
    class="inline-flex gap-1 rounded-full border-2 border-line bg-white p-1"
  >
    <RadioGroupItem
      v-for="option in options"
      :key="option.value"
      :value="option.value"
      :class="[
        'inline-flex items-center gap-1.5 rounded-full px-4 font-medium text-muted transition-colors hover:text-pink-ink data-[state=checked]:bg-pink-200 data-[state=checked]:font-bold data-[state=checked]:text-candy',
        size === 'sm' ? 'min-h-8 text-xs' : 'min-h-9 text-[13px]',
      ]"
    >
      <component :is="option.icon" v-if="option.icon" class="size-4" aria-hidden="true" />
      {{ option.label }}
    </RadioGroupItem>
  </RadioGroupRoot>
</template>
