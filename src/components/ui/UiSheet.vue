<script setup>
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { X } from '@lucide/vue'

/** 手机上从底部弹出的面板 */
const open = defineModel('open', { type: Boolean, default: false })

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  /** 弹层挂载位置；元素全屏或旋转时需挂到该元素内 */
  to: { type: [String, Object], default: 'body' },
})
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal :to="to">
      <DialogOverlay class="fixed inset-0 z-40 animate-fade-in bg-black/40" />
      <DialogContent
        class="sheet fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[78%] max-w-[560px] flex-col rounded-t-card bg-paper pb-[env(safe-area-inset-bottom)] text-ink shadow-float focus:outline-none"
      >
        <header class="flex items-center gap-3 px-5 pt-4 pb-2">
          <div class="min-w-0 flex-1">
            <DialogTitle class="font-display text-xl text-pink-ink">{{ title }}</DialogTitle>
            <DialogDescription :class="description ? 'text-xs text-muted' : 'sr-only'">
              {{ description || title }}
            </DialogDescription>
          </div>
          <DialogClose class="btn btn-plain btn-icon -mr-2" aria-label="关闭">
            <X class="size-5" aria-hidden="true" />
          </DialogClose>
        </header>
        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-4">
          <slot />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.sheet {
  animation: sheet-up 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes sheet-up {
  from {
    transform: translateY(100%);
  }
}
</style>
