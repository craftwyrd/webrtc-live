<script setup>
import { LockKeyhole } from '@lucide/vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { useWatchContext } from './context'

const { room } = useWatchContext()
const { roomMeta, roomVisibility } = room
</script>

<template>
  <UiCard class="px-6 py-5">
    <div class="flex flex-wrap items-center gap-2">
      <h1 class="sticker-text min-w-0 wrap-anywhere text-[28px] leading-tight">{{ roomMeta.title }}</h1>
      <UiBadge v-if="roomVisibility === 'private'" tone="lilac">
        <LockKeyhole class="size-3" aria-hidden="true" />私密房间 · 已受邀
      </UiBadge>
    </div>
    <p class="mt-2 text-sm leading-7 wrap-anywhere text-muted">
      {{ roomMeta.description }} <span class="kao" aria-hidden="true">(๑•̀ㅂ•́)و✧</span>
    </p>
  </UiCard>
</template>
