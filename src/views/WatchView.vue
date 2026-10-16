<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import PhotoSwipeLightbox from 'photoswipe/lightbox'
import 'photoswipe/style.css'
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleStop,
  Flower2,
  Headphones,
  Heart,
  ImagePlus,
  LocateFixed,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Mic,
  MicOff,
  Maximize2,
  Minimize2,
  PanelTopClose,
  PanelTopOpen,
  Play,
  Radio,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from '@lucide/vue'
import { useNatMap } from '../composables/useNatMap'
import { useWatchRoom } from '../composables/useWatchRoom'
import { useWhepPlayer } from '../composables/useWhepPlayer'
import { useLiveKitVoice } from '../composables/useLiveKitVoice'
import { useAppConfig } from '../composables/useAppConfig'
import ConnectionDetails from '../components/ConnectionDetails.vue'
import '../watch.css'

const video = ref(null)
const videoStage = ref(null)
const messageList = ref(null)
const sourceButton = ref(null)
const sourceCloseButton = ref(null)
const profileButton = ref(null)
const profileNameInput = ref(null)
const audienceButton = ref(null)
const audienceCloseButton = ref(null)
const clearChatButton = ref(null)
const clearChatCancelButton = ref(null)
const imageInput = ref(null)
const chatInput = ref(null)
const videoChatInput = ref(null)
const voiceAudioContainer = ref(null)
const actionError = ref('')
const sourceDrawerOpen = ref(false)
const profileModalOpen = ref(false)
const profileSaving = ref(false)
const audienceOpen = ref(false)
const clearChatModalOpen = ref(false)
const chatText = ref('')
const imageUploading = ref(false)
const imageDraft = ref(null)
const toastText = ref('')
const toastVisible = ref(false)
const fullscreenActive = ref(false)
const webFullscreenActive = ref(false)
const stageControlsVisible = ref(true)
const voiceDetailsOpen = ref(false)
let toastTimer
let stageControlsIdleTimer

const imageLightbox = new PhotoSwipeLightbox({
  pswpModule: () => import('photoswipe'),
  mainClass: 'girl-photoswipe',
  bgOpacity: 0.72,
  showHideAnimationType: 'fade',
  showAnimationDuration: 180,
  hideAnimationDuration: 160,
  initialZoomLevel: 'fit',
  wheelToZoom: true,
  imageClickAction: 'zoom',
  bgClickAction: 'close',
  tapAction(_point, event) {
    if (event.target.closest?.('.pswp__img')) this.element?.classList.toggle('pswp--ui-visible')
    else this.close()
  },
  closeOnVerticalDrag: true,
  pinchToClose: true,
  counter: false,
  arrowPrev: false,
  arrowNext: false,
  zoom: false,
  closeTitle: '关闭图片预览',
  errorMsg: '图片加载失败',
  paddingFn: () => ({ top: 18, right: 18, bottom: 18, left: 18 }),
})
let imagePreviewHistoryActive = false
let imagePreviewClosingFromHistory = false

imageLightbox.on('beforeOpen', () => {
  window.history.pushState({ ...window.history.state, craftwyrdImagePreview: true }, '', window.location.href)
  imagePreviewHistoryActive = true
})

imageLightbox.on('close', () => {
  if (imagePreviewHistoryActive && !imagePreviewClosingFromHistory) {
    imagePreviewHistoryActive = false
    window.history.back()
  }
  imagePreviewClosingFromHistory = false
})

const route = useRoute()
const router = useRouter()
const config = useAppConfig()
const IPV6_EIP = config.srs.ipv6Eip
const CHAT_TEXT_MAX_LENGTH = 50
const initialApp = routeSegment(route.query.app, 'live')
const initialStream = routeSegment(route.query.stream, 'livestream')
const app = ref(initialApp)
const stream = ref(initialStream)
const eip = ref('')
const codec = ref('h264')
const protocol = ref('https:')
const host = ref('')
const sourceHostPreset = ref('current')
const playbackLine = ref('line1')
const starting = ref(false)
const accessRefreshing = ref(false)
let disposed = false
let accessTimer
let roomSession = 0
let playbackGeneration = 0
const sourceUrl = ref(`/rtc/v1/whep/?app=${encodeURIComponent(initialApp)}&stream=${encodeURIComponent(initialStream)}&codec=h264`)

const sourceDraft = reactive({
  rawUrl: sourceUrl.value,
  protocol: protocol.value,
  host: host.value,
  app: app.value,
  stream: stream.value,
  eip: eip.value,
  codec: codec.value,
})

const profileDraft = reactive({ name: '', color: 'gold' })

const natmap = useNatMap()
const player = useWhepPlayer()
const room = useWatchRoom()
const voice = useLiveKitVoice()
const { roomMeta, avatarOptions, viewerProfile, onlineUsers, messages, presenceConnected, canWatch, accessState, accessError, accessVersion, roomVisibility } = room

const isLive = computed(() => player.state.value === 'connected')
const isConnecting = computed(() => starting.value || player.state.value === 'connecting')
const canStart = computed(() => canWatch.value && Boolean(sourceUrl.value && app.value && stream.value && natmap.isValidEip(eip.value)))
const loginRoute = computed(() => ({ path: '/login', query: { next: route.fullPath } }))
const accessTitle = computed(() => ({ checking: '正在确认观看权限', login: '登录后，赴这场邀请', denied: '暂时无法进入这个房间', error: '暂时无法进入房间' }[accessState.value]))
const statusTone = computed(() => player.state.value === 'error' ? 'danger' : isLive.value ? 'success' : isConnecting.value ? 'warning' : 'neutral')
const codecLabel = computed(() => ({ h264: 'H.264', hevc: 'HEVC / H.265' }[codec.value] || '自动协商'))
const viewerCount = computed(() => onlineUsers.value.length)
const draftSourceUrl = computed(() => buildSourceUrl(sourceDraft) || sourceDraft.rawUrl)
const visibleVoiceParticipants = computed(() => voice.participants.value.slice(0, 5))
const extraVoiceParticipantCount = computed(() => Math.max(0, voice.participants.value.length - visibleVoiceParticipants.value.length))
const danmuMessages = computed(() => messages.value
  .filter((message) => message.type !== 'system' && (message.text || message.contentType === 'image'))
  .slice(-12))

