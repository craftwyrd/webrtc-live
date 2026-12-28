<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  Headphones,
  Heart,
  LoaderCircle,
  LockKeyhole,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  Settings,
  VolumeX,
  X,
} from '@lucide/vue'
import { backCloseSettled, useBackClose } from '@/composables/useBackClose'
import { useKeyboardInset } from '@/composables/useKeyboardInset'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { setToastContainer, useToast } from '@/composables/useToast'
import { burst } from '@/lib/fx'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiSheet from '@/components/ui/UiSheet.vue'
import AudienceList from './AudienceList.vue'
import MobileChatBar from './MobileChatBar.vue'
import MobileChatFeed from './MobileChatFeed.vue'
import MobileMoreSheet from './MobileMoreSheet.vue'
import MobilePlayerBar from './MobilePlayerBar.vue'
import MobileTimeline from './MobileTimeline.vue'
import StageEffects from './StageEffects.vue'
import VoiceDock from './VoiceDock.vue'
import { useWatchContext } from './context'
import { usePlayerControls } from './usePlayerControls'

const DOUBLE_TAP_DELAY = 260
/** 连续点赞时，两次点击之间不超过这么久都算点赞 */
const LIKE_COMBO_DELAY = 600
const CONTROLS_IDLE_DELAY = 4000
/** 比这更窄的画面按竖屏直播处理，铺满整个屏幕 */
const PORTRAIT_RATIO = 0.8

/** 横屏观看中。页面据此在全屏期间保持手机布局 */
const immersive = defineModel('immersive', { type: Boolean, default: false })
const emit = defineEmits(['profile', 'customize'])

const route = useRoute()
const router = useRouter()
const { room, playback, voice } = useWatchContext()
const { roomMeta, onlineUsers, roomVisibility } = room
const { isLive, isConnecting, offline } = playback
const { toast } = useToast()
const keyboardInset = useKeyboardInset()
// 限制最小宽度：有的手机弹出键盘后页面会变得宽大于高，不能当成横屏
const deviceLandscape = useMediaQuery('(orientation: landscape) and (min-width: 500px)')

const root = ref(null)
const stage = ref(null)
const frame = ref(null)
const video = ref(null)
const replayVideo = ref(null)
const heartButton = ref(null)
const feed = ref(null)
const chatBar = ref(null)
const videoRatio = ref(16 / 9)
const typing = ref(false)
/** 画面上的操作条；横屏时顶栏和底栏也跟着一起显示、隐藏 */
const controlsVisible = ref(true)
const audienceOpen = ref(false)
const voiceOpen = ref(false)
const moreOpen = ref(false)
const confirmClear = ref(false)
/** 已经尝试过系统横屏，仍是竖屏时改用 CSS 旋转 */
const landscapeReady = ref(false)
let idleTimer = null
let tapTimer = null
let lastLikeAt = 0
let tapClosesKeyboard = false

const rotated = computed(() => immersive.value && landscapeReady.value && !deviceLandscape.value)
const landscape = computed(() => deviceLandscape.value || rotated.value)

const controls = usePlayerControls({ video, replayVideo, showDanmu: () => landscape.value })
const {
  silent,
  autoMuted,
  paused,
  volumeIcon,
  showTimeline,
  showPausedOverlay,
  overlay,
  danmuEnabled,
  danmuItems,
  removeDanmu,
  clearDanmu,
  hearts,
  removeHeart,
  replaying,
  togglePlay,
  syncPaused,
  toggleMute,
  sendHeart,
} = controls

const coverScreen = computed(() => landscape.value || videoRatio.value < PORTRAIT_RATIO)
// 竖屏时顶栏、聊天和底栏一直显示，轻点画面只影响操作条
const showChrome = computed(() => !landscape.value || controlsVisible.value || !isLive.value || typing.value)
const showControls = computed(() => isLive.value && controlsVisible.value && !keyboardInset.value)
const sheetOpen = computed(() => audienceOpen.value || voiceOpen.value || moreOpen.value)
const audiencePreview = computed(() => onlineUsers.value.slice(0, 3))
const frameStyle = computed(() => ({
  '--stage-height': `min(calc(100vw / ${videoRatio.value}), 50dvh)`,
  '--keyboard': rotated.value ? '0px' : `${keyboardInset.value}px`,
}))

