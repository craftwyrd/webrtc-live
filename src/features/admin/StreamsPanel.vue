<script setup>
import { ref } from 'vue'
import { ArrowUpRight, Radio, RefreshCw } from '@lucide/vue'
import { useToast } from '@/composables/useToast'
import { formatDateTime } from '@/lib/format'
import { watchLocation } from '@/lib/rooms'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'

const props = defineProps({
  /** useModeration() 的返回值 */
  moderation: { type: Object, required: true },
})

const { toast } = useToast()
const target = ref(null)
const confirmOpen = ref(false)
const busy = ref(false)

function grantSummary(stream) {
  if (!stream.grant) return '未找到授权记录，请检查 SRS 鉴权配置'
  if (stream.grant.mode === 'temporary') return `临时授权 · ${formatDateTime(stream.grant.expiresAt)} 到期`
  return '长期授权'
}

function askKick(stream) {
  target.value = stream
  confirmOpen.value = true
}

async function kick() {
  const stream = target.value
  if (!stream || busy.value) return
  busy.value = true
  try {
    await props.moderation.kick(stream)
    toast.success(`${stream.roomId} 已下播，重新审批后才能再开播`)
  } catch (reason) {
    toast.error(reason.message)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UiCard stitch class="px-6 pt-6 pb-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="sticker-text flex items-center gap-2 text-[22px]">
          <Radio class="size-5 text-pink-400" aria-hidden="true" />在线直播间
          <UiBadge>{{ moderation.streamsError.value ? '—' : moderation.streams.value.length }}</UiBadge>
        </h2>
        <p class="mt-1 text-[13px] text-muted">查看推流状态，进入直播间或强制下播。</p>
      </div>
      <UiButton size="sm" variant="ghost" :disabled="moderation.loading.value" @click="moderation.refresh()">
        <RefreshCw :class="['size-4', moderation.loading.value && 'animate-spin']" aria-hidden="true" />刷新状态
      </UiButton>
    </header>

    <p v-if="moderation.streamsError.value" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">
      {{ moderation.streamsError.value }}；当前直播状态未知。
    </p>
    <UiEmpty
      v-else-if="!moderation.streams.value.length"
      :title="moderation.loaded.value ? '此刻没有人在直播' : '正在读取直播状态…'"
      description="主播开始推流后，会自动出现在这里"
      kao="(˘ω˘)zzZ"
    >
      <UiButton v-if="moderation.loaded.value" size="sm" to="/publish"
        >去开播<ArrowUpRight class="size-4" aria-hidden="true"
      /></UiButton>
    </UiEmpty>

    <ul v-else class="mt-4 grid grid-cols-1 gap-2.5">
      <li
        v-for="stream in moderation.streams.value"
        :key="stream.id"
        class="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[20px] border-2 border-line bg-white px-4 py-3"
      >
        <div class="min-w-0 flex-[1_1_220px]">
          <div class="flex flex-wrap items-center gap-2">
            <span class="live-pill">LIVE</span>
            <strong class="font-mono text-sm break-all">{{ stream.roomId }}</strong>
            <UiBadge :tone="stream.visibility === 'private' ? 'lilac' : 'pink'">
              {{ stream.visibility === 'private' ? '私密' : '公开' }}
            </UiBadge>
            <UiBadge v-if="stream.recording" tone="mint">录制中</UiBadge>
          </div>
          <p class="mt-1 text-xs text-muted">{{ grantSummary(stream) }}</p>
        </div>
        <dl class="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <div>
            <dt class="text-[11px] text-faint">主播</dt>
            <dd class="font-bold break-all">{{ stream.grant?.username || '未授权来源' }}</dd>
          </div>
          <div>
            <dt class="text-[11px] text-faint">观众</dt>
            <dd class="font-bold">{{ stream.clients }} <small class="font-normal text-muted">人</small></dd>
          </div>
          <div>
            <dt class="text-[11px] text-faint">码率</dt>
            <dd class="font-bold">{{ stream.kbps }} <small class="font-normal text-muted">kb/s</small></dd>
          </div>
        </dl>
        <div class="ml-auto flex gap-2">
          <UiButton size="sm" variant="ghost" :to="watchLocation(stream.app, stream.stream)">
            观看<ArrowUpRight class="size-4" aria-hidden="true" />
          </UiButton>
          <UiButton
            size="sm"
            variant="danger"
            :loading="busy && target?.id === stream.id"
            :disabled="busy"
            @click="askKick(stream)"
          >
            强制下播
          </UiButton>
        </div>
      </li>
    </ul>

    <footer class="mt-4 flex flex-wrap justify-between gap-2 text-xs text-muted">
      <span>每 10 秒自动同步</span>
      <span v-if="moderation.updatedAt.value">最近更新 {{ moderation.updatedAt.value }}</span>
    </footer>

    <UiConfirm
      v-model:open="confirmOpen"
      :title="`让 ${target?.roomId || ''} 下播？`"
      description="将断开这场直播，并暂停该房间的推流授权，重新审批后才能再开播。"
      confirm-text="下播并暂停授权"
      danger
      @confirm="kick"
    />
  </UiCard>
</template>
