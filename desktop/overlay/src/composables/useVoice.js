import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { DisconnectReason, Room, RoomEvent, Track } from 'livekit-client'
import { apiPost } from '@/lib/server'

// 自动重进最多试 10 次（约一分半钟），超过后不再自动打开麦克风
const REJOIN_LIMIT = 10
const REJOIN_MAX_DELAY = 10000
/** 主动离开、在别处用同一身份加入、被移出时不自动重进 */
const FINAL_REASONS = [
  DisconnectReason.CLIENT_INITIATED,
  DisconnectReason.DUPLICATE_IDENTITY,
  DisconnectReason.PARTICIPANT_REMOVED,
]

/**
 * LiveKit 语音房：主播连麦、房间音量与单人音量、禁麦。
 * 逻辑与网页端 useLiveKitVoice 一致，令牌用房主的桌面助手令牌换取。
 */
export function useVoice({ initialGain = 1, initialRoomVolume = 1 } = {}) {
  const state = ref('idle')
  const message = ref('未加入语音房')
  const microphoneEnabled = ref(false)
  const microphoneBlocked = ref(false)
  const microphoneGain = ref(clamp(initialGain, 2))
  const roomVolume = ref(clamp(initialRoomVolume))
  const participants = shallowRef([])
  const speakingIds = ref([])

  let room = null
  let joined = false
  let target = null
  let audioContainer = null
  let processor = null
  let generation = 0
  let lastAudibleRoomVolume = roomVolume.value || 1
  const attached = new Map()
  const volumes = new Map()
  const lastAudible = new Map()
  let rejoinTimer = null
  let rejoinAttempts = 0
  /** 断线前麦克风开着，重进后恢复 */
  let resumeMicrophone = false

  function attachAudioContainer(element) {
    audioContainer = element
  }

  async function connect(next) {
    disconnect()
    target = { ...next }
    state.value = 'connecting'
    message.value = '正在进入语音房'
    try {
      await join()
    } catch (error) {
      disconnect(false)
      state.value = 'error'
      message.value = error?.message || String(error)
    }
  }

  /** 换取令牌并进房；期间被取消则安静返回 */
  async function join() {
    const current = generation
    try {
      const payload = await apiPost(target, '/api/voice/token', {
        app: target.app,
        stream: target.stream,
        identity: target.identity,
        name: target.name,
      })
      if (current !== generation) return
      if (!payload.url || !payload.token) throw new Error('服务器没有返回语音房地址')
      const currentRoom = new Room({ adaptiveStream: false, dynacast: false })
      room = currentRoom
      bind(currentRoom)
      await currentRoom.connect(payload.url, payload.token, { autoSubscribe: true })
      if (current !== generation) {
        currentRoom.disconnect()
        return
      }
      joined = true
      state.value = 'connected'
      message.value = '已进入语音房，麦克风默认关闭'
      rejoinAttempts = 0
      syncLocalPermission()
      refresh()
      if (resumeMicrophone && !microphoneBlocked.value) toggleMicrophone()
      resumeMicrophone = false
    } catch (error) {
      if (current === generation) throw error
    }
  }

  /** LiveKit 自己的重连也失败后，重新换令牌进房；成员音量保持不变 */
  function scheduleRejoin() {
    resumeMicrophone ||= microphoneEnabled.value
    disconnect(false)
    state.value = 'connecting'
    message.value = '语音房重连中…'
    rejoinTimer = setTimeout(
      async () => {
        rejoinAttempts += 1
        try {
          await join()
        } catch (error) {
          if (![401, 403].includes(error?.status) && rejoinAttempts < REJOIN_LIMIT) {
            scheduleRejoin()
            return
          }
          disconnect(false)
          resumeMicrophone = false
          state.value = 'error'
          message.value = `语音房已断开：${error?.message || error}`
        }
      },
      Math.min(1000 * 2 ** rejoinAttempts, REJOIN_MAX_DELAY),
    )
  }

  function bind(currentRoom) {
    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.ParticipantNameChanged,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
    ]) {
      currentRoom.on(event, refresh)
    }
    currentRoom.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      speakingIds.value = speakers.map((speaker) => speaker.identity)
      refresh()
    })
    currentRoom.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
      if (track.kind !== Track.Kind.Audio) return
      attach(track)
      applyVolume(participant)
      refresh()
    })
    currentRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
      detach(track)
      refresh()
    })
    currentRoom.on(RoomEvent.ParticipantPermissionsChanged, (_previous, participant) => {
      if (participant === currentRoom.localParticipant) syncLocalPermission()
      else refresh()
    })
    currentRoom.on(RoomEvent.ConnectionStateChanged, (connectionState) => {
      if (connectionState === 'reconnecting') {
        state.value = 'connecting'
        message.value = '语音房重连中…'
      } else if (connectionState === 'connected') {
        state.value = 'connected'
        message.value = '语音房已连接'
      }
    })
    currentRoom.on(RoomEvent.Disconnected, (reason) => {
      if (room !== currentRoom) return
      // 进房途中失败由 join() 处理
      if (!joined) return
      if (!FINAL_REASONS.includes(reason)) {
        scheduleRejoin()
        return
      }
      disconnect(false)
      state.value = 'idle'
      message.value = '已离开语音房'
    })
  }

  function attach(track) {
    detach(track)
    const output = track.attach()
    const elements = Array.isArray(output) ? output : [output]
    for (const element of elements) {
      element.autoplay = true
      audioContainer?.appendChild(element)
      element.play?.().catch(() => {})
    }
    attached.set(track.sid || track.mediaStreamTrack?.id, { track, elements })
  }

  function detach(track) {
    const key = track.sid || track.mediaStreamTrack?.id
    const entry = attached.get(key)
    track.detach().forEach((element) => element.remove())
    entry?.elements.forEach((element) => element.remove())
    attached.delete(key)
  }

  async function toggleMicrophone() {
    if (!room?.localParticipant) return
    if (microphoneBlocked.value) {
      message.value = '麦克风权限被收回'
      return
    }
    try {
      const next = !microphoneEnabled.value
      const publication = await room.localParticipant.setMicrophoneEnabled(
        next,
        next ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : undefined,
      )
      if (next && !processor && typeof publication?.track?.setProcessor === 'function') {
        processor = createGainProcessor(microphoneGain.value)
        await publication.track.setProcessor(processor)
      }
      microphoneEnabled.value = next
      message.value = next ? '麦克风已开启' : '麦克风已关闭'
      refresh()
    } catch (error) {
      message.value = /Permission|NotAllowed/i.test(String(error)) ? '没有麦克风权限' : error?.message || String(error)
    }
  }

  function setMicrophoneGain(value) {
    microphoneGain.value = clamp(value, 2)
    processor?.setGain(microphoneGain.value)
  }

  function setRoomVolume(value) {
    roomVolume.value = clamp(value)
    if (roomVolume.value > 0) lastAudibleRoomVolume = roomVolume.value
    room?.remoteParticipants.forEach(applyVolume)
  }

  function toggleRoomMuted() {
    setRoomVolume(roomVolume.value > 0 ? 0 : lastAudibleRoomVolume || 1)
  }

  function setParticipantVolume(identity, value) {
    const volume = clamp(value)
    volumes.set(identity, volume)
    if (volume > 0) lastAudible.set(identity, volume)
    const participant = room?.remoteParticipants.get(identity)
    if (participant) applyVolume(participant)
    refresh()
  }

  function toggleParticipantMuted(identity) {
    const volume = volumes.get(identity) ?? 1
    setParticipantVolume(identity, volume > 0 ? 0 : lastAudible.get(identity) || 1)
  }

  /** 房主禁麦：由服务器通知 LiveKit 收回发言权限，成员重进也保持 */
  async function setMicrophoneBlocked(identity, blocked) {
    await apiPost(target, '/api/voice/moderation/microphone', {
      app: target.app,
      stream: target.stream,
      identity,
      muted: blocked,
    })
  }

  function applyVolume(participant) {
    participant.setVolume(roomVolume.value * (volumes.get(participant.identity) ?? 1))
  }

  function syncLocalPermission() {
    const blocked = room?.localParticipant?.permissions?.canPublish === false
    microphoneBlocked.value = blocked
    if (blocked && microphoneEnabled.value) {
      microphoneEnabled.value = false
      room.localParticipant.setMicrophoneEnabled(false).catch(() => {})
    }
    refresh()
  }

  function refresh() {
    if (!room) {
      participants.value = []
      return
    }
    const local = room.localParticipant
    participants.value = [
      {
        id: local.identity,
        name: local.name || local.identity,
        isLocal: true,
        speaking: speakingIds.value.includes(local.identity),
        microphoneEnabled: microphoneEnabled.value,
        microphoneBlocked: microphoneBlocked.value,
        volume: 1,
      },
      ...Array.from(room.remoteParticipants.values(), (participant) => ({
        id: participant.identity,
        name: participant.name || participant.identity,
        isLocal: false,
        speaking: speakingIds.value.includes(participant.identity),
        microphoneEnabled: Array.from(participant.audioTrackPublications.values()).some((item) => !item.isMuted),
        microphoneBlocked: participant.permissions?.canPublish === false,
        volume: volumes.get(participant.identity) ?? 1,
      })),
    ]
  }

  function disconnect(reset = true) {
    generation += 1
    joined = false
    clearTimeout(rejoinTimer)
    for (const { track, elements } of attached.values()) {
      track.detach()
      elements.forEach((element) => element.remove())
    }
    attached.clear()
    processor?.destroy().catch(() => {})
    processor = null
    const previous = room
    room = null
    if (previous) {
      previous.removeAllListeners()
      previous.disconnect()
    }
    microphoneEnabled.value = false
    microphoneBlocked.value = false
    speakingIds.value = []
    participants.value = []
    if (reset) {
      rejoinAttempts = 0
      resumeMicrophone = false
      state.value = 'idle'
      message.value = '未加入语音房'
    }
  }

  onScopeDispose(() => disconnect(false))

  return {
    state,
    message,
    microphoneEnabled,
    microphoneBlocked,
    microphoneGain,
    roomVolume,
    participants,
    active: computed(() => ['connecting', 'connected'].includes(state.value)),
    attachAudioContainer,
    connect,
    disconnect,
    toggleMicrophone,
    setMicrophoneGain,
    setRoomVolume,
    toggleRoomMuted,
    setParticipantVolume,
    toggleParticipantMuted,
    setMicrophoneBlocked,
  }
}

/** 麦克风增益：LiveKit 的音频处理器，在发送前放大或减小音量 */
function createGainProcessor(initialGain) {
  let source = null
  let gain = null
  let destination = null
  let context = null
  let currentGain = initialGain

  const setGain = (value) => {
    currentGain = clamp(value, 2)
    if (gain && context) gain.gain.setTargetAtTime(currentGain, context.currentTime, 0.015)
  }

  const processor = {
    name: 'microphone-gain',
    processedTrack: undefined,
    async init({ track, audioContext }) {
      context = audioContext
      source = context.createMediaStreamSource(new MediaStream([track]))
      gain = context.createGain()
      destination = context.createMediaStreamDestination()
      source.connect(gain).connect(destination)
      setGain(currentGain)
      await context.resume().catch(() => {})
      processor.processedTrack = destination.stream.getAudioTracks()[0]
    },
    async restart(options) {
      await processor.destroy()
      await processor.init(options)
    },
    async destroy() {
      source?.disconnect()
      gain?.disconnect()
      processor.processedTrack?.stop()
      source = gain = destination = context = null
      processor.processedTrack = undefined
    },
    setGain,
  }
  return processor
}

function clamp(value, maximum = 1) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(maximum, Math.max(0, number)) : 1
}
