<script setup>
import { computed } from 'vue'

const props = defineProps({
  /** idle · connecting · connected · error */
  tone: { type: String, default: 'idle' },
})

const TONES = {
  idle: 'bg-faint shadow-[0_0_0_4px_var(--color-pink-50)]',
  connecting: 'bg-[#ffc94d] shadow-[0_0_0_4px_var(--color-butter)] animate-pulse',
  connected: 'bg-[#6fd3a4] shadow-[0_0_0_4px_var(--color-mint)]',
  error: 'bg-danger shadow-[0_0_0_4px_var(--color-danger-soft)]',
}
const classes = computed(() => TONES[props.tone] || TONES.idle)
</script>

<template>
  <span :class="['inline-block size-2.5 flex-none rounded-full', classes]" aria-hidden="true" />
</template>
