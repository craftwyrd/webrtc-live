<script setup>
import { computed, ref, useId, watch } from 'vue'
import {
  Check,
  ChevronLeft,
  CircleAlert,
  CircleCheck,
  Copy,
  Eye,
  EyeOff,
  MonitorUp,
  RefreshCw,
  SlidersHorizontal,
  X,
} from '@lucide/vue'
import { createPublishCredentials } from '@/api/publish'
import { useAppConfig } from '@/composables/useAppConfig'
import { useNatMap } from '@/composables/useNatMap'
import { useToast } from '@/composables/useToast'
import { copyText } from '@/lib/clipboard'
import { formatDateTime } from '@/lib/format'
import {
  configureObsWhip,
  DEFAULT_OBS_PORT,
  OBS_FRAME_RATES,
  OBS_RESOLUTIONS,
  recommendBitrate,
} from '@/lib/obsWebsocket'
import { buildWhipUrl, formatBitrate } from '@/lib/publish'
import { CODEC_OPTIONS, codecLabel } from '@/lib/whepUrl'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'
import UiSwitch from '@/components/ui/UiSwitch.vue'
import UiTabs from '@/components/ui/UiTabs.vue'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  /** 当前直播间授权：{ app, stream, roomId, mode, revision } */
  grant: { type: Object, required: true },
  isAdmin: { type: Boolean, default: false },
})

const config = useAppConfig()
const natmap = useNatMap()
const { toast } = useToast()
const advancedId = useId()

const TABS = [
  { value: 'auto', label: '自动导入（推荐）' },
  { value: 'manual', label: '手动设置' },
]
const ENCODER_HINTS = {
  h264: 'x264，或显卡的 H.264 硬件编码（NVENC / QuickSync / AMF）',
  hevc: '显卡的 HEVC 硬件编码（NVENC / QuickSync / AMF / Apple VT）',
}
const STEP_DOT = 'grid size-6 flex-none place-items-center rounded-full bg-pink-100 text-xs font-bold text-pink-ink'
const REFERENCE_SIZES = [
  { label: '1080p', width: 1920, height: 1080 },
  { label: '1440p（2K）', width: 2560, height: 1440 },
  { label: '2160p（4K）', width: 3840, height: 2160 },
]

// 只记住端口和导入选项，WebSocket 密码不保存
const OBS_PORT_STORAGE_KEY = 'craftwyrd-live.obs-websocket-port'
const OBS_IMPORT_STORAGE_KEY = 'craftwyrd-live.obs-import'
const stored = readStored()

const tab = ref(stored.tab === 'manual' ? 'manual' : 'auto')
const line = ref('default')
/** SRS 按推流地址里的编码参数协商视频编码，需与 OBS 视频编码器一致 */
const codec = ref('h264')
const obsCodecs = CODEC_OPTIONS.filter((option) => option.value)
const credentials = ref(null)
const loading = ref(false)
const error = ref('')
const showToken = ref(false)
const copied = ref('')
const confirmRotate = ref(false)

const obsPort = ref(stored.port)
const obsPassword = ref('')
const advancedOpen = ref(false)
// 画质相关选项默认关闭：会覆盖用户在 OBS 里自己调好的输出设置
const writeVideo = ref(Boolean(stored.video))
const writeBitrate = ref(Boolean(stored.bitrate))
const qualityResolution = ref(
  OBS_RESOLUTIONS.some((item) => item.value === stored.resolution) ? stored.resolution : 'canvas',
)
const qualityFps = ref(OBS_FRAME_RATES.includes(stored.fps) ? stored.fps : 60)
const writing = ref(false)
const writeError = ref('')
/** 导入结果：[{ label, detail, ok }] */
const writeResults = ref([])
let version = 0

function whipUrlFor(selected) {
  const current = credentials.value
  return current
    ? buildWhipUrl({ app: props.grant.app, stream: props.grant.stream, eip: current.eip, codec: selected }, true)
    : ''
}
const pushUrl = computed(() => whipUrlFor(codec.value))

const lifetime = computed(() => {
  if (props.isAdmin) return '每个推流目标使用独立的固定令牌。'
  return props.grant.mode === 'permanent' ? '令牌有效期 30 天，到期后重新获取。' : '令牌有效期到本次临时授权结束。'
})

const resolutionLabel = computed(
  () => OBS_RESOLUTIONS.find((item) => item.value === qualityResolution.value)?.label.replace('（推荐）', '') || '',
)
const importSummary = computed(() => {
  const parts = ['推流地址和令牌', '编码自动匹配']
  if (writeVideo.value) parts.push(`输出 ${resolutionLabel.value} · ${qualityFps.value} 帧`)
  if (writeBitrate.value) parts.push('推荐码率')
  return parts.join(' · ')
})
const references = computed(() =>
  REFERENCE_SIZES.map((size) => ({
    ...size,
    rates: OBS_FRAME_RATES.map((fps) => recommendBitrate({ ...size, fps, codec: codec.value })),
  })),
)

