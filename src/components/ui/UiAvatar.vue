<script setup>
import { computed } from 'vue'
import { colorTheme, initial } from '@/lib/rooms'

const props = defineProps({
  name: { type: String, default: '' },
  /** 服务端颜色 id：pink / gold / mint / lavender / peach / sky */
  color: { type: String, default: 'pink' },
  /** 像素 */
  size: { type: Number, default: 36 },
  /** 猫耳装饰 */
  ears: { type: Boolean, default: false },
})

const style = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  fontSize: `${Math.round(props.size * 0.45)}px`,
}))
</script>

<template>
  <span :class="['avatar', colorTheme(color), ears && 'ears']" :style="style" aria-hidden="true">
    {{ initial(name) }}
  </span>
</template>
