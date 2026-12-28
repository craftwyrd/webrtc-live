<script setup>
import { computed } from 'vue'
import { LoaderCircle, Mic, MicOff, Volume2 } from '@lucide/vue'

const props = defineProps({
  voice: { type: Object, required: true },
  /** 弹幕断线的说明，没断线时为空 */
  problem: { type: String, default: '' },
  /** 弹幕不留深色底时这里也不留，只剩描边文字 */
  bubbles: { type: Boolean, default: true },
})

const voice = computed(() => props.voice)
const me = computed(() => voice.value.participants.value.find((participant) => participant.isLocal))
const speakers = computed(() =>
  voice.value.participants.value.filter((participant) => participant.speaking && !participant.isLocal),
)
const speakerNames = computed(() => {
  const names = speakers.value.map((participant) => participant.name)
  return names.length > 2 ? `${names.slice(0, 2).join('、')} 等 ${names.length} 人` : names.join('、')
})
const microphone = computed(() => {
  const connecting = voice.value.state.value === 'connecting'
  const blocked = voice.value.microphoneBlocked.value
  if (voice.value.microphoneOpening.value && !connecting && !blocked)
    return { icon: LoaderCircle, tone: 'animate-spin', label: '正在开麦', text: '正在开麦' }
  const on = voice.value.microphoneOn.value
  return {
    icon: on ? Mic : MicOff,
    tone: on ? 'text-mint' : 'text-danger',
    label: blocked ? '已被禁麦' : on ? '麦克风开启' : '麦克风关闭',
    // 重连时图标照样看得出麦克风开没开
    text: connecting ? '语音连接中' : blocked ? '已被禁麦' : '',
  }
})
// 游戏画面深浅不定，字小，底色要比弹幕的深才看得清
const chip = computed(() => [
  'flex h-6 items-center gap-1 rounded-full text-[11px] font-semibold text-ink',
  props.bubbles ? 'bg-black/65' : 'status-outline',
])
</script>

<template>
  <!-- 锁定玩游戏时唯一能看到的状态：只占标题栏这一行，不能点，也不会把弹幕挤下去 -->
  <div class="flex min-w-0 items-center gap-1.5">
    <!-- 窗口窄时先省略说话人的名字，再省略断线说明；6.5rem 刚好放下自己的麦克风状态和喇叭图标 -->
    <p v-if="problem" :class="[chip, 'min-w-0', bubbles && 'px-2 ring-1 ring-danger/70']" role="status">
      <span class="truncate">{{ problem }}</span>
    </p>
    <div
      v-if="voice.active.value"
      :class="[
        chip,
        speakers.length ? ['shrink-[99]', microphone.text ? 'min-w-[6.5rem]' : 'min-w-0'] : 'flex-none',
        bubbles && 'px-0.5',
      ]"
    >
      <span
        :class="[
          'grid size-5 flex-none place-items-center rounded-full',
          me?.speaking && 'bg-mint/25 ring-1 ring-mint',
        ]"
      >
        <component
          :is="microphone.icon"
          :class="['size-3.5', microphone.tone]"
          role="img"
          :aria-label="microphone.label"
        />
      </span>
      <span v-if="microphone.text" class="flex-none pr-1.5">{{ microphone.text }}</span>
      <span v-if="speakers.length" class="flex min-w-0 items-center gap-0.5 pr-1.5 text-mint">
        <Volume2 class="size-3.5 flex-none" aria-hidden="true" />
        <span class="truncate">{{ speakerNames }}</span><span class="sr-only">在说话</span>
      </span>
    </div>
  </div>
</template>