watch(open, (isOpen) => {
  if (isOpen) issue()
  else reset()
})
// 高级设置只属于自动导入
watch(tab, (current) => current !== 'auto' && (advancedOpen.value = false))
watch(line, () => open.value && issue())
watch(
  () => [props.grant.roomId, props.grant.revision],
  () => open.value && issue(),
)
watch([tab, writeVideo, writeBitrate, qualityResolution, qualityFps], saveImportOptions)

function readStored() {
  const result = { port: DEFAULT_OBS_PORT }
  try {
    result.port = Number(window.localStorage.getItem(OBS_PORT_STORAGE_KEY)) || DEFAULT_OBS_PORT
    Object.assign(result, JSON.parse(window.localStorage.getItem(OBS_IMPORT_STORAGE_KEY) || '{}'))
  } catch {
    // 本地存储不可用或内容损坏时使用默认值
  }
  return result
}

function saveImportOptions() {
  try {
    window.localStorage.setItem(
      OBS_IMPORT_STORAGE_KEY,
      JSON.stringify({
        tab: tab.value,
        video: writeVideo.value,
        bitrate: writeBitrate.value,
        resolution: qualityResolution.value,
        fps: qualityFps.value,
      }),
    )
  } catch {
    // 无法保存不影响使用
  }
}

function describeResult(result, requested) {
  const items = [{ label: '推流服务', detail: 'WHIP 地址和 Bearer 令牌已写入', ok: true }]
  const name = codecLabel(result.codec)
  if (!result.encoder) {
    items.push({
      label: '视频编码',
      detail: `没能读取 OBS 的视频编码器，已按 ${name} 写入；请确认 OBS「设置 → 输出」里用的是 ${name} 编码器`,
      ok: false,
    })
  } else if (result.codec !== requested) {
    items.push({
      label: '视频编码',
      detail: `OBS 当前用的是 ${name} 编码器，已按 ${name} 写入；想用 ${codecLabel(requested)} 请先在 OBS 里换成对应编码器再导入`,
      ok: false,
    })
  } else {
    items.push({ label: '视频编码', detail: `${name}，与 OBS 编码器一致`, ok: true })
  }
  const quality = result.quality
  if (quality) {
    const { video, bitrate } = quality
    const size = `${video.width}×${video.height} · ${video.fps} 帧`
    if (video.changed) {
      const scaled =
        video.height < video.canvas.height ? `（画布 ${video.canvas.width}×${video.canvas.height} 缩放输出）` : ''
      items.push({ label: '分辨率 / 帧率', detail: `已设为 ${size}${scaled}`, ok: true })
    }
    if (bitrate) {
      items.push(
        bitrate.applied
          ? { label: '视频码率', detail: `已设为 ${formatBitrate(bitrate.value)}（按 ${size} 计算）`, ok: true }
          : {
              label: '视频码率',
              detail:
                `OBS 是「高级」输出模式，无法自动写入；请在「设置 → 输出 → 直播」里把码率设为 ${bitrate.value} Kbps、` +
                '关键帧间隔 2 秒、B 帧 0',
              ok: false,
            },
      )
    }
  }
  if (result.qualityError) items.push({ label: '画质', detail: `没有写入：${result.qualityError}`, ok: false })
  return items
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
  writeResults.value = []
  try {
    const requested = codec.value
    const result = await configureObsWhip({
      port,
      password: obsPassword.value,
      codec: requested,
      serverFor: whipUrlFor,
      token: credentials.value.token,
      quality: {
        video: writeVideo.value ? { resolution: qualityResolution.value, fps: qualityFps.value } : undefined,
        bitrate: writeBitrate.value,
      },
    })
    try {
      window.localStorage.setItem(OBS_PORT_STORAGE_KEY, String(port))
    } catch {
      // 无法保存端口不影响写入
    }
    // 地址按 OBS 实际编码器写入，界面跟着同步，手动页复制出的地址也保持一致
    codec.value = result.codec
    writeResults.value = describeResult(result, requested)
    toast.success(`已导入 OBS ${result.obsVersion}，在 OBS 里点「开始直播」就能开播啦`)
  } catch (reason) {
    writeError.value = reason.message
  } finally {
    writing.value = false
  }
}

