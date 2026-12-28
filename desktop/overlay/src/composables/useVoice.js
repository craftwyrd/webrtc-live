import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { DisconnectReason, Room, RoomEvent, Track, TrackEvent } from 'livekit-client'
import { describeMicrophoneError, isConnectionError } from '@/lib/microphone'
import { apiPost } from '@/lib/server'

// 自动重进最多试 10 次（约一分半钟），超过后不再自动打开麦克风
const REJOIN_LIMIT = 10
const REJOIN_MAX_DELAY = 10000
/** 这些原因断开后不自动重进；不是主播自己离开的要说明原因 */
const FINAL_REASONS = new Map([
  [DisconnectReason.CLIENT_INITIATED, ''],
  [DisconnectReason.DUPLICATE_IDENTITY, '同一个弹幕助手在别处进了语音房，这里已经退出'],
  [DisconnectReason.PARTICIPANT_REMOVED, '你被移出了语音房'],
])

/**
 * LiveKit 语音房：主播连麦、房间音量与单人音量、禁麦。
 * 进房、自动重进、禁麦与网页端 useLiveKitVoice 一致，令牌用房主的桌面助手令牌换取。
 * notify 用来弹出一次性的提示；onMicrophoneSettled 在麦克风按主播的选择开好或关好后调用。
 */
