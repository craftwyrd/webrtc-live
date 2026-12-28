<script setup>
import { computed, ref } from 'vue'
import { ClipboardCheck, RefreshCw } from '@lucide/vue'
import { formatDateTime, GRANT_LABELS, GRANT_TONES } from '@/lib/format'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import ReviewDialog from './ReviewDialog.vue'

const props = defineProps({
  /** useModeration() 的返回值 */
  moderation: { type: Object, required: true },
})

const filter = ref('pending')
const selected = ref(null)
const dialogOpen = ref(false)

const filters = computed(() => [
  { value: 'pending', label: `待审批 ${props.moderation.pendingCount.value}` },
  { value: 'all', label: '全部申请' },
])
const visibleRequests = computed(() =>
  props.moderation.requests.value.filter((item) => filter.value === 'all' || item.effectiveStatus === 'pending'),
)

function grantSummary(grant) {
  if (grant.status !== 'approved') return ''
  return grant.mode === 'temporary' ? `${formatDateTime(grant.expiresAt)} 到期` : '长期授权'
}

function openReview(grant) {
  selected.value = grant
  dialogOpen.value = true
}
</script>

<template>
  <UiCard stitch class="px-6 pt-6 pb-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="sticker-text flex items-center gap-2 text-[22px]">
          <ClipboardCheck class="size-5 text-pink-400" aria-hidden="true" />开播申请
        </h2>
        <p class="mt-1 text-[13px] text-muted">临时授权到期自动下播；长期授权持续有效。</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UiSegmented v-model="filter" :options="filters" label="申请状态" size="sm" />
        <UiButton
          icon
          size="sm"
          variant="ghost"
          aria-label="刷新申请"
          :disabled="moderation.loading.value"
          @click="moderation.refresh()"
        >
          <RefreshCw :class="['size-4', moderation.loading.value && 'animate-spin']" aria-hidden="true" />
        </UiButton>
      </div>
    </header>

    <p v-if="moderation.requestsError.value" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">
      {{ moderation.requestsError.value }}
    </p>

    <UiEmpty
      v-if="!visibleRequests.length"
      :title="!moderation.loaded.value ? '正在读取申请…' : filter === 'pending' ? '待办都处理完啦' : '还没有人申请过'"
      :description="filter === 'pending' ? '新的开播申请会出现在这里' : '用户提交申请后，可以在这里查看和处理'"
      kao="٩(ˊᗜˋ*)و"
    />

    <ul v-else class="mt-4 grid grid-cols-1 gap-2.5">
      <li
        v-for="grant in visibleRequests"
        :key="grant.id"
        class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[20px] border-2 border-line bg-white px-4 py-3"
      >
        <div class="min-w-0 flex-[1_1_260px] break-words">
          <div class="flex flex-wrap items-center gap-2">
            <strong class="break-all">{{ grant.username }}</strong>
            <code class="rounded-full bg-pink-50 px-2 font-mono text-xs break-all text-pink-ink">{{
              grant.roomId
            }}</code>
            <UiBadge :tone="GRANT_TONES[grant.effectiveStatus]">{{ GRANT_LABELS[grant.effectiveStatus] }}</UiBadge>
          </div>
          <p class="mt-1.5 text-sm leading-relaxed">{{ grant.reason || '未填写申请说明' }}</p>
          <p class="mt-1 text-xs text-muted">
            申请于 {{ formatDateTime(grant.requestedAt, '—') }}
            <template v-if="grantSummary(grant)"> · {{ grantSummary(grant) }}</template>
            <template v-if="grant.note"> · 备注：{{ grant.note }}</template>
          </p>
        </div>
        <UiButton
          size="sm"
          :variant="grant.effectiveStatus === 'pending' ? 'candy' : 'ghost'"
          class="ml-auto"
          @click="openReview(grant)"
        >
          {{ grant.effectiveStatus === 'pending' ? '处理申请' : '调整授权' }}
        </UiButton>
      </li>
    </ul>

    <footer v-if="visibleRequests.length" class="mt-4 text-xs text-muted">
      共 {{ visibleRequests.length }} 条记录
    </footer>

    <ReviewDialog v-model:open="dialogOpen" :grant="selected" :submit="moderation.review" />
  </UiCard>
</template>
