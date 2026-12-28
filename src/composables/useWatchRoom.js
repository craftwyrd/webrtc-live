import { computed, onScopeDispose, reactive, ref } from 'vue'
import { uploadChatImage } from '@/api/media'
import { fetchRoom, fetchWatchAccess } from '@/api/rooms'
import { imageExtension, prepareChatImage } from '@/lib/chatImage'
import { formatClock } from '@/lib/format'
import { persistentId, renewPersistentId, uniqueId } from '@/lib/ids'
import { reconnectDelay } from '@/lib/reconnect'
import { createDefaultRoom, isRoomColor, roomKey } from '@/lib/rooms'
import { randomViewerName } from '@/lib/viewerNames'

const PROFILE_STORAGE_KEY = 'craftwyrd-live.viewer-profile'
const VIEWER_ID_STORAGE_KEY = 'craftwyrd-live.viewer-id'
const CONNECTION_ID_STORAGE_KEY = 'craftwyrd-live.connection-id'
const DEFAULT_COLOR = 'pink'
const PROFILE_TIMEOUT = 5000
/** 服务端：同一个连接编号又连了一次，旧的被断开 */
const CONNECTION_REPLACED = 4000

export const CHAT_TEXT_MAX_LENGTH = 50
export const VIEWER_NAME_MIN_LENGTH = 2
export const VIEWER_NAME_MAX_LENGTH = 18

/**
 * @typedef {'checking' | 'allowed' | 'login' | 'denied' | 'error'} AccessState
 */

function readStoredProfile() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PROFILE_STORAGE_KEY) || 'null')
    if (!stored || typeof stored.name !== 'string') return null
    const name = stored.name.trim().slice(0, VIEWER_NAME_MAX_LENGTH)
    const color = isRoomColor(stored.color) ? stored.color : DEFAULT_COLOR
    return name.length >= VIEWER_NAME_MIN_LENGTH ? { name, color } : null
  } catch {
    return null
  }
}

function persistProfile(profile) {
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ name: profile.name, color: profile.color }))
  } catch {
    // 隐私浏览模式或存储空间不足不应阻止进入房间
  }
}

function normalizeMessage(message) {
  return { ...message, time: formatClock(message.sentAt) }
}

/**
 * 观看页的房间状态：观看权限、房间资料、在线观众与聊天（WebSocket /ws/presence）
 */
