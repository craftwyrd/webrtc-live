<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Activity, Cpu, Gauge, MemoryStick, RefreshCw, Upload } from '@lucide/vue'
import { fetchMonitor } from '@/api/admin'
import { formatBitrate } from '@/lib/publish'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import TranscodeSettingsCard from './TranscodeSettingsCard.vue'

const REFRESH_INTERVAL = 3000

const data = ref(null)
const error = ref('')
const loading = ref(false)
let timer = null

async function refresh() {
  if (loading.value) return
  loading.value = true
  try {
    data.value = await fetchMonitor()
    error.value = ''
  } catch (reason) {
    error.value = reason.message
  } finally {
    loading.value = false
  }
}

// 页面切到后台时暂停轮询
function tick() {
  if (document.visibilityState === 'visible') refresh()
}

onMounted(() => {
  refresh()
  timer = window.setInterval(tick, REFRESH_INTERVAL)
})
onBeforeUnmount(() => window.clearInterval(timer))

const cards = computed(() => {
  const system = data.value?.system
  const network = data.value?.network
  const transcode = data.value?.transcode
  const memory = system?.memory
  const usedMemory = memory ? memory.total - memory.free : 0
  return [
    {
      id: 'cpu',
      label: 'CPU',
      value: system?.cpu == null ? '—' : `${system.cpu}%`,
      detail: system ? `${system.cores} 线程${system.load ? ` · 负载 ${system.load.join(' / ')}` : ''}` : '',
      icon: Cpu,
      tone: 't-pink',
    },
    {
      id: 'memory',
      label: '内存',
      value: memory ? `${Math.round((usedMemory / memory.total) * 100)}%` : '—',
      detail: memory ? `${formatBytes(usedMemory)} / ${formatBytes(memory.total)}` : '',
      icon: MemoryStick,
      tone: 't-lilac',
    },
    {
      id: 'uplink',
      label: '媒体上行',
      value: network ? formatBitrate(network.uplinkKbps) : '—',
      detail: network
        ? `${network.rtcPlayers} 路 WebRTC 播放 · 下行 ${formatBitrate(network.downlinkKbps)}`
        : '读取 SRS 失败',
      icon: Upload,
      tone: 't-sky',
    },
    {
      id: 'transcode',
      label: '转码',
      value: transcode ? (transcode.enabled ? `${transcode.jobs.length} / ${transcode.maxJobs}` : '未开放') : '—',
      detail: transcode?.enabled ? `x264 ${transcode.preset}` : '在下方「画质档位」里开放',
      icon: Gauge,
      tone: 't-butter',
    },
  ]
})

const viewers = computed(() => data.value?.viewers || [])
const jobs = computed(() => data.value?.transcode?.jobs || [])
const recentErrors = computed(() => data.value?.transcode?.recentErrors || [])

/** 粗略的流畅度评级：丢包、抖动缓冲和卡顿任一偏高就降级 */
function health(viewer) {
  if (viewer.state && viewer.state !== 'connected') return { tone: 'danger', label: '未连接' }
  const loss = viewer.lossRate ?? 0
  const buffer = viewer.jitterBuffer ?? 0
  if (loss >= 5 || buffer >= 400 || (viewer.fps ?? 0) < 10) return { tone: 'danger', label: '卡顿' }
  if (loss >= 1 || buffer >= 200 || (viewer.rtt ?? 0) >= 200) return { tone: 'butter', label: '一般' }
  return { tone: 'mint', label: '流畅' }
}

function qualityLabel(id) {
  if (id === 'source') return '原画'
  const match = id?.match(/^(\d+)p(\d+)(?:b(\d+))?$/)
  if (!match) return id || '—'
  return `${match[1]}P${match[2]}${match[3] ? ` · ${formatBitrate(Number(match[3]))}` : ''}`
}

function formatBytes(bytes) {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}

