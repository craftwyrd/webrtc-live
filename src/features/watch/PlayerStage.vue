<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from 'reka-ui'
import {
  Check,
  Gauge,
  Heart,
  History,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  Route,
  Radio,
  Send,
  SquareArrowOutUpRight,
  SquareArrowUpLeft,
  Volume1,
  Volume2,
  VolumeX,
} from '@lucide/vue'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import { burstFrom } from '@/lib/fx'
import { formatDuration } from '@/lib/format'
import { CHAT_TEXT_MAX_LENGTH } from '@/composables/useWatchRoom'
import UiMenu from '@/components/ui/UiMenu.vue'
import UiSlider from '@/components/ui/UiSlider.vue'
import { useWatchContext } from './context'
import { useDanmu } from './useDanmu'
import { LIVE_EDGE_SECONDS, useTimeshift } from './useTimeshift'

const VOLUME_STORAGE_KEY = 'craftwyrd-live.player-volume'
const CONTROLS_IDLE_DELAY = 3000
// 全屏时更快隐藏控制栏，减少对画面的遮挡
const CONTROLS_IDLE_DELAY_FULLSCREEN = 1500

const { room, player, playback } = useWatchContext()
const { toast } = useToast()
const { isAdmin } = useAuth()

const stage = ref(null)
const video = ref(null)
const replayVideo = ref(null)
const controls = ref(null)
const heartButton = ref(null)
const paused = ref(true)
const volume = ref(readStoredVolume())
const muted = ref(false)
const danmuEnabled = ref(true)
const danmuText = ref('')
const hearts = ref([])
const fullscreen = ref(false)
const webFullscreen = ref(false)
const controlsVisible = ref(true)
const qualityMenuOpen = ref(false)
const lineMenuOpen = ref(false)
/** 拖动进度条时的临时位置，松手后才真正跳转 */
const scrubbing = ref(null)
let idleTimer = null
let heartId = 0

const {
  items: danmuItems,
  remove: removeDanmu,
  clear: clearDanmu,
  lanes,
} = useDanmu(room.messages, () => danmuEnabled.value && playback.isLive.value)

const isLive = playback.isLive
// 时移回看暂时只开放给管理员
const timeshift = useTimeshift({
  app: playback.app,
  stream: playback.stream,
  enabled: computed(() => isAdmin.value && isLive.value),
  onError: (message) => toast.error(message),
})
const replaying = timeshift.active
const showTimeline = computed(() => timeshift.available.value || replaying.value)
const timelineValue = computed({
  get: () => scrubbing.value ?? timeshift.current.value,
  set: (value) => (scrubbing.value = value),
})
const timelineLabel = computed(() => {
  if (scrubbing.value !== null) {
    const behind = timeshift.duration.value - scrubbing.value
    return behind <= LIVE_EDGE_SECONDS ? '直播' : `-${formatDuration(behind)}`
  }
  return replaying.value ? `-${formatDuration(timeshift.behind.value)}` : '直播'
})
/** 正在出声、响应播放按钮的那个画面 */
const activeVideo = computed(() => (replaying.value ? replayVideo.value : video.value))
const menuOpen = computed(() => qualityMenuOpen.value || lineMenuOpen.value)
// 原生全屏只渲染全屏元素内部，菜单弹层要挂到舞台里
const menuTarget = computed(() => (fullscreen.value ? stage.value : 'body'))
const showPausedOverlay = computed(() => isLive.value && paused.value)
const volumeIcon = computed(() =>
  muted.value || volume.value === 0 ? VolumeX : volume.value < 0.5 ? Volume1 : Volume2,
)
const overlay = computed(() => {
  if (playback.isConnecting.value) {
    return { title: '正在连接直播…', text: player.message.value, kao: '(っ˘ω˘ς )' }
  }
  if (player.state.value === 'error' || playback.error.value) {
    return { title: '连接断开了', text: playback.error.value || player.message.value, kao: '(｡•́︿•̀｡)', retry: true }
  }
  if (['failed', 'disconnected'].includes(player.state.value)) {
    return { title: '信号不太好', text: '可以试试重新连接，或者换条线路', kao: '(｡•́︿•̀｡)', retry: true }
  }
  return { title: '准备好就开始吧', text: '点下面的按钮连接直播信号', kao: '(๑•̀ㅂ•́)و✧' }
})

