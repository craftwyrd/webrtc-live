<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CalendarClock, Play, RefreshCw, Trash2 } from '@lucide/vue'
import { deleteRecording, fetchBroadcasts } from '@/api/admin'
import { useToast } from '@/composables/useToast'
import { formatBytes, formatDuration } from '@/lib/format'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import RecordingSettingsCard from './RecordingSettingsCard.vue'
import ReplayDialog from './ReplayDialog.vue'

const PAGE_SIZE = 30
// 接口单次最多返回 100 条
const MAX_PAGE_SIZE = 100
// 有直播进行中时定时刷新，时长和录像大小跟着更新
const LIVE_REFRESH_INTERVAL = 15000

const RECORDING_LABELS = {
  off: '未录制',
  recording: '录制中',
  ready: '可回放',
  failed: '录制失败',
  deleted: '录像已清理',
}
const RECORDING_TONES = { off: 'sky', recording: 'pink', ready: 'mint', failed: 'danger', deleted: 'butter' }

const { toast } = useToast()
const broadcasts = ref([])
const nextBefore = ref(null)
const room = ref('')
const rooms = ref([])
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const replayTarget = ref(null)
const replayOpen = ref(false)
const deleteTarget = ref(null)
const deleteOpen = ref(false)
const deleting = ref(false)
const now = ref(Date.now())
let timer = null
/** 每次重新读取都加一，返回时对不上就是过期的结果 */
let version = 0

const hasLive = computed(() => broadcasts.value.some((item) => item.live))

watch(room, () => {
  // 先清空，读取期间不会把上一个房间的记录或报错当成现在这个的
  broadcasts.value = []
  nextBefore.value = null
  error.value = ''
  refresh()
})

/** 重新读取已经显示出来的那些记录 */
async function refresh() {
  const current = ++version
  const count = Math.max(PAGE_SIZE, broadcasts.value.length)
  const items = []
  let before = null
  loading.value = true
  loadingMore.value = false
  try {
    do {
      const limit = Math.min(MAX_PAGE_SIZE, count - items.length)
      const result = await fetchBroadcasts({ room: room.value, before, limit })
      if (current !== version) return
      items.push(...result.broadcasts)
      before = result.nextBefore
    } while (before && items.length < count)
    broadcasts.value = items
    nextBefore.value = before
    now.value = Date.now()
    error.value = ''
  } catch (reason) {
    if (current === version) error.value = reason.message
  } finally {
    if (current === version) loading.value = false
  }
}

async function loadMore() {
  if (!nextBefore.value || loading.value || loadingMore.value) return
  const current = version
  loadingMore.value = true
  try {
    const result = await fetchBroadcasts({ room: room.value, before: nextBefore.value, limit: PAGE_SIZE })
    if (current !== version) return
    broadcasts.value = [...broadcasts.value, ...result.broadcasts]
    nextBefore.value = result.nextBefore
  } catch (reason) {
    if (current === version) toast.error(reason.message)
  } finally {
    if (current === version) loadingMore.value = false
  }
}

function duration(item) {
  const end = item.endedAt ? Date.parse(item.endedAt) : now.value
  return formatDuration((end - Date.parse(item.startedAt)) / 1000)
}

/** 同一天只显示一次日期：12/16 20:00 – 22:30 */
function timeRange(item) {
  const start = new Date(item.startedAt)
  const day = (value) => value.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', weekday: 'short' })
  const clock = (value) => value.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  if (!item.endedAt) return `${day(start)} ${clock(start)} 开播`
  const end = new Date(item.endedAt)
  const sameDay = end.toDateString() === start.toDateString()
  return `${day(start)} ${clock(start)} – ${sameDay ? clock(end) : `${day(end)} ${clock(end)}`}`
}

function canReplay(item) {
  return item.recording === 'ready' || (item.recording === 'recording' && item.seconds > 0)
}

function openReplay(item) {
  replayTarget.value = item
  replayOpen.value = true
}

function askDelete(item) {
  deleteTarget.value = item
  deleteOpen.value = true
}

async function confirmDelete() {
  const item = deleteTarget.value
  if (!item || deleting.value) return
  deleting.value = true
  try {
    await deleteRecording(item.id)
    toast.success('录像已删除，开播记录仍然保留')
    await refresh()
  } catch (reason) {
    toast.error(reason.message)
  } finally {
    deleting.value = false
  }
}

function onRooms(list) {
  rooms.value = list
}

