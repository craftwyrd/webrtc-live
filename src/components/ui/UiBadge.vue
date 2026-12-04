<script setup>
defineProps({
  /** pink · lilac · peach · mint · butter · sky · danger */
  tone: { type: String, default: 'pink' },
})
</script>

<template>
  <span
    :class="[
      'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs leading-5 font-bold whitespace-nowrap',
      `t-${tone}`,
    ]"
  >
    <slot />
  </span>
</template>