function formatDuration(seconds) {
  if (seconds == null) return '—'
  if (seconds < 60) return `${seconds} 秒`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分`
  return `${Math.floor(seconds / 3600)} 时 ${Math.floor((seconds % 3600) / 60)} 分`
}

function metric(value, unit = '') {
  return value == null ? '—' : `${value}${unit}`
}
</script>

<template>
  <div class="grid grid-cols-1 gap-6">
    <div class="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
      <div v-for="card in cards" :key="card.id" class="card flex items-center gap-4 px-5 py-4">
        <span :class="['grid size-12 flex-none place-items-center rounded-2xl', card.tone]">
          <component :is="card.icon" class="size-6" aria-hidden="true" />
        </span>
        <span class="min-w-0">
          <span class="block text-xs text-muted">{{ card.label }}</span>
          <strong class="font-display text-[26px] leading-tight text-pink-ink">{{ card.value }}</strong>
          <span class="block truncate text-[11px] text-faint" :title="card.detail">{{ card.detail }}</span>
        </span>
      </div>
    </div>

    <p v-if="error" class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>

    <TranscodeSettingsCard :ffmpeg="data?.transcode?.ffmpeg" />

    <UiCard stitch class="px-6 pt-6 pb-5">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="sticker-text flex items-center gap-2 text-[22px]">
            <Gauge class="size-5 text-pink-400" aria-hidden="true" />转码进程
            <UiBadge>{{ jobs.length }}</UiBadge>
          </h2>
          <p class="mt-1 text-[13px] text-muted">
            观众选择画质时按需启动，连续一段时间没人看会自动停止。CPU 以单核为 100%。
          </p>
        </div>
        <UiButton size="sm" variant="ghost" :disabled="loading" @click="refresh()">
          <RefreshCw :class="['size-4', loading && 'animate-spin']" aria-hidden="true" />刷新
        </UiButton>
      </header>

      <p v-if="!jobs.length" class="mt-4 text-sm text-muted">当前没有转码任务，所有观众都在看原画。</p>
      <div v-else class="mt-4 overflow-x-auto">
        <table class="w-full text-left text-sm whitespace-nowrap">
          <thead class="text-[11px] text-faint">
            <tr>
              <th class="py-1.5 pr-4 font-normal">直播间</th>
              <th class="py-1.5 pr-4 font-normal">画质</th>
              <th class="py-1.5 pr-4 font-normal">状态</th>
              <th class="py-1.5 pr-4 font-normal">观众</th>
              <th class="py-1.5 pr-4 font-normal">CPU</th>
              <th class="py-1.5 font-normal">空闲</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="job in jobs" :key="job.key" class="border-t border-line">
              <td class="py-2 pr-4 font-mono text-xs">{{ job.roomId }}</td>
              <td class="py-2 pr-4">
                {{ qualityLabel(job.tier) }}
              </td>
              <td class="py-2 pr-4">
                <UiBadge :tone="job.state === 'running' ? 'mint' : 'butter'">
                  {{ job.state === 'running' ? '运行中' : '启动中' }}
                </UiBadge>
              </td>
              <td class="py-2 pr-4">{{ job.viewers }}</td>
              <td class="py-2 pr-4">{{ metric(job.cpu, '%') }}</td>
              <td class="py-2">{{ job.idleSeconds ? formatDuration(job.idleSeconds) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <details v-if="recentErrors.length" class="mt-4 text-xs">
        <summary class="cursor-pointer font-bold text-muted">最近的转码错误（{{ recentErrors.length }}）</summary>
        <ul class="mt-2 grid gap-1.5">
          <li v-for="item in recentErrors" :key="item.at + item.key" class="rounded-xl t-danger px-3 py-1.5">
            <span class="font-mono">{{ item.key }}</span> · {{ new Date(item.at).toLocaleTimeString() }} ·
            {{ item.message }}
          </li>
        </ul>
      </details>
    </UiCard>

    <UiCard stitch class="px-6 pt-6 pb-5">
      <header>
        <h2 class="sticker-text flex items-center gap-2 text-[22px]">
          <Activity class="size-5 text-pink-400" aria-hidden="true" />观众播放质量
          <UiBadge>{{ viewers.length }}</UiBadge>
        </h2>
        <p class="mt-1 text-[13px] text-muted">
          由观众浏览器每 5 秒上报。缓冲是播放端抖动缓冲时延，越高说明网络越不稳；卡顿为累计次数与时长。
        </p>
      </header>

      <UiEmpty
        v-if="!viewers.length"
        title="此刻没有正在播放的观众"
        description="观众开始播放后，几秒内会出现在这里"
        kao="(｡•ᴗ•｡)"
      />
      <div v-else class="mt-4 overflow-x-auto">
        <table class="w-full text-left text-sm whitespace-nowrap">
          <thead class="text-[11px] text-faint">
            <tr>
              <th class="py-1.5 pr-4 font-normal">观众</th>
              <th class="py-1.5 pr-4 font-normal">流畅度</th>
              <th class="py-1.5 pr-4 font-normal">画质</th>
              <th class="py-1.5 pr-4 font-normal">画面</th>
              <th class="py-1.5 pr-4 font-normal">码率</th>
              <th class="py-1.5 pr-4 font-normal">丢包</th>
              <th class="py-1.5 pr-4 font-normal">RTT</th>
              <th class="py-1.5 pr-4 font-normal">抖动 / 缓冲</th>
              <th class="py-1.5 pr-4 font-normal">卡顿</th>
              <th class="py-1.5 pr-4 font-normal">丢帧</th>
              <th class="py-1.5 pr-4 font-normal">解码</th>
              <th class="py-1.5 font-normal">已看</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="viewer in viewers" :key="viewer.connectionId" class="border-t border-line">
              <td class="py-2 pr-4">
                <strong>{{ viewer.name || '匿名观众' }}</strong>
                <small class="block font-mono text-[11px] text-faint">{{ viewer.roomId }}</small>
              </td>
              <td class="py-2 pr-4">
                <UiBadge :tone="health(viewer).tone">{{ health(viewer).label }}</UiBadge>
              </td>
              <td class="py-2 pr-4">{{ qualityLabel(viewer.quality) }}</td>
              <td class="py-2 pr-4">
                {{ viewer.width && viewer.height ? `${viewer.width}×${viewer.height}` : '—' }}
                <small class="text-muted">{{ metric(viewer.fps, ' fps') }}</small>
              </td>
              <td class="py-2 pr-4">{{ viewer.bitrate == null ? '—' : formatBitrate(viewer.bitrate) }}</td>
              <td class="py-2 pr-4">{{ metric(viewer.lossRate, '%') }}</td>
              <td class="py-2 pr-4">{{ metric(viewer.rtt, ' ms') }}</td>
              <td class="py-2 pr-4">{{ metric(viewer.jitter, ' ms') }} / {{ metric(viewer.jitterBuffer, ' ms') }}</td>
              <td class="py-2 pr-4">
                {{ metric(viewer.freezeCount, ' 次') }} · {{ metric(viewer.freezeSeconds, ' 秒') }}
              </td>
              <td class="py-2 pr-4">{{ metric(viewer.framesDropped) }}</td>
              <td class="py-2 pr-4">
                {{ viewer.codec || '—' }}
                <small class="text-muted">{{ viewer.decoder }}{{ viewer.relay ? ' · 中继' : '' }}</small>
                <small v-if="viewer.transport" class="text-muted"> · {{ viewer.transport }}</small>
              </td>
              <td class="py-2">{{ formatDuration(viewer.watchSeconds) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </UiCard>
  </div>
</template>
