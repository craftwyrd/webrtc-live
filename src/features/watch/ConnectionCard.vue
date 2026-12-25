<script setup>
import { ref } from 'vue'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { ChevronDown } from '@lucide/vue'
import { codecLabel } from '@/lib/whepUrl'
import StatusDot from '@/components/media/StatusDot.vue'
import ConnectionDiagnosis from './ConnectionDiagnosis.vue'
import { useWatchContext } from './context'
import { useConnectionStatus } from './useConnectionStatus'

const emit = defineEmits(['customize'])

const { playback } = useWatchContext()
const { headline, tone } = useConnectionStatus()
const open = ref(false)
</script>

<template>
  <CollapsibleRoot v-model:open="open" class="card px-5 py-4">
    <div class="flex items-center gap-2.5">
      <StatusDot :tone="tone" />
      <strong class="flex-none text-sm">{{ headline }}</strong>
      <span class="truncate text-xs text-muted"
        >{{ playback.lineLabel.value }} · {{ codecLabel(playback.codec.value) }}</span
      >
      <CollapsibleTrigger
        class="group ml-auto inline-flex min-h-[34px] flex-none items-center gap-1 rounded-full border-2 border-line bg-white px-3 text-xs font-bold text-pink-ink hover:border-pink-300"
      >
        连接诊断
        <ChevronDown class="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
      </CollapsibleTrigger>
    </div>
    <CollapsibleContent>
      <ConnectionDiagnosis class="mt-4" @customize="emit('customize')" />
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
