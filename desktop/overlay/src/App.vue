<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isConfigured, settings } from '@/composables/useSettings'
import { usePresence } from '@/composables/usePresence'
import { useVoice } from '@/composables/useVoice'
import { useWindowControls } from '@/composables/useWindowControls'
import { parseImportLink } from '@/lib/importLink'
import AudiencePanel from '@/components/AudiencePanel.vue'
import ImportDialog from '@/components/ImportDialog.vue'
import MessageList from '@/components/MessageList.vue'
import SettingsPanel from '@/components/SettingsPanel.vue'
import TitleBar from '@/components/TitleBar.vue'
import VoiceDock from '@/components/VoiceDock.vue'
import WelcomeCard from '@/components/WelcomeCard.vue'

const presence = usePresence()
const voice = useVoice({ initialGain: settings.microphoneGain, initialRoomVolume: settings.roomVolume })
const windowControls = useWindowControls()

const panel = ref('')
const pendingImport = ref(null)
const notice = ref('')
const audioContainer = ref(null)
const now = ref(Date.now())
let noticeTimer = null
let clock = null
let stopListening = null

const title = computed(() => {
  if (settings.siteName) return settings.siteName
  try {
    return new URL(settings.serverUrl).host
  } catch {
    return '弹幕助手'
  }
})
const subtitle = computed(() => (isConfigured.value ? `${settings.app}/${settings.stream}` : '还没有连接直播间'))

const visibleMessages = computed(() => {
  const fade = settings.fadeSeconds * 1000
  return presence.messages.value
    .filter((message) => settings.showSystem || message.type !== 'system')
    .slice(-settings.maxMessages)
    .filter((message) => !fade || now.value - message.receivedAt < fade)
})

function showNotice(text) {
  notice.value = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (notice.value = ''), 3200)
}

function target() {
  return { serverUrl: settings.serverUrl, app: settings.app, stream: settings.stream, token: settings.token }
}

function reconnect({ resetMessages = false } = {}) {
  voice.disconnect()
  if (resetMessages) presence.reset()
  if (isConfigured.value) presence.start(target())
  else presence.stop()
}

// —— 导入 ——
function requestImport(link) {
  const result = parseImportLink(link)
  if (!result.ok) {
    showNotice(result.error)
    return
  }
  panel.value = ''
  pendingImport.value = result.value
}

function confirmImport() {
  const next = pendingImport.value
  pendingImport.value = null
  const roomChanged =
    next.serverUrl !== settings.serverUrl || next.app !== settings.app || next.stream !== settings.stream
  Object.assign(settings, next)
  reconnect({ resetMessages: roomChanged })
  showNotice('已导入，正在连接直播间')
}

function connectManually(next) {
  const changed = next.serverUrl !== settings.serverUrl || next.app !== settings.app || next.stream !== settings.stream
  // 令牌只对导入时的服务器和房间有效
  if (changed) Object.assign(settings, next, { token: '', siteName: '' })
  panel.value = ''
  reconnect({ resetMessages: changed })
}

function unbind() {
  settings.token = ''
  reconnect()
  showNotice('已解除绑定，只能连接公开房间')
}

// —— 语音 ——
function toggleVoice() {
  if (voice.active.value) voice.disconnect()
  else
    voice.connect({
      ...target(),
      identity: settings.voiceIdentity,
      name: settings.voiceName.trim() || '主播',
    })
}

watch(voice.microphoneGain, (value) => (settings.microphoneGain = value))
watch(voice.roomVolume, (value) => (settings.roomVolume = value))
watch(
  () => voice.state.value,
  (state) => state === 'error' && showNotice(voice.message.value),
)

// 锁定后面板会挡住弹幕，开了鼠标穿透时还点不掉
watch(
  () => settings.locked,
  (locked) => locked && (panel.value = ''),
)

// 设置了自动淡出时每秒刷新一次
watch(
  () => settings.fadeSeconds,
  (seconds) => {
    clearInterval(clock)
    if (seconds) clock = setInterval(() => (now.value = Date.now()), 1000)
  },
  { immediate: true },
)