watch(video, (element) => player.attachVideo(element))
watch(replaying, (active) => {
  // 回看时直播画面继续在底下接收，只是静音，回到直播时无需重连
  if (video.value) video.value.muted = active || muted.value
  if (!active && video.value?.paused) video.value.play().catch(() => {})
  paused.value = activeVideo.value?.paused ?? true
  showControls()
})
watch(isLive, (live) => {
  if (live) showControls()
  else {
    window.clearTimeout(idleTimer)
    controlsVisible.value = true
    clearDanmu()
  }
})
watch(menuOpen, (open) => {
  if (!open) showControls()
})
watch(volume, (value) => {
  if (video.value) video.value.volume = value
  if (replayVideo.value) replayVideo.value.volume = value
  if (value > 0 && muted.value) setMuted(false)
  try {
    window.localStorage.setItem(VOLUME_STORAGE_KEY, String(value))
  } catch {
    // 忽略存储失败
  }
})

onMounted(() => {
  player.attachVideo(video.value)
  video.value.volume = volume.value
  replayVideo.value.volume = volume.value
  timeshift.attach(replayVideo.value)
  document.addEventListener('fullscreenchange', syncFullscreen)
  document.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.clearTimeout(idleTimer)
  document.removeEventListener('fullscreenchange', syncFullscreen)
  document.removeEventListener('keydown', handleKeydown)
  setWebFullscreen(false)
})

function readStoredVolume() {
  try {
    const stored = Number(window.localStorage.getItem(VOLUME_STORAGE_KEY))
    return Number.isFinite(stored) && stored >= 0 && stored <= 1 ? stored : 0.8
  } catch {
    return 0.8
  }
}

/* ── 播放控制 ── */
function togglePlay() {
  const element = activeVideo.value
  if (!element) return
  if (element.paused) element.play().catch(() => toast.error('浏览器阻止了播放，请再点一次'))
  else element.pause()
}

/** 两个画面的播放事件都会到这里，只认当前显示的那个 */
function syncPaused(event) {
  if (event.target === activeVideo.value) paused.value = event.target.paused
}

function setMuted(value) {
  muted.value = value
  if (video.value) video.value.muted = value || replaying.value
  if (replayVideo.value) replayVideo.value.muted = value
}

function toggleMute() {
  if (muted.value || volume.value === 0) {
    if (volume.value === 0) volume.value = 0.5
    setMuted(false)
  } else {
    setMuted(true)
  }
}

/* ── 控制栏自动隐藏 ── */
function showControls() {
  controlsVisible.value = true
  window.clearTimeout(idleTimer)
  if (!isLive.value) return
  const delay = fullscreen.value || webFullscreen.value ? CONTROLS_IDLE_DELAY_FULLSCREEN : CONTROLS_IDLE_DELAY
  idleTimer = window.setTimeout(() => {
    // 鼠标点击留下的焦点不算，只有键盘焦点或正在输入弹幕时才保持显示
    if (menuOpen.value || controls.value?.matches(':hover, :has(:focus-visible)')) showControls()
    else controlsVisible.value = false
  }, delay)
}

/* ── 时移回看 ── */
function commitSeek(value) {
  scrubbing.value = null
  timeshift.seek(value)
  showControls()
}

/* ── 全屏 ── */
function syncFullscreen() {
  fullscreen.value = document.fullscreenElement === stage.value
  showControls()
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (stage.value?.requestFullscreen) {
      setWebFullscreen(false)
      await stage.value.requestFullscreen()
    } else toast('当前浏览器不支持全屏')
  } catch (reason) {
    toast.error(reason?.message || '无法进入全屏')
  }
}

async function toggleWebFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  setWebFullscreen(!webFullscreen.value)
}

function setWebFullscreen(active) {
  webFullscreen.value = active
  document.documentElement.classList.toggle('overflow-hidden', active)
  showControls()
}

function handleKeydown(event) {
  if (event.key === 'Escape' && webFullscreen.value) setWebFullscreen(false)
}

async function exitAllFullscreen() {
  setWebFullscreen(false)
  if (document.fullscreenElement === stage.value) await document.exitFullscreen().catch(() => {})
}

/* ── 弹幕与比心 ── */
function sendDanmu() {
  const text = danmuText.value.trim()
  if (!text) return
  if (!room.sendMessage(text)) {
    toast.error('房间还在连接中，稍等一下哦')
    return
  }
  danmuText.value = ''
  showControls()
}

function sendHeart() {
  const id = heartId++
  hearts.value = [...hearts.value.slice(-11), { id, dx: `${Math.round((Math.random() - 0.5) * 120)}px` }]
  burstFrom(heartButton.value, { count: 6, kinds: ['heart'], spread: 40, up: 30 })
}

function removeHeart(id) {
  hearts.value = hearts.value.filter((heart) => heart.id !== id)
}

