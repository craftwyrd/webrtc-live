<script setup>
import { RouterLink } from 'vue-router'
import { useAppConfig } from '@/composables/useAppConfig'

defineProps({
  /** 只显示图标（窄屏） */
  compact: { type: Boolean, default: false },
})

const config = useAppConfig()
</script>

<template>
  <RouterLink
    to="/"
    class="flex flex-none items-center gap-2.5 font-display text-[22px] text-pink-ink"
    :aria-label="`${config.siteName} · 回到直播大厅`"
  >
    <span
      class="grid size-[42px] place-items-center rounded-full border-2 border-dashed border-pink-300 bg-pink-100 text-pink-500 animate-wobble"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.7 3.8 4.2 7.3C19.5 16.4 12 21 12 21z"
        />
      </svg>
    </span>
    <span v-if="!compact" class="max-sm:text-lg">{{ config.siteName }}</span>
  </RouterLink>
</template>
