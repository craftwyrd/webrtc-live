<script setup>
import { computed } from 'vue'
import { CircleStop, RefreshCw } from '@lucide/vue'
import { formatBitrate } from '@/lib/publish'
import UiButton from '@/components/ui/UiButton.vue'
import ConnectionDetails from '@/components/media/ConnectionDetails.vue'
import StatGrid from '@/components/media/StatGrid.vue'
import { useWatchContext } from './context'

/** 连接诊断内容：实时指标、连接地址和相关操作 */
const emit = defineEmits(['customize'])

const { player, playback } = useWatchContext()

const stats = computed(() => [
  { label: '码率', value: formatBitrate(player.stats.bitrate) },
  { label: '画面', value: player.stats.resolution.replaceAll(' ', '') },
  { label: '帧率', value: `${player.stats.fps} fps` },
  { label: '丢包', value: player.stats.packetsLost },
  { label: 'RTT', value: player.stats.rtt },
])
</script>

<template>
  <div class="grid gap-3">
    <StatGrid :items="stats" />
    <ConnectionDetails
      :connection="player.connection"
      :endpoint="playback.eip.value"
      :signaling-url="playback.sourceUrl.value"
      :active="player.active.value"
    />
    <p class="text-[11px] leading-relaxed text-faint">
      实际连接以浏览器协商结果为准。切换线路只影响画面，不会影响聊天和语音房。
    </p>
    <div class="flex flex-wrap items-center gap-2 border-t-2 border-dashed border-line pt-3">
      <p v-if="playback.offline.value" class="text-xs text-muted">主播开播后会自动连接</p>
      <UiButton v-else size="sm" :loading="playback.isConnecting.value" @click="playback.start()">
        <RefreshCw v-if="!playback.isConnecting.value" class="size-3.5" aria-hidden="true" />重新连接
      </UiButton>
      <UiButton
        v-if="player.active.value || playback.reconnecting.value"
        size="sm"
        variant="ghost"
        @click="playback.stop()"
      >
        <CircleStop class="size-3.5" aria-hidden="true" />停止播放
      </UiButton>
      <UiButton size="sm" variant="plain" class="ml-auto !px-2" @click="emit('customize')">自定义播放源</UiButton>
    </div>
  </div>
</template>
