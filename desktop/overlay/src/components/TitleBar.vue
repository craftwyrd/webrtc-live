<script setup>
import { computed } from 'vue'
import { Headphones, Lock, LockOpen, Mic, Minus, Settings, Users } from '@lucide/vue'

const props = defineProps({
  /** 鼠标悬停在状态点上时显示：站点、房间、连接状态 */
  tooltip: { type: String, default: '' },
  /** idle · connecting · connected · error */
  status: { type: String, default: 'idle' },
  viewers: { type: Number, default: 0 },
  voiceState: { type: String, default: 'idle' },
  microphoneOn: { type: Boolean, default: false },
  locked: { type: Boolean, default: false },
  configured: { type: Boolean, default: false },
})
const emit = defineEmits(['drag', 'audience', 'voice', 'lock', 'settings', 'hide'])

const DOT = {
  connected: 'bg-mint',
  connecting: 'bg-butter',
  error: 'bg-danger',
  idle: 'bg-faint',
}
const voiceOn = computed(() => ['connecting', 'connected'].includes(props.voiceState))
</script>

<template>
  <!-- 左上角只留一个状态点；锁定后其余按钮全部隐藏，鼠标移上来才出现 -->
  <header
    :class="[
      'group/bar flex flex-none items-center gap-1 py-1 pr-1.5 pl-3',
      locked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing',
    ]"
    @mousedown="emit('drag', $event)"
  >
    <span
      :class="[
        'size-2 flex-none rounded-full',
        DOT[status] || DOT.idle,
        status === 'connected' && !locked && 'animate-pulse-ring',
      ]"
      role="img"
      :aria-label="tooltip"
      :title="tooltip"
    />
    <!-- 锁定玩游戏时提醒麦克风还开着 -->
    <Mic
      v-if="locked && microphoneOn"
      class="size-3 flex-none text-mint drop-shadow-[0_1px_1px_rgb(0_0_0/0.7)]"
      aria-label="麦克风开启中"
    />
    <span class="flex-1" />

    <div
      :class="[
        'flex items-center gap-0.5 transition-opacity duration-200',
        locked && 'opacity-0 group-hover/bar:opacity-100 focus-within:opacity-100',
      ]"
    >
      <button
        v-if="configured"
        type="button"
        class="icon-btn flex h-7 w-auto items-center gap-1 px-2.5 text-xs font-semibold tabular-nums"
        :aria-label="`在线 ${viewers} 人，打开观众列表`"
        @click="emit('audience')"
      >
        <Users class="size-3.5" aria-hidden="true" />{{ viewers }}
      </button>
      <button
        v-if="configured"
        type="button"
        :class="['icon-btn', voiceOn && 'icon-btn-active']"
        :aria-label="voiceOn ? '离开语音房' : '进入语音房'"
        :title="voiceOn ? '离开语音房' : '进入语音房'"
        @click="emit('voice')"
      >
        <Headphones class="size-4" aria-hidden="true" />
      </button>
      <button type="button" class="icon-btn" aria-label="设置" title="设置" @click="emit('settings')">
        <Settings class="size-4" aria-hidden="true" />
      </button>
      <button type="button" class="icon-btn" aria-label="隐藏到托盘" title="隐藏到托盘" @click="emit('hide')">
        <Minus class="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        :class="['icon-btn', locked && 'icon-btn-active']"
        :aria-label="locked ? '解锁浮窗（Ctrl+Shift+F10）' : '锁定浮窗（Ctrl+Shift+F10）'"
        :title="locked ? '解锁浮窗（Ctrl+Shift+F10）' : '锁定位置和大小（Ctrl+Shift+F10）'"
        @click="emit('lock')"
      >
        <component :is="locked ? Lock : LockOpen" class="size-4" aria-hidden="true" />
      </button>
    </div>
  </header>
</template>
