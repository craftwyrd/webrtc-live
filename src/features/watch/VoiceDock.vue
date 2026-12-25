<script setup>
import { computed, ref, watch } from 'vue'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { ChevronDown, Headphones, LogOut, Mic, MicOff, Volume2, VolumeX } from '@lucide/vue'
import { useToast } from '@/composables/useToast'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiSlider from '@/components/ui/UiSlider.vue'
import { useWatchContext } from './context'

const MAX_STACKED = 4

const { room, voice, playback } = useWatchContext()
const { toast } = useToast()
const detailsOpen = ref(false)

const active = voice.active
// 自动重连可能持续一会儿，期间要能点“离开”
const busy = computed(() => voice.state.value === 'connecting')
const participants = voice.participants
const stacked = computed(() => participants.value.slice(0, MAX_STACKED))
const extra = computed(() => Math.max(0, participants.value.length - MAX_STACKED))
const subtitle = computed(() => {
  if (voice.state.value === 'connecting') return '正在加入…'
  if (voice.state.value === 'reconnecting') return '正在重连…'
  if (voice.microphoneBlocked.value) return '主播暂时禁止了你开麦'
  if (active.value) return `${participants.value.length} 人在语音房`
  return '戴上耳机，和大家一起边看边聊'
})
const microphoneLabel = computed(() => {
  if (voice.microphoneBlocked.value) return '主播已禁止你开麦'
  return voice.microphoneEnabled.value ? '关闭麦克风' : '开启麦克风'
})

watch(active, (isActive) => {
  if (!isActive) detailsOpen.value = false
})

async function toggleVoice() {
  if (active.value) {
    voice.disconnect()
    return
  }
  try {
    const { app, stream } = playback
    if (!(await room.checkAccess(app.value, stream.value))) return
    await voice.connect({
      app: app.value,
      stream: stream.value,
      identity: room.viewerProfile.id,
      name: room.viewerProfile.name,
    })
  } catch (reason) {
    toast.error(reason?.message || String(reason))
  }
}

async function toggleMicrophone() {
  if (!(await room.checkAccess(playback.app.value, playback.stream.value))) return
  await voice.toggleMicrophone()
  if (voice.error.value) toast.error(voice.error.value)
}
</script>

