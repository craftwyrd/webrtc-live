<script setup>
import { useId } from 'vue'
import { SwitchRoot, SwitchThumb } from 'reka-ui'

const checked = defineModel({ type: Boolean, default: false })

defineProps({
  label: { type: String, required: true },
  description: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
})

const id = useId()
</script>

<template>
  <div class="flex items-center gap-3">
    <div class="min-w-0 flex-1">
      <label :for="id" class="block text-sm font-bold text-ink">{{ label }}</label>
      <p v-if="description" class="mt-0.5 text-xs text-muted">{{ description }}</p>
    </div>
    <SwitchRoot
      :id="id"
      v-model="checked"
      :disabled="disabled"
      class="relative h-7 w-12 flex-none rounded-full border-2 border-line bg-pink-50 transition-colors data-[state=checked]:border-pink-300 data-[state=checked]:bg-pink-300 disabled:opacity-50"
    >
      <SwitchThumb
        class="block size-5 translate-x-0.5 rounded-full bg-white shadow-[0_2px_4px_rgb(245_122_174/0.35)] transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] data-[state=checked]:translate-x-[22px]"
      />
    </SwitchRoot>
  </div>
</template>