watch(() => messages.value.length, scrollMessagesToBottom)
watch(isLive, (live) => {
  if (live) showStageControlsTemporarily()
  else resetStageControls()
})
watch(() => voice.active.value, (active) => {
  if (!active) voiceDetailsOpen.value = false
})
watch(canWatch, (allowed) => {
  if (!allowed) stopRoomActivity()
}, { flush: 'sync' })
watch(accessVersion, (version, previousVersion) => {
  if (version === null || previousVersion === null || version === previousVersion) return
  const wasActive = voice.active.value
  voice.disconnect()
  voiceDetailsOpen.value = false
  if (wasActive) showToast('房间邀请已更新，请重新加入语音房')
}, { flush: 'sync' })
watch(video, (element) => player.attachVideo(element))
watch(() => [route.query.app, route.query.stream], async () => {
  const nextApp = routeSegment(route.query.app, 'live')
  const nextStream = routeSegment(route.query.stream, 'livestream')
  if (nextApp === app.value && nextStream === stream.value) return
  stopRoomActivity()
  app.value = nextApp
  stream.value = nextStream
  sourceUrl.value = buildSourceUrl({ rawUrl: sourceUrl.value, protocol: protocol.value, host: host.value, app: nextApp, stream: nextStream, eip: eip.value, codec: codec.value })
  await loadCurrentRoom()
})
watch(
  () => [sourceDraft.protocol, sourceDraft.host, sourceDraft.app, sourceDraft.stream, sourceDraft.eip, sourceDraft.codec],
  syncDraftRawUrl,
)

onMounted(async () => {
  player.attachVideo(video.value)
  imageLightbox.init()
  window.addEventListener('popstate', closeImagePreviewFromHistory)
  document.addEventListener('fullscreenchange', updateFullscreenState)
  document.addEventListener('keydown', handleDocumentKeydown)
  voice.attachAudioContainer(voiceAudioContainer.value)
  accessTimer = window.setInterval(refreshAccess, 10000)
  window.addEventListener('focus', refreshAccess)
  await Promise.allSettled([switchPlaybackLine(false), loadCurrentRoom()])
  await scrollMessagesToBottom()
})

onBeforeUnmount(() => {
  disposed = true
  window.clearInterval(accessTimer)
  window.removeEventListener('focus', refreshAccess)
  window.clearTimeout(toastTimer)
  window.clearTimeout(stageControlsIdleTimer)
  window.removeEventListener('popstate', closeImagePreviewFromHistory)
  document.removeEventListener('fullscreenchange', updateFullscreenState)
  document.removeEventListener('keydown', handleDocumentKeydown)
  document.documentElement.classList.remove('girl-web-fullscreen-active')
  imagePreviewHistoryActive = false
  imageLightbox.destroy()
  clearImageDraft()
  stopRoomActivity()
})

function stopRoomActivity() {
  roomSession += 1
  playbackGeneration += 1
  starting.value = false
  player.stop()
  voice.disconnect()
  room.disconnectPresence()
  voiceDetailsOpen.value = false
  audienceOpen.value = false
  profileModalOpen.value = false
  clearChatModalOpen.value = false
  chatText.value = ''
  clearImageDraft()
  imageLightbox.pswp?.close()
  setWebFullscreen(false)
  if (document.fullscreenElement === videoStage.value) document.exitFullscreen().catch(() => {})
}

async function loadCurrentRoom() {
  try {
    await room.loadRoom(app.value, stream.value)
  } catch (error) {
    if (!disposed) actionError.value = error?.message || String(error)
  }
}

async function refreshAccess() {
  if (disposed || accessRefreshing.value) return
  accessRefreshing.value = true
  const wasAllowed = canWatch.value
  const targetApp = app.value
  const targetStream = stream.value
  try {
    const allowed = await room.checkAccess(targetApp, targetStream)
    if (allowed && !disposed && targetApp === app.value && targetStream === stream.value && (!wasAllowed || room.roomError.value)) await loadCurrentRoom()
  } finally {
    accessRefreshing.value = false
  }
}

async function toggleVoiceRoom() {
  actionError.value = ''
  if (voice.active.value) {
    voice.disconnect()
    voiceDetailsOpen.value = false
    return
  }
  const session = roomSession
  try {
    if (!await room.checkAccess(app.value, stream.value) || disposed || session !== roomSession) return
    await voice.connect({
      app: app.value,
      stream: stream.value,
      identity: viewerProfile.id,
      name: viewerProfile.name,
    })
  } catch (error) {
    if (disposed || session !== roomSession) return
    actionError.value = error?.message || String(error)
  }
}

function toggleVoiceDetails() {
  if (voice.active.value) voiceDetailsOpen.value = !voiceDetailsOpen.value
}

async function toggleVoiceMicrophone() {
  actionError.value = ''
  if (!await room.checkAccess(app.value, stream.value) || disposed) return
  await voice.toggleMicrophone()
  if (voice.error.value) actionError.value = voice.error.value
}

async function refreshCurrentMapping(showFeedback = true) {
  actionError.value = ''
  try {
    const mapping = playbackLine.value === 'custom'
      ? await resolveEndpointForHost(host.value)
      : await resolveEndpointForLine(playbackLine.value)
    eip.value = mapping.eip
    sourceUrl.value = buildSourceUrl({
      rawUrl: sourceUrl.value,
      protocol: protocol.value,
      host: host.value,
      app: app.value,
      stream: stream.value,
      eip: eip.value,
      codec: codec.value,
    })
    if (showFeedback) showToast(mappingToast(mapping))
    return mapping
  } catch (error) {
    actionError.value = error?.message || String(error)
    throw error
  }
}

function updateFullscreenState() {
  fullscreenActive.value = document.fullscreenElement === videoStage.value
  showStageControlsTemporarily()
}

function showStageControlsTemporarily() {
  stageControlsVisible.value = true
  window.clearTimeout(stageControlsIdleTimer)
  if (!isLive.value) return
  stageControlsIdleTimer = window.setTimeout(() => {
    if (document.activeElement !== videoChatInput.value) stageControlsVisible.value = false
  }, 3000)
}

function keepStageControlsVisible() {
  window.clearTimeout(stageControlsIdleTimer)
  stageControlsVisible.value = true
}

function resetStageControls() {
  window.clearTimeout(stageControlsIdleTimer)
  stageControlsVisible.value = true
}

async function submitVideoChat() {
  const hadContent = Boolean(chatText.value.trim() || imageDraft.value)
  await submitChat()
  if (hadContent && !chatText.value && !imageDraft.value) videoChatInput.value?.blur()
  showStageControlsTemporarily()
}

async function toggleVideoFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (videoStage.value?.requestFullscreen) {
      setWebFullscreen(false)
      await videoStage.value.requestFullscreen()
    }
    else showToast('当前浏览器不支持全屏')
  } catch (error) {
    showToast(error?.message || '无法进入全屏')
  }
}

async function toggleWebFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen()
  setWebFullscreen(!webFullscreenActive.value)
}

function setWebFullscreen(active) {
  webFullscreenActive.value = active
  document.documentElement.classList.toggle('girl-web-fullscreen-active', active)
  showStageControlsTemporarily()
}

