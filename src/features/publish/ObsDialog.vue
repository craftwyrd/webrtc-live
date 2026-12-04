<script setup>
import { computed, ref, watch } from 'vue'
import { Check, Copy, Eye, EyeOff, RefreshCw } from '@lucide/vue'
import { createPublishCredentials } from '@/api/publish'
import { useAppConfig } from '@/composables/useAppConfig'
import { useNatMap } from '@/composables/useNatMap'
import { useToast } from '@/composables/useToast'
import { copyText } from '@/lib/clipboard'
import { formatDateTime } from '@/lib/format'
import { buildWhipUrl } from '@/lib/publish'
import UiButton from '@/components/ui/UiButton.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  /** 当前直播间授权：{ app, stream, roomId, mode, revision } */
  grant: { type: Object, required: true },
  isAdmin: { type: Boolean, default: false },
})

const config = useAppConfig()
const natmap = useNatMap()
const { toast } = useToast()
const line = ref('default')
const credentials = ref(null)
const loading = ref(false)
const error = ref('')
const showToken = ref(false)
const copied = ref('')
const confirmRotate = ref(false)
let version = 0

const lifetime = computed(() => {
  if (props.isAdmin) return '每个推流目标使用独立的固定令牌。'
  return props.grant.mode === 'permanent' ? '令牌有效期 30 天，到期后重新获取。' : '令牌有效期到本次临时授权结束。'
})

watch(open, (isOpen) => {
  if (isOpen) issue()
  else reset()
})
watch(line, () => open.value && issue())
watch(
  () => [props.grant.roomId, props.grant.revision],
  () => open.value && issue(),
)

function reset() {
  version += 1
  credentials.value = null
  loading.value = false
  error.value = ''
  showToken.value = false
  copied.value = ''
}

async function issue(rotate = false) {
  const current = ++version
  loading.value = true
  error.value = ''
  showToken.value = false
  copied.value = ''
  try {
    let eip
    if (line.value === 'ipv6') {
      if (!config.srs.ipv6Eip) throw new Error('IPv6 线路还没有配置')
      eip = config.srs.ipv6Eip
    } else {
      eip = (
        await natmap.refresh().catch(() => {
          throw new Error('默认媒体线路暂时不可用，请检查配置或选择 IPv6')
        })
      ).eip
    }
    if (current !== version) return
    const result = await createPublishCredentials({
      app: props.grant.app,
      stream: props.grant.stream,
      purpose: 'obs',
      rotate,
    })
    if (current !== version) return
    credentials.value = {
      ...result,
      url: buildWhipUrl({ app: props.grant.app, stream: props.grant.stream, eip }, true),
    }
    if (rotate) toast.success('令牌已重置，记得更新 OBS 里的 Bearer 令牌哦')
  } catch (reason) {
    if (current === version) error.value = reason.message
  } finally {
    if (current === version) loading.value = false
  }
}

async function copy(field) {
  const value = credentials.value?.[field]
  if (!value) return
  try {
    await copyText(value)
    copied.value = field
    toast.success(field === 'url' ? '服务器地址已复制' : '令牌已复制')
    window.setTimeout(() => {
      if (copied.value === field) copied.value = ''
    }, 2500)
  } catch {
    toast.error('自动复制不可用，请手动选中后按 Ctrl+C')
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    title="用 OBS 推流"
    description="在 OBS「设置 → 直播」里选择服务 WHIP，把下面的地址和令牌分别填进去"
    size="lg"
  >
    <div class="grid gap-4" :aria-busy="loading">
      <UiField v-if="config.srs.ipv6Eip" v-slot="{ id }" label="媒体线路">
        <select :id="id" v-model="line" class="field-input" :disabled="loading">
          <option value="default">默认线路（固定地址 / NATMap）</option>
          <option value="ipv6">IPv6 直连</option>
        </select>
      </UiField>

      <p v-if="loading" class="py-6 text-center text-sm text-muted" role="status">正在获取推流凭据…</p>
      <div v-else-if="error" class="grid justify-items-center gap-3 py-4">
        <p class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
        <UiButton size="sm" @click="issue()">重试</UiButton>
      </div>
      <template v-else-if="credentials">
        <UiField v-slot="{ id }" label="服务器">
          <div class="flex gap-2">
            <textarea
              :id="id"
              :value="credentials.url"
              readonly
              rows="2"
              class="field-input font-mono text-xs"
              spellcheck="false"
              @focus="$event.target.select()"
            />
            <UiButton class="flex-none self-start" @click="copy('url')">
              <Check v-if="copied === 'url'" class="size-4" aria-hidden="true" />
              <Copy v-else class="size-4" aria-hidden="true" />
              {{ copied === 'url' ? '已复制' : '复制' }}
            </UiButton>
          </div>
        </UiField>
        <UiField v-slot="{ id }" label="Bearer 令牌" hint="复制按钮会复制完整令牌，不用先显示出来；请不要分享给别人">
          <div class="flex gap-2">
            <div class="relative min-w-0 flex-1">
              <input
                :id="id"
                :value="credentials.token"
                :type="showToken ? 'text' : 'password'"
                readonly
                class="field-input pr-12 font-mono text-xs"
                autocomplete="off"
                spellcheck="false"
                @focus="$event.target.select()"
              />
              <button
                type="button"
                class="absolute inset-y-0 right-1 grid w-10 place-items-center rounded-full text-faint hover:text-pink-ink"
                :aria-label="showToken ? '隐藏令牌' : '显示令牌'"
                :aria-pressed="showToken"
                @click="showToken = !showToken"
              >
                <EyeOff v-if="showToken" class="size-[18px]" aria-hidden="true" />
                <Eye v-else class="size-[18px]" aria-hidden="true" />
              </button>
            </div>
            <UiButton class="flex-none" @click="copy('token')">
              <Check v-if="copied === 'token'" class="size-4" aria-hidden="true" />
              <Copy v-else class="size-4" aria-hidden="true" />
              {{ copied === 'token' ? '已复制' : '复制' }}
            </UiButton>
          </div>
        </UiField>
        <div class="rounded-2xl t-lilac px-4 py-3 text-xs leading-relaxed">
          <p class="font-bold">
            {{
              credentials.expiresAt
                ? `有效期到 ${formatDateTime(credentials.expiresAt)}`
                : '长期有效，手动重置前保持不变'
            }}
          </p>
          <p class="mt-1">{{ lifetime }}重新打开页面、切换线路或退出登录都不会更换令牌。</p>
        </div>
      </template>
    </div>

    <template #footer>
      <UiButton variant="plain" class="mr-auto" :disabled="loading || !credentials" @click="confirmRotate = true">
        <RefreshCw class="size-4" aria-hidden="true" />重置令牌
      </UiButton>
      <UiButton variant="ghost" @click="open = false">完成</UiButton>
    </template>
  </UiDialog>

  <UiConfirm
    v-model:open="confirmRotate"
    title="重置推流令牌？"
    description="重置后旧令牌就不能再开播了，需要更新 OBS 里的配置。正在进行的直播不会中断。"
    confirm-text="重置"
    danger
    @confirm="issue(true)"
  />
</template>
