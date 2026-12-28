<script setup>
import { nextTick, reactive, ref, watch } from 'vue'
import { Check } from '@lucide/vue'
import { useBackClose } from '@/composables/useBackClose'
import { VIEWER_NAME_MAX_LENGTH, VIEWER_NAME_MIN_LENGTH } from '@/composables/useWatchRoom'
import { useToast } from '@/composables/useToast'
import { colorTheme, ROOM_COLORS } from '@/lib/rooms'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'
import { useWatchContext } from './context'

const open = defineModel('open', { type: Boolean, default: false })
useBackClose(open, () => (open.value = false))

const { room } = useWatchContext()
const { toast } = useToast()
const draft = reactive({ name: '', color: 'pink' })
const form = ref(null)
const saving = ref(false)
const error = ref('')

watch(open, (isOpen) => {
  if (!isOpen) return
  draft.name = room.viewerProfile.name
  draft.color = room.viewerProfile.color
  error.value = ''
})

async function save() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    await room.updateProfile(draft.name, draft.color)
    open.value = false
    toast.success('昵称已保存')
  } catch (reason) {
    error.value = reason?.message || String(reason)
    if (open.value) {
      // 横着拿手机时弹窗很矮，提示可能在滚动区域外面
      await nextTick()
      form.value?.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' })
    } else {
      // 手机上保存期间按返回键会关掉弹窗，写在弹窗里就看不到了
      toast.error(error.value)
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    title="我的昵称与装扮"
    description="房间里的朋友靠这个认出你哦"
    size="sm"
    :persistent="saving"
  >
    <form id="profile-form" ref="form" class="grid gap-5" novalidate @submit.prevent="save">
      <div class="grid justify-items-center gap-2 pt-2">
        <UiAvatar :name="draft.name" :color="draft.color" :size="72" ears />
        <p class="font-display text-lg text-pink-ink">{{ draft.name || '…' }}</p>
      </div>
      <UiField
        v-slot="{ id, describedby, invalid }"
        label="昵称"
        :hint="`${VIEWER_NAME_MIN_LENGTH}–${VIEWER_NAME_MAX_LENGTH} 个字`"
        :error="error"
      >
        <input
          :id="id"
          v-model="draft.name"
          class="field-input"
          :maxlength="VIEWER_NAME_MAX_LENGTH"
          autocomplete="nickname"
          spellcheck="false"
          :aria-invalid="invalid"
          :aria-describedby="describedby"
          @input="error = ''"
        />
      </UiField>
      <fieldset>
        <legend class="mb-2 text-[13px] font-medium text-muted">头像颜色</legend>
        <div class="flex flex-wrap gap-2.5">
          <button
            v-for="option in ROOM_COLORS"
            :key="option.id"
            type="button"
            :class="[
              'grid size-10 place-items-center rounded-full border-2 border-white shadow-[0_0_0_2px_var(--color-line)] transition-transform hover:scale-110',
              colorTheme(option.id),
              draft.color === option.id && '!shadow-[0_0_0_3px_var(--color-pink-400)]',
            ]"
            :aria-label="option.label"
            :aria-pressed="draft.color === option.id"
            :title="option.label"
            @click="draft.color = option.id"
          >
            <Check v-if="draft.color === option.id" class="size-4" aria-hidden="true" />
          </button>
        </div>
      </fieldset>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="saving" @click="open = false">取消</UiButton>
      <UiButton variant="candy" type="submit" form="profile-form" :loading="saving">保存 ♡</UiButton>
    </template>
  </UiDialog>
</template>