function handleDocumentKeydown(event) {
  if (event.key === 'Escape' && webFullscreenActive.value) setWebFullscreen(false)
}

function displayDanmuText(message) {
  return message.contentType === 'image'
    ? (message.text ? `[图片] ${message.text}` : '[图片]')
    : message.text
}

async function start() {
  if (isConnecting.value || disposed) return
  const generation = ++playbackGeneration
  starting.value = true
  actionError.value = ''
  try {
    if (!await room.checkAccess(app.value, stream.value) || disposed || generation !== playbackGeneration) return
    if (playbackLine.value !== 'custom') eip.value = (await resolveEndpointForLine(playbackLine.value)).eip
    if (disposed || generation !== playbackGeneration) return
    if (!natmap.isValidEip(eip.value)) throw new Error('需要有效的 IP 或域名 eip 才能开始播放')
    sourceUrl.value = buildSourceUrl({
      rawUrl: sourceUrl.value,
      protocol: protocol.value,
      host: host.value,
      app: app.value,
      stream: stream.value,
      eip: eip.value,
      codec: codec.value,
    })
    if (!sourceUrl.value) throw new Error('拉流地址格式无效')
    await player.start(sourceUrl.value)
  } catch (error) {
    if (disposed || generation !== playbackGeneration) return
    actionError.value = error?.message || String(error)
    if (error.status === 401 || error.status === 403) await refreshAccess()
  } finally {
    if (generation === playbackGeneration) starting.value = false
  }
}

function stop() {
  playbackGeneration += 1
  starting.value = false
  actionError.value = ''
  player.stop()
}

async function openSourceDrawer() {
  Object.assign(sourceDraft, {
    rawUrl: sourceUrl.value,
    protocol: protocol.value,
    host: host.value,
    app: app.value,
    stream: stream.value,
    eip: eip.value,
    codec: codec.value,
  })
  sourceHostPreset.value = sourceHostPresetFor(sourceDraft.host, sourceDraft.eip)
  actionError.value = ''
  sourceDrawerOpen.value = true
  await nextTick()
  sourceCloseButton.value?.focus()
}

async function closeSourceDrawer() {
  sourceDrawerOpen.value = false
  await nextTick()
  sourceButton.value?.focus()
}

async function syncDraftFromRawUrl() {
  try {
    const url = new URL(sourceDraft.rawUrl, window.location.href)
    if (isAbsoluteUrl(sourceDraft.rawUrl)) {
      sourceDraft.protocol = url.protocol
      sourceDraft.host = url.host
    } else {
      sourceDraft.protocol = window.location.protocol
      sourceDraft.host = window.location.host
    }
    sourceDraft.app = url.searchParams.get('app') || sourceDraft.app
    sourceDraft.stream = url.searchParams.get('stream') || sourceDraft.stream
    sourceDraft.eip = url.searchParams.get('eip') || sourceDraft.eip
    sourceDraft.codec = url.searchParams.get('codec') || sourceDraft.codec
    await handleDraftHostChange()
    actionError.value = ''
  } catch {
    actionError.value = 'WHEP 拉流地址格式无效'
  }
}

function syncDraftRawUrl() {
  const nextUrl = buildSourceUrl(sourceDraft)
  if (nextUrl) sourceDraft.rawUrl = nextUrl
}

async function refreshDraftMapping() {
  actionError.value = ''
  try {
    const mapping = await resolveEndpointForSourcePreset(sourceHostPreset.value, sourceDraft.host)
    sourceDraft.eip = mapping.eip
    showToast(mappingToast(mapping))
  } catch (error) {
    actionError.value = error?.message || String(error)
  }
}

async function syncDraftEndpointForHost() {
  if (!isKnownSourceHost(sourceDraft.host)) return
  await refreshDraftMapping()
}

async function handleDraftHostChange() {
  sourceHostPreset.value = sourceHostPresetFor(sourceDraft.host, sourceDraft.eip)
  if (sourceHostPreset.value === 'current') await applySourceHostPreset()
  else await syncDraftEndpointForHost()
}

async function applySourceHostPreset() {
  const preset = sourceHostPreset.value
  if (preset === 'custom') return
  sourceDraft.protocol = window.location.protocol
  sourceDraft.host = window.location.host
  await refreshDraftMapping()
}

function sourceHostPresetFor(value, endpoint = '') {
  if (!isCurrentSiteHost(value)) return 'custom'
  if (IPV6_EIP && endpoint === IPV6_EIP) return 'ipv6'
  if (endpoint && endpoint !== natmap.mapping.value?.eip) return 'custom'
  return 'current'
}

async function switchPlaybackLine(showFeedback = true) {
  actionError.value = ''
  try {
    const line = playbackLine.value
    const mapping = await resolveEndpointForLine(line)
    protocol.value = window.location.protocol
    host.value = ''
    eip.value = mapping.eip
    sourceUrl.value = buildSourceUrl({
      rawUrl: '/rtc/v1/whep/',
      protocol: protocol.value,
      host: host.value,
      app: app.value,
      stream: stream.value,
      eip: eip.value,
      codec: codec.value,
    })
    if (showFeedback) showToast(line === 'line2' ? '已切换 IPv6 备用线路' : '已切换默认线路')
    if (player.active.value) await start()
  } catch (error) {
    actionError.value = error?.message || String(error)
  }
}

async function resolveEndpointForLine(line) {
  if (line === 'line2') {
    if (!IPV6_EIP) throw new Error('IPv6 备用线路未配置')
    return { eip: IPV6_EIP, source: 'ipv6' }
  }
  return { ...(await natmap.refresh()), source: 'current' }
}

async function resolveEndpointForSourcePreset(preset) {
  if (preset === 'custom') return { eip: sourceDraft.eip, source: 'custom' }
  return resolveEndpointForLine(preset === 'ipv6' ? 'line2' : 'line1')
}

function playbackLineFor(config) {
  if (!isCurrentSiteHost(config.host)) return 'custom'
  if (IPV6_EIP && config.eip === IPV6_EIP) return 'line2'
  return config.eip === natmap.mapping.value?.eip ? 'line1' : 'custom'
}

function isKnownSourceHost(value) {
  return isCurrentSiteHost(value)
}

function isCurrentSiteHost(value) {
  const hostValue = value?.trim().toLowerCase()
  return !hostValue || hostValue === window.location.host.toLowerCase()
}

function mappingToast(mapping) {
  if (mapping.source === 'ipv6') return '已切换 IPv6 直连端点'
  return '已填入媒体端点'
}

