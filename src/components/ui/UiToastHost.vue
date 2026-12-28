<script setup>
import { onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { CircleAlert, CircleCheck, Heart, X } from '@lucide/vue'
import { useToast } from '@/composables/useToast'

const { toasts, container, dismiss } = useToast()
const ICONS = { info: Heart, success: CircleCheck, error: CircleAlert }
const TONES = { info: 'text-pink-500', success: 'text-mint-ink', error: 'text-danger' }

/**
 * 全屏时浏览器只显示全屏元素里面的内容，所以把装提示条的元素整个搬进去。
 * 不能让 Teleport 直接指向播放器：它留在里面的定位节点会让播放器更新时报错
 */
const host = document.createElement('div')
const fullscreenElement = shallowRef(document.fullscreenElement)

function syncFullscreen() {
  fullscreenElement.value = document.fullscreenElement
}

watch(
  () => container.value || fullscreenElement.value || document.body,
  (target) => target.append(host),
  { immediate: true },
)

onMounted(() => document.addEventListener('fullscreenchange', syncFullscreen))
onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', syncFullscreen)
  host.remove()
})
</script>

<template>
  <Teleport :to="host">
    <div
      class="pointer-events-none fixed inset-x-0 top-4 z-[60] flex flex-col items-center gap-2 px-3"
      role="status"
      aria-live="polite"
    >
      <TransitionGroup
        enter-from-class="opacity-0 -translate-y-2 scale-95"
        leave-to-class="opacity-0 -translate-y-2"
        enter-active-class="transition duration-200 ease-out"
        leave-active-class="transition duration-150 ease-in"
      >
        <div
          v-for="item in toasts"
          :key="item.id"
          class="pointer-events-auto flex max-w-[min(440px,100%)] items-center gap-2.5 rounded-full border-2 border-line bg-white/95 py-2 pr-2 pl-4 text-sm font-medium text-ink shadow-float backdrop-blur"
        >
          <component :is="ICONS[item.tone]" :class="['size-4 flex-none', TONES[item.tone]]" aria-hidden="true" />
          <span class="min-w-0 flex-1">{{ item.message }}</span>
          <button
            type="button"
            class="grid size-7 flex-none place-items-center rounded-full text-faint hover:bg-pink-50 hover:text-pink-ink"
            aria-label="关闭提示"
            @click="dismiss(item.id)"
          >
            <X class="size-4" aria-hidden="true" />
          </button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>