export function useVoice({
  initialGain = 1,
  initialRoomVolume = 1,
  notify = () => {},
  onMicrophoneSettled = () => {},
} = {}) {
  const state = ref('idle')
  const message = ref('未加入语音房')
  const microphoneEnabled = ref(false)
  const microphoneBlocked = ref(false)
  /** 正在打开麦克风，可能在等系统询问里点允许 */
  const microphoneOpening = ref(false)
  const microphoneError = ref('')
  /** 麦克风现在用不了的原因，一直显示到解决或再试一次 */
  const microphoneProblem = computed(() =>
    microphoneBlocked.value ? '你被禁麦了，解除后才能开麦' : microphoneError.value,
  )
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
  /** 主播想不想开麦：开到一半又按了一次、断线重进时以它为准 */
  const microphoneWanted = ref(false)
  /** 界面上显示的开关：断线重连时看不到实际状态的变化，按主播想要的显示 */
  const microphoneOn = computed(() => (state.value === 'connecting' ? microphoneWanted.value : microphoneEnabled.value))
  let switchingMicrophone = false
  /** 麦克风被拔掉或停用；LiveKit 换不到别的设备时会接着静音 */
  let microphoneLost = false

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
      if (microphoneWanted.value) applyMicrophone()
    } catch (error) {
      if (current === generation) throw error
    }
  }

  /** LiveKit 自己的重连也失败后，重新换令牌进房；成员音量和是否开麦保持不变 */
  function scheduleRejoin() {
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
          disconnect()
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
      RoomEvent.TrackUnmuted,
    ]) {
      currentRoom.on(event, refresh)
    }
    currentRoom.on(RoomEvent.LocalTrackPublished, (publication) => {
      publication.track?.on(TrackEvent.Ended, () => (microphoneLost = true))
      // 已经自动换到别的麦克风，之后再静音就和拔掉设备无关了
      publication.track?.on(TrackEvent.Restarted, () => (microphoneLost = false))
      refresh()
    })
    currentRoom.on(RoomEvent.TrackMuted, (_publication, participant) => {
      if (participant === currentRoom.localParticipant && microphoneLost) {
        microphoneLost = false
        microphoneWanted.value = false
        microphoneError.value = '麦克风断开了，重新接好后再试一次'
      }
      refresh()
    })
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
        // 断线后收不到说话状态的变化，不清掉会一直显示断线那一刻的人在说话
        speakingIds.value = []
        refresh()
      } else if (connectionState === 'connected') {
        state.value = 'connected'
        message.value = '语音房已连接'
        // 服务重启、电脑唤醒后 LiveKit 会重新采集麦克风，失败时只写日志：自己再开一次，还不行就能说明原因
        if (joined && microphoneWanted.value && !currentRoom.localParticipant.isMicrophoneEnabled) applyMicrophone()
        else refresh()
      }
    })
    currentRoom.on(RoomEvent.Disconnected, (reason) => {
      if (room !== currentRoom) return
      // 进房途中失败由 join() 处理
      if (!joined) return
      if (!FINAL_REASONS.has(reason)) {
        scheduleRejoin()
        return
      }
      disconnect()
      const notice = FINAL_REASONS.get(reason)
      if (notice) notify(notice)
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

  /** 开关麦克风；还没连上语音房时先记下来，连上后照做 */
  function toggleMicrophone() {
    if (microphoneBlocked.value) {
      notify(microphoneProblem.value)
      return
    }
    // 以主播看到的开关为准；正在切换时界面还没变，按上一次的选择算
    const wanted = !(switchingMicrophone ? microphoneWanted.value : microphoneOn.value)
    microphoneWanted.value = wanted
    // 又按了一次，上次出错的原因和「重试」就过时了
    microphoneError.value = ''
    if (switchingMicrophone) microphoneOpening.value = wanted
    // 这两种时候要等一会儿才有结果，先说一声，免得以为没按上又按一次
    if (state.value === 'connecting')
      notify(wanted ? '连上语音房后会打开麦克风' : '麦克风已关闭，连上语音房后也不会打开')
    else if (switchingMicrophone) notify(wanted ? '正在打开麦克风' : '麦克风会保持关闭')
    if (joined) applyMicrophone()
    // 正在重新进房，本来就没在说话
    else if (!wanted) onMicrophoneSettled(false)
  }

  async function applyMicrophone() {
    if (switchingMicrophone) return
    const currentRoom = room
    switchingMicrophone = true
    microphoneLost = false
    microphoneError.value = ''
    let next
    try {
      // 等授权、等发布期间又按了一次，最后要停在主播最后一次按的状态
      do {
        next = microphoneWanted.value
        microphoneOpening.value = next
        const publication = await currentRoom.localParticipant.setMicrophoneEnabled(
          next,
          next ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : undefined,
        )
        if (next && room === currentRoom) await attachGain(publication?.track)
      } while (room === currentRoom && next !== microphoneWanted.value)
    } catch (error) {
      if (room === currentRoom) handleMicrophoneFailure(error, next)
    }
    // 等待期间离开或重进了语音房，状态已经由 disconnect 重置
    if (room !== currentRoom) return
    switchingMicrophone = false
    microphoneOpening.value = false
    refresh()
    // 断线途中没开成的，连上后会再试，到时候再说
    if (!microphoneProblem.value && microphoneWanted.value === microphoneEnabled.value)
      onMicrophoneSettled(microphoneEnabled.value)
  }

  /** @param {boolean} next 出错的那一次是在开还是在关 */
  function handleMicrophoneFailure(error, next) {
    const enabled = room.localParticipant.isMicrophoneEnabled
    const wanted = microphoneWanted.value
    // 已经是主播要的样子：等授权时改主意不开了，或者关麦时 LiveKit 报的是重连后没采集到麦克风
    if (wanted === enabled) return
    // 断线途中按的开麦等不到服务器回应，连上后会再开一次，见 ConnectionStateChanged
    if (wanted && state.value === 'connecting' && (!next || isConnectionError(error))) return
    microphoneWanted.value = enabled
    // 被禁麦时界面已经写着了，不再记一条，否则解除后又冒出来
    if (microphoneBlocked.value) return
    microphoneError.value = wanted
      ? describeMicrophoneError(error)
      : '没能关掉麦克风，请再试一次；还是不行就先离开语音房'
  }

  function dismissMicrophoneError() {
    microphoneError.value = ''
  }

  /** 麦克风音量靠处理器调节；禁麦后重新发布的是新轨道，要重新挂上 */
  async function attachGain(track) {
    if (!track || track.getProcessor()) return
    const next = createGainProcessor(microphoneGain.value)
    processor = next
    try {
      await track.setProcessor(next)
    } catch {
      next.destroy().catch(() => {})
      // 中途离开语音房也会走到这里，不算失败
      if (processor !== next) return
      processor = null
      // 刚打开就被禁麦了，不能说已打开
      if (!microphoneBlocked.value) notify('麦克风已打开，但「麦克风音量」没有生效')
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
    if (blocked) {
      // 解除禁麦后不自动开麦，由主播自己决定
      microphoneWanted.value = false
      microphoneError.value = ''
      if (microphoneEnabled.value) room.localParticipant.setMicrophoneEnabled(false).catch(() => {})
    }
    refresh()
  }

  function refresh() {
    if (!room) {
      participants.value = []
      return
    }
    const local = room.localParticipant
    // 以 LiveKit 的实际状态为准：拔掉麦克风、被服务器静音时它会自己关掉
    microphoneEnabled.value = !microphoneBlocked.value && local.isMicrophoneEnabled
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
    microphoneOpening.value = false
    switchingMicrophone = false
    speakingIds.value = []
    participants.value = []
    // 自动重进时保留禁麦和开麦的状态，连上后再核对
    if (reset) {
      rejoinAttempts = 0
      microphoneBlocked.value = false
      microphoneWanted.value = false
      microphoneError.value = ''
      state.value = 'idle'
      message.value = '未加入语音房'
    }
  }

  onScopeDispose(() => disconnect(false))

  return {
    state,
    message,
    microphoneOn,
    microphoneBlocked,
    microphoneOpening,
    microphoneProblem,
    microphoneGain,
    roomVolume,
    participants,
    active: computed(() => ['connecting', 'connected'].includes(state.value)),
    attachAudioContainer,
    connect,
    disconnect,
    toggleMicrophone,
    dismissMicrophoneError,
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
