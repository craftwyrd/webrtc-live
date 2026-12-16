<script setup>
import { useId } from 'vue'
import { SwitchRoot, SwitchThumb } from 'reka-ui'

const model = defineModel({ type: Boolean, required: true })
defineProps({
  label: { type: String, required: true },
  hint: { type: String, default: '' },
})
const id = useId()
</script>

<template>
  <div class="flex items-center gap-3">
    <label :for="id" class="min-w-0 flex-1 cursor-pointer">
      <span class="block text-[13px] text-ink">{{ label }}</span>
      <span v-if="hint" class="mt-0.5 block text-[11px] leading-snug text-faint">{{ hint }}</span>
    </label>
    <SwitchRoot
      :id="id"
      v-model="model"
      class="relative h-5 w-9 flex-none cursor-pointer rounded-full bg-white/15 transition-colors data-[state=checked]:bg-pink-500"
    >
      <SwitchThumb
        class="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]"
      />
    </SwitchRoot>
  </div>
</template>
