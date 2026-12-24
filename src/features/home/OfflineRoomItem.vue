<script setup>
import { RouterLink } from 'vue-router'
import { LockKeyhole } from '@lucide/vue'
import { colorTheme, initial, watchLocation } from '@/lib/rooms'

defineProps({
  room: { type: Object, required: true },
})
</script>

<template>
  <RouterLink
    :to="watchLocation(room.app, room.stream)"
    class="card flex items-center gap-3.5 rounded-3xl px-[18px] py-4 max-sm:gap-3 max-sm:px-3 max-sm:py-2.5 transition-transform hover:-translate-y-0.5"
  >
    <span
      :class="[
        'grid size-[54px] max-sm:size-11 max-sm:text-xl flex-none place-items-center rounded-full border-3 border-white font-display text-2xl shadow-[0_3px_8px_rgb(245_122_174/0.18)]',
        colorTheme(room.host.color),
      ]"
      aria-hidden="true"
    >
      {{ room.host.avatar || initial(room.host.name) }}
    </span>
    <div class="min-w-0 flex-1">
      <h3 class="flex items-center gap-1.5 truncate text-[15px] font-bold">
        {{ room.title }}
        <LockKeyhole
          v-if="room.visibility === 'private'"
          class="size-3.5 flex-none text-lilac-ink"
          aria-label="私密房间"
        />
      </h3>
      <p class="mt-1 truncate text-[13px] max-sm:mt-0 max-sm:text-xs text-muted">
        {{ room.host.name }} · {{ room.description || '主播还没有写简介' }}
      </p>
    </div>
    <span class="flex-none rounded-full bg-pink-50 px-3 py-1 text-xs font-bold text-muted">休息中</span>
  </RouterLink>
</template>