async function changeLine(value) {
  if (value === playback.line.value) return
  try {
    await playback.switchLine(value)
    toast.success(value === 'line2' ? '已切换到 IPv6 备用线路' : '已切换到默认线路')
  } catch (reason) {
    toast.error(reason?.message || String(reason))
  }
}

async function changeQuality(value) {
  if (value === playback.quality.value) return
  const live = player.active.value
  if (live && value !== 'source') toast('正在准备这个画质，首次切换需要几秒钟')
  await playback.switchQuality(value)
  if (!live) return
  if (playback.error.value) toast.error(playback.error.value)
  else toast.success(`已切换到${playback.qualityLabel.value}`)
}

defineExpose({ exitAllFullscreen })
</script>

<template>
  <div
    class="relative rounded-[34px] border-2 border-line bg-white p-3 shadow-float outline-2 -outline-offset-[7px] outline-stitch outline-dashed"
  >
    <!-- 蝴蝶结 -->
    <svg
      class="absolute -top-[26px] left-1/2 z-[4] w-[84px] -translate-x-1/2 drop-shadow-[0_3px_4px_rgb(245_122_174/0.3)]"
      viewBox="0 0 84 48"
      aria-hidden="true"
    >
      <path d="M42 24C34 10 14 0 6 8s6 28 36 16z" fill="#FFB5D2" stroke="#F57AAE" stroke-width="2.5" />
      <path d="M42 24c8-14 28-24 36-16s-6 28-36 16z" fill="#FFB5D2" stroke="#F57AAE" stroke-width="2.5" />
      <path
        d="M38 28l-9 18 8-3 4 5 1-20zm8 0l9 18-8-3-4 5-1-20z"
        fill="#FFB5D2"
        stroke="#F57AAE"
        stroke-width="2"
        stroke-linejoin="round"
      />
      <circle cx="42" cy="24" r="7" fill="#F57AAE" />
      <path d="M16 12c4-2 10 0 14 6" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round" opacity=".7" />
    </svg>

    <div
      ref="stage"
      :class="[
        'group/stage overflow-hidden bg-[#2e1e2a] [container-type:inline-size]',
        // relative 与 fixed 不能同时出现：生成的 CSS 中 relative 在后，会覆盖 fixed
        webFullscreen ? 'fixed inset-0 z-50 rounded-none' : 'relative aspect-video rounded-3xl',
        fullscreen && 'rounded-none',
        isLive && !controlsVisible && 'cursor-none',
      ]"
      @pointermove="showControls"
      @pointerdown="showControls"
    >
      <video
        ref="video"
        class="size-full object-contain"
        playsinline
        autoplay
        @play="syncPaused"
        @pause="syncPaused"
        @click="togglePlay"
      />
      <!-- 时移回看：盖在直播画面上，直播连接保持不断 -->
      <video
        v-show="replaying"
        ref="replayVideo"
        class="absolute inset-0 size-full bg-[#2e1e2a] object-contain"
        playsinline
        @play="syncPaused"
        @pause="syncPaused"
        @click="togglePlay"
      />

      <!-- 弹幕 -->
      <div v-if="danmuEnabled" class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span
          v-for="item in danmuItems"
          :key="item.key"
          :class="['danmu', item.message.authorId === room.viewerProfile.id && 'danmu-mine']"
          :style="{ top: `${4 + (item.lane * 80) / lanes}%` }"
          @animationend="removeDanmu(item.key)"
        >
          {{ item.text }}
        </span>
      </div>

      <!-- 比心 -->
      <div class="pointer-events-none absolute inset-0" aria-hidden="true">
        <svg
          v-for="heart in hearts"
          :key="heart.id"
          class="float-heart"
          :style="{ '--dx': heart.dx }"
          viewBox="0 0 24 24"
          @animationend="removeHeart(heart.id)"
        >
          <path
            fill="#FF95BF"
            stroke="#fff"
            stroke-width="1.5"
            d="M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.7 3.8 4.2 7.3C19.5 16.4 12 21 12 21z"
          />
        </svg>
      </div>

      <!-- 未开始 / 连接中 / 出错 -->
      <div
        v-if="!isLive"
        class="absolute inset-0 grid place-content-center justify-items-center gap-2 bg-[radial-gradient(circle_at_50%_40%,#4a2d40,#2e1e2a)] p-6 text-center text-white"
        role="status"
      >
        <p class="kao text-2xl !text-pink-300" aria-hidden="true">{{ overlay.kao }}</p>
        <p class="font-display text-2xl">{{ overlay.title }}</p>
        <p class="max-w-md text-sm text-white/70">{{ overlay.text }}</p>
        <button
          v-if="!playback.isConnecting.value"
          type="button"
          class="btn btn-candy btn-lg mt-3"
          @click="playback.start()"
        >
          <RefreshCw v-if="overlay.retry" class="size-5" aria-hidden="true" />
          <Play v-else class="size-5" fill="currentColor" aria-hidden="true" />
          {{ overlay.retry ? '重新连接' : '连接直播' }}
        </button>
        <LoaderCircle v-else class="mt-3 size-8 animate-spin text-pink-300" aria-hidden="true" />
      </div>

      <!-- 暂停（含浏览器阻止自动播放） -->
      <button
        v-if="showPausedOverlay"
        type="button"
        class="absolute inset-0 grid place-items-center bg-black/30"
        aria-label="继续播放"
        @click="togglePlay"
      >
        <span class="grid size-20 place-items-center rounded-full bg-white/90 text-pink-500 shadow-float">
          <Play class="ml-1 size-9" fill="currentColor" aria-hidden="true" />
        </span>
      </button>

      <!-- LIVE 角标 -->
      <span v-if="isLive && replaying" class="live-pill absolute top-3 left-3 [background:var(--color-lilac-ink)]">
        <History class="size-3" aria-hidden="true" />回看中
      </span>
      <span v-else-if="isLive" class="live-pill absolute top-3 left-3">
        <Heart class="size-3 animate-beat" fill="currentColor" aria-hidden="true" />LIVE
      </span>

      <!-- 控制栏 -->
      <div
        v-if="isLive"
        ref="controls"
        :class="[
          'absolute inset-x-2.5 bottom-2.5 flex flex-wrap items-center gap-1.5 rounded-[22px] bg-white/90 px-2.5 py-2 shadow-[0_6px_18px_rgb(0_0_0/0.15)] backdrop-blur-md transition duration-200',
          !controlsVisible &&
            'pointer-events-none translate-y-2 opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:translate-y-0 has-[:focus-visible]:opacity-100',
        ]"
        @focusin="showControls"
      >
        <div v-if="showTimeline" class="flex basis-full items-center gap-2.5 px-1.5 pb-0.5">
          <div class="min-w-0 flex-1">
            <UiSlider
              v-model="timelineValue"
              label="回看进度"
              :max="Math.max(1, timeshift.duration.value)"
              :step="1"
              @commit="commitSeek"
            />
          </div>
          <span class="w-16 flex-none text-right text-xs font-bold text-pink-ink tabular-nums">{{
            timelineLabel
          }}</span>
          <button v-if="replaying" type="button" class="player-pill" @click="timeshift.exit()">
            <Radio class="size-3.5" aria-hidden="true" />回到直播
          </button>
        </div>
        <button type="button" class="player-button" :aria-label="paused ? '播放' : '暂停'" @click="togglePlay">
          <Play v-if="paused" class="size-5" fill="currentColor" aria-hidden="true" />
          <Pause v-else class="size-5" fill="currentColor" aria-hidden="true" />
        </button>
        <button type="button" class="player-button" :aria-label="muted ? '取消静音' : '静音'" @click="toggleMute">
          <component :is="volumeIcon" class="size-5" aria-hidden="true" />
        </button>
        <div class="w-20 max-sm:hidden">
          <UiSlider v-model="volume" label="音量" />
        </div>

        <form
          class="mx-1 flex min-h-10 min-w-0 flex-[1_1_220px] items-center gap-1.5 rounded-full border-2 border-line bg-pink-50 py-0 pr-1 pl-3.5 focus-within:border-pink-300"
          @submit.prevent="sendDanmu"
        >
          <input
            v-model="danmuText"
            type="text"
            :maxlength="CHAT_TEXT_MAX_LENGTH"
            autocomplete="off"
            aria-label="发送弹幕"
            placeholder="发条弹幕吧～"
            class="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          />
          <!-- 糖果按钮底部有 4px 投影，上移一半让整体视觉居中 -->
          <button type="submit" class="btn btn-candy btn-sm mb-1 !min-h-[30px]" :disabled="!danmuText.trim()">
            <Send class="size-3.5" aria-hidden="true" />发送
          </button>
        </form>

        <button ref="heartButton" type="button" class="player-button" aria-label="比心" title="比心" @click="sendHeart">
          <Heart class="size-5 text-pink-400" fill="currentColor" aria-hidden="true" />
        </button>
        <button type="button" class="player-pill" :aria-pressed="danmuEnabled" @click="danmuEnabled = !danmuEnabled">
          弹幕 {{ danmuEnabled ? '开' : '关' }}
        </button>

        <UiMenu
          v-if="playback.qualityOptions.value.length > 1"
          v-model:open="qualityMenuOpen"
          side="top"
          align="end"
          :to="menuTarget"
        >
          <template #trigger>
            <button type="button" class="player-pill" aria-label="切换画质">
              <Gauge class="size-3.5" aria-hidden="true" />{{ playback.qualityLabel.value }}
            </button>
          </template>
          <DropdownMenuRadioGroup :model-value="playback.quality.value" @update:model-value="changeQuality">
            <DropdownMenuRadioItem
              v-for="option in playback.qualityOptions.value"
              :key="option.value"
              :value="option.value"
              :disabled="playback.isConnecting.value"
              class="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 text-sm outline-none data-[disabled]:cursor-default data-[disabled]:opacity-60 data-[highlighted]:bg-pink-50 data-[highlighted]:text-pink-ink data-[state=checked]:font-bold data-[state=checked]:text-pink-ink"
            >
              <Check :class="['size-4', playback.quality.value !== option.value && 'invisible']" aria-hidden="true" />
              <span class="flex-1">{{ option.label }}</span>
              <small class="font-normal text-muted">{{ option.detail }}</small>
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </UiMenu>

        <UiMenu v-model:open="lineMenuOpen" side="top" align="end" :to="menuTarget">
          <template #trigger>
            <button type="button" class="player-pill" aria-label="切换线路">
              <Route class="size-3.5" aria-hidden="true" />{{ playback.lineLabel.value }}
            </button>
          </template>
          <DropdownMenuRadioGroup :model-value="playback.line.value" @update:model-value="changeLine">
            <DropdownMenuRadioItem
              v-for="option in playback.lineOptions.value"
              :key="option.value"
              :value="option.value"
              :disabled="option.value === 'custom'"
              class="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 text-sm outline-none data-[disabled]:cursor-default data-[disabled]:opacity-60 data-[highlighted]:bg-pink-50 data-[highlighted]:text-pink-ink data-[state=checked]:font-bold data-[state=checked]:text-pink-ink"
            >
              <Check :class="['size-4', playback.line.value !== option.value && 'invisible']" aria-hidden="true" />
              {{ option.label }}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </UiMenu>

        <button
          type="button"
          class="player-button"
          :aria-label="webFullscreen ? '退出网页全屏' : '网页全屏'"
          :aria-pressed="webFullscreen"
          :title="webFullscreen ? '退出网页全屏' : '网页全屏'"
          @click="toggleWebFullscreen"
        >
          <SquareArrowUpLeft v-if="webFullscreen" class="size-[18px]" aria-hidden="true" />
          <SquareArrowOutUpRight v-else class="size-[18px]" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="player-button"
          :aria-label="fullscreen ? '退出全屏' : '全屏'"
          :title="fullscreen ? '退出全屏' : '全屏'"
          @click="toggleFullscreen"
        >
          <Minimize v-if="fullscreen" class="size-[18px]" aria-hidden="true" />
          <Maximize v-else class="size-[18px]" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference '../../styles/main.css';