watch(landscape, () => {
  clearDanmu()
  controlsVisible.value = true
})
// 提示条要跟着画面一起转过来
watch(rotated, (active) => setToastContainer(active ? frame.value : null))
watch([landscape, controlsVisible, typing, sheetOpen, isLive, paused], scheduleHide)
watch(isLive, (live) => {
  if (!live) clearDanmu()
})

onMounted(() => {
  document.documentElement.classList.add('overflow-hidden')
  document.addEventListener('fullscreenchange', handleFullscreenChange)
})

// 面板（UiSheet）自己会处理返回键
useBackClose(immersive, exitLandscape)
useBackClose(confirmClear, () => (confirmClear.value = false))

onBeforeUnmount(() => {
  window.clearTimeout(idleTimer)
  window.clearTimeout(tapTimer)
  setToastContainer(null)
  document.documentElement.classList.remove('overflow-hidden')
  document.removeEventListener('fullscreenchange', handleFullscreenChange)
})

function syncRatio(event) {
  const { videoWidth, videoHeight } = event.target
  if (videoWidth && videoHeight) videoRatio.value = videoWidth / videoHeight
}

/* ── 点按画面：单击显示 / 隐藏操作条，双击点赞 ── */
function handlePointerDown() {
  tapClosesKeyboard = typing.value
}

function handleTap(event) {
  // 正在输入时，点画面只收起键盘
  if (tapClosesKeyboard) return
  const now = Date.now()
  if (tapTimer || now - lastLikeAt < LIKE_COMBO_DELAY) {
    window.clearTimeout(tapTimer)
    tapTimer = null
    lastLikeAt = now
    sendHeart()
    burst(event.clientX, event.clientY, { count: 8, kinds: ['heart'], spread: 60, up: 40 })
    return
  }
  // 全屏时坐标可能是旋转过的，但画面铺满，总在范围内
  const { left, right, top, bottom } = stage.value.getBoundingClientRect()
  const { clientX: x, clientY: y } = event
  const onVideo = x >= left && x <= right && y >= top && y <= bottom
  tapTimer = window.setTimeout(() => {
    tapTimer = null
    if (onVideo) controlsVisible.value = !controlsVisible.value
  }, DOUBLE_TAP_DELAY)
}

/** 一段时间不操作就收起操作条；暂停、输入或打开面板时保持显示 */
function scheduleHide() {
  window.clearTimeout(idleTimer)
  if (!controlsVisible.value || !isLive.value || paused.value || typing.value || sheetOpen.value) return
  idleTimer = window.setTimeout(() => (controlsVisible.value = false), CONTROLS_IDLE_DELAY)
}

/** 手指按在操作条上（如拖动进度）时先不收起 */
function holdControls() {
  window.clearTimeout(idleTimer)
}

/* ── 横屏观看 ── */
function toggleLandscape() {
  if (immersive.value) exitLandscape()
  else enterLandscape()
}

async function enterLandscape() {
  immersive.value = true
  // iPhone 不支持元素全屏，微信等内置浏览器可能不允许锁定方向，失败时用 CSS 旋转代替
  try {
    await root.value.requestFullscreen()
    await window.screen.orientation.lock('landscape')
  } catch {
    // 见上
  }
  // 等父组件把 immersive 传回来；期间可能已经退出横屏
  await nextTick()
  if (immersive.value) landscapeReady.value = true
}

function handleFullscreenChange() {
  if (!document.fullscreenElement) exitLandscape()
}

async function exitLandscape() {
  immersive.value = false
  landscapeReady.value = false
  if (document.fullscreenElement === root.value) await document.exitFullscreen().catch(() => {})
}

/** 这些弹窗挂在 body 上，全屏或旋转时看不到，先回到竖屏 */
async function leaveFor(action) {
  await exitLandscape()
  action()
}

/** 登录后回到这个房间 */
async function goLogin() {
  await backCloseSettled()
  router.push({ path: '/login', query: { next: route.fullPath } })
}

function clearChat() {
  room.clearMessages()
  toast.success('聊天记录已清空')
}

/** 离开房间时收起所有面板，清理待发送的图片 */
function reset() {
  chatBar.value?.clear()
  feed.value?.closePreview()
  audienceOpen.value = false
  voiceOpen.value = false
  moreOpen.value = false
  confirmClear.value = false
  exitLandscape()
}

defineExpose({ reset })
</script>

