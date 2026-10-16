<script setup>
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, useId } from 'vue'
import { ArrowRight, Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck, X } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { changePassword, useAuth } from '../composables/useAuth'

const emit = defineEmits(['close'])
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const id = useId()
const dialog = ref(null)
const form = ref(null)
const errorMessage = ref(null)
const values = reactive({ currentPassword: '', newPassword: '', confirmation: '' })
const fields = [
  { key: 'currentPassword', label: '当前密码', autocomplete: 'current-password', placeholder: '输入正在使用的密码' },
  { key: 'newPassword', label: '新密码', autocomplete: 'new-password', placeholder: '设置 8–128 个字符的新密码' },
  { key: 'confirmation', label: '确认新密码', autocomplete: 'new-password', placeholder: '再次输入新密码' },
]
const errors = reactive({})
const visible = reactive({})
const busy = ref(false)
const error = ref('')

function close() {
  if (busy.value) return
  dialog.value?.close()
  emit('close')
}

function clearFieldError(key) {
  delete errors[key]
  error.value = ''
}

function trapFocus(event) {
  if (event.key !== 'Tab') return
  const controls = [...dialog.value.querySelectorAll('button:not(:disabled), input:not(:disabled):not([hidden])')]
  const first = controls[0]
  const last = controls.at(-1)
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}

async function submit() {
  if (busy.value) return
  error.value = ''
  for (const key of Object.keys(errors)) delete errors[key]
  if (!values.currentPassword || values.currentPassword.length > 128) errors.currentPassword = '请填写当前密码'
  if (values.newPassword.length < 8 || values.newPassword.length > 128) errors.newPassword = '新密码须为 8–128 个字符'
  else if (values.newPassword === values.currentPassword) errors.newPassword = '请使用与当前密码不同的新密码'
  if (!values.confirmation || values.confirmation !== values.newPassword) errors.confirmation = '两次输入的新密码不一致'
  if (Object.keys(errors).length) {
    await nextTick()
    form.value?.elements.namedItem(Object.keys(errors)[0])?.focus()
    return
  }
  busy.value = true
  const next = route.fullPath
  try {
    const result = await changePassword(values.currentPassword, values.newPassword)
    dialog.value?.close()
    await router.replace({ path: '/login', query: { next, passwordChanged: '1', ...(result.cleanupPending ? { cleanupPending: '1' } : {}) } })
  } catch (reason) {
    error.value = reason.message || '修改失败，请稍后重试'
    await nextTick()
    errorMessage.value?.focus()
  } finally { busy.value = false }
}

onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => {
  dialog.value?.close()
  for (const key of Object.keys(values)) values[key] = ''
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="password-dialog" :aria-labelledby="`${id}-title`" :aria-describedby="`${id}-description`" @cancel.prevent="close" @keydown="trapFocus" @click="($event.target === dialog) && close()">
      <div class="password-dialog-surface">
        <header class="password-dialog-header"><span class="password-dialog-icon"><KeyRound :size="23" aria-hidden="true" /></span><button type="button" class="password-icon-button" aria-label="关闭修改密码" :disabled="busy" @click="close"><X :size="20" aria-hidden="true" /></button></header>
        <h2 :id="`${id}-title`">修改密码</h2>
        <p :id="`${id}-description`" class="password-dialog-description">为 <strong>{{ auth.user?.username }}</strong> 设置新的登录密码。</p>
        <form ref="form" novalidate :aria-busy="busy" @submit.prevent="submit">
          <input type="text" name="username" :value="auth.user?.username" autocomplete="username" hidden readonly>
          <div v-for="field in fields" :key="field.key" class="password-dialog-field">
            <label :for="`${id}-${field.key}`">{{ field.label }}</label>
            <div class="password-dialog-input" :class="{ invalid: errors[field.key] }">
              <input :id="`${id}-${field.key}`" v-model="values[field.key]" :name="field.key" :type="visible[field.key] ? 'text' : 'password'" :autocomplete="field.autocomplete" :placeholder="field.placeholder" :autofocus="field.key === 'currentPassword'" :minlength="field.key === 'currentPassword' ? undefined : 8" maxlength="128" required :disabled="busy" :aria-invalid="Boolean(errors[field.key])" :aria-describedby="errors[field.key] ? `${id}-${field.key}-error` : undefined" @input="clearFieldError(field.key)">
              <button type="button" class="password-icon-button" :aria-label="`${visible[field.key] ? '隐藏' : '显示'}${field.label}`" :aria-pressed="Boolean(visible[field.key])" :disabled="busy" @click="visible[field.key] = !visible[field.key]"><EyeOff v-if="visible[field.key]" :size="18" aria-hidden="true" /><Eye v-else :size="18" aria-hidden="true" /></button>
            </div>
            <p v-if="errors[field.key]" :id="`${id}-${field.key}-error`" class="password-field-error">{{ errors[field.key] }}</p>
          </div>
          <p class="password-dialog-note"><ShieldCheck :size="17" aria-hidden="true" /><span>修改后需重新登录所有设备。正在进行的直播会中断，开播前请重新获取推流凭证。</span></p>
          <p v-if="error" ref="errorMessage" class="password-submit-error" role="alert" tabindex="-1">{{ error }}</p>
          <footer class="password-dialog-actions"><button type="button" class="password-cancel" :disabled="busy" @click="close">取消</button><button type="submit" class="password-save" :disabled="busy"><LoaderCircle v-if="busy" :size="17" class="password-spinner" aria-hidden="true" />{{ busy ? '正在保存…' : '保存新密码' }}<ArrowRight v-if="!busy" :size="17" aria-hidden="true" /></button></footer>
        </form>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.password-dialog { --password-ink: #21372e; --password-muted: #63746a; --password-accent: #176d53; --password-line: #d2ddd5; --password-error: #a33f32; width: min(460px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); padding: 0; border: 1px solid #dce5dc; border-radius: 20px; background: #fcfdfb; color: var(--password-ink); font-family: "Segoe UI Variable", "Microsoft YaHei UI", sans-serif; box-shadow: 0 24px 100px #11281f40; overflow: auto; overscroll-behavior: contain; }
.password-dialog::backdrop { background: #10231db3; backdrop-filter: blur(4px); }
.password-dialog[open] { animation: password-enter 180ms ease-out; }
.password-dialog-surface { padding: 28px; }
.password-dialog-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
.password-dialog-icon { display: grid; place-items: center; width: 48px; height: 48px; border: 1px solid #cfe1d4; border-radius: 14px; background: #eaf3ec; color: var(--password-accent); }
.password-dialog h2 { margin: 0; font-size: 25px; font-weight: 650; letter-spacing: -.7px; }
.password-dialog-description { margin: 10px 0 26px; color: var(--password-muted); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
.password-dialog-description strong { color: var(--password-ink); font-weight: 600; }
.password-dialog-field { margin-bottom: 18px; }
.password-dialog-field label { display: block; margin-bottom: 8px; font-size: 13px; font-weight: 600; }
.password-dialog-input { display: flex; align-items: center; min-height: 46px; border: 1px solid var(--password-line); border-radius: 9px; background: #fff; transition: border-color 150ms, box-shadow 150ms; }
.password-dialog-input:focus-within { border-color: var(--password-accent); box-shadow: 0 0 0 3px #176d5314; }
.password-dialog-input.invalid { border-color: var(--password-error); }
.password-dialog-input input { width: 100%; min-width: 0; min-height: 46px; padding: 11px 0 11px 13px; border: 0; border-radius: 9px; background: transparent; color: var(--password-ink); font-size: 16px; }
.password-dialog-input input:focus-visible { outline: none; }
.password-dialog-input input::placeholder { color: #77867d; font-size: 13px; }
.password-icon-button { display: grid; place-items: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--password-muted); cursor: pointer; }
.password-icon-button:hover { background: #edf3ee; color: var(--password-accent); }
.password-dialog-note { display: flex; align-items: flex-start; gap: 9px; margin: 22px 0; padding: 12px; border: 1px solid #e0e8df; border-radius: 9px; background: #f0f5ef; color: #526657; font-size: 12px; line-height: 1.8; }
.password-dialog-note svg { flex-shrink: 0; margin-top: 2px; }
.password-field-error, .password-submit-error { color: var(--password-error); font-size: 12px; line-height: 1.6; }
.password-field-error { margin: 7px 0 0; }
.password-submit-error { padding: 10px 12px; border-radius: 8px; background: #fbefeb; }
.password-dialog-actions { display: flex; justify-content: flex-end; gap: 10px; padding-top: 3px; }
.password-dialog-actions button { display: inline-flex; justify-content: center; align-items: center; gap: 9px; min-height: 44px; padding: 11px 18px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer; transition: background 150ms; }
.password-cancel { border: 1px solid var(--password-line); background: #fff; color: var(--password-muted); }
.password-cancel:hover { background: #edf3ee; }
.password-save { border: 1px solid var(--password-accent); background: var(--password-accent); color: #fff; }
.password-save:hover { background: #10573f; }
.password-dialog button { touch-action: manipulation; }
.password-dialog :focus-visible { outline: 2px solid var(--password-accent); outline-offset: 3px; }
.password-dialog button:disabled { opacity: .55; cursor: wait; }
:global(body:has(.password-dialog[open])) { overflow: hidden; }
.password-spinner { animation: password-spin 900ms linear infinite; }
@keyframes password-enter { from { opacity: 0; transform: translateY(8px) scale(.99); } to { opacity: 1; transform: none; } }
@keyframes password-spin { to { transform: rotate(360deg); } }
@media (max-width: 480px) { .password-dialog-surface { padding: 22px; } .password-dialog h2 { font-size: 23px; } .password-dialog-actions .password-save { flex: 1; } }
@media (prefers-reduced-motion: reduce) { .password-dialog[open], .password-spinner { animation: none; } .password-dialog * { transition: none; } }
</style>
