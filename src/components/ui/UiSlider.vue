<script setup>
import { computed, ref } from 'vue'
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'

const value = defineModel({ type: Number, default: 0 })

/** commit：松开拖动或用键盘调整后触发一次，适合拖完才生效的场景（如进度条） */
const emit = defineEmits(['commit'])

const props = defineProps({
  label: { type: String, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 1 },
  step: { type: Number, default: 0.01 },
  /** light：深色背景（播放器）上使用 */
  light: { type: Boolean, default: false },
})

// Reka Slider 的值是数组
const values = computed({
  get: () => [value.value],
  set: (next) => {
    value.value = next[0]
  },
})

/* ── 旋转画面里的拖动 ──
   手机直播间会用 CSS 把画面顺时针转 90 度，此时滑块在屏幕上是竖着的，
   而 Reka 只按横坐标计算。识别到这种情况就自己按纵坐标换算，不再交给 Reka */
const track = ref(null)
let dragging = false
let dragValue = 0

function dragTo(event) {
  const { top, height } = track.value.getBoundingClientRect()
  const ratio = Math.min(1, Math.max(0, (event.clientY - top) / height))
  const steps = Math.round((ratio * (props.max - props.min)) / props.step)
  dragValue = Math.min(props.max, props.min + steps * props.step)
  value.value = dragValue
}

function startDrag(event) {
  const { width, height } = track.value.getBoundingClientRect()
  if (height <= width) return
  event.stopPropagation()
  dragging = true
  track.value.setPointerCapture(event.pointerId)
  dragTo(event)
}

function moveDrag(event) {
  if (!dragging) return
  event.stopPropagation()
  dragTo(event)
}

function endDrag(event) {
  if (!dragging) return
  event.stopPropagation()
  dragging = false
  emit('commit', dragValue)
}
</script>

<template>
  <div
    ref="track"
    class="touch-none"
    @pointerdown.capture="startDrag"
    @pointermove.capture="moveDrag"
    @pointerup.capture="endDrag"
    @pointercancel.capture="endDrag"
  >
    <SliderRoot
      v-model="values"
      :min="min"
      :max="max"
      :step="step"
      class="relative flex h-5 w-full touch-none items-center select-none"
      @value-commit="emit('commit', $event[0])"
    >
      <SliderTrack :class="['relative h-1.5 grow overflow-hidden rounded-full', light ? 'bg-white/50' : 'bg-pink-100']">
        <SliderRange class="absolute h-full rounded-full bg-pink-400" />
      </SliderTrack>
      <SliderThumb
        :aria-label="label"
        class="block size-4 rounded-full border-2 border-pink-400 bg-white shadow-[0_2px_6px_rgb(245_122_174/0.4)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-pink-200"
      />
    </SliderRoot>
  </div>
</template>
