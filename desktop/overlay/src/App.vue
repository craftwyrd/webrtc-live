<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isConfigured, settings } from '@/composables/useSettings'
import { usePresence } from '@/composables/usePresence'
import { useVoice } from '@/composables/useVoice'
import { useWindowControls } from '@/composables/useWindowControls'
import { playChime } from '@/lib/chime'
import { parseImportLink } from '@/lib/importLink'
import AudiencePanel from '@/components/AudiencePanel.vue'
import ImportDialog from '@/components/ImportDialog.vue'
import LockedStatus from '@/components/LockedStatus.vue'
import MessageList from '@/components/MessageList.vue'
import SettingsPanel from '@/components/SettingsPanel.vue'
import TitleBar from '@/components/TitleBar.vue'
import VoiceDock from '@/components/VoiceDock.vue'
import WelcomeCard from '@/components/WelcomeCard.vue'

const NOTICE_DURATION = 3200
// 出错、要照着做的提示多留一会儿
const WARNING_DURATION = 8000
// 还没有弹幕时调外观用的示例，否则字号、底色看不出变化
const SAMPLE_MESSAGES = [
  { id: 'sample-1', name: '小雨', color: 'pink', text: '这是示例弹幕，用来看外观效果', sentAt: Date.now() },
  { id: 'sample-2', name: '阿泽', color: 'sky', text: '晚上好～', sentAt: Date.now() },
]

const presence = usePresence()
const voice = useVoice({
  initialGain: settings.microphoneGain,
  initialRoomVolume: settings.roomVolume,
  notify: (text) => showNotice(text, WARNING_DURATION),
  onMicrophoneSettled: (on) => chimeIfHidden(on ? 'on' : 'off'),
})
const windowControls = useWindowControls({ onMicrophone: toggleMicrophone })
const { shortcuts } = windowControls

const panel = ref('')
/** 正在设置里调哪种外观：normal · locked，空字符串表示没在调 */
const preview = ref('')
const pendingImport = ref(null)
const notice = ref('')
const audioContainer = ref(null)
const now = ref(Date.now())
/** 按过闭麦快捷键，还没有结果 */
let awaitingChime = false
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
const showSamples = computed(() => Boolean(preview.value) && !visibleMessages.value.length)
/** 调“锁定后”的外观时，先按锁定后的样子显示 */
const looksLocked = computed(() => settings.locked || preview.value === 'locked')
const disconnected = computed(() => isConfigured.value && presence.state.value === 'error')

function showNotice(text, duration = NOTICE_DURATION) {
  notice.value = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (notice.value = ''), duration)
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

/** 快捷键：锁定玩游戏时、浮窗不在前面时都会触发 */
function toggleMicrophone() {
  awaitingChime = true
  // 已经被禁麦时原因不会变，下面的 watch 不会触发
  if (!voice.active.value || voice.microphoneBlocked.value) chimeIfHidden('failed')
  if (voice.active.value) voice.toggleMicrophone()
  else showNotice(`还没进入语音房，${shortcuts.microphone.keys} 用来开关麦克风`)
}

/** 藏到托盘时看不到麦克风状态，按快捷键的结果用声音告诉主播；每按一次最多响一声 */
async function chimeIfHidden(kind) {
  if (!awaitingChime) return
  awaitingChime = false
  if (!(await windowControls.isVisible())) playChime(kind)
}

// 提示会盖住底部的内容和按钮，打开面板或导入确认时先收起来
watch(
  () => Boolean(panel.value || pendingImport.value),
  (opened) => opened && (notice.value = ''),
)

watch(voice.microphoneGain, (value) => (settings.microphoneGain = value))
watch(voice.roomVolume, (value) => (settings.roomVolume = value))
watch(
  () => voice.state.value,
  (state) => {
    if (state !== 'error') return
    showNotice(voice.message.value, WARNING_DURATION)
    chimeIfHidden('failed')
  },
)
// 语音条上一直留着原因；锁定或开着面板时看不到语音条，改用浮动提示
watch(voice.microphoneProblem, (text) => {
  if (!text) return
  if (settings.locked || panel.value) showNotice(text, WARNING_DURATION)
  chimeIfHidden('failed')
})

// —— 锁定与快捷键 ——
/** 解锁的快捷键用不了时，说清楚还能怎么解锁；平时为空 */
const unlockWarning = computed(() => {
  if (!shortcuts.lock.taken) return ''
  const way = settings.clickThrough
    ? '现在只能右键托盘图标，选「锁定 / 解锁浮窗」来解锁'
    : '解锁请把鼠标移到浮窗顶部点锁按钮，或右键托盘图标'
  return `${shortcuts.lock.keys} 被其他软件占用，${way}`
})
function warnUnlock() {
  if (unlockWarning.value) showNotice(unlockWarning.value, WARNING_DURATION)
}