async function saveSourceSettings() {
  actionError.value = ''
  try {
    if (!sourceDraft.app.trim() || !sourceDraft.stream.trim()) throw new Error('应用名和流名称都需要填写')
    if (sourceHostPreset.value !== 'custom') {
      const mapping = await resolveEndpointForSourcePreset(sourceHostPreset.value, sourceDraft.host)
      sourceDraft.eip = mapping.eip
    }
    if (!natmap.isValidEip(sourceDraft.eip.trim())) throw new Error('eip 需要使用有效的 IP 或域名:端口格式')
    const nextUrl = buildSourceUrl(sourceDraft)
    if (!nextUrl) throw new Error('域名、IP 或端口格式无效')

    const wasPlaying = player.active.value
    stopRoomActivity()
    app.value = sourceDraft.app.trim()
    stream.value = sourceDraft.stream.trim()
    eip.value = sourceDraft.eip.trim()
    codec.value = sourceDraft.codec
    protocol.value = sourceDraft.protocol
    host.value = sourceDraft.host.trim()
    sourceUrl.value = nextUrl
    playbackLine.value = playbackLineFor({ host: host.value, eip: eip.value })
    await router.replace({ query: { ...route.query, app: app.value, stream: stream.value } })
    sourceDrawerOpen.value = false
    await loadCurrentRoom()
    if (!canWatch.value) return
    showToast('播放地址已保存')
    if (wasPlaying) await start()
  } catch (error) {
    actionError.value = error?.message || String(error)
  }
}

function buildSourceUrl(config) {
  try {
    const raw = config.rawUrl?.trim() || '/rtc/v1/whep/'
    const url = new URL(raw, window.location.href)
    const absolute = Boolean(config.host?.trim()) || isAbsoluteUrl(raw)
    if (config.host?.trim()) {
      const origin = new URL(`${config.protocol}//${config.host.trim()}`)
      url.protocol = origin.protocol
      url.hostname = origin.hostname
      url.port = origin.port
    }
    setQueryParameter(url, 'app', config.app?.trim())
    setQueryParameter(url, 'stream', config.stream?.trim())
    setQueryParameter(url, 'eip', config.eip?.trim())
    setQueryParameter(url, 'codec', config.codec)
    return formatSourceUrl(url, absolute)
  } catch {
    return ''
  }
}

function formatSourceUrl(url, absolute) {
  let output = absolute ? url.toString() : `${url.pathname}${url.search}${url.hash}`
  const endpoint = url.searchParams.get('eip')
  if (endpoint) output = output.replace(`eip=${encodeURIComponent(endpoint)}`, `eip=${endpoint}`)
  return output
}

function isAbsoluteUrl(value) {
  return /^[a-z][a-z\d+.-]*:\/\//i.test(value) || value.startsWith('//')
}

function setQueryParameter(url, name, value) {
  if (value) url.searchParams.set(name, value)
  else url.searchParams.delete(name)
}

function routeSegment(value, fallback) {
  const normalized = Array.isArray(value) ? value[0] : value
  return typeof normalized === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(normalized) ? normalized : fallback
}

async function openProfileModal() {
  profileDraft.name = viewerProfile.name
  profileDraft.color = viewerProfile.color
  actionError.value = ''
  profileModalOpen.value = true
  await nextTick()
  profileNameInput.value?.focus()
}

async function closeProfileModal() {
  profileModalOpen.value = false
  actionError.value = ''
  await nextTick()
  profileButton.value?.focus()
}

async function openAudience() {
  audienceOpen.value = true
  await nextTick()
  audienceCloseButton.value?.focus()
}

async function closeAudience() {
  audienceOpen.value = false
  await nextTick()
  audienceButton.value?.focus()
}

function closeActiveOverlay() {
  if (clearChatModalOpen.value) closeClearChatModal()
  else if (sourceDrawerOpen.value) closeSourceDrawer()
  else if (profileModalOpen.value) closeProfileModal()
  else if (audienceOpen.value) closeAudience()
}

async function saveProfile() {
  if (profileSaving.value) return
  profileSaving.value = true
  actionError.value = ''
  try {
    await room.updateProfile(profileDraft.name, profileDraft.color)
    await closeProfileModal()
    showToast('用户名已保存')
  } catch (error) {
    actionError.value = error?.message || String(error)
  } finally {
    profileSaving.value = false
  }
}

async function submitChat() {
  if (!canWatch.value || imageUploading.value) return
  if (imageDraft.value) {
    imageUploading.value = true
    try {
      await room.sendImage(imageDraft.value, chatText.value)
      clearImageDraft()
      chatText.value = ''
      await scrollMessagesToBottom()
    } catch (error) {
      showToast(error?.message || String(error))
    } finally {
      imageUploading.value = false
    }
    return
  }
  if (!room.sendMessage(chatText.value)) return
  chatText.value = ''
  await scrollMessagesToBottom()
}

function openImagePicker() {
  if (!imageUploading.value) imageInput.value?.click()
}

async function sendSelectedImage(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  await stageChatImage(file)
}

function pasteChatImage(event) {
  const imageItem = Array.from(event.clipboardData?.items || []).find((item) => item.type.startsWith('image/'))
  const file = imageItem?.getAsFile()
  if (!file) return
  event.preventDefault()
  stageChatImage(file)
}

async function stageChatImage(file) {
  if (!file || imageUploading.value) return
  imageUploading.value = true
  try {
    const image = await room.prepareImage(file)
    clearImageDraft()
    imageDraft.value = { ...image, previewUrl: URL.createObjectURL(image.blob) }
    await nextTick()
    chatInput.value?.focus()
  } catch (error) {
    showToast(error?.message || String(error))
  } finally {
    imageUploading.value = false
  }
}

function clearImageDraft() {
  if (imageDraft.value?.previewUrl) URL.revokeObjectURL(imageDraft.value.previewUrl)
  imageDraft.value = null
}

function openImagePreview(message) {
  imageLightbox.loadAndOpen(0, [{
    src: message.imageUrl,
    width: message.width,
    height: message.height,
    alt: `${message.name} 发送的图片`,
  }])
}

function closeImagePreviewFromHistory() {
  if (!imagePreviewHistoryActive) return
  imagePreviewHistoryActive = false
  imagePreviewClosingFromHistory = true
  imageLightbox.pswp?.close()
}

async function openClearChatModal() {
  clearChatModalOpen.value = true
  await nextTick()
  clearChatCancelButton.value?.focus()
}

async function closeClearChatModal() {
  clearChatModalOpen.value = false
  await nextTick()
  clearChatButton.value?.focus()
}

async function confirmClearChat() {
  clearChatModalOpen.value = false
  room.clearMessages()
  await scrollMessagesToBottom()
  showToast('聊天记录已清空')
  await nextTick()
  clearChatButton.value?.focus()
}

