<script setup>
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  /** 颜文字 */
  kao: { type: String, default: '(｡•ᴗ•｡)' },
})
</script>

<template>
  <div class="grid justify-items-center gap-2 px-6 py-10 text-center">
    <p class="kao text-2xl" aria-hidden="true">{{ kao }}</p>
    <p class="font-display text-xl text-pink-ink">{{ title }}</p>
    <p v-if="description" class="max-w-sm text-sm leading-relaxed text-muted">{{ description }}</p>
    <div v-if="$slots.default" class="mt-3 flex flex-wrap justify-center gap-2.5">
      <slot />
    </div>
  </div>
</template>
