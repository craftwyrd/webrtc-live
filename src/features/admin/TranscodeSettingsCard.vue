<script setup>
import { computed, onMounted, ref } from 'vue'
import { SlidersHorizontal } from '@lucide/vue'
import { fetchTranscodeSettings, saveTranscodeSettings } from '@/api/admin'
import { useToast } from '@/composables/useToast'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiSwitch from '@/components/ui/UiSwitch.vue'

const props = defineProps({
  /** 监控接口里的 FFmpeg 检测结果：{ available, version } */
  ffmpeg: { type: Object, default: null },
})

const { toast } = useToast()
const saved = ref(null)
const draft = ref(null)
const loading = ref(true)
const saving = ref(false)
const error = ref('')

const dirty = computed(() => JSON.stringify(toPayload(draft.value)) !== JSON.stringify(toPayload(saved.value)))
const openCount = computed(() => draft.value?.tiers.filter((tier) => tier.enabled).length || 0)

function toPayload(settings) {
  if (!settings) return null
  return {
    enabled: settings.enabled,
    tiers: settings.tiers.map(({ id, enabled, bitrate }) => ({ id, enabled, bitrate: Number(bitrate) })),
  }
}

function apply(settings) {
  saved.value = settings
  draft.value = structuredClone(settings)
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

function label(tier) {
  return `${tier.height}P ${tier.fps} 帧`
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
        开放后观众可以在播放器里选择较低画质，选中时服务器才开始转码。关闭某个档位只是不再让新观众选择，
        正在看的观众不受影响，没人看后自动停止。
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

      <ul class="mt-3 grid gap-2 sm:grid-cols-2">
        <li
          v-for="tier in draft.tiers"
          :key="tier.id"
          :class="[
            'grid grid-cols-[1fr_auto] items-center gap-3 rounded-[20px] border-2 border-line bg-white px-4 py-2.5',
            !draft.enabled && 'opacity-60',
          ]"
        >
          <UiSwitch v-model="tier.enabled" :label="label(tier)" :disabled="!draft.enabled" />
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
              :disabled="!draft.enabled || !tier.enabled"
            />
            kb/s
          </label>
        </li>
      </ul>
    </template>

    <p v-if="error" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>

    <footer class="mt-4 flex flex-wrap items-center justify-end gap-2">
      <UiButton v-if="dirty" size="sm" variant="ghost" :disabled="saving" @click="apply(saved)">撤销修改</UiButton>
      <UiButton size="sm" :loading="saving" :disabled="!dirty" @click="save">保存设置</UiButton>
    </footer>
  </UiCard>
</template>
