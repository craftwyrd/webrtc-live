<script setup>
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'

const open = defineModel('open', { type: Boolean, default: false })

defineProps({
  align: { type: String, default: 'end' },
  side: { type: String, default: 'bottom' },
  /** 弹层挂载位置；元素全屏时需挂到全屏元素内，否则不可见 */
  to: { type: [String, Object], default: 'body' },
})
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger as-child>
      <slot name="trigger" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal :to="to">
      <DropdownMenuContent
        :align="align"
        :side="side"
        :side-offset="8"
        class="z-50 min-w-48 rounded-3xl border-2 border-line bg-white p-1.5 shadow-float animate-pop-in"
      >
        <slot />
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
