<script setup>
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { ChevronDown } from '@lucide/vue'

const open = defineModel('open', { type: Boolean, default: false })

defineProps({
  title: { type: String, required: true },
  /** 标题右侧的简短说明，折叠时也可见 */
  summary: { type: String, default: '' },
  icon: { type: [Object, Function], default: null },
})
</script>

<template>
  <CollapsibleRoot v-model:open="open" class="card">
    <CollapsibleTrigger
      class="group flex w-full items-center gap-3 rounded-card px-6 py-4 text-left hover:bg-pink-50/60"
    >
      <span v-if="icon" class="grid size-9 flex-none place-items-center rounded-full t-pink">
        <component :is="icon" class="size-[18px]" aria-hidden="true" />
      </span>
      <span class="font-display text-lg text-pink-ink">{{ title }}</span>
      <span v-if="summary" class="ml-auto truncate text-xs text-muted">{{ summary }}</span>
      <ChevronDown
        :class="[
          'size-5 flex-none text-pink-400 transition-transform group-data-[state=open]:rotate-180',
          !summary && 'ml-auto',
        ]"
        aria-hidden="true"
      />
    </CollapsibleTrigger>
    <CollapsibleContent class="px-6 pb-5">
      <slot />
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