function insertFlower() {
  chatText.value = `${chatText.value}✿`
}

async function scrollMessagesToBottom() {
  await nextTick()
  if (messageList.value) messageList.value.scrollTop = messageList.value.scrollHeight
}

function avatarClass(color) {
  return `girl-avatar-${color || 'pink'}`
}

function thumbnailAspect(message) {
  const ratio = Math.min(1.5, Math.max(0.75, message.width / message.height))
  return String(ratio)
}

function showToast(text) {
  toastText.value = text
  toastVisible.value = true
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { toastVisible.value = false }, 1800)
}
</script>

<template>
  <section class="girl-watch-page" @keydown.esc="closeActiveOverlay">
    <div class="girl-decoration" aria-hidden="true">
      <Sparkles class="girl-deco girl-deco-1" />
      <Heart class="girl-deco girl-deco-2" />
      <Flower2 class="girl-deco girl-deco-3" />
      <Sparkles class="girl-deco girl-deco-4" />
    </div>

    <div class="girl-watch-shell">
      <header class="girl-topbar">
        <div class="girl-brand" :aria-label="config.siteName">
          <span class="girl-brand-mark"><Heart :size="20" fill="currentColor" /></span>
          <div>
            <strong>{{ config.siteName }}</strong>
            <span>樱花放映室 ✿</span>
          </div>
        </div>

        <div class="girl-topbar-actions">
          <RouterLink class="girl-source-button" style="text-decoration: none" to="/">直播大厅</RouterLink>
          <RouterLink class="girl-source-button" style="text-decoration: none" to="/publish">我要开播</RouterLink>
          <button v-if="canWatch" ref="audienceButton" class="girl-viewer-count" type="button" title="查看在线用户" aria-controls="audience-sheet" :aria-expanded="audienceOpen" @click="openAudience">
            <span class="girl-live-dot" />
            <span><strong>{{ viewerCount }}</strong><span class="girl-viewer-label"> 人正在看</span></span>
            <ChevronDown :size="13" />
          </button>
          <button ref="sourceButton" class="girl-source-button" type="button" title="直播地址设置" @click="openSourceDrawer">
            <SlidersHorizontal :size="16" />
            <span>播放源</span>
          </button>
          <button v-if="canWatch" ref="profileButton" class="girl-profile-button" type="button" title="编辑用户名" @click="openProfileModal">
            <span class="girl-avatar girl-profile-avatar" :class="avatarClass(viewerProfile.color)">{{ viewerProfile.name.slice(0, 1) }}</span>
            <span class="girl-profile-name">{{ viewerProfile.name }}</span>
            <ChevronDown :size="14" />
          </button>
        </div>
      </header>

      <section v-if="!canWatch" class="girl-access-card" aria-labelledby="watch-access-title" :aria-busy="accessState === 'checking' || accessRefreshing">
        <span class="girl-access-icon" aria-hidden="true"><LoaderCircle v-if="accessState === 'checking'" class="spinning" :size="28" /><LockKeyhole v-else :size="28" /></span>
        <div role="status" aria-live="polite">
          <h1 id="watch-access-title">{{ accessTitle }}</h1>
          <p>{{ accessState === 'checking' ? '请稍候，正在为你确认房间的入场资格。' : accessError }}</p>
        </div>
        <p v-if="accessState === 'login'" class="girl-access-hint">请登录主播邀请的注册账号。登录后会自动回到这里。</p>
        <p v-else-if="accessState === 'denied'" class="girl-access-hint">如果你已收到邀请，请联系主播确认账号与邀请状态。</p>
        <div v-if="accessState !== 'checking'" class="girl-access-actions">
          <RouterLink v-if="accessState === 'login'" class="girl-access-primary" :to="loginRoute">登录 / 注册</RouterLink>
          <button type="button" :disabled="accessRefreshing" @click="refreshAccess"><RefreshCw :size="16" :class="{ spinning: accessRefreshing }" />{{ accessRefreshing ? '正在检查…' : '重新检查' }}</button>
          <RouterLink to="/">返回直播大厅</RouterLink>
        </div>
      </section>

      <header v-if="canWatch" class="girl-stream-head">
        <span class="girl-live-tag"><span /> LIVE</span>
        <div class="girl-stream-copy">
          <h1>{{ roomMeta.title }}</h1>
          <p>{{ roomMeta.description }} ♡</p>
        </div>
        <div class="girl-stream-meta">
          <span v-if="roomVisibility === 'private'" class="girl-room-private"><LockKeyhole :size="13" aria-hidden="true" />私密房间 · 已获邀请</span>
          <span>主播 <strong>{{ roomMeta.host.name }}</strong></span>
          <i />
          <span>{{ app }}/{{ stream }}</span>
          <i />
          <span>{{ codecLabel }}</span>
          <i />
          <span>网络 RTT <strong>{{ player.stats.rtt === '-' ? '等待统计' : player.stats.rtt }}</strong></span>
        </div>
      </header>

      <div v-if="canWatch" class="girl-watch-grid">
        <section class="girl-stage-panel" aria-label="直播播放器">
          <div class="girl-stage-toolbar">
            <span class="girl-status-led" :data-tone="statusTone" />
            <span class="girl-status-message">{{ player.message.value }}</span>
            <label class="girl-line-picker">
              <span>线路选择</span>
              <select v-model="playbackLine" aria-label="线路选择" :disabled="isConnecting" @change="switchPlaybackLine">
                <option value="line1">默认线路</option>
                <option v-if="IPV6_EIP" value="line2">IPv6 备用</option>
                <option v-if="playbackLine === 'custom'" value="custom" disabled>自定义</option>
              </select>
            </label>
            <span class="girl-stream-label">{{ app }}/{{ stream }}</span>
          </div>

          <div
            ref="videoStage"
            class="girl-video-stage"
            :class="{
              'is-controls-idle': isLive && !stageControlsVisible,
              'is-web-fullscreen': webFullscreenActive,
            }"
            @pointermove="showStageControlsTemporarily"
            @pointerdown="showStageControlsTemporarily"
          >
            <video ref="video" controls controlslist="nodownload nofullscreen noplaybackrate" playsinline autoplay />
            <div v-if="isLive && danmuMessages.length" class="girl-danmu-layer" aria-hidden="true">
              <span
                v-for="(message, index) in danmuMessages"
                :key="`danmu-${message.id}`"
                class="girl-danmu-item"
                :style="{ '--danmu-lane': index % 5, '--danmu-duration': `${10 + (index % 3)}s` }"
              >
                <strong>{{ message.name }}</strong>：{{ displayDanmuText(message) }}
              </span>
            </div>
            <div v-if="!isLive" class="girl-video-empty">
              <Radio :size="34" />
              <strong>{{ player.state.value === 'error' ? '直播连接中断' : isConnecting ? '正在连接直播' : '等待直播信号' }}</strong>
              <span>{{ actionError || '准备好后连接 SRS WHEP 播放源' }}</span>
              <button type="button" :disabled="isConnecting || !canStart" @click="start">
                <RefreshCw v-if="player.state.value === 'error'" :size="16" />
                <Play v-else :size="16" fill="currentColor" />
                {{ player.state.value === 'error' ? '重新连接' : '连接直播' }}
              </button>
            </div>
            <span v-if="isLive" class="girl-live-badge"><span /> LIVE</span>
            <button
              class="girl-stage-web-fullscreen-button"
              type="button"
              :title="webFullscreenActive ? '退出网页全屏' : '网页全屏'"
              :aria-label="webFullscreenActive ? '退出网页全屏' : '网页全屏'"
              :aria-pressed="webFullscreenActive"
              @click="toggleWebFullscreen"
            >
              <PanelTopClose v-if="webFullscreenActive" :size="17" />
              <PanelTopOpen v-else :size="17" />
            </button>
            <button
              class="girl-stage-fullscreen-button"
              type="button"
              :title="fullscreenActive ? '退出全屏' : '全屏观看'"
              :aria-label="fullscreenActive ? '退出全屏' : '全屏观看'"
              @click="toggleVideoFullscreen"
            >
              <Minimize2 v-if="fullscreenActive" :size="17" />
              <Maximize2 v-else :size="17" />
            </button>
            <form
              class="girl-video-chat-form"
              @submit.prevent="submitVideoChat"
            >
              <div class="girl-video-chat-input">
                <input
                  ref="videoChatInput"
                  v-model="chatText"
                  type="text"
                  :maxlength="CHAT_TEXT_MAX_LENGTH"
                  autocomplete="off"
                  aria-label="发送弹幕"
                  placeholder="发条弹幕吧…"
                  @focus="keepStageControlsVisible"
                  @blur="showStageControlsTemporarily"
                >
              </div>
              <button type="submit" title="发送弹幕" aria-label="发送弹幕" :disabled="imageUploading || !chatText.trim()"><Send :size="16" /></button>
            </form>
          </div>

          <div class="girl-stats-strip" aria-label="播放统计">
            <div><span>接收码率</span><strong>{{ player.stats.bitrate }} kb/s</strong></div>
            <div><span>画面</span><strong>{{ player.stats.resolution }}</strong></div>
            <div><span>帧率</span><strong>{{ player.stats.fps }} fps</strong></div>
            <div><span>丢包</span><strong>{{ player.stats.packetsLost }}</strong></div>
            <div><span>RTT</span><strong>{{ player.stats.rtt }}</strong></div>
          </div>

          <ConnectionDetails :connection="player.connection" :endpoint="eip" :signaling-url="sourceUrl" :active="player.active.value" />
          <div v-if="player.active.value" class="girl-stage-actions">
            <button type="button" @click="start"><RefreshCw :size="15" />重新连接</button>
            <button type="button" @click="stop"><CircleStop :size="15" />停止播放</button>
          </div>
        </section>

        <aside class="girl-social-panel" :class="{ 'has-image-draft': imageDraft, 'has-voice-room': voice.active.value, 'voice-details-open': voiceDetailsOpen }" aria-label="直播聊天">
          <header class="girl-social-title">
            <span class="girl-social-mark"><Heart :size="15" fill="currentColor" /></span>
            <div><h2>一起看</h2><span>{{ viewerCount }} 人在线 · 只有房间里的朋友 ✿</span></div>
            <button ref="clearChatButton" type="button" title="清空本地聊天记录" aria-label="清空本地聊天记录" @click="openClearChatModal"><Trash2 :size="15" /></button>
          </header>

          <div ref="messageList" class="girl-message-list" role="log" aria-live="polite" aria-relevant="additions text">
            <template v-for="message in messages" :key="message.id">
              <div v-if="message.type === 'system'" class="girl-system-message">✿ {{ message.text }}</div>
              <article v-else class="girl-message" :class="{ 'is-mine': message.authorId === viewerProfile.id }">
                <span class="girl-avatar girl-message-avatar" :class="avatarClass(message.color)">{{ message.name.slice(0, 1) }}</span>
                <div class="girl-message-body">
                  <div class="girl-message-head">
                    <strong :class="{ 'is-host': message.host }">{{ message.name }}</strong>
                    <time>{{ message.time }}</time>
                  </div>
                  <template v-if="message.contentType === 'image'">
                    <button
                      type="button"
                      class="girl-chat-image"
                      :style="{ aspectRatio: thumbnailAspect(message) }"
                      :aria-label="`查看 ${message.name} 发送的图片`"
                      @click="openImagePreview(message)"
                    >
                      <img :src="message.imageUrl" :alt="`${message.name} 发送的图片`" loading="lazy">
                    </button>
                    <p v-if="message.text" class="girl-image-caption">{{ message.text }}</p>
                  </template>
                  <p v-else>{{ message.text }}</p>
                </div>
              </article>
            </template>
          </div>

          <section class="girl-voice-dock" :class="{ active: voice.active.value, open: voiceDetailsOpen }" aria-label="语音房间">
            <div class="girl-voice-dock-row">
              <button class="girl-voice-dock-join" type="button" :title="voice.active.value ? '离开语音房' : '加入语音房'" :aria-label="voice.active.value ? '离开语音房' : '加入语音房'" :disabled="voice.state.value === 'connecting' || voice.state.value === 'reconnecting'" @click="toggleVoiceRoom">
                <LogOut v-if="voice.active.value" :size="15" />
                <Headphones v-else :size="16" />
              </button>
              <button v-if="voice.active.value" class="girl-voice-avatar-stack" type="button" :aria-expanded="voiceDetailsOpen" aria-controls="voice-details" title="查看语音成员" @click="toggleVoiceDetails">
                <span v-for="participant in visibleVoiceParticipants" :key="participant.id" class="girl-voice-dock-avatar" :class="{ speaking: participant.speaking, local: participant.isLocal }">{{ participant.name.slice(0, 1) }}</span>
                <span v-if="extraVoiceParticipantCount" class="girl-voice-dock-avatar extra">+{{ extraVoiceParticipantCount }}</span>
              </button>
              <span v-else class="girl-voice-dock-status">{{ voice.state.value === 'connecting' ? '正在加入语音房…' : '加入语音房' }}</span>
              <div v-if="voice.active.value" class="girl-voice-dock-tools">
                <div class="girl-voice-hover-tool">
                  <button class="girl-voice-dock-control microphone" :class="{ live: voice.microphoneEnabled.value, blocked: voice.microphoneBlocked.value }" type="button" :disabled="voice.microphoneBlocked.value" :title="voice.microphoneBlocked.value ? '主播已禁止你开麦' : voice.microphoneEnabled.value ? '关闭麦克风' : '开启麦克风'" :aria-label="voice.microphoneBlocked.value ? '主播已禁止你开麦' : voice.microphoneEnabled.value ? '关闭麦克风' : '开启麦克风'" :aria-pressed="voice.microphoneEnabled.value" @click="toggleVoiceMicrophone">
                    <Mic v-if="voice.microphoneEnabled.value" :size="16" />
                    <MicOff v-else :size="16" />
                  </button>
                  <label class="girl-voice-hover-slider"><input type="range" min="0" max="2" step="0.05" :value="voice.microphoneGain.value" aria-label="我的麦克风音量" @input="voice.setMicrophoneGain($event.target.value)"></label>
                </div>
                <span v-if="voice.microphoneBlocked.value" class="girl-voice-blocked-notice"><MicOff :size="12" />主播已禁麦</span>
                <div class="girl-voice-hover-tool">
                  <button class="girl-voice-dock-control" type="button" :title="voice.roomVolume.value > 0 ? '静音语音房' : '恢复语音房声音'" :aria-label="voice.roomVolume.value > 0 ? '静音语音房' : '恢复语音房声音'" @click="voice.toggleRoomMuted">
                    <VolumeX v-if="voice.roomVolume.value === 0" :size="16" />
                    <Volume2 v-else :size="16" />
                  </button>
                  <label class="girl-voice-hover-slider"><input type="range" min="0" max="1" step="0.05" :value="voice.roomVolume.value" aria-label="语音房总音量" @input="voice.setRoomVolume($event.target.value)"></label>
                </div>
                <button class="girl-voice-dock-control expand" type="button" :title="voiceDetailsOpen ? '收起语音成员' : '展开语音成员'" :aria-label="voiceDetailsOpen ? '收起语音成员' : '展开语音成员'" :aria-expanded="voiceDetailsOpen" @click="toggleVoiceDetails"><ChevronUp v-if="voiceDetailsOpen" :size="16" /><ChevronDown v-else :size="16" /></button>
              </div>
            </div>
            <div v-if="voice.active.value && voiceDetailsOpen" id="voice-details" class="girl-voice-details">
              <div class="girl-voice-people" aria-label="语音参与者">
                <div v-for="participant in voice.participants.value" :key="participant.id" class="girl-voice-person" :class="{ speaking: participant.speaking, local: participant.isLocal }">
                  <span class="girl-voice-person-avatar">{{ participant.name.slice(0, 1) }}</span>
                  <strong>{{ participant.name }}<small v-if="participant.isLocal">我</small></strong>
                  <div class="girl-voice-person-controls">
                    <span class="girl-voice-microphone-state" :class="{ muted: !participant.microphoneEnabled || participant.microphoneBlocked }" :title="participant.microphoneBlocked ? '主播已禁止开麦' : participant.microphoneEnabled ? '麦克风已开启' : '麦克风已关闭'" :aria-label="participant.microphoneBlocked ? '主播已禁止开麦' : participant.microphoneEnabled ? '麦克风已开启' : '麦克风已关闭'">
                      <Mic v-if="participant.microphoneEnabled" :size="13" />
                      <MicOff v-else :size="13" />
                    </span>
                    <div v-if="!participant.isLocal" class="girl-voice-person-volume">
                      <button type="button" :class="{ muted: participant.volume === 0 }" :title="participant.volume === 0 ? `恢复 ${participant.name} 的声音` : `静音 ${participant.name}`" :aria-label="participant.volume === 0 ? `恢复 ${participant.name} 的声音` : `静音 ${participant.name}`" :aria-pressed="participant.volume === 0" @click="voice.toggleParticipantMuted(participant.id)">
                        <VolumeX v-if="participant.volume === 0" :size="13" />
                        <Volume2 v-else :size="13" />
                      </button>
                      <input type="range" min="0" max="1" step="0.05" :value="participant.volume" :aria-label="`${participant.name} 的音量`" @input="voice.setParticipantVolume(participant.id, $event.target.value)">
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <p v-if="voice.error.value" class="girl-voice-error">{{ voice.error.value }}</p>
          </section>

          <form class="girl-chat-form" @submit.prevent="submitChat">
            <div v-if="imageDraft" class="girl-image-draft">
              <img :src="imageDraft.previewUrl" alt="待发送图片预览">
              <div><strong>待发送图片</strong><span>{{ imageDraft.width }} × {{ imageDraft.height }}</span></div>
              <button type="button" title="移除待发送图片" aria-label="移除待发送图片" @click="clearImageDraft"><X :size="15" /></button>
            </div>
            <div class="girl-chat-input">
              <button type="button" title="插入花朵" aria-label="插入花朵" @click="insertFlower"><Flower2 :size="16" /></button>
              <button type="button" title="发送图片" aria-label="发送图片" :disabled="imageUploading" @click="openImagePicker">
                <LoaderCircle v-if="imageUploading" class="spinning" :size="16" />
                <ImagePlus v-else :size="16" />
              </button>
              <input ref="imageInput" class="girl-image-input" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" @change="sendSelectedImage">
              <input ref="chatInput" v-model="chatText" type="text" name="chat-message" :maxlength="CHAT_TEXT_MAX_LENGTH" autocomplete="off" aria-label="聊天消息" placeholder="对房间里的朋友说点什么… ✿" @paste="pasteChatImage">
            </div>
            <button class="girl-send-button" type="submit" title="发送消息" aria-label="发送消息" :disabled="imageUploading"><Send :size="18" /></button>
          </form>
        </aside>
      </div>
      <div ref="voiceAudioContainer" class="girl-voice-audio" aria-hidden="true" />
    </div>

    <div v-if="audienceOpen" class="girl-audience-mask" @click.self="closeAudience">
      <section id="audience-sheet" class="girl-audience-sheet" role="dialog" aria-modal="true" aria-labelledby="audience-title">
        <header class="girl-audience-sheet-head">
          <div>
            <span><Users :size="16" />{{ viewerCount }} 人正在看</span>
            <h2 id="audience-title">在线用户</h2>
          </div>
          <button ref="audienceCloseButton" type="button" title="关闭" aria-label="关闭在线用户列表" @click="closeAudience"><X :size="17" /></button>
        </header>
        <div class="girl-audience-status"><span :class="{ online: presenceConnected }" />{{ presenceConnected ? `${app}/${stream} · 实时同步` : '正在连接房间…' }}</div>
        <div v-if="onlineUsers.length" class="girl-audience-list">
          <div v-for="user in onlineUsers" :key="user.id" class="girl-audience-row" :class="{ 'is-me': user.id === viewerProfile.id }">
            <span class="girl-avatar" :class="avatarClass(user.color)">{{ user.avatar || user.name.slice(0, 1) }}</span>
            <div><strong>{{ user.name }}</strong><span>{{ user.id === viewerProfile.id ? '当前账号' : '正在观看' }}</span></div>
            <small v-if="user.id === viewerProfile.id">我</small>
          </div>
        </div>
        <div v-else class="girl-audience-sheet-empty">等待用户加入</div>
      </section>
    </div>

    <div v-if="sourceDrawerOpen" class="girl-drawer-mask" @click.self="closeSourceDrawer">
      <aside class="girl-source-drawer" role="dialog" aria-modal="true" aria-labelledby="source-title">
        <header class="girl-drawer-head">
          <span><SlidersHorizontal :size="19" /></span>
          <div><h2 id="source-title">直播地址设置</h2><p>换一个信号，也别错过朋友的弹幕 ✿</p></div>
          <button ref="sourceCloseButton" type="button" title="关闭" aria-label="关闭播放源设置" @click="closeSourceDrawer"><X :size="17" /></button>
        </header>

        <form class="girl-drawer-body" @submit.prevent="saveSourceSettings">
          <div class="girl-drawer-note"><Radio :size="16" /><span>保存后会用新地址重新建立 WHEP 连接，聊天和用户名保持不变。</span></div>

          <label class="girl-field girl-source-url-field">
            <span>WHEP 拉流地址 <small>支持相对或完整地址</small></span>
            <textarea v-model.trim="sourceDraft.rawUrl" name="whep-url" rows="3" autocomplete="off" spellcheck="false" @change="syncDraftFromRawUrl" />
          </label>

          <div class="girl-origin-grid">
            <label class="girl-field"><span>协议</span><select v-model="sourceDraft.protocol" name="source-protocol"><option value="https:">HTTPS</option><option value="http:">HTTP</option></select></label>
            <label class="girl-field"><span>域名 / IP 与端口</span><div class="girl-host-combo"><input v-model.trim="sourceDraft.host" name="source-host" inputmode="url" placeholder="留空使用当前站点…" autocomplete="off" spellcheck="false" @change="handleDraftHostChange"><select v-model="sourceHostPreset" name="source-host-preset" aria-label="选择媒体线路" @change="applySourceHostPreset"><option value="current">默认线路</option><option v-if="IPV6_EIP" value="ipv6">IPv6 备用</option><option value="custom">自定义</option></select></div></label>
          </div>

          <div class="girl-field-grid">
            <label class="girl-field"><span>应用名</span><input v-model.trim="sourceDraft.app" name="source-app" autocomplete="off" spellcheck="false"></label>
            <label class="girl-field"><span>流名称</span><input v-model.trim="sourceDraft.stream" name="source-stream" autocomplete="off" spellcheck="false"></label>
          </div>

          <label class="girl-field">
            <span>媒体 eip <small>随所选线路联动</small></span>
            <div class="girl-input-action">
              <input v-model.trim="sourceDraft.eip" name="source-eip" inputmode="url" placeholder="例如 media.example.com:8003" autocomplete="off" spellcheck="false">
              <button type="button" title="刷新所选线路的媒体端点" aria-label="刷新所选线路的媒体端点" :disabled="natmap.loading.value" @click="refreshDraftMapping">
                <RefreshCw :size="16" :class="{ spinning: natmap.loading.value }" />
              </button>
            </div>
          </label>

          <label class="girl-field"><span>视频编码</span><select v-model="sourceDraft.codec" name="source-codec"><option value="">自动协商</option><option value="h264">H.264</option><option value="hevc">HEVC / H.265</option></select></label>

          <div class="girl-source-preview"><span>最终请求地址</span><code>{{ draftSourceUrl }}</code></div>
          <p v-if="actionError || natmap.error.value" class="girl-inline-error">{{ actionError || natmap.error.value }}</p>

          <footer class="girl-drawer-actions">
            <button type="button" @click="closeSourceDrawer">取消</button>
            <button type="submit"><Check :size="16" />保存{{ player.active.value ? '并重连' : '' }} ✿</button>
          </footer>
        </form>
      </aside>
    </div>

    <div v-if="profileModalOpen" class="girl-modal-mask" @click.self="closeProfileModal">
      <section class="girl-profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <header class="girl-profile-head">
          <Heart :size="30" fill="currentColor" />
          <div><h2 id="profile-title">编辑我的用户名</h2><p>房内朋友靠这个认出你 ✿</p></div>
          <button type="button" title="关闭" aria-label="关闭用户名编辑" @click="closeProfileModal"><X :size="16" /></button>
        </header>
        <div class="girl-profile-body">
          <label class="girl-field"><span>昵称 <small>2-18 字符</small></span><input ref="profileNameInput" v-model="profileDraft.name" name="viewer-name" maxlength="18" autocomplete="nickname" spellcheck="false"></label>
          <fieldset class="girl-color-field"><legend>头像配色</legend><div><button v-for="option in avatarOptions" :key="option.id" type="button" :title="option.label" :aria-label="option.label" :aria-pressed="profileDraft.color === option.id" class="girl-color-option" :class="avatarClass(option.id)" @click="profileDraft.color = option.id" /></div></fieldset>
          <p v-if="actionError" class="girl-inline-error">{{ actionError }}</p>
        </div>
        <footer class="girl-profile-actions"><button type="button" @click="closeProfileModal">取消</button><button type="button" :disabled="profileSaving" @click="saveProfile">{{ profileSaving ? '保存中…' : '保存 ✿' }}</button></footer>
      </section>
    </div>

    <div v-if="clearChatModalOpen" class="girl-modal-mask" @click.self="closeClearChatModal">
      <section class="girl-clear-modal" role="alertdialog" aria-modal="true" aria-labelledby="clear-chat-title" aria-describedby="clear-chat-description">
        <div class="girl-clear-icon"><Trash2 :size="23" /></div>
        <div class="girl-clear-copy">
          <span>聊天记录整理</span>
          <h2 id="clear-chat-title">要清空聊天记录吗？</h2>
          <p id="clear-chat-description">当前浏览器里的聊天消息将被移除，不会影响房间里的其他观众。</p>
        </div>
        <footer class="girl-clear-actions">
          <button ref="clearChatCancelButton" type="button" @click="closeClearChatModal">保留记录</button>
          <button type="button" @click="confirmClearChat"><Trash2 :size="15" />确认清空</button>
        </footer>
      </section>
    </div>

    <div class="girl-toast" :class="{ show: toastVisible }" role="status"><Check :size="15" /><span>{{ toastText }}</span></div>
  </section>
</template>
