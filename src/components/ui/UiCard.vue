<script setup>
defineProps({
  as: { type: String, default: 'section' },
  /** 内侧缝线 */
  stitch: { type: Boolean, default: false },
  /** 顶部和纸胶带：'pink' | 'lilac' */
  tape: { type: String, default: '' },
})
</script>

<template>
  <component :is="as" :class="['card', stitch && 'stitch', tape && 'tape', tape === 'lilac' && 'tape-lilac']">
    <slot />
  </component>
</template>
