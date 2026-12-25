<script setup>
import { computed, useId } from 'vue'

const props = defineProps({
  label: { type: String, required: true },
  hint: { type: String, default: '' },
  error: { type: String, default: '' },
  /** 标签视觉上隐藏，仍供读屏使用 */
  hideLabel: { type: Boolean, default: false },
})

const id = useId()
const messageId = `${id}-message`
const describedby = computed(() => (props.error || props.hint ? messageId : undefined))
</script>

<template>
  <!-- content-start：和带提示的字段并排时，不把输入框拉高 -->
  <div class="grid content-start gap-1.5">
    <label :for="id" :class="['text-[13px] font-medium text-muted', hideLabel && 'sr-only']">{{ label }}</label>
    <slot :id="id" :describedby="describedby" :invalid="Boolean(error) || undefined" />
    <p v-if="error" :id="messageId" class="text-xs font-medium text-danger" role="alert">{{ error }}</p>
    <p v-else-if="hint" :id="messageId" class="text-xs text-faint">{{ hint }}</p>
  </div>
</template>
