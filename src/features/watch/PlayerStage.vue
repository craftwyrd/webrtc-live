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
  VolumeX,
} from '@lucide/vue'
import { useBackClose } from '@/composables/useBackClose'
import { useToast } from '@/composables/useToast'
import { CHAT_TEXT_MAX_LENGTH } from '@/composables/useWatchRoom'
import UiMenu from '@/components/ui/UiMenu.vue'
import UiSlider from '@/components/ui/UiSlider.vue'
import { useWatchContext } from './context'
import StageEffects from './StageEffects.vue'
import { usePlayerControls } from './usePlayerControls'

const CONTROLS_IDLE_DELAY = 3000
// 全屏时更快隐藏控制栏，减少对画面的遮挡
const CONTROLS_IDLE_DELAY_FULLSCREEN = 1500
/** 单击后等这么久再暂停，双击全屏时画面就不会先停一下 */
const DOUBLE_CLICK_DELAY = 250

const { room, playback } = useWatchContext()
const { toast } = useToast()

const stage = ref(null)
const video = ref(null)
const replayVideo = ref(null)
const controls = ref(null)
const heartButton = ref(null)
const menuHost = ref(null)
const danmuText = ref('')
const fullscreen = ref(false)
const webFullscreen = ref(false)
const controlsVisible = ref(true)
const qualityMenuOpen = ref(false)
const lineMenuOpen = ref(false)
let idleTimer = null
let clickTimer = null
/** 最近一次单击已经切换了播放状态 */
let clickApplied = false
/** 焦点是鼠标点出来的，不是按 Tab 移过去的。点过的按钮会留着焦点，但不算在操作它 */
let focusByPointer = false

const { isLive, offline } = playback
const {
  volume,
  muted,
  autoMuted,
  volumeIcon,
  paused,
  showPausedOverlay,
  overlay,
  danmuEnabled,
  danmuItems,
  removeDanmu,
  clearDanmu,
  hearts,
  removeHeart,
  timeshift,
  replaying,
  showTimeline,
  timelineValue,
  timelineLabel,
  commitTimeline,
  togglePlay,
  syncPaused,
  toggleMute,
  sendHeart,
  changeLine,
  changeQuality,
} = usePlayerControls({ video, replayVideo })

const menuOpen = computed(() => qualityMenuOpen.value || lineMenuOpen.value)
/**
 * 原生全屏只渲染全屏元素内部，菜单弹层要挂到舞台里。
 * 不能直接挂在舞台上：断线时控制栏和两个弹层一起移除，Vue 会找错插入位置而报错，控制栏就再也不出现
 */
const menuTarget = computed(() => (fullscreen.value ? menuHost.value : 'body'))

// 平板也用这个播放器：按返回键先关菜单、退出网页全屏
useBackClose(webFullscreen, () => setWebFullscreen(false))
useBackClose(menuOpen, closeMenus)

watch(replaying, showControls)
watch(isLive, (live) => {
  if (live) showControls()
  else {
    window.clearTimeout(idleTimer)
    controlsVisible.value = true
    clearDanmu()
    // 控制栏连同菜单一起消失，不关的话恢复后菜单会自己打开
    closeMenus()
  }
})
watch(menuOpen, (open) => {
  if (!open) showControls()
})

onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreen)
  document.addEventListener('keydown', handleKeydown)
  document.addEventListener('pointerdown', markPointer, true)
})

onBeforeUnmount(() => {
  window.clearTimeout(idleTimer)
  window.clearTimeout(clickTimer)
  document.removeEventListener('fullscreenchange', syncFullscreen)
  document.removeEventListener('keydown', handleKeydown)
  document.removeEventListener('pointerdown', markPointer, true)
  setWebFullscreen(false)
})

