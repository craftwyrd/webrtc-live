<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { useAppConfig } from '@/composables/useAppConfig'
import { useBackClose } from '@/composables/useBackClose'
import { useNatMap } from '@/composables/useNatMap'
import { useToast } from '@/composables/useToast'
import { isValidEip } from '@/lib/eip'
import { buildSourceUrl, CODEC_OPTIONS, isCurrentSiteHost, parseSourceUrl } from '@/lib/whepUrl'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'
import { useWatchContext } from './context'

const open = defineModel('open', { type: Boolean, default: false })
const emit = defineEmits(['save'])
useBackClose(open, () => (open.value = false))

const { player, playback } = useWatchContext()
const config = useAppConfig()
const natmap = useNatMap()
const { toast } = useToast()

const draft = reactive({ rawUrl: '', protocol: 'https:', host: '', app: '', stream: '', eip: '', codec: 'h264' })
/** current：默认线路 · ipv6：IPv6 备用 · custom：自定义 eip */
const preset = ref('current')
const form = ref(null)
const error = ref('')
const saving = ref(false)

const presetOptions = computed(() => [
  { value: 'current', label: '默认线路' },
  ...(config.srs.ipv6Eip ? [{ value: 'ipv6', label: 'IPv6 备用' }] : []),
  { value: 'custom', label: '自定义' },
])
const previewUrl = computed(() => buildSourceUrl(draft) || draft.rawUrl)

watch(open, (isOpen) => {
  if (!isOpen) return
  Object.assign(draft, {
    rawUrl: playback.sourceUrl.value,
    protocol: playback.protocol.value,
    host: playback.host.value,
    app: playback.app.value,
    stream: playback.stream.value,
    eip: playback.eip.value,
    codec: playback.codec.value,
  })
  preset.value = presetFor(draft.host, draft.eip)
  error.value = ''
})

// 表单字段变化时同步完整地址
watch(
  () => [draft.protocol, draft.host, draft.app, draft.stream, draft.eip, draft.codec],
  () => {
    const next = buildSourceUrl(draft)
    if (next) draft.rawUrl = next
  },
)

function presetFor(host, endpoint = '') {
  if (!isCurrentSiteHost(host)) return 'custom'
  if (config.srs.ipv6Eip && endpoint === config.srs.ipv6Eip) return 'ipv6'
  if (endpoint && endpoint !== natmap.mapping.value?.eip) return 'custom'
  return 'current'
}

async function resolveEndpoint() {
  if (preset.value === 'custom') return { eip: draft.eip }
  return playback.resolveEndpointForLine(preset.value === 'ipv6' ? 'line2' : 'line1')
}

async function refreshEndpoint() {
  error.value = ''
  try {
    draft.eip = (await resolveEndpoint()).eip
    toast.success(preset.value === 'ipv6' ? '已填入 IPv6 直连端点' : '已填入媒体端点')
  } catch (reason) {
    error.value = reason?.message || String(reason)
  }
}

async function applyPreset() {
  if (preset.value === 'custom') return
  draft.protocol = window.location.protocol
  draft.host = window.location.host
  await refreshEndpoint()
}

async function handleHostChange() {
  preset.value = presetFor(draft.host, draft.eip)
  if (preset.value === 'current') await applyPreset()
  else if (isCurrentSiteHost(draft.host)) await refreshEndpoint()
}

async function handleRawUrlChange() {
  try {
    const parsed = parseSourceUrl(draft.rawUrl)
    draft.protocol = parsed.protocol
    draft.host = parsed.host
    draft.app = parsed.app || draft.app
    draft.stream = parsed.stream || draft.stream
    draft.eip = parsed.eip || draft.eip
    draft.codec = parsed.codec ?? draft.codec
    error.value = ''
    await handleHostChange()
  } catch {
    error.value = 'WHEP 拉流地址格式无效'
  }
}

