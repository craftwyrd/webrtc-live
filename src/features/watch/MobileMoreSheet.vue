<script setup>
import { computed } from 'vue'
import { Pause, Play, Trash2, UserRoundPen, Volume2, VolumeX } from '@lucide/vue'
import UiSheet from '@/components/ui/UiSheet.vue'
import ConnectionCard from './ConnectionCard.vue'
import { useWatchContext } from './context'

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  /** usePlayerControls() 的返回值 */
  controls: { type: Object, required: true },
  to: { type: [String, Object], default: 'body' },
})

const emit = defineEmits(['profile', 'clear', 'customize'])

const { playback } = useWatchContext()
const { paused, silent, togglePlay, toggleMute, changeQuality, changeLine } = props.controls

const actions = computed(() => [
  ...(playback.isLive.value
    ? [
        { label: paused.value ? '继续播放' : '暂停', icon: paused.value ? Play : Pause, run: togglePlay },
        { label: silent.value ? '打开声音' : '静音', icon: silent.value ? Volume2 : VolumeX, run: toggleMute },
      ]
    : []),
  { label: '昵称装扮', icon: UserRoundPen, run: () => leave('profile') },
  { label: '清空聊天', icon: Trash2, run: () => leave('clear') },
])
const groups = computed(() => [
  {
    label: '画质',
    options: playback.qualityOptions.value,
    value: playback.quality.value,
    change: changeQuality,
  },
  {
    label: '线路',
    options: playback.lineOptions.value,
    value: playback.line.value,
    change: changeLine,
  },
])

/** 先收起面板，再打开对应的弹窗 */
function leave(event) {
  open.value = false
  emit(event)
}
</script>

<template>
  <UiSheet v-model:open="open" title="更多" :to="to">
    <div class="grid gap-5 px-5 pt-2">
      <div class="grid grid-cols-4 gap-2">
        <button
          v-for="action in actions"
          :key="action.label"
          type="button"
          class="grid justify-items-center gap-1.5 text-xs text-ink"
          @click="action.run"
        >
          <span class="grid size-12 place-items-center rounded-2xl t-pink">
            <component :is="action.icon" class="size-5" aria-hidden="true" />
          </span>
          {{ action.label }}
        </button>
      </div>

      <template v-for="group in groups" :key="group.label">
        <div v-if="group.options.length > 1" role="group" :aria-label="group.label">
          <p class="mb-2 text-sm font-bold">{{ group.label }}</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="option in group.options"
              :key="option.value"
              type="button"
              class="min-h-11 rounded-2xl border-2 border-line px-4 py-1 text-left text-sm disabled:opacity-60 aria-pressed:border-pink-400 aria-pressed:bg-pink-50 aria-pressed:font-bold aria-pressed:text-pink-ink"
              :aria-pressed="option.value === group.value"
              :disabled="option.value === 'custom' || playback.isConnecting.value"
              @click="group.change(option.value)"
            >
              {{ option.label }}
              <small v-if="option.detail" class="block text-[11px] font-normal text-muted">{{ option.detail }}</small>
            </button>
          </div>
        </div>
      </template>

      <ConnectionCard @customize="leave('customize')" />
    </div>
  </UiSheet>
</template>