<template>
  <CollapsibleRoot v-model:open="detailsOpen" class="mx-4 mb-2 rounded-[22px] t-lilac" aria-label="语音房">
    <div class="flex items-center gap-2.5 px-3 py-2.5">
      <CollapsibleTrigger
        v-if="active"
        class="group flex min-w-0 flex-1 items-center gap-2.5 text-left"
        :aria-label="detailsOpen ? '收起语音房成员' : '展开语音房成员'"
      >
        <span class="flex flex-none">
          <span
            v-for="(participant, index) in stacked"
            :key="participant.id"
            :class="[index > 0 && '-ml-2', 'relative']"
          >
            <UiAvatar
              :name="participant.name"
              :color="participant.isLocal ? room.viewerProfile.color : 'lavender'"
              :size="30"
              :class="participant.speaking && 'ring-2 ring-mint-ink ring-offset-1'"
            />
          </span>
          <span v-if="extra" class="avatar -ml-2 size-[30px] bg-white text-[11px] font-bold text-lilac-ink"
            >+{{ extra }}</span
          >
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-[13px] font-bold">语音房</span>
          <span class="block truncate text-xs text-muted">{{ subtitle }}</span>
        </span>
        <ChevronDown
          class="size-4 flex-none transition-transform group-data-[state=open]:rotate-180"
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <div v-else class="flex min-w-0 flex-1 items-center gap-2.5">
        <span class="grid size-[30px] flex-none place-items-center rounded-full bg-white">
          <Headphones class="size-4" aria-hidden="true" />
        </span>
        <span class="min-w-0">
          <span class="block text-[13px] font-bold">语音房</span>
          <span class="block truncate text-xs text-muted">{{ subtitle }}</span>
        </span>
      </div>

      <button
        v-if="active"
        type="button"
        :class="[
          'grid size-[34px] flex-none place-items-center rounded-full border-2 transition-colors disabled:opacity-50',
          voice.microphoneEnabled.value ? 'border-transparent bg-mint text-mint-ink' : 'border-white bg-white/70',
        ]"
        :disabled="voice.microphoneBlocked.value"
        :aria-label="microphoneLabel"
        :title="microphoneLabel"
        :aria-pressed="voice.microphoneEnabled.value"
        @click="toggleMicrophone"
      >
        <Mic v-if="voice.microphoneEnabled.value" class="size-4" aria-hidden="true" />
        <MicOff v-else class="size-4" aria-hidden="true" />
      </button>
      <UiButton
        size="sm"
        :variant="active ? 'ghost' : 'candy'"
        :loading="busy"
        :aria-label="active ? '离开语音房' : '加入语音房'"
        @click="toggleVoice"
      >
        <LogOut v-if="active && !busy" class="size-3.5" aria-hidden="true" />
        {{ active ? '离开' : '加入' }}
      </UiButton>
    </div>

    <CollapsibleContent>
      <div class="grid gap-3 border-t-2 border-dashed border-white/80 px-3 pt-3 pb-3.5 text-xs">
        <div class="grid grid-cols-[72px_1fr] items-center gap-x-3 gap-y-3">
          <span class="text-muted">我的音量</span>
          <UiSlider
            :model-value="voice.microphoneGain.value"
            :max="2"
            :step="0.05"
            label="我的麦克风音量"
            @update:model-value="voice.setMicrophoneGain"
          />
          <span class="flex items-center gap-1 text-muted">
            <button
              type="button"
              class="grid size-6 place-items-center rounded-full hover:bg-white"
              :aria-label="voice.roomVolume.value > 0 ? '静音语音房' : '恢复语音房声音'"
              @click="voice.toggleRoomMuted"
            >
              <VolumeX v-if="voice.roomVolume.value === 0" class="size-3.5" aria-hidden="true" />
              <Volume2 v-else class="size-3.5" aria-hidden="true" />
            </button>
            房间音量
          </span>
          <UiSlider
            :model-value="voice.roomVolume.value"
            :step="0.05"
            label="语音房总音量"
            @update:model-value="voice.setRoomVolume"
          />
        </div>

        <ul class="grid gap-1.5" aria-label="语音房成员">
          <li
            v-for="participant in participants"
            :key="participant.id"
            class="flex items-center gap-2 rounded-2xl bg-white/70 px-2 py-1.5"
          >
            <UiAvatar
              :name="participant.name"
              :color="participant.isLocal ? room.viewerProfile.color : 'lavender'"
              :size="26"
              :class="participant.speaking && 'ring-2 ring-mint-ink ring-offset-1'"
            />
            <span class="min-w-0 flex-1 truncate font-bold text-ink">
              {{ participant.name }}<span v-if="participant.isLocal" class="ml-1 font-normal text-muted">（我）</span>
            </span>
            <Mic
              v-if="participant.microphoneEnabled && !participant.microphoneBlocked"
              class="size-3.5 text-mint-ink"
              aria-label="麦克风已开启"
            />
            <MicOff
              v-else
              class="size-3.5 text-faint"
              :aria-label="participant.microphoneBlocked ? '已被禁麦' : '麦克风已关闭'"
            />
            <template v-if="!participant.isLocal">
              <button
                type="button"
                class="grid size-6 place-items-center rounded-full hover:bg-pink-50"
                :aria-label="participant.volume === 0 ? `恢复 ${participant.name} 的声音` : `静音 ${participant.name}`"
                :aria-pressed="participant.volume === 0"
                @click="voice.toggleParticipantMuted(participant.id)"
              >
                <VolumeX v-if="participant.volume === 0" class="size-3.5" aria-hidden="true" />
                <Volume2 v-else class="size-3.5" aria-hidden="true" />
              </button>
              <div class="w-16">
                <UiSlider
                  :model-value="participant.volume"
                  :step="0.05"
                  :label="`${participant.name} 的音量`"
                  @update:model-value="voice.setParticipantVolume(participant.id, $event)"
                />
              </div>
            </template>
          </li>
        </ul>
      </div>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