<template>
  <div
    ref="root"
    class="mobile-room fixed inset-0 z-30 touch-manipulation overflow-hidden bg-[#2e1e2a] text-white select-none"
    aria-label="直播间"
  >
    <div ref="frame" :class="rotated ? 'frame-rotated' : 'absolute inset-0'" :style="frameStyle">
      <div class="absolute inset-0 bg-[radial-gradient(circle_at_50%_25%,#5b3650,#2e1e2a_70%)]" />

      <!-- 画面：横向直播靠上放置，竖向直播或横屏时铺满 -->
      <div
        ref="stage"
        :class="['absolute', coverScreen ? 'inset-0' : 'stage-top inset-x-0 h-(--stage-height) bg-black/30']"
      >
        <video
          ref="video"
          :class="['size-full', coverScreen && !landscape ? 'object-cover' : 'object-contain']"
          playsinline
          autoplay
          @play="syncPaused"
          @pause="syncPaused"
          @loadedmetadata="syncRatio"
          @resize="syncRatio"
        />
        <!-- 时移回看：盖在直播画面上，直播连接保持不断 -->
        <video
          v-show="replaying"
          ref="replayVideo"
          class="absolute inset-0 size-full bg-[#2e1e2a] object-contain"
          playsinline
          @play="syncPaused"
          @pause="syncPaused"
        />
      </div>

      <!-- 画面铺满时给上下的文字垫一层暗色 -->
      <div
        v-if="coverScreen && showChrome"
        class="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.45),transparent_22%,transparent_60%,rgb(0_0_0/0.5))]"
      />
      <div class="absolute inset-0" @pointerdown="handlePointerDown" @click="handleTap" />

      <!-- 未开始 / 连接中 / 出错 / 暂停 -->
      <div
        :class="[
          'pointer-events-none absolute grid place-content-center justify-items-center gap-1.5 px-6 text-center',
          coverScreen ? 'inset-0' : 'stage-top inset-x-0 h-(--stage-height)',
        ]"
      >
        <template v-if="!isLive">
          <LoaderCircle v-if="isConnecting && !offline" class="size-8 animate-spin text-pink-300" aria-hidden="true" />
          <p v-if="offline" class="kao text-2xl !text-pink-300" aria-hidden="true">{{ overlay.kao }}</p>
          <div role="status">
            <p class="font-display text-xl">{{ overlay.title }}</p>
            <p class="mt-1 text-sm text-white/75">{{ overlay.text }}</p>
          </div>
          <button
            v-if="!isConnecting && !offline"
            type="button"
            class="pointer-events-auto mt-2 flex h-11 items-center gap-2 rounded-full bg-pink-300 px-6 text-sm font-bold text-candy"
            @click="playback.start()"
          >
            <RefreshCw v-if="overlay.retry" class="size-4" aria-hidden="true" />
            <Play v-else class="size-4" fill="currentColor" aria-hidden="true" />
            {{ overlay.retry ? '重新连接' : '连接直播' }}
          </button>
        </template>
        <button
          v-else-if="showPausedOverlay"
          type="button"
          class="pointer-events-auto grid size-16 place-items-center rounded-full bg-black/45"
          aria-label="继续播放"
          @click="togglePlay"
        >
          <Play class="ml-1 size-8" fill="currentColor" aria-hidden="true" />
        </button>
      </div>

      <!-- 横向直播的操作条贴在画面底部 -->
      <Transition name="chrome">
        <div
          v-if="!coverScreen && showControls"
          class="stage-top pointer-events-none absolute inset-x-0 flex h-(--stage-height) flex-col justify-end"
        >
          <MobilePlayerBar
            class="pointer-events-auto bg-linear-to-t from-black/60 to-transparent px-1.5 pt-6 pb-1"
            :controls="controls"
            @toggle-fullscreen="toggleLandscape"
            @pointerdown.capture="holdControls"
            @pointerup.capture="scheduleHide"
            @pointercancel.capture="scheduleHide"
          />
        </div>
      </Transition>

      <StageEffects
        :danmu="landscape && danmuEnabled ? danmuItems : []"
        :hearts="hearts"
        @danmu-end="removeDanmu"
        @heart-end="removeHeart"
      />

      <button
        v-if="isLive && autoMuted"
        type="button"
        :class="[
          'absolute left-3 z-10 flex h-9 items-center gap-1.5 rounded-full bg-black/55 px-3.5 text-[13px] font-bold',
          coverScreen ? 'below-header' : 'on-stage',
        ]"
        @click="toggleMute"
      >
        <VolumeX class="size-4" aria-hidden="true" />点按打开声音
      </button>

      <Transition name="chrome">
        <div v-show="showChrome" class="pointer-events-none absolute inset-0">
          <!-- 顶栏 -->
          <header class="bar-top absolute inset-x-0 top-0 flex items-center gap-2 *:pointer-events-auto">
            <div class="flex h-11 max-w-[56%] min-w-0 items-center gap-2 rounded-full bg-black/35 pr-4 pl-1">
              <UiAvatar :name="roomMeta.host.name" :color="roomMeta.host.color" :size="36" />
              <div class="min-w-0">
                <h1 class="flex items-center gap-1 text-sm leading-tight font-bold">
                  <LockKeyhole
                    v-if="roomVisibility === 'private'"
                    class="size-3 flex-none"
                    aria-label="私密房间，已受邀"
                  />
                  <span class="truncate">{{ roomMeta.title }}</span>
                </h1>
                <p class="flex items-center gap-1 text-[11px] leading-tight text-white/75">
                  <span v-if="isLive" class="size-1.5 flex-none rounded-full bg-pink-400" aria-hidden="true" />
                  <span class="truncate">{{
                    replaying ? '回看中' : isLive ? '直播中' : offline ? '休息中' : roomMeta.host.name
                  }}</span>
                </p>
              </div>
            </div>
            <button
              type="button"
              class="ml-auto flex h-11 flex-none items-center"
              :aria-label="`${onlineUsers.length} 人在看，查看观众列表`"
              @click="audienceOpen = true"
            >
              <UiAvatar
                v-for="(user, index) in audiencePreview"
                :key="user.id"
                :name="user.name"
                :color="user.color"
                :size="30"
                :class="index > 0 && '-ml-2'"
              />
              <span class="ml-1.5 min-w-8 rounded-full bg-black/35 px-2.5 py-1.5 text-center text-xs font-bold">{{
                onlineUsers.length
              }}</span>
            </button>
            <button
              v-if="immersive"
              type="button"
              class="-mr-2 grid size-11 flex-none place-items-center"
              aria-label="退出横屏"
              @click="exitLandscape"
            >
              <X class="size-6" aria-hidden="true" />
            </button>
            <RouterLink v-else to="/" class="-mr-2 grid size-11 flex-none place-items-center" aria-label="回直播大厅">
              <X class="size-6" aria-hidden="true" />
            </RouterLink>
          </header>

          <!-- 聊天与底栏 -->
          <div
            :class="[
              'bar-bottom absolute inset-x-0 bottom-(--keyboard) flex flex-col justify-end gap-2.5',
              landscape ? 'h-auto' : coverScreen || keyboardInset ? 'h-[42%]' : 'chat-below-stage',
              landscape && 'flat',
            ]"
            @pointerdown.capture="holdControls"
            @pointerup.capture="scheduleHide"
            @pointercancel.capture="scheduleHide"
          >
            <MobileChatFeed v-show="!landscape" ref="feed" class="pointer-events-auto w-[80%]" />

            <!-- 画面铺满时操作条放在输入栏上方，避免和聊天重叠 -->
            <MobilePlayerBar
              v-if="coverScreen && !landscape && showControls"
              class="pointer-events-auto -mx-2 -my-1.5"
              :controls="controls"
              :can-fullscreen="false"
            />

            <!-- 横屏时进度条单独一行，其余操作和输入框并成一行 -->
            <MobileTimeline
              v-if="landscape && showTimeline && showControls && !typing"
              :controls="controls"
              class="pointer-events-auto px-1"
            />

            <MobileChatBar
              ref="chatBar"
              v-model:typing="typing"
              :flat="landscape"
              :class="['pointer-events-auto', landscape && !typing && '-mx-2 -mt-1.5']"
              @sent="feed?.scrollToBottom(true)"
            >
              <template v-if="landscape && isLive" #leading>
                <button type="button" class="round-button" :aria-label="paused ? '播放' : '暂停'" @click="togglePlay">
                  <Play v-if="paused" class="size-6" fill="currentColor" aria-hidden="true" />
                  <Pause v-else class="size-6" fill="currentColor" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="round-button"
                  :aria-label="silent ? '打开声音' : '静音'"
                  @click="toggleMute"
                >
                  <component :is="volumeIcon" class="size-5" aria-hidden="true" />
                </button>
              </template>
              <button
                v-if="landscape"
                type="button"
                class="round-button"
                aria-label="弹幕"
                :aria-pressed="danmuEnabled"
                @click="danmuEnabled = !danmuEnabled"
              >
                <span
                  :class="[
                    'grid size-6 place-items-center rounded-md border-2 text-xs font-bold',
                    danmuEnabled ? 'border-pink-300 bg-pink-300 text-candy' : 'border-white/60 text-white/60',
                  ]"
                  >弹</span
                >
              </button>
              <button
                type="button"
                :class="['round-button', voice.active.value && '!bg-mint !text-mint-ink']"
                :aria-label="voice.active.value ? '语音房（已加入）' : '语音房'"
                @click="voiceOpen = true"
              >
                <Headphones class="size-5" aria-hidden="true" />
              </button>
              <button type="button" class="round-button" aria-label="设置" @click="moreOpen = true">
                <Settings class="size-5" aria-hidden="true" />
              </button>
              <button
                ref="heartButton"
                type="button"
                class="round-button"
                aria-label="比心"
                @click="sendHeart(heartButton)"
              >
                <Heart class="size-5 text-pink-400" fill="currentColor" aria-hidden="true" />
              </button>
              <button
                v-if="landscape && isLive"
                type="button"
                class="round-button"
                :aria-label="immersive ? '退出全屏' : '全屏'"
                @click="toggleLandscape"
              >
                <Minimize v-if="immersive" class="size-5" aria-hidden="true" />
                <Maximize v-else class="size-5" aria-hidden="true" />
              </button>
            </MobileChatBar>
          </div>
        </div>
      </Transition>
    </div>

    <UiSheet
      v-model:open="audienceOpen"
      :title="`在线观众 ${onlineUsers.length}`"
      :to="frame || 'body'"
      :side="landscape"
    >
      <AudienceList />
    </UiSheet>
    <UiSheet v-model:open="voiceOpen" title="语音房" :to="frame || 'body'" :side="landscape">
      <VoiceDock />
    </UiSheet>
    <MobileMoreSheet
      v-model:open="moreOpen"
      :controls="controls"
      :to="frame || 'body'"
      :side="landscape"
      @login="leaveFor(goLogin)"
      @profile="leaveFor(() => emit('profile'))"
      @customize="leaveFor(() => emit('customize'))"
      @clear="leaveFor(() => (confirmClear = true))"
    />
    <UiConfirm
      v-model:open="confirmClear"
      title="清空聊天记录？"
      description="只会清掉你这台设备上看到的消息，不影响房间里的其他人。"
      confirm-text="清空"
      danger
      @confirm="clearChat"
    />
  </div>
