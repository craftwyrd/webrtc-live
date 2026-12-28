<script setup>
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import StatusDot from '@/components/media/StatusDot.vue'
import { useWatchContext } from './context'

const { room } = useWatchContext()
const { onlineUsers, viewerProfile, presenceConnected } = room
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col px-4 pb-4">
    <p class="flex items-center gap-2 py-2 text-xs text-muted">
      <StatusDot :tone="presenceConnected ? 'connected' : 'connecting'" />
      {{ presenceConnected ? '实时同步中' : '正在连接房间…' }}
    </p>
    <ul v-if="onlineUsers.length" class="grid grid-cols-1 gap-1.5 overflow-y-auto" aria-label="在线观众">
      <li
        v-for="user in onlineUsers"
        :key="user.id"
        :class="[
          'flex items-center gap-3 rounded-2xl px-3 py-2',
          user.id === viewerProfile.id ? 'bg-pink-50' : 'hover:bg-pink-50/60',
        ]"
      >
        <UiAvatar :name="user.name" :color="user.color" :ears="user.id === viewerProfile.id" />
        <span class="min-w-0 flex-1 truncate text-sm font-bold">{{ user.name }}</span>
        <span v-if="user.host" class="rounded-full t-pink px-2 text-[11px] leading-5 font-bold">主播</span>
        <span v-if="user.id === viewerProfile.id" class="rounded-full t-pink px-2 text-[11px] leading-5 font-bold"
          >我</span
        >
      </li>
    </ul>
    <UiEmpty v-else title="还没有人进来" description="把链接分享给朋友，一起来看吧" kao="(っ˘ω˘ς )" />
  </div>
</template>
