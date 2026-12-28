<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { Activity, ChevronRight, LogIn, Share2, Trash2, UserRoundPen } from '@lucide/vue'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import { copyText } from '@/lib/clipboard'
import { watchUrl } from '@/lib/rooms'
import UiSheet from '@/components/ui/UiSheet.vue'
import StatusDot from '@/components/media/StatusDot.vue'
import ConnectionDiagnosis from './ConnectionDiagnosis.vue'
import { useWatchContext } from './context'
import { useConnectionStatus } from './useConnectionStatus'

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  /** usePlayerControls() 的返回值 */
  controls: { type: Object, required: true },
  to: { type: [String, Object], default: 'body' },
  /** 横屏时从右侧滑出 */
  side: { type: Boolean, default: false },
})

const emit = defineEmits(['login', 'profile', 'clear', 'customize'])

const { room, playback } = useWatchContext()
const { auth, user } = useAuth()
const { toast } = useToast()
const { headline, tone } = useConnectionStatus()
const { changeQuality, changeLine } = props.controls

/** 连接诊断是面板里的第二页，每次打开都从设置首页开始 */
const diagnosing = ref(false)
watch(open, (value) => {
  if (value) diagnosing.value = false
})

const groups = computed(() =>
  [
    {
      label: '画质',
      // 四列并排放不下原来的长说明
      options: playback.qualityOptions.value.map((option) =>
        option.value === 'source' ? { ...option, detail: '延迟最低' } : option,
      ),
      value: playback.quality.value,
      change: changeQuality,
    },
    {
      label: '线路',
      options: playback.lineOptions.value,
      value: playback.line.value,
      change: changeLine,
    },
  ].filter((group) => group.options.length > 1),
)

function columns(count) {
  return { gridTemplateColumns: `repeat(${count <= 4 ? count : 3}, minmax(0, 1fr))` }
}

/** 选完就收起面板，直接看到切换后的画面 */
function choose(group, value) {
  open.value = false
  group.change(value)
}

/** 先收起面板，再打开对应的弹窗或页面 */
function leave(event) {
  open.value = false
  emit(event)
}

/** 手机自带的分享；返回 false 表示不支持或调用失败，自己取消的不算失败 */
async function systemShare(data) {
  if (!navigator.share) return false
  try {
    await navigator.share(data)
    return true
  } catch (reason) {
    return reason.name === 'AbortError'
  }
}

/** 优先用系统分享，不行就复制链接 */
async function share() {
  const url = watchUrl(playback.app.value, playback.stream.value)
  const shared = await systemShare({ title: room.roomMeta.title, url })
  // 收起面板会退历史记录，等系统的分享界面关掉再收
  open.value = false
  if (shared) return
  // 面板开着时会抢走焦点，旧浏览器的复制方式就会失败
  await nextTick()
  try {
    await copyText(url)
    toast.success('观看链接已复制')
  } catch (reason) {
    toast.error(reason.message)
  }
}
</script>

<template>
  <UiSheet
    v-model:open="open"
    :title="diagnosing ? '连接诊断' : '设置'"
    :to="to"
    :side="side"
    :back="diagnosing"
    @back="diagnosing = false"
  >
    <ConnectionDiagnosis v-if="diagnosing" class="px-5 pt-2" @customize="leave('customize')" />

    <div v-else class="grid gap-5 px-5 pt-1">
      <div v-for="group in groups" :key="group.label" role="group" :aria-label="group.label">
        <p class="mb-2 text-[13px] font-medium text-muted">{{ group.label }}</p>
        <div class="grid gap-2" :style="columns(group.options.length)">
          <button
            v-for="option in group.options"
            :key="option.value"
            type="button"
            class="min-h-12 rounded-2xl border-2 border-transparent bg-pink-50 px-0.5 py-1.5 text-center text-[13px] leading-tight font-medium transition-colors active:bg-pink-100 disabled:opacity-60 aria-pressed:border-pink-400 aria-pressed:bg-pink-100 aria-pressed:font-bold aria-pressed:text-pink-ink"
            :aria-pressed="option.value === group.value"
            :disabled="option.value === 'custom' || playback.isConnecting.value"
            @click="choose(group, option.value)"
          >
            {{ option.label }}
            <small v-if="option.detail" class="mt-0.5 block text-[11px] font-normal text-muted">{{
              option.detail
            }}</small>
          </button>
        </div>
      </div>

      <div class="overflow-hidden rounded-[20px] border-2 border-line">
        <button type="button" class="setting-row" @click="share">
          <Share2 class="size-5 flex-none text-pink-400" aria-hidden="true" />
          <span class="font-medium">分享直播间</span>
        </button>
        <button v-if="auth.loaded && !user" type="button" class="setting-row" @click="leave('login')">
          <LogIn class="size-5 flex-none text-pink-400" aria-hidden="true" />
          <span class="font-medium">登录</span>
          <ChevronRight class="ml-auto size-4 flex-none text-faint" aria-hidden="true" />
        </button>
        <button type="button" class="setting-row" @click="leave('profile')">
          <UserRoundPen class="size-5 flex-none text-pink-400" aria-hidden="true" />
          <span class="flex-none font-medium">昵称与装扮</span>
          <span class="ml-auto truncate text-[13px] text-muted">{{ room.viewerProfile.name }}</span>
          <ChevronRight class="size-4 flex-none text-faint" aria-hidden="true" />
        </button>
        <button type="button" class="setting-row" @click="diagnosing = true">
          <Activity class="size-5 flex-none text-pink-400" aria-hidden="true" />
          <span class="flex-none font-medium">连接诊断</span>
          <span class="ml-auto flex min-w-0 items-center gap-2 text-[13px] text-muted">
            <StatusDot :tone="tone" /><span class="truncate">{{ headline }}</span>
          </span>
          <ChevronRight class="size-4 flex-none text-faint" aria-hidden="true" />
        </button>
        <button type="button" class="setting-row" @click="leave('clear')">
          <Trash2 class="size-5 flex-none text-pink-400" aria-hidden="true" />
          <span class="font-medium">清空聊天记录</span>
        </button>
      </div>
    </div>
  </UiSheet>
</template>

<style scoped>
@reference '../../styles/main.css';

.setting-row {
  @apply flex min-h-[52px] w-full items-center gap-3 border-t-2 border-line px-4 text-left text-sm first:border-t-0 active:bg-pink-50;
}
</style>
