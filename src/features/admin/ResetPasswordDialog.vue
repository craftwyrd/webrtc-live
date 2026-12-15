<script setup>
import { ref, watch } from 'vue'
import { Eye, EyeOff } from '@lucide/vue'
import { PASSWORD_HINT, passwordError } from '@/lib/password'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  user: { type: Object, default: null },
  /** (user, { password }) => Promise */
  submit: { type: Function, required: true },
})

const password = ref('')
const visible = ref(false)
const saving = ref(false)
const error = ref('')

watch(open, (isOpen) => {
  if (!isOpen) return
  password.value = ''
  visible.value = false
  error.value = ''
})

async function save() {
  if (saving.value) return
  error.value = passwordError(password.value)
  if (error.value) return
  saving.value = true
  try {
    await props.submit(props.user, { password: password.value })
    open.value = false
  } catch (reason) {
    error.value = reason.message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    size="sm"
    :title="`重置 ${user?.username || ''} 的密码`"
    description="保存后该账户的登录会话会全部失效，需要用新密码重新登录。"
    :persistent="saving"
  >
    <form id="reset-password-form" @submit.prevent="save">
      <UiField v-slot="{ id, describedby }" label="新密码" :hint="PASSWORD_HINT" :error="error">
        <div class="relative">
          <input
            :id="id"
            v-model="password"
            :aria-describedby="describedby"
            :type="visible ? 'text' : 'password'"
            class="field-input pr-12"
            autocomplete="new-password"
            minlength="8"
            maxlength="128"
            required
          />
          <UiButton
            icon
            size="sm"
            variant="plain"
            class="absolute top-1/2 right-1.5 -translate-y-1/2"
            :aria-label="visible ? '隐藏密码' : '显示密码'"
            :aria-pressed="visible"
            @click="visible = !visible"
          >
            <EyeOff v-if="visible" class="size-4" aria-hidden="true" />
            <Eye v-else class="size-4" aria-hidden="true" />
          </UiButton>
        </div>
      </UiField>
    </form>
    <template #footer>
      <UiButton variant="ghost" :disabled="saving" @click="open = false">取消</UiButton>
      <UiButton variant="candy" type="submit" form="reset-password-form" :loading="saving">保存新密码</UiButton>
    </template>
  </UiDialog>
</template>
