<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronLeft, Heart, Users } from '@lucide/vue'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useLiveKitVoice } from '@/composables/useLiveKitVoice'
import { useToast } from '@/composables/useToast'
import { useWatchRoom } from '@/composables/useWatchRoom'
import { useWhepPlayer } from '@/composables/useWhepPlayer'
import { DEFAULT_APP, DEFAULT_STREAM } from '@/lib/rooms'
import { routeSegment } from '@/lib/whepUrl'
import AppHeader from '@/components/layout/AppHeader.vue'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import AccessGate from '@/features/watch/AccessGate.vue'
import ChatPanel from '@/features/watch/ChatPanel.vue'
import ConnectionCard from '@/features/watch/ConnectionCard.vue'
import MobileRoom from '@/features/watch/MobileRoom.vue'
import PlayerStage from '@/features/watch/PlayerStage.vue'
import ProfileDialog from '@/features/watch/ProfileDialog.vue'
import RoomInfoCard from '@/features/watch/RoomInfoCard.vue'
import SourceDialog from '@/features/watch/SourceDialog.vue'
import { provideWatchContext } from '@/features/watch/context'
import { usePlayback } from '@/features/watch/usePlayback'
import { usePlaybackReport } from '@/features/watch/usePlaybackReport'

const ACCESS_REFRESH_INTERVAL = 10000
/** 竖屏手机，或横过来的手机（又宽又矮的触屏） */
const MOBILE_QUERY = '(max-width: 767px), (max-width: 1023px) and (max-height: 500px) and (pointer: coarse)'

const route = useRoute()
const router = useRouter()
const { toast } = useToast()

const room = useWatchRoom()
const player = useWhepPlayer()
const voice = useLiveKitVoice()
const playback = usePlayback(
  { player, checkAccess: room.checkAccess, live: room.live, onAccessError: refreshAccess },
  routeSegment(route.query.app, DEFAULT_APP),
  routeSegment(route.query.stream, DEFAULT_STREAM),
)
provideWatchContext({ room, player, playback, voice })
usePlaybackReport({ room, player, playback })

const { roomMeta, viewerProfile, onlineUsers, canWatch, accessState, accessError, accessVersion } = room
const { app, stream, isLive } = playback

const isMobileScreen = useMediaQuery(MOBILE_QUERY)
const mobileLayout = ref(isMobileScreen.value)
/** 手机横屏观看中 */
const immersive = ref(false)
const mobileRoom = ref(null)
const stage = ref(null)
const chatPanel = ref(null)
const voiceAudio = ref(null)
const chatTab = ref('chat')
const profileOpen = ref(false)
const sourceOpen = ref(false)
const accessRefreshing = ref(false)
let accessTimer = null
let disposed = false

// 横屏观看会改变页面尺寸，期间不切换布局，否则播放器会被重建
watch([isMobileScreen, immersive], ([mobile, active]) => {
  if (!active) mobileLayout.value = mobile
})

// 失去观看权限时立即停止播放、语音和聊天
watch(
  canWatch,
  (allowed) => {
    if (!allowed) stopRoomActivity()
  },
  { flush: 'sync' },
)

// 主播修改了邀请名单后语音房会换成新的；多数情况下断线重进已经处理，这里兜住没收到断线通知的
watch(
  accessVersion,
  (version, previous) => {
    if (version === null || previous === null || version === previous) return
    if (voice.active.value && !voice.roomName.value.endsWith(version)) voice.rejoin()
  },
  { flush: 'sync' },
)

// 自动重进语音房也失败了；手动加入失败时由加入按钮提示
watch(voice.state, (state, previous) => {
  if (state === 'error' && previous === 'reconnecting') toast.error(`语音房已断开：${voice.message.value}`)
})

// 地址栏切换房间
watch(
  () => [route.query.app, route.query.stream],
  async () => {
    const nextApp = routeSegment(route.query.app, DEFAULT_APP)
    const nextStream = routeSegment(route.query.stream, DEFAULT_STREAM)
    if (nextApp === app.value && nextStream === stream.value) return
    stopRoomActivity()
    playback.setRoom(nextApp, nextStream)
    await loadCurrentRoom()
  },
)

onMounted(async () => {
  voice.attachAudioContainer(voiceAudio.value)
  accessTimer = window.setInterval(refreshAccess, ACCESS_REFRESH_INTERVAL)
  window.addEventListener('focus', refreshAccess)
  await Promise.allSettled([playback.switchLine('line1'), loadCurrentRoom()])
})

onBeforeUnmount(() => {
  disposed = true
  window.clearInterval(accessTimer)
  window.removeEventListener('focus', refreshAccess)
  stopRoomActivity()
  playback.dispose()
})

function stopRoomActivity() {
  playback.stop()
  voice.disconnect()
  room.disconnectPresence()
  profileOpen.value = false
  sourceOpen.value = false
  chatTab.value = 'chat'
  chatPanel.value?.reset()
  stage.value?.exitAllFullscreen()
  mobileRoom.value?.reset()
}

