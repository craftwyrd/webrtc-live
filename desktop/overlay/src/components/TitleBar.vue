<script setup>
import { computed } from 'vue'
import { Headphones, Lock, LockOpen, Minus, Settings, Trash2, Users } from '@lucide/vue'

const props = defineProps({
  /** 鼠标悬停在状态点上时显示：站点、房间、连接状态 */
  tooltip: { type: String, default: '' },
  /** idle · connecting · connected · error */
  status: { type: String, default: 'idle' },
  viewers: { type: Number, default: 0 },
  voiceState: { type: String, default: 'idle' },
  locked: { type: Boolean, default: false },
  /** 锁定后鼠标穿透：按钮点不到，也收不到鼠标移开的消息，所以不靠悬停把按钮露出来 */
  clickThrough: { type: Boolean, default: false },
  configured: { type: Boolean, default: false },
  /** 有弹幕可以清 */
  clearable: { type: Boolean, default: false },
  /** 锁定快捷键，被其他软件占用时为空 */
  lockKeys: { type: String, default: '' },
})
const emit = defineEmits(['drag', 'audience', 'voice', 'clear', 'lock', 'settings', 'hide'])

const DOT = {
  connected: 'bg-mint',
  connecting: 'bg-butter',
  error: 'bg-danger',
  idle: 'bg-faint',
}
const voiceOn = computed(() => ['connecting', 'connected'].includes(props.voiceState))
const lockHint = computed(() => `（${props.lockKeys || '快捷键被占用'}）`)
</script>

<template>
  <!-- 左上角只留一个状态点；锁定后按钮全部隐藏，这一行改放麦克风、谁在说话和断线提示，鼠标移上来才换回按钮 -->
  <header
    :class="[
      'group/bar relative flex h-10 flex-none items-center gap-1 pr-1.5 pl-3',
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
    <div
      :class="[
        'min-w-0 flex-1 transition-opacity duration-200',
        !clickThrough && 'group-hover/bar:opacity-0 group-has-focus-visible/bar:opacity-0',
      ]"
    >
      <slot v-if="locked" name="locked" />
    </div>

    <div
      :class="[
        'flex items-center gap-0.5 transition-opacity duration-200',
        locked && 'absolute inset-y-0 right-1.5 opacity-0',
        // 不用 focus-within：点完锁按钮焦点还在上面，按钮会一直不收起
        locked && !clickThrough && 'group-hover/bar:opacity-100 has-focus-visible:opacity-100',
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
      <button
        v-if="configured"
        type="button"
        class="icon-btn"
        aria-label="清屏"
        title="清屏（只清这里显示的弹幕）"
        :disabled="!clearable"
        @click="emit('clear')"
      >
        <Trash2 class="size-4" aria-hidden="true" />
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
        :aria-label="`${locked ? '解锁浮窗' : '锁定浮窗'}${lockHint}`"
        :title="`${locked ? '解锁浮窗' : '锁定位置和大小'}${lockHint}`"
        @click="emit('lock')"
      >
        <component :is="locked ? Lock : LockOpen" class="size-4" aria-hidden="true" />
      </button>
    </div>
  </header>
</template>
