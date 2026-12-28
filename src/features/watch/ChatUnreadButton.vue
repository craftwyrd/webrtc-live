<script setup>
import { computed } from 'vue'
import { ArrowDown } from '@lucide/vue'

/** 翻看旧聊天时来了新消息的提示，浮在消息列表底部 */
const props = defineProps({
  count: { type: Number, required: true },
})

const label = computed(() => (props.count > 99 ? '99+' : props.count))
</script>

<template>
  <!-- 阻止按下时抢走输入框的焦点，手机键盘不会收起 -->
  <button
    v-if="count"
    type="button"
    class="absolute bottom-2 left-1/2 flex h-9 -translate-x-1/2 items-center gap-1 rounded-full bg-pink-300 pr-4 pl-3 text-[13px] font-bold whitespace-nowrap text-candy shadow-soft"
    @mousedown.prevent
  >
    <ArrowDown class="size-4" aria-hidden="true" />{{ label }} 条新消息
  </button>
</template>
