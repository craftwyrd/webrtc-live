import { computed, onScopeDispose, ref } from 'vue'
import { DisconnectReason, Room, RoomEvent, Track, TrackEvent } from 'livekit-client'
import { fetchVoiceToken } from '@/api/media'
import { reconnectDelay } from '@/lib/reconnect'

// 自动重进最多试 10 次（约一分半钟），超过后不再自动打开麦克风
const REJOIN_LIMIT = 10
/** 主动离开、在别处用同一身份加入、被移出时不自动重进 */
const FINAL_REASONS = [
  DisconnectReason.CLIENT_INITIATED,
  DisconnectReason.DUPLICATE_IDENTITY,
  DisconnectReason.PARTICIPANT_REMOVED,
]

/**
 * LiveKit 语音房：观众连麦、房间音量与单人音量、主播禁麦同步。
 * onMicrophoneLost 在开着麦时设备断开、又没有别的麦克风可换时调用。
 */
export function useLiveKitVoice({ onMicrophoneLost = () => {} } = {}) {
  const state = ref('idle')
  const message = ref('语音房未连接')
  const error = ref('')
  const microphoneEnabled = ref(false)
  const microphoneBlocked = ref(false)
  const microphoneGain = ref(1)
  const roomVolume = ref(1)
  const participants = ref([])
  const activeSpeakerIds = ref([])
  /** 当前 LiveKit 房间名；观看权限变更后会换成新的房间 */
  const roomName = ref('')

  let room = null
  let audioContainer = null
  let microphoneProcessor = null
  let connectionGeneration = 0
  let tokenController = null
  let joinOptions = null
  let joined = false
  let rejoinTimer = null
  let rejoinAttempts = 0
  /** 断线前麦克风开着，重进后恢复 */
  let resumeMicrophone = false
  /** 麦克风被拔掉或停用；LiveKit 换不到别的设备时会接着静音 */
  let microphoneLost = false
  let lastAudibleRoomVolume = 1
  const attachedTracks = new Map()
  let participantVolumes = {}
  let lastAudibleParticipantVolumes = {}

  function attachAudioContainer(element) {
    audioContainer = element
    if (!audioContainer) return
    for (const entry of attachedTracks.values()) {
      for (const mediaElement of entry.elements) audioContainer.appendChild(mediaElement)
    }
  }

  async function connect(options) {
    disconnect()
    joinOptions = { ...options }
    state.value = 'connecting'
    message.value = '正在连接语音房'
    try {
      await join()
    } catch (connectError) {
      fail(connectError)
      throw connectError
    }
  }

  function fail(reason) {
    disconnect()
    state.value = 'error'
    message.value = reason?.message || String(reason)
    error.value = message.value
  }

  /** 换取令牌并进房；期间被取消则安静返回 */
  async function join() {
    const options = joinOptions
    const generation = connectionGeneration
    const controller = new AbortController()
    tokenController = controller
    try {
      const payload = await fetchVoiceToken(options, controller.signal)
      if (generation !== connectionGeneration) return
      if (!payload.url || !payload.token) throw new Error('LiveKit 地址或 Token 未配置')

      room = new Room({ adaptiveStream: false, dynacast: false })
      const currentRoom = room
      bindRoomEvents(currentRoom)
      await currentRoom.connect(payload.url, payload.token, { autoSubscribe: true })
      if (generation !== connectionGeneration) {
        currentRoom.disconnect()
        return
      }
      joined = true
      roomName.value = payload.roomName || ''
      rejoinAttempts = 0
      state.value = 'connected'
      syncLocalMicrophonePermission()
      if (!microphoneBlocked.value) message.value = '已连接语音房，麦克风默认关闭'
      refreshParticipants()
      if (resumeMicrophone && !microphoneBlocked.value) toggleMicrophone()
      resumeMicrophone = false
    } catch (joinError) {
      if (generation === connectionGeneration) throw joinError
    }
  }

  /** 重新换令牌进房：LiveKit 自己的重连失败、房间被重建时使用；音量设置和麦克风开关保持不变 */
  function rejoin() {
    if (!joinOptions) return
    resumeMicrophone ||= microphoneEnabled.value
    teardown()
    state.value = 'reconnecting'
    message.value = '语音房正在重连…'
    rejoinTimer = window.setTimeout(async () => {
      rejoinAttempts += 1
      try {
        await join()
      } catch (reason) {
        const refused = reason?.status === 401 || reason?.status === 403
        if (refused || rejoinAttempts >= REJOIN_LIMIT) fail(reason)
        else rejoin()
      }
    }, reconnectDelay(rejoinAttempts))
  }

  function bindRoomEvents(currentRoom) {
    currentRoom.on(RoomEvent.ParticipantConnected, refreshParticipants)
    currentRoom.on(RoomEvent.ParticipantDisconnected, refreshParticipants)
    currentRoom.on(RoomEvent.ParticipantNameChanged, refreshParticipants)
    currentRoom.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      activeSpeakerIds.value = speakers.map((speaker) => speaker.identity)
      refreshParticipants()
    })
    currentRoom.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
      if (track.kind === Track.Kind.Audio) {
        attachTrack(track)
        applyRemoteVolume(participant)
      }
    })
    currentRoom.on(RoomEvent.TrackUnsubscribed, (track) => detachTrack(track))
    currentRoom.on(RoomEvent.LocalTrackPublished, (publication) => {
      publication.track?.on(TrackEvent.Ended, () => (microphoneLost = true))
      // 已经自动换到别的麦克风，之后再静音就和拔掉设备无关了
      publication.track?.on(TrackEvent.Restarted, () => (microphoneLost = false))
    })
    currentRoom.on(RoomEvent.TrackMuted, (_publication, participant) => {
      if (participant === currentRoom.localParticipant && microphoneLost) {
        microphoneLost = false
        microphoneEnabled.value = false
        message.value = '麦克风断开了'
        onMicrophoneLost()
      }
      refreshParticipants()
    })
    currentRoom.on(RoomEvent.TrackUnmuted, refreshParticipants)
    currentRoom.on(RoomEvent.ParticipantPermissionsChanged, (_previousPermissions, participant) => {
      if (participant === currentRoom.localParticipant) syncLocalMicrophonePermission()
      else refreshParticipants()
    })
    currentRoom.on(RoomEvent.ConnectionStateChanged, (connectionState) => {
      if (connectionState === 'reconnecting') {
        state.value = 'reconnecting'
        message.value = '语音房正在重连…'
      } else if (connectionState === 'connected') {
        state.value = 'connected'
        message.value = '语音房已连接'
      }
    })
    currentRoom.on(RoomEvent.Disconnected, (reason) => {
      // 进房途中失败由 join() 处理
      if (room !== currentRoom || !joined) return
      if (!FINAL_REASONS.includes(reason)) {
        rejoin()
        return
      }
      disconnect()
      message.value = '已离开语音房'
    })
  }

  function attachTrack(track) {
    detachTrack(track)
    const attachedElement = track.attach()
    const elements = Array.isArray(attachedElement) ? attachedElement : [attachedElement]
    elements.forEach((element) => {
      element.autoplay = true
      element.playsInline = true
      element.setAttribute('aria-hidden', 'true')
      element.className = 'voice-audio-element'
      audioContainer?.appendChild(element)
    })
    attachedTracks.set(track.sid || track.mediaStreamTrack?.id, { track, elements })
  }

  function detachTrack(track) {
    const key = track.sid || track.mediaStreamTrack?.id
    const entry = attachedTracks.get(key)
    if (entry) {
      entry.track.detach()
      entry.elements.forEach((element) => element.remove())
      attachedTracks.delete(key)
    } else {
      track.detach().forEach((element) => element.remove())
    }
  }

  async function toggleMicrophone() {
    if (!room?.localParticipant) return false
    if (microphoneBlocked.value) {
      message.value = '主播已禁止你开麦'
      return false
    }
    // 上次的错误已经提示过，不清掉的话这次成功了还会再弹
    error.value = ''
    try {
      const next = !microphoneEnabled.value
      if (next) ensureMicrophoneCaptureAvailable()
      const publication = await room.localParticipant.setMicrophoneEnabled(
        next,
        next
          ? {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            }
          : undefined,
      )
      if (next) await enableMicrophoneGain(publication?.track)
      microphoneEnabled.value = next
      message.value = next ? '麦克风已开启' : '麦克风已关闭'
      refreshParticipants()
      return next
    } catch (toggleError) {
      error.value = describeMicrophoneError(toggleError)
      message.value = error.value
      return microphoneEnabled.value
    }
  }

  async function enableMicrophoneGain(localTrack) {
    if (microphoneProcessor || typeof localTrack?.setProcessor !== 'function') return
    microphoneProcessor = createMicrophoneGainProcessor(microphoneGain.value)
    try {
      await localTrack.setProcessor(microphoneProcessor)
    } catch (processorError) {
      microphoneProcessor = null
      throw processorError
    }
  }

  function setMicrophoneGain(value) {
    microphoneGain.value = clampVolume(value, 2)
    microphoneProcessor?.setGain(microphoneGain.value)
  }

  function setRoomVolume(value) {
    roomVolume.value = clampVolume(value)
    if (roomVolume.value > 0) lastAudibleRoomVolume = roomVolume.value
    applyAllRemoteVolumes()
  }

  function toggleRoomMuted() {
    if (roomVolume.value > 0) {
      lastAudibleRoomVolume = roomVolume.value
      setRoomVolume(0)
    } else {
      setRoomVolume(lastAudibleRoomVolume || 1)
    }
  }

  function setParticipantVolume(identity, value) {
    const volume = clampVolume(value)
    participantVolumes = { ...participantVolumes, [identity]: volume }
    if (volume > 0) lastAudibleParticipantVolumes = { ...lastAudibleParticipantVolumes, [identity]: volume }
    const participant = room?.remoteParticipants.get(identity)
    if (participant) applyRemoteVolume(participant)
    refreshParticipants()
  }

  function toggleParticipantMuted(identity) {
    const volume = participantVolumes[identity] ?? 1
    if (volume > 0) {
      lastAudibleParticipantVolumes = { ...lastAudibleParticipantVolumes, [identity]: volume }
      setParticipantVolume(identity, 0)
    } else {
      setParticipantVolume(identity, lastAudibleParticipantVolumes[identity] || 1)
    }
  }

  function applyAllRemoteVolumes() {
    if (!room) return
    for (const participant of room.remoteParticipants.values()) applyRemoteVolume(participant)
  }

  function applyRemoteVolume(participant) {
    if (!participant) return
    const participantVolume = participantVolumes[participant.identity] ?? 1
    participant.setVolume(roomVolume.value * participantVolume)
  }

  function syncLocalMicrophonePermission() {
    const blocked = room?.localParticipant?.permissions?.canPublish === false
    const wasBlocked = microphoneBlocked.value
    microphoneBlocked.value = blocked
    if (blocked) {
      microphoneEnabled.value = false
      message.value = '主播已禁止你开麦'
      room?.localParticipant?.setMicrophoneEnabled(false).catch(() => {})
    } else if (wasBlocked) {
      message.value = '主播已解除禁麦，可以开麦'
    }
    refreshParticipants()
  }

  function refreshParticipants() {
    if (!room) {
      participants.value = []
      return
    }
    const local = room.localParticipant
    const remote = Array.from(room.remoteParticipants.values())
    participants.value = [
      {
        id: local.identity,
        name: local.name || local.identity,
        isLocal: true,
        speaking: activeSpeakerIds.value.includes(local.identity),
        microphoneEnabled: microphoneEnabled.value,
        microphoneBlocked: microphoneBlocked.value,
        microphoneGain: microphoneGain.value,
      },
      ...remote.map((participant) => ({
        id: participant.identity,
        name: participant.name || participant.identity,
        isLocal: false,
        speaking: activeSpeakerIds.value.includes(participant.identity),
        microphoneEnabled: Array.from(participant.audioTrackPublications.values()).some(
          (publication) => !publication.isMuted,
        ),
        volume: participantVolumes[participant.identity] ?? 1,
      })),
    ]
  }

  /** 断开并清理当前连接，保留音量设置 */
  function teardown() {
    connectionGeneration += 1
    joined = false
    roomName.value = ''
    window.clearTimeout(rejoinTimer)
    tokenController?.abort()
    tokenController = null
    for (const { track, elements } of attachedTracks.values()) {
      track.detach()
      elements.forEach((element) => element.remove())
    }
    attachedTracks.clear()
    microphoneProcessor?.destroy().catch(() => {})
    microphoneProcessor = null
    if (room) {
      room.removeAllListeners()
      room.disconnect()
    }
    room = null
    microphoneEnabled.value = false
    microphoneLost = false
    microphoneBlocked.value = false
    activeSpeakerIds.value = []
    participants.value = []
  }

  function disconnect() {
    teardown()
    participantVolumes = {}
    lastAudibleParticipantVolumes = {}
    joinOptions = null
    rejoinAttempts = 0
    resumeMicrophone = false
    state.value = 'idle'
    message.value = '语音房未连接'
    error.value = ''
  }

  onScopeDispose(teardown)

  return {
    state,
    message,
    error,
    microphoneEnabled,
    microphoneBlocked,
    microphoneGain,
    roomVolume,
    participants,
    roomName,
    active: computed(() => ['connecting', 'connected', 'reconnecting'].includes(state.value)),
    attachAudioContainer,
    connect,
    rejoin,
    toggleMicrophone,
    setMicrophoneGain,
    setRoomVolume,
    toggleRoomMuted,
    setParticipantVolume,
    toggleParticipantMuted,
    disconnect,
  }
}

