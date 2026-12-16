<script setup>
import { computed, onMounted, ref } from 'vue'
import { Plus, SlidersHorizontal, Trash2 } from '@lucide/vue'
import { fetchTranscodeSettings, saveTranscodeSettings } from '@/api/admin'
import { useToast } from '@/composables/useToast'
import { formatBitrate } from '@/lib/publish'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiField from '@/components/ui/UiField.vue'
import UiSwitch from '@/components/ui/UiSwitch.vue'

const props = defineProps({
  /** 监控接口里的 FFmpeg 检测结果：{ available, version } */
  ffmpeg: { type: Object, default: null },
})

const MAX_TIERS = 8
const NEW_TIER = { height: 1080, fps: 30, bitrate: 2500, enabled: true }
const PRESET_HINTS = {
  ultrafast: '最省 CPU，画质最差',
  superfast: '很省 CPU，画质较差',
  veryfast: '省 CPU',
  faster: '偏省 CPU',
  fast: '均衡',
  medium: '推荐：同码率下明显更清晰',
  slow: '更清晰，CPU 约为 medium 的 1.5–2 倍',
}

const { toast } = useToast()
const saved = ref(null)
const draft = ref(null)
const options = ref({ heights: [], frameRates: [], presets: [] })
const loading = ref(true)
const saving = ref(false)
const error = ref('')
let nextKey = 0

const dirty = computed(() => JSON.stringify(toPayload(draft.value)) !== JSON.stringify(toPayload(saved.value)))
const openCount = computed(() => draft.value?.tiers.filter((tier) => tier.enabled).length || 0)
/** 分辨率、帧率、码率完全相同的档位保存时会被拒绝，先在页面上标出来 */
const duplicates = computed(() => {
  const counts = new Map()
  for (const tier of draft.value?.tiers || []) counts.set(tierId(tier), (counts.get(tierId(tier)) || 0) + 1)
  return new Set([...counts].filter(([, count]) => count > 1).map(([id]) => id))
})

function tierId(tier) {
  return `${tier.height}p${tier.fps}b${Number(tier.bitrate)}`
}

function toPayload(settings) {
  if (!settings) return null
  return {
    enabled: settings.enabled,
    preset: settings.preset,
    tiers: settings.tiers.map(({ height, fps, bitrate, enabled }) => ({
      height,
      fps,
      bitrate: Number(bitrate),
      enabled,
    })),
  }
}

function apply(response) {
  const { options: choices, ...settings } = response
  if (choices) options.value = choices
  // 档位 id 随码率变化，列表渲染用本地 key，编辑时输入框不会被重建
  settings.tiers = settings.tiers.map((tier) => ({ ...tier, key: nextKey++ }))
  saved.value = settings
  draft.value = structuredClone(settings)
}

function revert() {
  draft.value = structuredClone(saved.value)
}

async function load() {
  loading.value = true
  try {
    apply(await fetchTranscodeSettings())
    error.value = ''
  } catch (reason) {
    error.value = reason.message
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!draft.value || saving.value) return
  if (duplicates.value.size) {
    error.value = '有分辨率、帧率和码率都相同的档位，请修改或删除其中一个'
    return
  }
  saving.value = true
  try {
    apply(await saveTranscodeSettings(toPayload(draft.value)))
    error.value = ''
    toast.success('画质设置已保存，观众刷新页面后可见')
  } catch (reason) {
    error.value = reason.message
  } finally {
    saving.value = false
  }
}

function addTier() {
  if (draft.value.tiers.length < MAX_TIERS) draft.value.tiers.push({ ...NEW_TIER, key: nextKey++ })
}

function removeTier(index) {
  draft.value.tiers.splice(index, 1)
}

function label(tier) {
  return `${tier.height}P${tier.fps} · ${formatBitrate(Number(tier.bitrate) || 0)}`
}

onMounted(load)
</script>