.player-button {
  @apply grid size-[38px] flex-none place-items-center rounded-full text-pink-ink transition-colors hover:bg-pink-100;
}

.player-pill {
  @apply inline-flex min-h-[34px] flex-none items-center gap-1 rounded-full border-2 border-line bg-white px-3 text-xs font-bold text-pink-ink hover:border-pink-300 aria-pressed:bg-pink-100;
}

.danmu {
  position: absolute;
  left: 100%;
  white-space: nowrap;
  color: #fff;
  font-size: clamp(14px, 2.4cqw, 22px);
  font-weight: 700;
  text-shadow:
    0 1px 3px rgb(80 20 50 / 0.9),
    0 0 8px rgb(80 20 50 / 0.5);
  animation: danmu-fly 9s linear forwards;
  will-change: transform;
}

.danmu-mine {
  padding: 0 12px;
  border: 2px solid var(--color-pink-300);
  border-radius: 9999px;
  background: rgb(255 255 255 / 0.12);
}

@keyframes danmu-fly {
  to {
    transform: translateX(calc(-100cqw - 100%));
  }
}

.float-heart {
  position: absolute;
  right: 70px;
  bottom: 80px;
  width: 30px;
  animation: heart-rise 1.8s ease-out forwards;
  filter: drop-shadow(0 2px 3px rgb(0 0 0 / 0.2));
}

@keyframes heart-rise {
  0% {
    transform: translate(0, 0) scale(0.6);
    opacity: 0;
  }
  15% {
    opacity: 1;
  }
  100% {
    transform: translate(var(--dx), -260px) scale(1.25);
    opacity: 0;
  }
}
</style>
