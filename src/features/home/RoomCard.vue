<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Eye, Heart, LockKeyhole } from '@lucide/vue'
import { colorTheme, initial, watchLocation } from '@/lib/rooms'
import UiAvatar from '@/components/ui/UiAvatar.vue'

const props = defineProps({
  room: { type: Object, required: true },
  /** false 表示直播状态未知 */
  statusAvailable: { type: Boolean, default: true },
  /** 胶带颜色交替 */
  tape: { type: String, default: 'pink' },
})

const live = computed(() => props.statusAvailable && props.room.live)
</script>

<template>
  <RouterLink
    :to="watchLocation(room.app, room.stream)"
    :class="[
      'card stitch tape @container block p-2.5 max-sm:rounded-3xl max-sm:p-1.5 max-sm:outline-none max-sm:before:hidden transition duration-300 ease-[cubic-bezier(0.3,1.6,0.6,1)] hover:-translate-y-1.5 hover:shadow-float',
      tape === 'lilac' ? 'tape-lilac hover:rotate-1' : 'hover:-rotate-1',
    ]"
  >
    <div
      :class="[
        'room-cover relative grid aspect-video place-items-center @max-[220px]:aspect-[4/3] overflow-hidden rounded-[20px]',
        colorTheme(room.host.color),
      ]"
    >
      <span
        class="relative grid size-[104px] place-items-center rounded-full bg-white font-display text-[52px] max-sm:size-16 max-sm:text-[30px] @max-[220px]:size-12 @max-[220px]:text-[22px] @max-[220px]:-outline-offset-[5px] max-sm:-outline-offset-[7px] shadow-[0_6px_16px_rgb(0_0_0/0.06)] outline-3 -outline-offset-[10px] outline-current outline-dashed"
        aria-hidden="true"
      >
        {{ room.host.avatar || initial(room.host.name) }}
      </span>
      <span
        v-if="live"
        class="live-pill absolute top-3 left-3 max-sm:top-2 max-sm:left-2 max-sm:px-2 max-sm:py-0.5 max-sm:text-[11px]"
      >
        <Heart class="size-3 animate-beat" fill="currentColor" aria-hidden="true" />LIVE
      </span>
      <span
        v-else
        class="absolute top-3 left-3 rounded-full bg-white/90 px-3 py-1 max-sm:top-2 max-sm:left-2 max-sm:px-2 max-sm:py-0.5 text-xs font-bold text-muted"
      >
        {{ statusAvailable ? '休息中' : '状态未知' }}
      </span>
      <span
        v-if="room.visibility === 'private'"
        class="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-1 max-sm:top-2 max-sm:right-2 max-sm:px-1.5 max-sm:py-1 text-xs font-bold text-ink"
      >
        <LockKeyhole class="size-3" aria-hidden="true" /><span class="max-sm:sr-only">私密 · 已受邀</span>
      </span>
      <span
        v-if="live"
        class="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-1 max-sm:bottom-2 max-sm:left-2 max-sm:px-2 max-sm:py-0.5 text-xs font-bold text-ink"
      >
        <Eye class="size-3.5" aria-hidden="true" />{{ room.viewers ?? 0 }} 人在看
      </span>
    </div>
    <div class="flex items-center gap-3 px-2 pt-3.5 pb-1.5 max-sm:px-1.5 max-sm:pt-2 max-sm:pb-1">
      <UiAvatar :name="room.host.name" :color="room.host.color" class="max-sm:hidden" />
      <div class="min-w-0">
        <h3 class="truncate text-[17px] font-bold max-sm:text-[15px]">{{ room.title }}</h3>
        <p class="mt-0.5 truncate text-[13px] max-sm:text-xs text-muted">
          {{ room.host.name }} · {{ room.permanent ? '常驻直播间' : '本场直播' }}
        </p>
      </div>
    </div>
  </RouterLink>
</template>

<style scoped>
/* 封面上的小爱心底纹 */
.room-cover::before {
  content: '';
  position: absolute;
  inset: 0;
  opacity: 0.5;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='36' height='36' viewBox='0 0 36 36'%3E%3Cpath d='M9 13s-3-1.9-3.9-3.8C4.5 7.9 5.3 6 6.8 6c.9 0 1.5.5 2.2 1.3C9.7 6.5 10.3 6 11.2 6c1.5 0 2.3 1.9 1.7 3.2C12 11.1 9 13 9 13z' fill='white' fill-opacity='.8'/%3E%3C/svg%3E");
}
</style>
