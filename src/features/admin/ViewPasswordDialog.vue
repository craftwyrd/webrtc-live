<script setup>
import { ref, watch } from 'vue'
import { Copy, Eye, EyeOff } from '@lucide/vue'
import { fetchUserPassword } from '@/api/admin'
import { useToast } from '@/composables/useToast'
import { copyText } from '@/lib/clipboard'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  user: { type: Object, default: null },
})

const { toast } = useToast()
const password = ref('')
const visible = ref(true)
const loading = ref(false)
const error = ref('')
let version = 0

watch(open, (isOpen) => {
  // 关闭后立即清掉，不在页面里留存密码
  password.value = ''
  error.value = ''
  version += 1
  if (isOpen) load()
})

async function load() {
  const current = version
  loading.value = true
  try {
    const value = await fetchUserPassword(props.user.id)
    if (current === version) password.value = value
  } catch (reason) {
    if (current === version) error.value = reason.message
  } finally {
    if (current === version) loading.value = false
  }
}

async function copy() {
  try {
    await copyText(password.value)
    toast.success('密码已复制')
  } catch (reason) {
    toast.error(reason.message)
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    size="sm"
    :title="`${user?.username || ''} 的密码`"
    description="每次查看都会记录在审计日志里。"
  >
    <p v-if="loading" class="py-6 text-center text-sm text-muted" role="status">正在读取…</p>
    <div v-else-if="error" class="grid justify-items-center gap-3 py-4">
      <p class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
      <UiButton size="sm" @click="load">重试</UiButton>
    </div>
    <div v-else class="flex items-center gap-2 rounded-2xl bg-pink-50 py-2 pr-2 pl-4">
      <code class="min-w-0 flex-1 font-mono text-base break-all text-ink" aria-label="密码">
        {{ visible ? password : '•'.repeat(Math.min(password.length, 16)) }}
      </code>
      <UiButton
        icon
        size="sm"
        variant="plain"
        :aria-label="visible ? '隐藏密码' : '显示密码'"
        :aria-pressed="visible"
        @click="visible = !visible"
      >
        <EyeOff v-if="visible" class="size-4" aria-hidden="true" />
        <Eye v-else class="size-4" aria-hidden="true" />
      </UiButton>
      <UiButton icon size="sm" variant="soft" aria-label="复制密码" @click="copy">
        <Copy class="size-4" aria-hidden="true" />
      </UiButton>
    </div>
    <template #footer>
      <UiButton variant="ghost" @click="open = false">关闭</UiButton>
    </template>
  </UiDialog>
</template>