export function useWatchRoom() {
  const storedProfile = readStoredProfile()
  const initialProfile = storedProfile || { name: randomViewerName(), color: DEFAULT_COLOR }
  if (!storedProfile) persistProfile(initialProfile)

  const visitorId = persistentId(window.localStorage, VIEWER_ID_STORAGE_KEY, 'viewer')
  const connectionId = ref(persistentId(window.sessionStorage, CONNECTION_ID_STORAGE_KEY, 'connection'))

  const roomMeta = reactive(createDefaultRoom())
  const currentRoomKey = ref(roomMeta.id)
  const roomLoading = ref(false)
  const roomError = ref('')
  /** @type {import('vue').Ref<AccessState>} */
  const accessState = ref('checking')
  const accessError = ref('')
  const accessVersion = ref(null)
  const roomVisibility = ref('public')
  /** 主播是否正在直播；null 表示还不知道 */
  const live = ref(null)
  const canWatch = computed(() => accessState.value === 'allowed')
  const viewerProfile = reactive({ id: visitorId, name: initialProfile.name, color: initialProfile.color })
  const messages = ref([])
  const onlineUsers = ref([])
  const presenceConnected = ref(false)

  let presenceSocket = null
  let reconnectTimer = null
  let reconnectAttempts = 0
  let presenceGeneration = 0
  let activeRoom = { app: 'live', stream: 'livestream' }
  let accessRoomKey = ''
  let accessGeneration = 0
  let accessRequest = null
  let roomLoadGeneration = 0
  let disposed = false
  const profileRequests = new Map()
  /** 最近一次读到或存下的本地昵称，用来发现别的标签页改过 */
  let knownProfile = initialProfile
  /** 本地清空过的消息。重连后服务端会把最近的聊天再发一遍，不能让它们回来 */
  const clearedIds = new Set()

  const presenceIdentity = computed(() => ({
    roomId: currentRoomKey.value,
    userId: visitorId,
    connectionId: connectionId.value,
  }))

  /** 检查观看权限；切换房间时会重置房间状态。并发调用共享同一个请求 */
  function checkAccess(app, stream) {
    if (disposed) return Promise.resolve(false)
    const nextKey = roomKey(app, stream)
    if (accessRoomKey !== nextKey) {
      accessGeneration += 1
      accessRequest = null
      accessRoomKey = nextKey
      accessState.value = 'checking'
      accessError.value = ''
      accessVersion.value = null
      roomVisibility.value = 'public'
      live.value = null
      disconnectPresence()
      messages.value = []
      clearedIds.clear()
      // 上个房间因为重名加的数字后缀不带过来
      Object.assign(viewerProfile, readStoredProfile())
      Object.assign(roomMeta, createDefaultRoom(app, stream))
      currentRoomKey.value = nextKey
    }
    if (accessRequest) return accessRequest

    const generation = accessGeneration
    accessRequest = fetchWatchAccess(app, stream)
      .then((result) => {
        if (disposed || generation !== accessGeneration) return false
        if (!result.canWatch) {
          throw Object.assign(new Error('这个房间只对受邀的账号开放，请联系主播哦'), { status: 403 })
        }
        roomVisibility.value = result.visibility === 'private' ? 'private' : 'public'
        accessVersion.value = result.accessVersion == null ? null : String(result.accessVersion)
        // 暂时查不到直播状态时沿用上次的结果
        if (typeof result.live === 'boolean') live.value = result.live
        accessState.value = 'allowed'
        accessError.value = ''
        return true
      })
      .catch((reason) => {
        if (disposed || generation !== accessGeneration) return false
        // 已经在房间里时，只有服务器明确拒绝才算失去权限；服务重启、断网时沿用上次的结果，不打断观看
        if (canWatch.value && reason.status !== 401 && reason.status !== 403) return true
        denyAccess(reason)
        return false
      })
      .finally(() => {
        if (generation === accessGeneration) accessRequest = null
      })
    return accessRequest
  }

  function denyAccess(reason) {
    accessState.value = reason.status === 401 ? 'login' : reason.status === 403 ? 'denied' : 'error'
    accessError.value = reason.message || '暂时无法确认观看权限，请重试'
    disconnectPresence()
    messages.value = []
  }

  async function loadRoom(app, stream) {
    if (!(await checkAccess(app, stream))) return null
    const nextKey = roomKey(app, stream)
    if (disposed || accessRoomKey !== nextKey || !canWatch.value) return null

    const generation = ++roomLoadGeneration
    roomLoading.value = true
    roomError.value = ''
    try {
      const nextRoom = (await fetchRoom(app, stream)) || createDefaultRoom(app, stream)
      if (disposed || generation !== roomLoadGeneration || !canWatch.value || accessRoomKey !== nextKey) return null
      Object.assign(roomMeta, nextRoom)
      Object.assign(roomMeta.host, nextRoom.host)
      currentRoomKey.value = nextKey
      connectPresence(app, stream)
      return roomMeta
    } catch (reason) {
      if (disposed || generation !== roomLoadGeneration) return null
      if (reason.status === 401 || reason.status === 403) denyAccess(reason)
      roomError.value = reason.message || String(reason)
      throw reason
    } finally {
      if (generation === roomLoadGeneration) roomLoading.value = false
    }
  }

  /** 修改昵称与头像颜色；服务端会校验昵称是否与房间内其他人重复 */
  async function updateProfile(name, color) {
    const normalized = String(name || '')
      .trim()
      .slice(0, VIEWER_NAME_MAX_LENGTH)
    if (normalized.length < VIEWER_NAME_MIN_LENGTH) throw new Error(`昵称至少需要 ${VIEWER_NAME_MIN_LENGTH} 个字`)
    if (presenceSocket?.readyState !== WebSocket.OPEN) throw new Error('房间还在连接中，请稍后再试')
    const nextColor = isRoomColor(color) ? color : viewerProfile.color
    // 没改名字时，显示的名字可能带着服务端加的数字后缀，存的仍是自己起的那个
    const savedName = (normalized === viewerProfile.name && readStoredProfile()?.name) || normalized
    const requestId = uniqueId('profile')

    await new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        profileRequests.delete(requestId)
        reject(new Error('昵称校验超时，请重试'))
      }, PROFILE_TIMEOUT)
      profileRequests.set(requestId, { resolve, reject, timer })
      try {
        presenceSocket.send(JSON.stringify({ type: 'profile', requestId, name: normalized, color: nextColor }))
      } catch (error) {
        window.clearTimeout(timer)
        profileRequests.delete(requestId)
        reject(error)
      }
    })
    viewerProfile.name = normalized
    viewerProfile.color = nextColor
    knownProfile = { name: savedName, color: nextColor }
    persistProfile(knownProfile)
  }

  /** 断线期间在别的标签页改了昵称，重连时要跟上，不能又改回去；没改过就不动，保留重名时加的数字后缀 */
  function adoptStoredProfile() {
    const stored = readStoredProfile()
    if (!stored) return
    for (const field of ['name', 'color']) {
      if (stored[field] !== knownProfile[field]) viewerProfile[field] = stored[field]
    }
    knownProfile = stored
  }

  function handlePresenceMessage(message) {
    if (message.roomId !== currentRoomKey.value) return
    switch (message.type) {
      case 'presence': {
        onlineUsers.value = message.users.sort(
          (left, right) => Number(right.id === visitorId) - Number(left.id === visitorId),
        )
        // 重名时服务端会在昵称后加数字，在其他标签页改了资料也会同步过来。这里只跟着显示，不存到本地
        const self = message.users.find((user) => user.id === visitorId)
        if (self) Object.assign(viewerProfile, { name: self.name, color: self.color })
        break
      }
      case 'chat_history':
        mergeHistory(message.messages)
        break
      case 'chat_message':
        messages.value.push(normalizeMessage(message.message))
        break
      case 'profile_result': {
        const pending = profileRequests.get(message.requestId)
        if (!pending) return
        window.clearTimeout(pending.timer)
        profileRequests.delete(message.requestId)
        if (message.ok) pending.resolve()
        else pending.reject(new Error(message.error || '昵称保存失败'))
        break
      }
    }
  }

  /** 重连后只补上没见过的消息：服务重启会清空服务端记录，不能把已经看到的聊天也清掉 */
  function mergeHistory(history) {
    const known = new Set([...clearedIds, ...messages.value.map((message) => message.id)])
    messages.value = [...messages.value, ...history.filter((message) => !known.has(message.id)).map(normalizeMessage)]
  }

  function connectPresence(app, stream) {
    if (disposed || !canWatch.value || accessRoomKey !== roomKey(app, stream)) return
    activeRoom = { app, stream }
    const generation = ++presenceGeneration
    window.clearTimeout(reconnectTimer)
    rejectProfileRequests('房间连接已切换，请重试')
    presenceSocket?.close()
    presenceConnected.value = false
    adoptStoredProfile()

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const query = new URLSearchParams({
      app,
      stream,
      userId: visitorId,
      connectionId: connectionId.value,
      name: viewerProfile.name,
      color: viewerProfile.color,
    })
    const socket = new WebSocket(`${protocol}//${window.location.host}/ws/presence?${query}`)
    presenceSocket = socket

    socket.addEventListener('open', () => {
      if (generation !== presenceGeneration) return
      presenceConnected.value = true
      reconnectAttempts = 0
    })
    socket.addEventListener('message', (event) => {
      if (generation !== presenceGeneration) return
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return // 忽略格式错误的房间消息
      }
      handlePresenceMessage(message)
    })
    socket.addEventListener('close', (event) => {
      if (generation !== presenceGeneration) return
      // “复制标签页”会连编号一起复制，换一个再连，否则两个标签页会一直互相挤掉
      if (event.code === CONNECTION_REPLACED) {
        connectionId.value = renewPersistentId(window.sessionStorage, CONNECTION_ID_STORAGE_KEY, 'connection')
      }
      // 在线名单先留着，等连上后更新，免得人数闪成 0
      presenceConnected.value = false
      rejectProfileRequests('房间连接已断开，请重试')
      reconnectTimer = window.setTimeout(async () => {
        if (generation !== presenceGeneration) return
        const allowed = await checkAccess(activeRoom.app, activeRoom.stream)
        if (generation === presenceGeneration && allowed) connectPresence(activeRoom.app, activeRoom.stream)
      }, reconnectDelay(reconnectAttempts++))
    })
  }

  function disconnectPresence() {
    roomLoadGeneration += 1
    roomLoading.value = false
    presenceGeneration += 1
    window.clearTimeout(reconnectTimer)
    rejectProfileRequests('房间连接已断开，请重试')
    presenceSocket?.close()
    presenceSocket = null
    presenceConnected.value = false
    onlineUsers.value = []
  }

  function rejectProfileRequests(reason) {
    for (const pending of profileRequests.values()) {
      window.clearTimeout(pending.timer)
      pending.reject(new Error(reason))
    }
    profileRequests.clear()
  }

  function sendMessage(text) {
    const normalized = String(text || '').trim()
    if (!normalized || presenceSocket?.readyState !== WebSocket.OPEN) return false
    presenceSocket.send(JSON.stringify({ type: 'chat', text: normalized.slice(0, CHAT_TEXT_MAX_LENGTH) }))
    return true
  }

  /** 上报播放指标，供管理后台的负载监控查看；连接未就绪时直接跳过 */
  function sendPlaybackStats(stats) {
    if (presenceSocket?.readyState !== WebSocket.OPEN) return
    presenceSocket.send(JSON.stringify({ type: 'playback_stats', ...stats }))
  }

  async function sendImage(image, text = '') {
    if (presenceSocket?.readyState !== WebSocket.OPEN) throw new Error('聊天服务正在连接')
    const payload = await uploadChatImage(image.blob, `chat-image.${imageExtension(image.blob.type)}`)
    if (presenceSocket?.readyState !== WebSocket.OPEN) throw new Error('聊天连接已断开，请重新发送')
    presenceSocket.send(
      JSON.stringify({
        type: 'chat_image',
        imageUrl: payload.url,
        width: image.width,
        height: image.height,
        text: String(text || '')
          .trim()
          .slice(0, CHAT_TEXT_MAX_LENGTH),
      }),
    )
  }

  function clearMessages() {
    for (const message of messages.value) clearedIds.add(message.id)
    messages.value = [{ id: uniqueId('message'), type: 'system', text: '聊天记录已在本地清空' }]
  }

  onScopeDispose(() => {
    disposed = true
    accessGeneration += 1
    disconnectPresence()
  })

  return {
    roomMeta,
    viewerProfile,
    onlineUsers,
    messages,
    currentRoomKey,
    roomLoading,
    roomError,
    accessState,
    accessError,
    accessVersion,
    roomVisibility,
    live,
    canWatch,
    presenceIdentity,
    presenceConnected,
    loadRoom,
    checkAccess,
    disconnectPresence,
    updateProfile,
    sendMessage,
    sendPlaybackStats,
    prepareImage: prepareChatImage,
    sendImage,
    clearMessages,
  }
}
