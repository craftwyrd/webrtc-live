<script setup>
import { ChevronLeft } from '@lucide/vue'

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
})
const emit = defineEmits(['close'])
</script>

<template>
  <section
    class="absolute inset-0 z-20 flex flex-col bg-[rgb(22_12_20/0.94)] animate-fade"
    role="dialog"
    :aria-label="title"
    @keydown.esc="emit('close')"
  >
    <header class="flex flex-none items-center gap-1.5 border-b border-line px-2 py-2">
      <button type="button" class="icon-btn" aria-label="返回" @click="emit('close')">
        <ChevronLeft class="size-4.5" aria-hidden="true" />
      </button>
      <div class="min-w-0">
        <h2 class="truncate text-sm font-bold">{{ title }}</h2>
        <p v-if="subtitle" class="truncate text-[11px] text-muted">{{ subtitle }}</p>
      </div>
      <slot name="actions" />
    </header>
    <div class="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <slot />
    </div>
  </section>
</template>