async function save() {
  if (saving.value) return
  error.value = ''
  saving.value = true
  try {
    const app = draft.app.trim()
    const stream = draft.stream.trim()
    if (!app || !stream) throw new Error('应用名和流名称都需要填写')
    if (preset.value !== 'custom') draft.eip = (await resolveEndpoint()).eip
    const eip = draft.eip.trim()
    if (!isValidEip(eip)) throw new Error('eip 需要是有效的 IP 或域名:端口')
    const rawUrl = buildSourceUrl(draft)
    if (!rawUrl) throw new Error('域名、IP 或端口格式无效')
    open.value = false
    emit('save', { rawUrl, protocol: draft.protocol, host: draft.host.trim(), app, stream, eip, codec: draft.codec })
  } catch (reason) {
    error.value = reason?.message || String(reason)
    if (open.value) {
      // 提示写在表单最下面，手机上要滚动才看得到
      await nextTick()
      form.value?.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' })
    } else {
      // 保存期间弹窗已经被关掉，写在里面就看不到了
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
    title="自定义播放源"
    description="保存后会用新地址重新连接，聊天和昵称都不受影响"
    size="lg"
  >
    <form id="source-form" ref="form" class="grid gap-4" novalidate @submit.prevent="save">
      <UiField v-slot="{ id }" label="WHEP 拉流地址" hint="支持相对地址或完整地址，修改后会自动拆分到下面的字段">
        <textarea
          :id="id"
          v-model.trim="draft.rawUrl"
          rows="2"
          class="field-input font-mono text-xs"
          autocomplete="off"
          spellcheck="false"
          @change="handleRawUrlChange"
        />
      </UiField>

      <div class="grid gap-4 sm:grid-cols-[140px_1fr]">
        <UiField v-slot="{ id }" label="协议">
          <select :id="id" v-model="draft.protocol" class="field-input">
            <option value="https:">HTTPS</option>
            <option value="http:">HTTP</option>
          </select>
        </UiField>
        <UiField v-slot="{ id }" label="域名 / IP 与端口">
          <div class="flex gap-2">
            <input
              :id="id"
              v-model.trim="draft.host"
              class="field-input"
              inputmode="url"
              placeholder="留空使用当前站点"
              autocomplete="off"
              spellcheck="false"
              @change="handleHostChange"
            />
            <select v-model="preset" class="field-input !w-32 flex-none" aria-label="媒体线路" @change="applyPreset">
              <option v-for="option in presetOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>
        </UiField>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <UiField v-slot="{ id }" label="应用名">
          <input :id="id" v-model.trim="draft.app" class="field-input" autocomplete="off" spellcheck="false" />
        </UiField>
        <UiField v-slot="{ id }" label="流名称">
          <input :id="id" v-model.trim="draft.stream" class="field-input" autocomplete="off" spellcheck="false" />
        </UiField>
      </div>

      <div class="grid gap-4 sm:grid-cols-[1fr_180px]">
        <UiField v-slot="{ id }" label="媒体 eip" hint="随所选线路自动填写">
          <div class="flex gap-2">
            <input
              :id="id"
              v-model.trim="draft.eip"
              class="field-input"
              inputmode="url"
              placeholder="例如 media.example.com:8003"
              autocomplete="off"
              spellcheck="false"
              @input="preset = 'custom'"
            />
            <UiButton
              icon
              variant="ghost"
              aria-label="刷新所选线路的媒体端点"
              :disabled="natmap.loading.value || preset === 'custom'"
              @click="refreshEndpoint"
            >
              <RefreshCw :class="['size-4', natmap.loading.value && 'animate-spin']" aria-hidden="true" />
            </UiButton>
          </div>
        </UiField>
        <UiField v-slot="{ id }" label="视频编码">
          <select :id="id" v-model="draft.codec" class="field-input">
            <option v-for="option in CODEC_OPTIONS" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </UiField>
      </div>

      <div class="rounded-2xl bg-pink-50 px-4 py-3">
        <p class="text-xs text-muted">最终请求地址</p>
        <code class="mt-1 block font-mono text-xs break-all text-ink">{{ previewUrl }}</code>
      </div>
      <p v-if="error" class="rounded-2xl t-danger px-3 py-2 text-sm" role="alert">{{ error }}</p>
    </form>

    <template #footer>
      <UiButton variant="ghost" @click="open = false">取消</UiButton>
      <UiButton variant="candy" type="submit" form="source-form" :loading="saving">
        保存{{ player.active.value ? '并重连' : '' }} ♡
      </UiButton>
    </template>
  </UiDialog>
</template>