onMounted(async () => {
  voice.attachAudioContainer(audioContainer.value)
  await windowControls.install()
  reconnect()
  const handle = (urls) => urls?.[0] && requestImport(urls[0])
  stopListening = await onOpenUrl(handle).catch(() => null)
  handle(await getCurrent().catch(() => null))
  getCurrentWindow()
    .show()
    .catch(() => {})
})

onBeforeUnmount(() => {
  stopListening?.()
  clearInterval(clock)
  presence.stop()
})
</script>

<template>
  <div
    :class="['shell relative flex h-full flex-col overflow-hidden rounded-[18px]', settings.locked && 'is-locked']"
    :style="{ '--shell-alpha': settings.locked ? settings.lockedOpacity : settings.opacity }"
  >
    <TitleBar
      :tooltip="`${title} · ${subtitle} · ${presence.detail.value}`"
      :status="presence.state.value"
      :microphone-on="voice.microphoneEnabled.value"
      :viewers="presence.users.value.length"
      :voice-state="voice.state.value"
      :locked="settings.locked"
      :configured="isConfigured"
      @drag="windowControls.startDrag"
      @audience="panel = 'audience'"
      @voice="toggleVoice"
      @lock="windowControls.toggleLock"
      @settings="panel = 'settings'"
      @hide="windowControls.hide"
    />

    <p
      v-if="isConfigured && presence.state.value === 'error' && !settings.locked"
      class="mx-2.5 mb-1.5 rounded-xl bg-danger/15 px-3 py-1.5 text-xs text-danger ring-1 ring-danger/25"
      role="status"
    >
      {{ presence.detail.value }}
    </p>

    <VoiceDock
      v-if="voice.active.value && !settings.locked"
      :voice="voice"
      @leave="voice.disconnect()"
      @members="panel = 'audience'"
    />

    <WelcomeCard v-if="!isConfigured" @import="requestImport" @settings="panel = 'settings'" />
    <template v-else>
      <MessageList
        :messages="visibleMessages"
        :font-size="settings.fontSize"
        :show-images="settings.showImages"
        :show-time="settings.showTime"
        :server-url="settings.serverUrl"
        :bubbles="!settings.locked || settings.lockedBubbles"
      />
      <p
        v-if="!visibleMessages.length && !settings.locked && presence.state.value !== 'error'"
        class="pointer-events-none absolute inset-x-0 bottom-10 text-center text-xs text-faint text-outline"
      >
        {{ presence.state.value === 'connected' ? '等待弹幕中… (•ᴗ•)' : presence.detail.value }}
      </p>
    </template>

    <Transition
      enter-active-class="animate-rise"
      leave-active-class="transition-opacity duration-300"
      leave-to-class="opacity-0"
    >
      <p
        v-if="notice"
        class="absolute inset-x-3 bottom-3 z-40 rounded-2xl bg-[#3a1b2e] px-3.5 py-2 text-center text-xs text-ink shadow-lg ring-1 ring-pink-300/30"
        role="status"
      >
        {{ notice }}
      </p>
    </Transition>

    <AudiencePanel
      v-if="panel === 'audience'"
      :users="presence.users.value"
      :voice="voice"
      :can-moderate="Boolean(settings.token)"
      @close="panel = ''"
      @notice="showNotice"
    />
    <SettingsPanel
      v-if="panel === 'settings'"
      @close="panel = ''"
      @import="requestImport"
      @connect="connectManually"
      @unbind="unbind"
    />
    <ImportDialog
      v-if="pendingImport"
      :request="pendingImport"
      @confirm="confirmImport"
      @cancel="pendingImport = null"
    />

    <!-- 右下角拖动缩放；锁定后隐藏 -->
    <button
      v-if="!settings.locked"
      type="button"
      class="absolute right-0 bottom-0 z-10 size-4 cursor-se-resize opacity-60 hover:opacity-100"
      aria-label="拖动调整窗口大小"
      tabindex="-1"
      @mousedown.prevent="windowControls.startResize"
    >
      <svg viewBox="0 0 16 16" class="size-4 text-pink-300" aria-hidden="true">
        <path d="M14 6v8H6M14 10v4h-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
      </svg>
    </button>
    <div ref="audioContainer" class="hidden" aria-hidden="true" />
  </div>
</template>