function reset() {
  version += 1
  advancedOpen.value = false
  obsPassword.value = ''
  writeError.value = ''
  writeResults.value = []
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
    if (rotate) toast.success('令牌已重置，记得重新导入或更新 OBS 里的 Bearer 令牌哦')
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
    v-model:side-open="advancedOpen"
    title="用 OBS 推流"
    description="把推流设置一键导入本机 OBS，或者照着步骤手动填写"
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
      <UiTabs v-else-if="credentials" v-model="tab" :options="TABS" label="配置方式" stretch>
        <!-- 自动导入：通过 obs-websocket 写入本机 OBS -->
        <template #auto>
          <div class="mt-4 grid gap-4">
            <ol class="grid gap-2 text-[13px] leading-relaxed text-muted">
              <li class="flex gap-2.5">
                <span :class="STEP_DOT">1</span>
                <span>
                  打开 OBS（30 或更新版本），在「工具 → WebSocket 服务器设置」里勾选「开启 WebSocket 服务器」
                </span>
              </li>
              <li class="flex gap-2.5">
                <span :class="STEP_DOT">2</span>
                <span>点「显示连接信息」，把端口和密码填到下面；没开身份验证时密码留空</span>
              </li>
              <li class="flex gap-2.5">
                <span :class="STEP_DOT">3</span>
                <span>点「导入到 OBS」，回到 OBS 点「开始直播」就好啦</span>
              </li>
            </ol>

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
              <UiField v-slot="{ id }" label="WebSocket 密码" hint="只用于这次连接，不会保存">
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

            <div class="flex items-center gap-3 rounded-2xl bg-pink-50 px-4 py-3">
              <p class="min-w-0 flex-1 text-xs leading-relaxed text-muted">
                <span class="font-bold text-pink-ink">将写入：</span>{{ importSummary }}
              </p>
              <UiButton
                size="sm"
                variant="ghost"
                class="flex-none"
                :aria-expanded="advancedOpen"
                :aria-controls="advancedId"
                @click="advancedOpen = !advancedOpen"
              >
                <SlidersHorizontal class="size-4" aria-hidden="true" />高级设置
              </UiButton>
            </div>
            <ul v-if="writeResults.length" class="grid gap-2" aria-label="导入结果">
              <li
                v-for="item in writeResults"
                :key="item.label"
                :class="[
                  'flex gap-2.5 rounded-2xl px-4 py-2.5 text-xs leading-relaxed',
                  item.ok ? 't-mint' : 't-butter',
                ]"
              >
                <CircleCheck v-if="item.ok" class="mt-0.5 size-4 flex-none" aria-hidden="true" />
                <CircleAlert v-else class="mt-0.5 size-4 flex-none" aria-hidden="true" />
                <span
                  ><strong class="font-bold">{{ item.label }}</strong
                  >：{{ item.detail }}</span
                >
              </li>
            </ul>
            <p v-if="writeError" class="rounded-2xl t-danger px-4 py-2.5 text-xs leading-relaxed" role="alert">
              {{ writeError }}
            </p>

            <UiButton :loading="writing" class="justify-self-start" @click="writeToObs">
              <MonitorUp class="size-4" aria-hidden="true" />导入到 OBS
            </UiButton>
          </div>
        </template>

        <!-- 手动设置：复制地址与令牌，照着参考参数填写 -->
        <template #manual>
          <ol class="mt-4 grid gap-5">
            <li class="flex gap-3">
              <span :class="STEP_DOT">1</span>
              <p class="pt-0.5 text-[13px] leading-relaxed text-muted">
                打开 OBS「设置 → 直播」，服务选择 <strong class="text-ink">WHIP</strong>（需要 OBS 30 或更新版本）
              </p>
            </li>
            <li class="flex gap-3">
              <span :class="STEP_DOT">2</span>
              <div class="grid min-w-0 flex-1 gap-3">
                <UiField
                  v-slot="{ id }"
                  label="视频编码"
                  hint="要和 OBS「设置 → 输出」里的视频编码器一致；HEVC 部分观众的浏览器可能无法播放"
                >
                  <select :id="id" v-model="codec" class="field-input">
                    <option v-for="option in obsCodecs" :key="option.value" :value="option.value">
                      {{ option.label }}
                    </option>
                  </select>
                </UiField>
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
              </div>
            </li>
            <li class="flex gap-3">
              <span :class="STEP_DOT">3</span>
              <UiField
                v-slot="{ id }"
                label="Bearer 令牌"
                hint="复制按钮会复制完整令牌，不用先显示出来；请不要分享给别人"
                class="min-w-0 flex-1"
              >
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
            </li>
            <li class="flex gap-3">
              <span :class="STEP_DOT">4</span>
              <div class="grid min-w-0 flex-1 gap-2.5">
                <p class="pt-0.5 text-[13px] leading-relaxed text-muted">
                  在「设置 → 输出」里参考下面的参数（可选），输出分辨率不要高于画布
                </p>
                <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-2xl bg-pink-50 px-4 py-3 text-xs">
                  <dt class="text-muted">视频编码器</dt>
                  <dd class="text-ink">{{ ENCODER_HINTS[codec] }}</dd>
                  <dt class="text-muted">关键帧间隔</dt>
                  <dd class="text-ink">2 秒</dd>
                  <dt class="text-muted">B 帧</dt>
                  <dd class="text-ink">0（WebRTC 不支持 B 帧）</dd>
                </dl>
                <table class="w-full text-left text-xs">
                  <caption class="mb-1.5 text-left text-[13px] font-medium text-muted">
                    {{
                      codecLabel(codec)
                    }}
                    推荐码率
                  </caption>
                  <thead class="text-muted">
                    <tr>
                      <th scope="col" class="py-1.5 pr-4 font-medium">输出分辨率</th>
                      <th v-for="fps in OBS_FRAME_RATES" :key="fps" scope="col" class="py-1.5 pr-4 font-medium">
                        {{ fps }} 帧
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in references" :key="row.label" class="border-t border-line">
                      <th scope="row" class="py-1.5 pr-4 font-medium text-ink">{{ row.label }}</th>
                      <td v-for="(rate, index) in row.rates" :key="index" class="py-1.5 pr-4 font-mono">
                        {{ rate }} Kbps
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </li>
          </ol>
        </template>
      </UiTabs>

      <div v-if="credentials && !loading" class="rounded-2xl t-lilac px-4 py-3 text-xs leading-relaxed">
        <p class="font-bold">
          {{
            credentials.expiresAt
              ? `令牌有效期到 ${formatDateTime(credentials.expiresAt)}`
              : '令牌长期有效，手动重置前保持不变'
          }}
        </p>
        <p class="mt-1">{{ lifetime }}重新打开页面、切换线路或退出登录都不会更换令牌。</p>
      </div>
    </div>

    <template #side="{ close }">
      <section :id="advancedId" class="flex min-h-0 flex-1 flex-col" aria-labelledby="obs-advanced-title">
        <header class="flex items-start gap-2 px-6 pt-6 pb-3 lg:pt-7">
          <UiButton icon size="sm" variant="plain" class="-ml-2 lg:hidden" aria-label="返回" @click="close">
            <ChevronLeft class="size-5" aria-hidden="true" />
          </UiButton>
          <div class="min-w-0 flex-1">
            <h3 id="obs-advanced-title" class="font-display text-lg text-pink-ink">导入参数</h3>
            <p class="mt-0.5 text-xs text-muted">选择要写进 OBS 的配置，会记在这台电脑上</p>
          </div>
          <UiButton icon size="sm" variant="plain" class="-mr-2 max-lg:hidden" aria-label="收起高级设置" @click="close">
            <X class="size-4" aria-hidden="true" />
          </UiButton>
        </header>
        <div class="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-6 pb-6">
          <div class="flex items-center gap-3">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-bold text-ink">推流服务</p>
              <p class="mt-0.5 text-xs text-muted">服务类型 WHIP、服务器地址和 Bearer 令牌</p>
            </div>
            <UiBadge tone="mint">总是写入</UiBadge>
          </div>
          <div class="flex items-center gap-3">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-bold text-ink">视频编码</p>
              <p class="mt-0.5 text-xs text-muted">
                读取 OBS 当前的视频编码器，推流地址按 H.264 / HEVC 自动匹配；不会改动 OBS 的编码器
              </p>
            </div>
            <UiBadge tone="mint">自动匹配</UiBadge>
          </div>
          <UiSwitch
            v-model="writeVideo"
            label="输出分辨率与帧率"
            description="改 OBS「设置 → 视频」的输出（缩放）分辨率和帧率；画布不变，也不会放大"
            :disabled="writing"
          />
          <div v-if="writeVideo" class="grid grid-cols-[1fr_96px] gap-3">
            <UiField v-slot="{ id }" label="输出分辨率" hint="跟随画布：2K / 4K 画布就按 2K / 4K 输出，最高 4K">
              <select :id="id" v-model="qualityResolution" class="field-input" :disabled="writing">
                <option v-for="option in OBS_RESOLUTIONS" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
            </UiField>
            <UiField v-slot="{ id }" label="帧率">
              <select :id="id" v-model.number="qualityFps" class="field-input" :disabled="writing">
                <option v-for="fps in OBS_FRAME_RATES" :key="fps" :value="fps">{{ fps }} 帧</option>
              </select>
            </UiField>
          </div>
          <UiSwitch
            v-model="writeBitrate"
            label="推荐视频码率"
            description="按编码格式和输出分辨率计算；只有 OBS「简单」输出模式能自动写入，「高级」模式会告诉你该填多少"
            :disabled="writing"
          />
        </div>
      </section>
    </template>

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
    description="重置后旧令牌就不能再开播了，需要重新导入或更新 OBS 里的配置。正在进行的直播不会中断。"
    confirm-text="重置"
    danger
    @confirm="issue(true)"
  />
</template>
