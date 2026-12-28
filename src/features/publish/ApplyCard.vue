<script setup>
import { computed, ref } from 'vue'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import { GRANT_LABELS, GRANT_TONES } from '@/lib/format'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiField from '@/components/ui/UiField.vue'
import { usePublishSession } from './usePublishSession'

const { grants } = usePublishSession()
const { user } = useAuth()
const { toast } = useToast()
const reason = ref('')
const reapplying = ref(false)
const error = ref('')

const STATUS_HINTS = {
  pending: '申请已经提交，正在等待管理员审核，批准后这里会自动更新。',
  rejected: '这次申请没有通过，可以补充说明后重新申请。',
  suspended: '直播间被管理员暂停了，可以重新提交申请。',
  expired: '授权已经到期，可以重新提交申请。',
}

const latest = grants.latest
/** 不显示申请人自己写的申请说明，否则看起来像是管理员给的理由 */
const hint = computed(() => {
  if (!latest.value) return '管理员批准后就能开播啦。浏览器直接推流，也支持 OBS。'
  const { effectiveStatus, note } = latest.value
  return `${STATUS_HINTS[effectiveStatus] || ''}${note ? `管理员留言：${note}` : ''}`
})
const canApply = computed(
  () => grants.loaded.value && !grants.hasOpenRequest.value && (!grants.grants.value.length || reapplying.value),
)

function startReapply() {
  reason.value = latest.value?.reason || ''
  reapplying.value = true
}

async function submit() {
  error.value = ''
  try {
    await grants.apply(reason.value)
    reason.value = ''
    reapplying.value = false
    toast.success('申请已提交，管理员批准后就能开播啦')
  } catch (failure) {
    error.value = failure.message
  }
}
</script>

<template>
  <UiCard stitch tape="pink" class="px-[26px] pt-8 pb-7">
    <p v-if="!grants.loaded.value" class="py-6 text-center text-sm text-muted" role="status">正在读取直播间权限…</p>

    <template v-else>
      <div class="flex flex-wrap items-center gap-3">
        <h1 class="sticker-text text-[28px]">{{ latest ? '我的直播间' : '申请一个直播间吧' }}</h1>
        <UiBadge v-if="latest" :tone="GRANT_TONES[latest.effectiveStatus] || 'pink'">
          {{ GRANT_LABELS[latest.effectiveStatus] }}
        </UiBadge>
      </div>
      <p class="mt-2 text-sm leading-relaxed text-muted">{{ hint }}</p>
      <p v-if="grants.error.value" class="mt-3 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">
        {{ grants.error.value }}
      </p>

      <UiButton v-if="latest && !grants.hasOpenRequest.value && !reapplying" class="mt-4" @click="startReapply">
        重新申请
      </UiButton>

      <form v-if="canApply" class="mt-5 grid gap-4 sm:grid-cols-[220px_1fr]" @submit.prevent="submit">
        <div class="rounded-2xl bg-pink-50 px-4 py-3">
          <p class="text-xs text-muted">你的专属房间</p>
          <p class="mt-1 font-mono text-sm font-bold text-pink-ink">live/{{ user?.username }}</p>
          <p class="mt-1 text-[11px] text-faint">房间地址和登录账号绑定</p>
        </div>
        <UiField v-slot="{ id }" label="申请说明" :error="error">
          <div class="flex gap-2">
            <input
              :id="id"
              v-model.trim="reason"
              class="field-input"
              required
              maxlength="500"
              placeholder="准备直播什么内容呢？"
            />
            <UiButton type="submit" variant="candy" class="flex-none" :loading="grants.submitting.value"
              >提交申请</UiButton
            >
          </div>
        </UiField>
      </form>
    </template>
  </UiCard>
</template>
