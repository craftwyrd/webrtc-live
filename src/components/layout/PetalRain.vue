<script setup>
import { onMounted, ref } from 'vue'
import { prefersReducedMotion } from '@/lib/fx'

const props = defineProps({
  count: { type: Number, default: 12 },
})

const TINTS = ['#FFC2DB', '#FFB5D2', '#FFD6E7', '#F6C9FF']
const petals = ref([])

// 在挂载后生成随机位置，避免每次渲染都重新随机
onMounted(() => {
  if (prefersReducedMotion()) return
  petals.value = Array.from({ length: props.count }, (_, index) => {
    const size = 10 + Math.random() * 10
    return {
      id: index,
      style: {
        left: `${Math.random() * 100}vw`,
        width: `${size}px`,
        height: `${size}px`,
        color: TINTS[index % TINTS.length],
        animationDuration: `${12 + Math.random() * 10}s`,
        animationDelay: `${-Math.random() * 20}s`,
        '--sway': `${(Math.random() - 0.5) * 240}px`,
        '--spin': `${(Math.random() - 0.5) * 720}deg`,
      },
    }
  })
})
</script>

<template>
  <div aria-hidden="true">
    <span v-for="petal in petals" :key="petal.id" class="petal" :style="petal.style">
      <svg viewBox="0 0 24 24" width="100%" height="100%">
        <path
          fill="currentColor"
          d="M12 22c-4.5-2.5-8-6.3-8-11A6 6 0 0 1 12 5.5 6 6 0 0 1 20 11c0 4.7-3.5 8.5-8 11zM12 5.5 10.6 2h2.8z"
        />
      </svg>
    </span>
  </div>
</template>