function closeMenus() {
  qualityMenuOpen.value = false
  lineMenuOpen.value = false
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
  commitTimeline(value)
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

async function exitAllFullscreen() {
  setWebFullscreen(false)
  if (document.fullscreenElement === stage.value) await document.exitFullscreen().catch(() => {})
}

/* ── 点击画面：单击播放 / 暂停，双击切换全屏 ── */
function handleClick(event) {
  window.clearTimeout(clickTimer)
  // 第二下由 handleDoubleClick 处理
  if (event.detail > 1) return
  clickApplied = false
  clickTimer = window.setTimeout(() => {
    clickApplied = true
    togglePlay()
  }, DOUBLE_CLICK_DELAY)
}

function handleDoubleClick() {
  // 两下隔得久，第一下已经生效，先还原
  if (clickApplied) togglePlay()
  toggleFullscreen()
}

/* ── 快捷键：空格播放 / 暂停，M 静音，F 全屏 ── */
const shortcuts = {
  ' ': togglePlay,
  m: toggleMute,
  f: () => (isLive.value ? toggleFullscreen() : exitAllFullscreen()),
}

function markPointer() {
  focusByPointer = true
}

function handleKeydown(event) {
  if (event.key === 'Tab') focusByPointer = false
  // 开着菜单或弹窗时，按键归它们用
  if (document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) return
  if (event.key === 'Escape') {
    if (webFullscreen.value) setWebFullscreen(false)
    return
  }
  const key = event.key?.toLowerCase()
  const { target } = event
  if (!shortcuts[key] || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
  if (target.closest('input, textarea, select')) return
  // 用键盘选中了按钮或滑块，空格是在操作它
  if (key === ' ' && target !== document.body && !focusByPointer) return
  // 没有画面时 F 只用来退出全屏，空格照常滚动页面
  if (!isLive.value && key !== 'f') return
  event.preventDefault()
  // 按住不放只算一次
  if (event.repeat) return
  // 一按键，浏览器就把鼠标点过的按钮当成键盘焦点，控制栏会一直不收起
  if (focusByPointer) target.blur()
  shortcuts[key]()
  showControls()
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
        @click="handleClick"
        @dblclick="handleDoubleClick"
      />
      <!-- 时移回看：盖在直播画面上，直播连接保持不断 -->
      <video
        v-show="replaying"
        ref="replayVideo"
        class="absolute inset-0 size-full bg-[#2e1e2a] object-contain"
        playsinline
        @play="syncPaused"
        @pause="syncPaused"
        @click="handleClick"
        @dblclick="handleDoubleClick"
      />

      <StageEffects
        :danmu="danmuEnabled ? danmuItems : []"
        :hearts="hearts"
        @danmu-end="removeDanmu"
        @heart-end="removeHeart"
      />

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
          v-if="!playback.isConnecting.value && !offline"
          type="button"
          class="btn btn-candy btn-lg mt-3"
          @click="playback.start()"
        >
          <RefreshCw v-if="overlay.retry" class="size-5" aria-hidden="true" />
          <Play v-else class="size-5" fill="currentColor" aria-hidden="true" />
          {{ overlay.retry ? '重新连接' : '连接直播' }}
        </button>
        <LoaderCircle v-else-if="!offline" class="mt-3 size-8 animate-spin text-pink-300" aria-hidden="true" />
      </div>

      <!-- 暂停（含浏览器阻止自动播放） -->
      <button
        v-if="showPausedOverlay"
        type="button"
        class="absolute inset-0 grid place-items-center bg-black/30"
        aria-label="继续播放"
        @click="handleClick"
        @dblclick="handleDoubleClick"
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
      <span
        v-else-if="offline"
        class="absolute top-3 left-3 rounded-full bg-black/40 px-3 py-1 text-xs font-bold text-white/85"
      >
        休息中
      </span>

      <!-- 没有画面时控制栏不显示，全屏里要另外给出退出的办法 -->
      <button
        v-if="!isLive && (fullscreen || webFullscreen)"
        type="button"
        class="absolute top-3 right-3 z-10 flex h-9 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-[13px] font-bold text-white hover:bg-black/70"
        @click="exitAllFullscreen"
      >
        <Minimize class="size-4" aria-hidden="true" />{{ fullscreen ? '退出全屏' : '退出网页全屏' }}
      </button>

      <!-- 浏览器只允许静音自动播放时，提示打开声音 -->
      <button
        v-if="isLive && autoMuted"
        type="button"
        class="absolute top-3 right-3 z-10 flex h-9 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-[13px] font-bold text-white hover:bg-black/70"
        @click="toggleMute"
      >
        <VolumeX class="size-4" aria-hidden="true" />点击打开声音
      </button>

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
        <button
          type="button"
          class="player-button"
          :aria-label="paused ? '播放' : '暂停'"
          :title="paused ? '播放（空格）' : '暂停（空格）'"
          @click="togglePlay"
        >
          <Play v-if="paused" class="size-5" fill="currentColor" aria-hidden="true" />
          <Pause v-else class="size-5" fill="currentColor" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="player-button"
          :aria-label="muted ? '取消静音' : '静音'"
          :title="muted ? '取消静音（M）' : '静音（M）'"
          @click="toggleMute"
        >
          <component :is="volumeIcon" class="size-5" aria-hidden="true" />
        </button>
        <div class="w-20 @max-[820px]:hidden">
          <UiSlider v-model="volume" label="音量" />
        </div>

        <form
          class="mx-1 flex min-h-10 min-w-0 flex-[1_1_130px] items-center gap-1.5 rounded-full border-2 border-line bg-pink-50 py-0 pr-1 pl-3.5 focus-within:border-pink-300 @max-[720px]:order-last @max-[720px]:basis-full"
          @submit.prevent="sendDanmu"
        >
          <input
            v-model="danmuText"
            type="text"
            :maxlength="CHAT_TEXT_MAX_LENGTH"
            autocomplete="off"
            aria-label="发送弹幕"
            placeholder="发条弹幕吧～"
            class="min-w-0 flex-1 bg-transparent text-[13px] outline-none pointer-coarse:text-base"
          />
          <!-- 糖果按钮底部有 4px 投影，上移一半让整体视觉居中 -->
          <button type="submit" class="btn btn-candy btn-sm mb-1 !min-h-[30px]" :disabled="!danmuText.trim()">
            <Send class="size-3.5" aria-hidden="true" />发送
          </button>
        </form>

        <button
          ref="heartButton"
          type="button"
          class="player-button @max-[720px]:ml-auto"
          aria-label="比心"
          title="比心"
          @click="sendHeart(heartButton)"
        >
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
          :title="fullscreen ? '退出全屏（F）' : '全屏（F）'"
          @click="toggleFullscreen"
        >
          <Minimize v-if="fullscreen" class="size-[18px]" aria-hidden="true" />
          <Maximize v-else class="size-[18px]" aria-hidden="true" />
        </button>
      </div>

      <!-- 全屏时菜单弹层的容器 -->
      <div ref="menuHost" />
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
</style>