onMounted(() => {
  refresh()
  timer = window.setInterval(() => {
    if (hasLive.value && !document.hidden && !loading.value && !loadingMore.value) refresh()
  }, LIVE_REFRESH_INTERVAL)
})

onBeforeUnmount(() => window.clearInterval(timer))
</script>

<template>
  <div class="flex flex-wrap items-start gap-6">
    <UiCard stitch class="min-w-0 flex-[999_1_560px] px-6 pt-6 pb-5">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="sticker-text flex items-center gap-2 text-[22px]">
            <CalendarClock class="size-5 text-pink-400" aria-hidden="true" />开播记录
          </h2>
          <p class="mt-1 text-[13px] text-muted">谁在什么时间开播、播了多久；开启录制的房间可以回放。</p>
        </div>
        <div class="flex max-w-full min-w-0 flex-wrap items-center gap-2">
          <select v-model="room" class="field-input !min-h-9 !w-auto max-w-full !py-0 text-sm" aria-label="按房间筛选">
            <option value="">全部房间</option>
            <option v-for="option in rooms" :key="option.id" :value="option.id">
              {{ option.title ? `${option.title}（${option.id}）` : option.id }}
            </option>
          </select>
          <UiButton size="sm" variant="ghost" :disabled="loading || loadingMore" @click="refresh">
            <RefreshCw :class="['size-4', loading && 'animate-spin']" aria-hidden="true" />刷新
          </UiButton>
        </div>
      </header>

      <p v-if="error" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
      <UiEmpty
        v-else-if="!broadcasts.length"
        :title="loading ? '正在读取开播记录…' : '还没有开播记录'"
        description="主播开始推流后，会自动记在这里"
        kao="(˘ω˘)zzZ"
      />

      <ul v-else class="mt-4 grid grid-cols-1 gap-2.5">
        <li
          v-for="item in broadcasts"
          :key="item.id"
          class="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[20px] border-2 border-line bg-white px-4 py-3"
        >
          <div class="min-w-0 flex-[1_1_240px]">
            <div class="flex flex-wrap items-center gap-2">
              <span v-if="item.live" class="live-pill">LIVE</span>
              <strong class="font-mono text-sm break-all">{{ item.roomId }}</strong>
              <UiBadge :tone="RECORDING_TONES[item.recording]">{{ RECORDING_LABELS[item.recording] }}</UiBadge>
            </div>
            <p class="mt-1 text-xs text-muted">{{ timeRange(item) }}</p>
            <p v-if="item.recordError" class="mt-1 text-xs break-words text-danger">{{ item.recordError }}</p>
          </div>
          <dl class="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <div>
              <dt class="text-[11px] text-faint">主播</dt>
              <dd class="font-bold break-all">{{ item.user?.username || '未知' }}</dd>
            </div>
            <div>
              <dt class="text-[11px] text-faint">时长</dt>
              <dd class="font-bold tabular-nums">{{ duration(item) }}</dd>
            </div>
            <div v-if="item.bytes">
              <dt class="text-[11px] text-faint">录像</dt>
              <dd class="font-bold">{{ formatBytes(item.bytes) }}</dd>
            </div>
          </dl>
          <div class="ml-auto flex gap-2">
            <UiButton v-if="canReplay(item)" size="sm" variant="soft" @click="openReplay(item)">
              <Play class="size-4" fill="currentColor" aria-hidden="true" />回放
            </UiButton>
            <UiButton
              v-if="['ready', 'failed'].includes(item.recording)"
              icon
              size="sm"
              variant="plain"
              :aria-label="`删除 ${item.roomId} 这场的录像`"
              title="删除录像"
              @click="askDelete(item)"
            >
              <Trash2 class="size-4" aria-hidden="true" />
            </UiButton>
          </div>
        </li>
      </ul>

      <div v-if="nextBefore" class="mt-4 flex justify-center">
        <UiButton size="sm" variant="ghost" :loading="loadingMore" :disabled="loading" @click="loadMore">
          加载更早的记录
        </UiButton>
      </div>
    </UiCard>

    <RecordingSettingsCard class="min-w-0 flex-[1_1_320px] lg:max-w-[400px]" @rooms="onRooms" />

    <ReplayDialog v-model:open="replayOpen" :broadcast="replayTarget" />
    <UiConfirm
      v-model:open="deleteOpen"
      :title="`删除 ${deleteTarget?.roomId || ''} 这场的录像？`"
      description="删除后无法恢复，开播记录会保留。"
      confirm-text="删除录像"
      danger
      @confirm="confirmDelete"
    />
  </div>
</template>
