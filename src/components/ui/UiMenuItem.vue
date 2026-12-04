<script setup>
import { DropdownMenuItem } from 'reka-ui'

defineProps({
  icon: { type: [Object, Function], default: null },
  danger: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

defineEmits(['select'])
</script>

<template>
  <DropdownMenuItem
    :disabled="disabled"
    :class="[
      'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 text-sm font-medium outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
      danger
        ? 'text-danger data-[highlighted]:bg-danger-soft'
        : 'text-ink data-[highlighted]:bg-pink-50 data-[highlighted]:text-pink-ink',
    ]"
    @select="$emit('select', $event)"
  >
    <component :is="icon" v-if="icon" class="size-4 flex-none" aria-hidden="true" />
    <slot />
  </DropdownMenuItem>
</template>