<template>
  <UiCard stitch class="px-6 pt-6 pb-5">
    <header>
      <h2 class="sticker-text flex items-center gap-2 text-[22px]">
        <SlidersHorizontal class="size-5 text-pink-400" aria-hidden="true" />画质档位
      </h2>
      <p class="mt-1 text-[13px] text-muted">
        开放后观众可以在播放器里选择其他画质，选中时服务器才开始转码。带宽紧张时优先保留分辨率、降低码率，
        比降分辨率清晰。关闭或删除档位只是不再让新观众选择，正在看的观众不受影响，没人看后自动停止。
      </p>
    </header>

    <p v-if="loading" class="mt-4 text-sm text-muted" role="status">正在读取画质设置…</p>
    <template v-else-if="draft">
      <p
        v-if="draft.enabled && props.ffmpeg?.available === false"
        class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm"
        role="alert"
      >
        服务器上没有找到可用的 FFmpeg，观众选择画质时会失败。Docker 镜像已内置；原生运行请安装 FFmpeg 或设置
        FFMPEG_PATH。
      </p>

      <div class="mt-4 rounded-[20px] bg-pink-50 px-4 py-3">
        <UiSwitch
          v-model="draft.enabled"
          label="开放画质选择"
          :description="
            draft.enabled
              ? `已开放 ${openCount} 个档位${props.ffmpeg?.version ? ` · FFmpeg ${props.ffmpeg.version}` : ''}`
              : '关闭时观众只能看原画'
          "
        />
      </div>

      <UiField v-slot="{ id, describedby }" label="编码预设" class="mt-3" :hint="PRESET_HINTS[draft.preset]">
        <select
          :id="id"
          v-model="draft.preset"
          :aria-describedby="describedby"
          class="field-input sm:max-w-xs"
          :disabled="!draft.enabled"
        >
          <option v-for="preset in options.presets" :key="preset" :value="preset">{{ preset }}</option>
        </select>
      </UiField>

      <ul class="mt-3 grid gap-2">
        <li
          v-for="(tier, index) in draft.tiers"
          :key="tier.key"
          :class="[
            'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[20px] border-2 bg-white px-4 py-2.5',
            duplicates.has(tierId(tier)) ? 'border-danger' : 'border-line',
            !draft.enabled && 'opacity-60',
          ]"
        >
          <UiSwitch v-model="tier.enabled" :label="label(tier)" :disabled="!draft.enabled" class="min-w-44 flex-1" />
          <label class="flex items-center">
            <span class="sr-only">{{ label(tier) }} 分辨率</span>
            <select v-model.number="tier.height" class="field-input w-24 py-1.5 text-sm" :disabled="!draft.enabled">
              <option v-for="height in options.heights" :key="height" :value="height">{{ height }}P</option>
            </select>
          </label>
          <label class="flex items-center">
            <span class="sr-only">{{ label(tier) }} 帧率</span>
            <select v-model.number="tier.fps" class="field-input w-22 py-1.5 text-sm" :disabled="!draft.enabled">
              <option v-for="fps in options.frameRates" :key="fps" :value="fps">{{ fps }} 帧</option>
            </select>
          </label>
          <label class="flex items-center gap-1.5 text-xs text-muted">
            <span class="sr-only">{{ label(tier) }} 码率</span>
            <input
              v-model.number="tier.bitrate"
              type="number"
              min="200"
              max="50000"
              step="100"
              inputmode="numeric"
              class="field-input w-24 py-1.5 text-right text-sm"
              :disabled="!draft.enabled"
            />
            kb/s
          </label>
          <UiButton
            icon
            size="sm"
            variant="plain"
            :aria-label="`删除 ${label(tier)}`"
            :disabled="!draft.enabled"
            @click="removeTier(index)"
          >
            <Trash2 class="size-4" aria-hidden="true" />
          </UiButton>
        </li>
      </ul>
      <p v-if="!draft.tiers.length" class="mt-3 text-sm text-muted">还没有档位，观众只能看原画。</p>
      <div class="mt-3 flex items-center gap-2">
        <UiButton
          size="sm"
          variant="ghost"
          :disabled="!draft.enabled || draft.tiers.length >= MAX_TIERS"
          @click="addTier"
        >
          <Plus class="size-4" aria-hidden="true" />添加档位
        </UiButton>
        <span v-if="draft.tiers.length >= MAX_TIERS" class="text-xs text-muted">最多 {{ MAX_TIERS }} 个档位</span>
      </div>
    </template>

    <p v-if="error" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>

    <footer class="mt-4 flex flex-wrap items-center justify-end gap-2">
      <UiButton v-if="dirty" size="sm" variant="ghost" :disabled="saving" @click="revert">撤销修改</UiButton>
      <UiButton size="sm" :loading="saving" :disabled="!dirty" @click="save">保存设置</UiButton>
    </footer>
  </UiCard>
</template>