function createMicrophoneGainProcessor(initialGain) {
  let source
  let gain
  let destination
  let context
  let currentGain = initialGain

  const setGain = (value) => {
    currentGain = clampVolume(value, 2)
    if (!gain || !context) return
    gain.gain.setTargetAtTime(currentGain, context.currentTime, 0.015)
  }

  const setup = async ({ track, audioContext }) => {
    context = audioContext
    source = context.createMediaStreamSource(new MediaStream([track]))
    gain = context.createGain()
    destination = context.createMediaStreamDestination()
    source.connect(gain).connect(destination)
    setGain(currentGain)
    await context.resume().catch(() => {})
    processor.processedTrack = destination.stream.getAudioTracks()[0]
  }

  const processor = {
    name: 'microphone-gain',
    processedTrack: undefined,
    init: setup,
    async restart(options) {
      // 换设备时 LiveKit 不一定再传 audioContext，沿用原来的
      const audioContext = options.audioContext || context
      await processor.destroy()
      await setup({ ...options, audioContext })
    },
    async destroy() {
      source?.disconnect()
      gain?.disconnect()
      destination?.disconnect()
      processor.processedTrack?.stop()
      source = null
      gain = null
      destination = null
      context = null
      processor.processedTrack = undefined
    },
    setGain,
  }

  return processor
}

function clampVolume(value, maximum = 1) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 1
  return Math.min(maximum, Math.max(0, number))
}

function describeMicrophoneError(error) {
  if (error?.name === 'NotFoundError') return '没有找到麦克风，接好后再试一次'
  return error?.message || String(error)
}

function ensureMicrophoneCaptureAvailable() {
  const mediaDevices = globalThis.navigator?.mediaDevices
  if (globalThis.isSecureContext === false || typeof mediaDevices?.getUserMedia !== 'function') {
    throw new Error('手机麦克风需要通过 HTTPS 页面访问。请使用 https 域名，不要使用 http 内网 IP 或本地开发地址。')
  }
}
