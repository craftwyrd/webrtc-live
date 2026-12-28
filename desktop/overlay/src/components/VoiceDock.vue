<script setup>
import { computed } from 'vue'
import { HeadphoneOff, Headphones, LoaderCircle, Mic, MicOff, PhoneOff, RotateCw, X } from '@lucide/vue'
import { initial } from '@/lib/format'

const props = defineProps({
  voice: { type: Object, required: true },
  /** 开关麦克风的快捷键，被其他软件占用时为空 */
  microphoneKeys: { type: String, default: '' },
})
const emit = defineEmits(['leave', 'members'])

const voice = computed(() => props.voice)
const others = computed(() => voice.value.participants.value.filter((participant) => !participant.isLocal))
const roomMuted = computed(() => voice.value.roomVolume.value <= 0)
const connecting = computed(() => voice.value.state.value === 'connecting')
/** 重连时要看得出麦克风开没开，也能随时改主意，所以不算在“正在打开”里 */
const opening = computed(() => voice.value.microphoneOpening.value && !connecting.value)
const microphoneLabel = computed(() => {
  if (opening.value) return '正在打开麦克风'
  return voice.value.microphoneOn.value ? '关闭麦克风' : '开启麦克风'
})
const microphoneIcon = computed(() => {
  if (opening.value) return LoaderCircle
  return voice.value.microphoneOn.value ? Mic : MicOff
})
</script>

<template>
  <div class="mx-2.5 mb-1.5 grid grid-cols-1 gap-1 animate-fade">
    <div class="flex items-center gap-1 rounded-full bg-black/35 py-1 pr-1 pl-1.5 ring-1 ring-line">
      <button
        type="button"
        :class="[
          'icon-btn',
          voice.microphoneOn.value ? 'bg-mint/20 text-mint hover:bg-mint/30 hover:text-mint' : 'text-muted',
        ]"
        :disabled="voice.microphoneBlocked.value || opening"
        :aria-label="microphoneLabel"
        :title="microphoneKeys ? `${microphoneLabel}（${microphoneKeys}）` : microphoneLabel"
        @click="voice.toggleMicrophone()"
      >
        <component :is="microphoneIcon" :class="['size-4', opening && 'animate-spin']" aria-hidden="true" />
      </button>
      <template v-if="connecting">
        <LoaderCircle class="ml-1 size-4 animate-spin text-pink-300" aria-hidden="true" />
        <span class="ml-1 flex-1 truncate text-xs text-soft">{{ voice.message.value }}</span>
      </template>
      <template v-else>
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

    <!-- 开麦失败、被禁麦的原因一直留着，直到解决或再试一次 -->
    <div
      v-if="voice.microphoneProblem.value"
      class="flex items-center gap-1.5 rounded-xl bg-notice py-1.5 pr-1.5 pl-3 text-xs text-ink ring-1 ring-danger/40"
      role="alert"
    >
      <!-- 说明里可能有要照着找的文件夹路径：允许选中复制，窗口很小时在里面滚动，不把弹幕全挤没 -->
      <p class="scroll-thin max-h-[30vh] min-w-0 flex-1 overflow-y-auto leading-snug wrap-anywhere select-text">
        {{ voice.microphoneProblem.value }}
      </p>
      <template v-if="!voice.microphoneBlocked.value">
        <button
          type="button"
          class="pill-btn pill-danger h-7 flex-none gap-1 px-2.5 text-xs"
          @click="voice.toggleMicrophone()"
        >
          <RotateCw class="size-3" aria-hidden="true" />重试
        </button>
        <button
          type="button"
          class="icon-btn size-7"
          aria-label="关闭提示"
          title="关闭提示"
          @click="voice.dismissMicrophoneError()"
        >
          <X class="size-3.5" aria-hidden="true" />
        </button>
      </template>
    </div>
  </div>
</template>