function warnShortcuts() {
  const taken = Object.values(shortcuts).filter((shortcut) => shortcut.taken)
  if (settings.locked && shortcuts.lock.taken) warnUnlock()
  else if (taken.length)
    showNotice(
      `快捷键 ${taken.map((shortcut) => shortcut.keys).join('、')} 被其他软件占用，按了没反应，可以在设置里重试`,
      WARNING_DURATION,
    )
}

/** 正显示着导入的结果时，等它消失再说，免得一闪就被盖掉 */
function warnShortcutsLater() {
  setTimeout(warnShortcuts, notice.value ? NOTICE_DURATION : 0)
}

async function retryShortcut(id) {
  const available = await windowControls.registerShortcut(id)
  showNotice(available ? `${shortcuts[id].keys} 可以用了` : `${shortcuts[id].keys} 还是被占用`)
}

watch(
  () => settings.locked,
  (locked) => {
    if (!locked) return
    // 锁定后面板会挡住弹幕，开了鼠标穿透时还点不掉
    panel.value = ''
    warnUnlock()
  },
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
  await getCurrentWindow()
    .show()
    .catch(() => {})
  // 等窗口露出来再提示，否则启动时没人看得到；由导入链接唤起时先让主播确认
  if (pendingImport.value) watch(() => !pendingImport.value, warnShortcutsLater, { once: true })
  else warnShortcutsLater()
})

onBeforeUnmount(() => {
  stopListening?.()
  clearInterval(clock)
  presence.stop()
})
</script>

<template>
  <div
    :class="['shell relative flex h-full flex-col overflow-hidden rounded-[18px]', looksLocked && 'is-locked']"
    :style="{ '--shell-alpha': looksLocked ? settings.lockedOpacity : settings.opacity }"
  >
    <TitleBar
      :tooltip="`${title} · ${subtitle} · ${presence.detail.value}`"
      :status="presence.state.value"
      :viewers="presence.users.value.length"
      :voice-state="voice.state.value"
      :locked="looksLocked"
      :click-through="settings.clickThrough"
      :configured="isConfigured"
      :clearable="visibleMessages.length > 0"
      :lock-keys="shortcuts.lock.taken ? '' : shortcuts.lock.keys"
      @drag="windowControls.startDrag"
      @audience="panel = 'audience'"
      @voice="toggleVoice"
      @clear="presence.clear"
      @lock="windowControls.toggleLock"
      @settings="panel = 'settings'"
      @hide="windowControls.hide"
    >
      <template #locked>
        <LockedStatus
          :voice="voice"
          :problem="disconnected ? presence.detail.value : ''"
          :bubbles="settings.lockedBubbles"
        />
      </template>
    </TitleBar>

    <p
      v-if="disconnected && !looksLocked"
      class="mx-2.5 mb-1.5 rounded-xl bg-danger/15 px-3 py-1.5 text-xs text-danger ring-1 ring-danger/25"
      role="status"
    >
      {{ presence.detail.value }}
    </p>

    <VoiceDock
      v-if="voice.active.value && !looksLocked"
      :voice="voice"
      :microphone-keys="shortcuts.microphone.taken ? '' : shortcuts.microphone.keys"
      @leave="voice.disconnect()"
      @members="panel = 'audience'"
    />

    <WelcomeCard v-if="!isConfigured && !preview" @import="requestImport" @settings="panel = 'settings'" />
    <template v-else>
      <MessageList
        :messages="showSamples ? SAMPLE_MESSAGES : visibleMessages"
        :font-size="settings.fontSize"
        :show-images="settings.showImages"
        :show-time="settings.showTime"
        :server-url="settings.serverUrl"
        :bubbles="!looksLocked || settings.lockedBubbles"
        :locked="settings.locked"
      />
      <p
        v-if="!visibleMessages.length && !showSamples && !settings.locked && presence.state.value !== 'error'"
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
        class="pointer-events-none absolute inset-x-3 bottom-3 z-40 rounded-2xl bg-notice px-3.5 py-2 text-center text-xs wrap-anywhere text-ink shadow-lg ring-1 ring-pink-300/30"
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
      v-model:preview="preview"
      :shortcuts="shortcuts"
      :in-voice="voice.active.value"
      @close="panel = ''"
      @import="requestImport"
      @connect="connectManually"
      @unbind="unbind"
      @retry-shortcut="retryShortcut"
    />
    <ImportDialog
      v-if="pendingImport"
      :request="pendingImport"
      :warning="settings.locked && settings.clickThrough ? unlockWarning : ''"
      @confirm="confirmImport"
      @cancel="pendingImport = null"
    />

    <!-- 右下角拖动缩放；锁定后隐藏 -->
    <button
      v-if="!looksLocked"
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
