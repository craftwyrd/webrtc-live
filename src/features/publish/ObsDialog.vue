<script setup>
import { computed, ref, watch } from 'vue'
import { Check, Copy, Eye, EyeOff, MonitorUp, RefreshCw } from '@lucide/vue'
import { createPublishCredentials } from '@/api/publish'
import { useAppConfig } from '@/composables/useAppConfig'
import { useNatMap } from '@/composables/useNatMap'
import { useToast } from '@/composables/useToast'
import { copyText } from '@/lib/clipboard'
import { formatDateTime } from '@/lib/format'
import { configureObsWhip, DEFAULT_OBS_PORT } from '@/lib/obsWebsocket'
import { buildWhipUrl } from '@/lib/publish'
import { CODEC_OPTIONS } from '@/lib/whepUrl'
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
/** 与 OBS「输出 → 编码器」保持一致，SRS 按这个参数协商视频编码 */
const codec = ref('h264')
const obsCodecs = CODEC_OPTIONS.filter((option) => option.value)
const credentials = ref(null)
const loading = ref(false)
const error = ref('')
const showToken = ref(false)
const copied = ref('')
const confirmRotate = ref(false)
// 一键写入 OBS：只记住端口，密码不保存
const OBS_PORT_STORAGE_KEY = 'craftwyrd-live.obs-websocket-port'
const obsPort = ref(readStoredPort())
const obsPassword = ref('')
const writing = ref(false)
const writeError = ref('')
let version = 0

const pushUrl = computed(() => {
  const current = credentials.value
  return current
    ? buildWhipUrl({ app: props.grant.app, stream: props.grant.stream, eip: current.eip, codec: codec.value }, true)
    : ''
})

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

function readStoredPort() {
  try {
    return Number(window.localStorage.getItem(OBS_PORT_STORAGE_KEY)) || DEFAULT_OBS_PORT
  } catch {
    return DEFAULT_OBS_PORT
  }
}

async function writeToObs() {
  const port = Number(obsPort.value)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    writeError.value = '端口需为 1–65535 的整数'
    return
  }
  if (!credentials.value || writing.value) return
  writing.value = true
  writeError.value = ''
  try {
    const result = await configureObsWhip({
      port,
      password: obsPassword.value,
      server: pushUrl.value,
      token: credentials.value.token,
    })
    try {
      window.localStorage.setItem(OBS_PORT_STORAGE_KEY, String(port))
    } catch {
      // 无法保存端口不影响写入
    }
    toast.success(`已写入 OBS ${result.obsVersion}，在 OBS 里点「开始直播」就能开播啦`)
  } catch (reason) {
    writeError.value = reason.message
  } finally {
    writing.value = false
  }
}

function reset() {
  version += 1
  obsPassword.value = ''
  writeError.value = ''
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
    credentials.value = { ...result, eip }
    if (rotate) toast.success('令牌已重置，记得更新 OBS 里的 Bearer 令牌哦')
  } catch (reason) {
    if (current === version) error.value = reason.message
  } finally {
    if (current === version) loading.value = false
  }
}

async function copy(field) {
  const value = field === 'url' ? pushUrl.value : credentials.value?.[field]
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

      <UiField
        v-slot="{ id }"
        label="视频编码"
        hint="需与 OBS「设置 → 输出 → 视频编码器」一致；HEVC 需要较新的 OBS，且部分观众的浏览器可能无法播放"
      >
        <select :id="id" v-model="codec" class="field-input">
          <option v-for="option in obsCodecs" :key="option.value" :value="option.value">{{ option.label }}</option>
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
              :value="pushUrl"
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
        <section
          class="grid gap-3 rounded-[20px] border-2 border-dashed border-line px-4 py-3.5"
          aria-labelledby="obs-write-title"
        >
          <div>
            <h3 id="obs-write-title" class="flex items-center gap-1.5 text-sm font-bold text-pink-ink">
              <MonitorUp class="size-4" aria-hidden="true" />一键写入 OBS
            </h3>
            <p class="mt-1 text-xs leading-relaxed text-muted">
              不想手动填写？在 OBS「工具 → WebSocket 服务器设置」里勾选「开启 WebSocket 服务器」，
              点「显示连接信息」复制密码填到下面，就能把地址和令牌直接写进这台电脑上的 OBS。需要 OBS 30 或更新版本。
            </p>
          </div>
          <div class="grid gap-3 sm:grid-cols-[120px_1fr]">
            <UiField v-slot="{ id }" label="端口">
              <input
                :id="id"
                v-model.number="obsPort"
                type="number"
                min="1"
                max="65535"
                inputmode="numeric"
                class="field-input"
                :disabled="writing"
              />
            </UiField>
            <UiField v-slot="{ id }" label="WebSocket 密码" hint="未开启身份验证时留空；密码只用于这次连接，不会保存">
              <input
                :id="id"
                v-model="obsPassword"
                type="password"
                autocomplete="off"
                class="field-input font-mono text-xs"
                :disabled="writing"
                @keydown.enter.prevent="writeToObs"
              />
            </UiField>
          </div>
          <p v-if="writeError" class="rounded-2xl t-danger px-4 py-2.5 text-xs leading-relaxed" role="alert">
            {{ writeError }}
          </p>
          <div class="flex flex-wrap items-center gap-3">
            <UiButton size="sm" :loading="writing" @click="writeToObs">写入 OBS</UiButton>
            <span class="text-xs text-faint">视频编码器仍需在 OBS「输出」里选择与上面一致的编码</span>
          </div>
        </section>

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
