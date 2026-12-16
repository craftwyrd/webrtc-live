<script setup>
import { ref, watch } from 'vue'
import { Check, Copy, Download, ExternalLink, Trash2 } from '@lucide/vue'
import { createOverlayToken, fetchOverlayTokens, revokeOverlayToken } from '@/api/publish'
import { useAppConfig } from '@/composables/useAppConfig'
import { useToast } from '@/composables/useToast'
import { copyText } from '@/lib/clipboard'
import { formatDateTime } from '@/lib/format'
import { buildOverlayLink } from '@/lib/overlayLink'
import UiButton from '@/components/ui/UiButton.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  /** 当前直播间授权：{ app, stream } */
  grant: { type: Object, required: true },
})

const STEP_DOT = 'grid size-6 flex-none place-items-center rounded-full bg-pink-100 text-xs font-bold text-pink-ink'

const config = useAppConfig()
const { toast } = useToast()
const label = ref('直播电脑')
const tokens = ref([])
const loading = ref(false)
const issuing = ref(false)
const error = ref('')
/** 刚签发的导入链接，含令牌原文，只在本次打开对话框期间显示 */
const link = ref('')
const copied = ref(false)
const revoking = ref(null)
const confirmTarget = ref(null)
let version = 0

watch(open, (isOpen) => {
  if (isOpen) load()
  else {
    version += 1
    link.value = ''
    copied.value = false
  }
})

async function load() {
  const current = ++version
  loading.value = true
  error.value = ''
  try {
    const result = await fetchOverlayTokens(props.grant.app, props.grant.stream)
    if (current === version) tokens.value = result.tokens || []
  } catch (reason) {
    if (current === version) error.value = reason.message
  } finally {
    if (current === version) loading.value = false
  }
}

async function issue() {
  if (issuing.value) return
  issuing.value = true
  error.value = ''
  try {
    const { app, stream } = props.grant
    const result = await createOverlayToken(app, stream, label.value.trim())
    link.value = buildOverlayLink({
      server: window.location.origin,
      app,
      stream,
      token: result.token,
      site: config.siteName,
    })
    copied.value = false
    await load()
  } catch (reason) {
    error.value = reason.message
  } finally {
    issuing.value = false
  }
}

async function copyLink() {
  try {
    await copyText(link.value)
    copied.value = true
    toast.success('导入链接已复制，粘贴到弹幕助手的设置里即可')
  } catch (reason) {
    toast.error(reason.message)
  }
}

async function revoke(token) {
  revoking.value = token.id
  try {
    await revokeOverlayToken(props.grant.app, props.grant.stream, token.id)
    tokens.value = tokens.value.filter((item) => item.id !== token.id)
    toast.success('已吊销，使用这个令牌的弹幕助手会断开')
  } catch (reason) {
    toast.error(reason.message)
  } finally {
    revoking.value = null
  }
}

const confirmOpen = ref(false)
function askRevoke(token) {
  confirmTarget.value = token
  confirmOpen.value = true
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    title="桌面弹幕助手"
    description="把弹幕、在线名单和语音连麦放到直播电脑的桌面上，私密房间也能用"
  >
    <ol class="grid gap-4 text-sm">
      <li class="flex gap-3">
        <span :class="STEP_DOT">1</span>
        <div class="grid min-w-0 flex-1 gap-2.5">
          <p class="leading-relaxed">
            在直播电脑上下载弹幕助手，<strong>先运行一次</strong>，它会自动注册导入链接。 推荐便携版
            <code class="font-mono text-xs">CraftWyrdOverlay.exe</code>，下载即用；也可以选安装版。
          </p>
          <div v-if="config.overlayDownloadUrl" class="flex flex-wrap items-center gap-2">
            <UiButton variant="soft" size="sm" :href="config.overlayDownloadUrl" target="_blank" rel="noopener">
              <Download class="size-4" aria-hidden="true" />下载弹幕助手
            </UiButton>
            <span class="text-xs text-muted">Windows 10/11 · 约 7MB</span>
          </div>
        </div>
      </li>
      <li class="flex gap-3">
        <span :class="STEP_DOT">2</span>
        <div class="grid min-w-0 flex-1 gap-3">
          <p class="leading-relaxed">生成一个专属令牌，点击“打开弹幕助手”就会自动填好服务器、房间和令牌。</p>
          <form v-if="!link" class="flex flex-wrap items-end gap-2" @submit.prevent="issue">
            <UiField v-slot="{ id }" label="备注（区分不同电脑）" class="min-w-[180px] flex-1">
              <input :id="id" v-model="label" class="field-input" maxlength="32" autocomplete="off" />
            </UiField>
            <UiButton variant="candy" type="submit" :loading="issuing">生成导入链接</UiButton>
          </form>
          <div v-else class="grid gap-2.5 rounded-2xl t-mint p-4">
            <div class="flex flex-wrap gap-2">
              <UiButton variant="candy" :href="link">
                <ExternalLink class="size-4" aria-hidden="true" />打开弹幕助手
              </UiButton>
              <UiButton variant="ghost" @click="copyLink">
                <component :is="copied ? Check : Copy" class="size-4" aria-hidden="true" />
                {{ copied ? '已复制' : '复制导入链接' }}
              </UiButton>
            </div>
            <p class="text-xs leading-relaxed">
              没有反应？把链接复制下来，在弹幕助手的设置里粘贴到“导入链接”再点导入。
              链接里含有令牌，关闭窗口后不会再显示，请不要发给别人。
            </p>
          </div>
        </div>
      </li>
    </ol>

    <section class="mt-6">
      <h3 class="text-sm font-bold">已连接的电脑</h3>
      <p v-if="loading && !tokens.length" class="mt-2 text-xs text-muted" role="status">正在读取…</p>
      <p v-else-if="!tokens.length" class="mt-2 text-xs text-muted">还没有生成过令牌</p>
      <ul v-else class="mt-2 grid gap-1.5">
        <li v-for="token in tokens" :key="token.id" class="flex items-center gap-3 rounded-2xl bg-pink-50 px-4 py-2">
          <span class="min-w-0 flex-1">
            <strong class="block truncate text-sm">{{ token.label || '未命名' }}</strong>
            <span class="text-xs text-muted">{{ formatDateTime(token.createdAt) }} 生成</span>
          </span>
          <UiButton
            variant="plain"
            size="sm"
            icon
            :aria-label="`吊销 ${token.label || '未命名'}`"
            :loading="revoking === token.id"
            @click="askRevoke(token)"
          >
            <Trash2 class="size-4" aria-hidden="true" />
          </UiButton>
        </li>
      </ul>
      <p class="mt-2 text-xs text-muted">每个房间最多保留 5 个，超出时最早的一个自动失效。</p>
    </section>

    <p v-if="error" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>

    <template #footer>
      <UiButton variant="ghost" @click="open = false">完成</UiButton>
    </template>
  </UiDialog>
  <UiConfirm
    v-model:open="confirmOpen"
    title="吊销这个令牌？"
    description="使用它的弹幕助手会立刻断开，需要重新导入。"
    confirm-text="吊销"
    danger
    @confirm="revoke(confirmTarget)"
  />
</template>
