<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useToast } from '@/composables/useToast'
import { formatDateTime, GRANT_LABELS, GRANT_TONES } from '@/lib/format'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'

const MODES = [
  { value: 'temporary', label: '临时授权' },
  { value: 'permanent', label: '长期授权' },
]
const HOUR_PRESETS = [2, 24, 72, 168]

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  grant: { type: Object, default: null },
  /** (id, { decision, mode, hours, note }) => Promise */
  submit: { type: Function, required: true },
})

const { toast } = useToast()
const form = reactive({ mode: 'temporary', hours: 24, note: '' })
const busy = ref('')
const error = ref('')

const approved = computed(() => props.grant?.effectiveStatus === 'approved')
const hoursValid = computed(() => Number.isInteger(form.hours) && form.hours >= 1 && form.hours <= 720)

watch(open, (isOpen) => {
  if (!isOpen || !props.grant) return
  Object.assign(form, { mode: props.grant.mode || 'temporary', hours: 24, note: props.grant.note || '' })
  error.value = ''
})

const MESSAGES = {
  approved: '授权已生效，主播可以开播啦',
  rejected: '已拒绝申请',
  suspended: '授权已撤销，正在进行的直播已断开',
}

async function decide(decision) {
  if (busy.value) return
  if (decision === 'approved' && form.mode === 'temporary' && !hoursValid.value) {
    error.value = '临时授权需设置 1–720 小时'
    return
  }
  busy.value = decision
  error.value = ''
  try {
    await props.submit(props.grant.id, {
      decision,
      mode: form.mode,
      hours: form.hours,
      note: form.note.trim(),
    })
    open.value = false
    toast.success(MESSAGES[decision])
  } catch (reason) {
    error.value = reason.message
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    :title="approved ? '调整授权' : '处理开播申请'"
    :description="grant ? `${grant.username} · ${grant.roomId}` : ''"
    :persistent="Boolean(busy)"
  >
    <div v-if="grant" class="grid gap-4">
      <div class="rounded-2xl bg-pink-50 px-4 py-3 text-sm">
        <div class="flex flex-wrap items-center gap-2">
          <UiBadge :tone="GRANT_TONES[grant.effectiveStatus]">{{ GRANT_LABELS[grant.effectiveStatus] }}</UiBadge>
          <span class="text-xs text-muted">申请于 {{ formatDateTime(grant.requestedAt, '—') }}</span>
        </div>
        <p class="mt-2 leading-relaxed">{{ grant.reason || '未填写申请说明' }}</p>
      </div>

      <form id="review-form" class="grid gap-4" @submit.prevent="decide('approved')">
        <div>
          <p class="mb-2 text-[13px] font-medium text-muted">授权方式</p>
          <UiSegmented v-model="form.mode" :options="MODES" label="授权方式" />
          <p class="mt-1.5 text-xs text-muted">
            {{ form.mode === 'temporary' ? '到期后自动下播并收回权限。' : '长期有效，房间会常驻在直播大厅。' }}
          </p>
        </div>

        <UiField
          v-if="form.mode === 'temporary'"
          v-slot="{ id, describedby }"
          label="有效时长（小时）"
          hint="1–720 小时"
        >
          <div class="flex flex-wrap items-center gap-2">
            <input
              :id="id"
              v-model.number="form.hours"
              :aria-describedby="describedby"
              class="field-input w-28"
              type="number"
              min="1"
              max="720"
              step="1"
              required
            />
            <button
              v-for="hours in HOUR_PRESETS"
              :key="hours"
              type="button"
              class="option-card min-h-9 px-3 text-xs"
              :aria-pressed="form.hours === hours"
              @click="form.hours = hours"
            >
              {{ hours % 24 ? `${hours} 小时` : `${hours / 24} 天` }}
            </button>
          </div>
        </UiField>

        <UiField v-slot="{ id }" label="审批备注" hint="会展示给申请人，可写拒绝原因或直播要求">
          <input :id="id" v-model="form.note" class="field-input" maxlength="500" placeholder="选填" />
        </UiField>

        <p v-if="error" class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
      </form>
    </div>

    <template #footer>
      <UiButton
        v-if="approved"
        variant="danger"
        class="mr-auto"
        :loading="busy === 'suspended'"
        :disabled="Boolean(busy)"
        @click="decide('suspended')"
      >
        撤销并下播
      </UiButton>
      <UiButton
        v-else
        variant="ghost"
        class="mr-auto"
        :loading="busy === 'rejected'"
        :disabled="Boolean(busy)"
        @click="decide('rejected')"
      >
        拒绝申请
      </UiButton>
      <UiButton variant="plain" :disabled="Boolean(busy)" @click="open = false">取消</UiButton>
      <UiButton
        variant="candy"
        type="submit"
        form="review-form"
        :loading="busy === 'approved'"
        :disabled="Boolean(busy)"
      >
        {{ approved ? '保存授权' : '批准开播' }}
      </UiButton>
    </template>
  </UiDialog>
</template>