async function loadCurrentRoom() {
  try {
    await room.loadRoom(app.value, stream.value)
  } catch (reason) {
    if (!disposed) toast.error(reason?.message || String(reason))
  }
}

async function refreshAccess() {
  if (disposed || accessRefreshing.value) return
  accessRefreshing.value = true
  const wasAllowed = canWatch.value
  const target = [app.value, stream.value]
  try {
    const allowed = await room.checkAccess(...target)
    const sameRoom = target[0] === app.value && target[1] === stream.value
    if (allowed && !disposed && sameRoom && (!wasAllowed || room.roomError.value)) await loadCurrentRoom()
  } finally {
    accessRefreshing.value = false
  }
}

async function saveSource(source) {
  const wasPlaying = player.active.value || playback.offline.value
  stopRoomActivity()
  playback.applySource(source)
  await router.replace({ query: { ...route.query, app: source.app, stream: source.stream } })
  await loadCurrentRoom()
  if (!canWatch.value) return
  toast.success('播放源已保存')
  if (wasPlaying) await playback.start()
}

async function showAudience() {
  chatTab.value = 'people'
  await nextTick()
  chatPanel.value?.$el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}
</script>

<template>
  <MobileRoom
    v-if="canWatch && mobileLayout"
    ref="mobileRoom"
    v-model:immersive="immersive"
    @profile="profileOpen = true"
    @customize="sourceOpen = true"
  />
  <template v-else>
    <AppHeader wide :account="false">
      <template #start>
        <UiButton variant="ghost" to="/" class="!pr-4 !pl-2.5">
          <ChevronLeft class="size-[18px]" aria-hidden="true" />回大厅
        </UiButton>
        <div v-if="canWatch" class="flex min-w-0 items-center gap-3 max-sm:hidden">
          <UiAvatar :name="roomMeta.host.name" :color="roomMeta.host.color" :size="42" ears />
          <div class="min-w-0">
            <p class="truncate font-display text-[19px] text-pink-ink">{{ roomMeta.title }}</p>
            <p class="truncate text-xs text-muted">{{ roomMeta.host.name }} · {{ app }}/{{ stream }}</p>
          </div>
        </div>
      </template>
      <template #actions>
        <template v-if="canWatch">
          <button
            type="button"
            class="flex min-h-[46px] items-center gap-2 rounded-full border-2 border-line bg-white py-0 pr-4 pl-2 text-sm hover:border-pink-300"
            :aria-label="`${onlineUsers.length} 人在看，查看观众列表`"
            @click="showAudience"
          >
            <span v-if="isLive" class="live-pill !px-2 !py-0.5">
              <Heart class="size-3 animate-beat" fill="currentColor" aria-hidden="true" />LIVE
            </span>
            <Users v-else class="ml-1.5 size-4 text-pink-400" aria-hidden="true" />
            <span
              ><strong>{{ onlineUsers.length }}</strong> 人在看</span
            >
          </button>
          <button
            type="button"
            class="flex min-h-[46px] max-w-[200px] items-center gap-2 rounded-full border-2 border-line bg-white py-0 pr-4 pl-1.5 text-sm font-medium hover:border-pink-300"
            aria-label="修改我的昵称与装扮"
            @click="profileOpen = true"
          >
            <UiAvatar :name="viewerProfile.name" :color="viewerProfile.color" ears />
            <span class="truncate max-sm:hidden">{{ viewerProfile.name }}</span>
          </button>
        </template>
      </template>
    </AppHeader>

    <AccessGate
      v-if="!canWatch"
      :state="accessState"
      :message="accessError"
      :refreshing="accessRefreshing"
      @retry="refreshAccess"
    />
    <div v-else class="mx-auto flex max-w-[1400px] flex-wrap items-start gap-6 px-4 pt-6 pb-10 sm:px-6">
      <section class="min-w-0 flex-[999_1_640px] pt-3.5" aria-label="直播画面">
        <PlayerStage ref="stage" />
        <div class="mt-6 flex flex-wrap items-start gap-4">
          <RoomInfoCard class="min-w-0 flex-[1_1_360px]" />
          <ConnectionCard class="min-w-0 flex-[1_1_320px] lg:max-w-[400px]" @customize="sourceOpen = true" />
        </div>
      </section>
      <ChatPanel
        ref="chatPanel"
        v-model:tab="chatTab"
        class="mt-3.5 h-[min(760px,calc(100dvh-110px))] min-h-[480px] min-w-[300px] flex-[1_1_340px] lg:max-w-[420px]"
      />
    </div>
  </template>

  <SourceDialog v-model:open="sourceOpen" @save="saveSource" />
  <ProfileDialog v-model:open="profileOpen" />
  <div ref="voiceAudio" class="hidden" aria-hidden="true" />
</template>
