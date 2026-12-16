<script setup>
import { computed } from 'vue'
import { HeadphoneOff, Headphones, LoaderCircle, Mic, MicOff, PhoneOff } from '@lucide/vue'
import { initial } from '@/lib/format'

const props = defineProps({
  voice: { type: Object, required: true },
})
const emit = defineEmits(['leave', 'members'])

const voice = computed(() => props.voice)
const others = computed(() => voice.value.participants.value.filter((participant) => !participant.isLocal))
const roomMuted = computed(() => voice.value.roomVolume.value <= 0)
</script>

<template>
  <div
    class="mx-2.5 mb-1.5 flex items-center gap-1 rounded-full bg-black/35 py-1 pr-1 pl-1.5 ring-1 ring-line animate-fade"
  >
    <template v-if="voice.state.value === 'connecting'">
      <LoaderCircle class="ml-1 size-4 animate-spin text-pink-300" aria-hidden="true" />
      <span class="ml-1 flex-1 truncate text-xs text-soft">{{ voice.message.value }}</span>
    </template>
    <template v-else>
      <button
        type="button"
        :class="[
          'icon-btn',
          voice.microphoneEnabled.value ? 'bg-mint/20 text-mint hover:bg-mint/30 hover:text-mint' : 'text-muted',
        ]"
        :disabled="voice.microphoneBlocked.value"
        :aria-label="voice.microphoneEnabled.value ? '关闭麦克风' : '开启麦克风'"
        :title="voice.microphoneEnabled.value ? '关闭麦克风' : '开启麦克风'"
        @click="voice.toggleMicrophone()"
      >
        <component :is="voice.microphoneEnabled.value ? Mic : MicOff" class="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        :class="['icon-btn', roomMuted && 'text-danger']"
        :aria-label="roomMuted ? '恢复语音房声音' : '静音语音房'"
        :title="roomMuted ? '恢复语音房声音' : '静音语音房'"
        @click="voice.toggleRoomMuted()"
      >
        <component :is="roomMuted ? HeadphoneOff : Headphones" class="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-full px-1.5 py-0.5 hover:bg-glass"
        aria-label="查看语音成员和音量"
        @click="emit('members')"
      >
        <span class="flex -space-x-1.5">
          <span
            v-for="participant in others.slice(0, 4)"
            :key="participant.id"
            :class="[
              'grid size-6 place-items-center rounded-full bg-pink-300 text-[10px] font-bold text-[#2a1020] ring-2 ring-[#1c0f19]',
              participant.speaking && 'ring-mint',
            ]"
            :title="participant.name"
            >{{ initial(participant.name) }}</span
          >
        </span>
        <span class="truncate text-xs text-soft">
          {{ others.length ? `${others.length} 人连麦中` : '语音房里还没有人' }}
        </span>
      </button>
    </template>
    <button
      type="button"
      class="icon-btn text-danger hover:bg-danger/20 hover:text-danger"
      aria-label="离开语音房"
      title="离开语音房"
      @click="emit('leave')"
    >
      <PhoneOff class="size-4" aria-hidden="true" />
    </button>
  </div>
</template>
