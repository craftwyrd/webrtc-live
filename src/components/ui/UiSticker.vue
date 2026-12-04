<script setup>
// 装饰小贴纸：蝴蝶结 / 闪光 / 爱心。位置与动画由父组件通过 class 控制
defineProps({
  kind: { type: String, default: 'sparkle' },
  color: { type: String, default: '#FFB5D2' },
  /** 宽度（像素） */
  size: { type: Number, default: 24 },
})
</script>

<template>
  <svg
    v-if="kind === 'bow'"
    class="pointer-events-none absolute"
    :style="{ width: `${size}px`, color }"
    viewBox="0 0 64 40"
    aria-hidden="true"
  >
    <path fill="currentColor" d="M32 20c-6-10-20-18-26-12s4 22 26 12zm0 0c6-10 20-18 26-12s-4 22-26 12z" />
    <circle cx="32" cy="20" r="5" fill="#F57AAE" />
    <path fill="currentColor" d="M29 23l-7 15 6-2 3 4 1-17zm6 0l7 15-6-2-3 4-1-17z" />
  </svg>
  <svg
    v-else
    class="pointer-events-none absolute"
    :style="{ width: `${size}px`, color }"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      v-if="kind === 'heart'"
      fill="currentColor"
      d="M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.7 3.8 4.2 7.3C19.5 16.4 12 21 12 21z"
    />
    <path
      v-else
      fill="currentColor"
      d="M12 2c.6 4.6 2.4 7.4 10 10-7.6 2.6-9.4 5.4-10 10-.6-4.6-2.4-7.4-10-10 7.6-2.6 9.4-5.4 10-10z"
    />
  </svg>
</template>
