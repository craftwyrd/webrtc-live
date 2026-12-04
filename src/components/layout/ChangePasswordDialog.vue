<script setup>
import { reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Eye, EyeOff, ShieldCheck } from '@lucide/vue'
import { changePassword, useAuth } from '@/composables/useAuth'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'

const open = defineModel('open', { type: Boolean, default: false })

const PASSWORD_MIN = 8
const PASSWORD_MAX = 128
const FIELDS = [
  { key: 'currentPassword', label: '当前密码', autocomplete: 'current-password', placeholder: '正在使用的密码' },
  {
    key: 'newPassword',
    label: '新密码',
    autocomplete: 'new-password',
    placeholder: `${PASSWORD_MIN}–${PASSWORD_MAX} 个字符`,
  },
  { key: 'confirmation', label: '确认新密码', autocomplete: 'new-password', placeholder: '再输入一次新密码' },
]

const route = useRoute()
const router = useRouter()
const { user } = useAuth()
const values = reactive({ currentPassword: '', newPassword: '', confirmation: '' })
const errors = reactive({})
const visible = reactive({})
const busy = ref(false)
const error = ref('')

watch(open, (isOpen) => {
  if (isOpen) return
  for (const key of Object.keys(values)) values[key] = ''
  for (const key of Object.keys(errors)) delete errors[key]
  error.value = ''
})

function validate() {
  for (const key of Object.keys(errors)) delete errors[key]
  if (!values.currentPassword || values.currentPassword.length > PASSWORD_MAX) errors.currentPassword = '请填写当前密码'
  if (values.newPassword.length < PASSWORD_MIN || values.newPassword.length > PASSWORD_MAX) {
    errors.newPassword = `新密码需要 ${PASSWORD_MIN}–${PASSWORD_MAX} 个字符`
  } else if (values.newPassword === values.currentPassword) {
    errors.newPassword = '新密码要和当前密码不一样哦'
  }
  if (values.confirmation !== values.newPassword) errors.confirmation = '两次输入的新密码不一致'
  return Object.keys(errors).length === 0
}

async function submit() {
  if (busy.value) return
  error.value = ''
  if (!validate()) return
  busy.value = true
  const next = route.fullPath
  try {
    const result = await changePassword(values.currentPassword, values.newPassword)
    open.value = false
    await router.replace({
      path: '/login',
      query: { next, passwordChanged: '1', ...(result.cleanupPending ? { cleanupPending: '1' } : {}) },
    })
  } catch (reason) {
    error.value = reason.message || '修改失败，请稍后重试'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    title="修改密码"
    :description="`为 ${user?.username || ''} 设置新的登录密码`"
    size="sm"
    :persistent="busy"
  >
    <form id="change-password-form" class="grid gap-4" novalidate @submit.prevent="submit">
      <input type="text" name="username" :value="user?.username" autocomplete="username" hidden readonly />
      <UiField
        v-for="field in FIELDS"
        :key="field.key"
        v-slot="{ id, describedby, invalid }"
        :label="field.label"
        :error="errors[field.key]"
      >
        <div class="relative">
          <input
            :id="id"
            v-model="values[field.key]"
            :type="visible[field.key] ? 'text' : 'password'"
            :autocomplete="field.autocomplete"
            :placeholder="field.placeholder"
            :maxlength="PASSWORD_MAX"
            :disabled="busy"
            :aria-invalid="invalid"
            :aria-describedby="describedby"
            class="field-input pr-12"
            @input="delete errors[field.key]"
          />
          <button
            type="button"
            class="absolute inset-y-0 right-1 grid w-10 place-items-center rounded-full text-faint hover:text-pink-ink"
            :aria-label="`${visible[field.key] ? '隐藏' : '显示'}${field.label}`"
            :aria-pressed="Boolean(visible[field.key])"
            @click="visible[field.key] = !visible[field.key]"
          >
            <EyeOff v-if="visible[field.key]" class="size-[18px]" aria-hidden="true" />
            <Eye v-else class="size-[18px]" aria-hidden="true" />
          </button>
        </div>
      </UiField>
      <p class="flex gap-2 rounded-2xl t-lilac p-3 text-xs leading-relaxed">
        <ShieldCheck class="mt-0.5 size-4 flex-none" aria-hidden="true" />
        修改后所有设备都需要重新登录，正在进行的直播会中断，开播前请重新获取推流凭据。
      </p>
      <p v-if="error" class="rounded-2xl t-danger px-3 py-2 text-sm" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="busy" @click="open = false">取消</UiButton>
      <UiButton variant="candy" type="submit" form="change-password-form" :loading="busy">
        {{ busy ? '正在保存…' : '保存新密码' }}
      </UiButton>
    </template>
  </UiDialog>
</template>
