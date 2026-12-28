<script setup>
import { onMounted, ref } from 'vue'
import { ChevronLeft } from '@lucide/vue'

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  /** 让开，露出下面真实的弹幕和背景；内容里留哪一项由使用它的面板决定 */
  peek: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])

// 焦点移进面板，Esc 才能关闭它
const panel = ref(null)
const focus = () => panel.value?.focus()
onMounted(focus)
defineExpose({ focus })
</script>

<template>
  <section
    ref="panel"
    tabindex="-1"
    :class="[
      'absolute inset-0 z-20 flex flex-col outline-none transition-colors duration-150 animate-fade',
      !peek && 'bg-panel',
    ]"
    role="dialog"
    :aria-label="title"
    @keydown.esc="emit('close')"
  >
    <!-- 面板盖住了标题栏，这里也要能拖动窗口 -->
    <header
      data-tauri-drag-region
      :class="[
        'flex flex-none cursor-grab items-center gap-1.5 border-b border-line px-2 py-2 transition-opacity duration-150',
        peek && 'opacity-0',
      ]"
    >
      <button type="button" class="icon-btn" aria-label="返回" @click="emit('close')">
        <ChevronLeft class="size-4.5" aria-hidden="true" />
      </button>
      <div class="pointer-events-none min-w-0">
        <h2 class="truncate text-sm font-bold">{{ title }}</h2>
        <p v-if="subtitle" class="truncate text-[11px] text-muted">{{ subtitle }}</p>
      </div>
      <slot name="actions" />
    </header>
    <div
      :class="[
        'scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-3',
        peek && '[scrollbar-color:transparent_transparent]',
      ]"
    >
      <slot />
    </div>
  </section>
</template>