</template>

<style scoped>
@reference '../../styles/main.css';

/* 顶栏高 44px，上下各留 10px */
.mobile-room {
  --header: calc(env(safe-area-inset-top) + 64px);
}

/* 竖着拿手机时把整个直播间顺时针转 90 度 */
.frame-rotated {
  --header: 64px;
  position: absolute;
  top: env(safe-area-inset-top);
  left: 100%;
  width: calc(100dvh - env(safe-area-inset-top));
  height: 100vw;
  transform: rotate(90deg);
  transform-origin: 0 0;
}

.stage-top {
  top: var(--header);
}

.on-stage {
  top: calc(var(--header) + 10px);
}

.below-header {
  top: calc(var(--header) + 4px);
}

.chat-below-stage {
  top: calc(var(--header) + var(--stage-height) + 8px);
}

.bar-top {
  padding: calc(var(--header) - 54px) max(14px, env(safe-area-inset-right)) 10px max(12px, env(safe-area-inset-left));
}

.bar-bottom {
  padding: 0 max(12px, env(safe-area-inset-right)) max(10px, env(safe-area-inset-bottom))
    max(12px, env(safe-area-inset-left));
}

.round-button {
  @apply grid size-11 flex-none place-items-center rounded-full bg-black/35 active:bg-black/55;
}

.flat .round-button {
  @apply bg-transparent active:bg-white/20;
}

.chrome-enter-active,
.chrome-leave-active {
  transition: opacity 0.2s ease;
}

.chrome-enter-from,
.chrome-leave-to {
  opacity: 0;
}
</style>
