<script setup>
import { computed, ref } from 'vue'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { ChevronDown, CircleStop, RefreshCw, SlidersHorizontal } from '@lucide/vue'
import { connectionTone } from '@/lib/webrtc'
import { codecLabel } from '@/lib/whepUrl'
import UiButton from '@/components/ui/UiButton.vue'
import ConnectionDetails from '@/components/media/ConnectionDetails.vue'
import StatGrid from '@/components/media/StatGrid.vue'
import StatusDot from '@/components/media/StatusDot.vue'
import { useWatchContext } from './context'

const emit = defineEmits(['customize'])

const { player, playback } = useWatchContext()
const open = ref(false)

const headline = computed(() => {
  if (playback.isLive.value) return '连接正常'
  if (playback.isConnecting.value) return '正在连接…'
  if (playback.reconnecting.value) return '正在自动重连…'
  if (player.state.value === 'error') return '连接失败'
  return '还没开始播放'
})
const tone = computed(() => (playback.starting.value ? 'connecting' : connectionTone(player.state.value)))
const stats = computed(() => [
  { label: '码率', value: `${player.stats.bitrate} kb/s` },
  { label: '画面', value: player.stats.resolution },
  { label: '帧率', value: `${player.stats.fps} fps` },
  { label: '丢包', value: player.stats.packetsLost },
  { label: 'RTT', value: player.stats.rtt },
])
</script>

<template>
  <CollapsibleRoot v-model:open="open" class="card px-5 py-4">
    <div class="flex items-center gap-2.5">
      <StatusDot :tone="tone" />
      <strong class="text-sm">{{ headline }}</strong>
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
      <div class="mt-4 grid gap-3">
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
        <div class="flex flex-wrap gap-2 border-t-2 border-dashed border-line pt-3">
          <UiButton size="sm" :loading="playback.isConnecting.value" @click="playback.start()">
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
          <UiButton size="sm" variant="plain" class="ml-auto" @click="emit('customize')">
            <SlidersHorizontal class="size-3.5" aria-hidden="true" />自定义播放源…
          </UiButton>
        </div>
      </div>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
