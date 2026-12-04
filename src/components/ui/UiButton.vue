<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { LoaderCircle } from '@lucide/vue'

const props = defineProps({
  /** candy：主操作 · soft：次要 · ghost：描边 · plain：文字按钮 · danger：危险操作 */
  variant: { type: String, default: 'soft' },
  size: { type: String, default: 'md' },
  /** 正方形图标按钮，需配合 aria-label */
  icon: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  type: { type: String, default: 'button' },
  /** 传入时渲染为 RouterLink */
  to: { type: [String, Object], default: null },
  /** 传入时渲染为 <a> */
  href: { type: String, default: null },
})

const tag = computed(() => (props.to ? RouterLink : props.href ? 'a' : 'button'))
const classes = computed(() => [
  'btn',
  `btn-${props.variant}`,
  props.size !== 'md' && `btn-${props.size}`,
  props.icon && 'btn-icon',
])
</script>

<template>
  <component
    :is="tag"
    :to="to || undefined"
    :href="href || undefined"
    :type="tag === 'button' ? type : undefined"
    :disabled="tag === 'button' ? disabled || loading : undefined"
    :aria-disabled="tag !== 'button' && disabled ? 'true' : undefined"
    :aria-busy="loading || undefined"
    :class="classes"
  >
    <LoaderCircle v-if="loading" class="size-4 animate-spin" aria-hidden="true" />
    <slot />
  </component>
</template>
