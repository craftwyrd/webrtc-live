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
import { ChevronLeft, X } from '@lucide/vue'
import { useBackClose } from '@/composables/useBackClose'

/** 手机上从底部弹出的面板；横屏时改为从右侧滑出 */
const open = defineModel('open', { type: Boolean, default: false })
useBackClose(open, () => (open.value = false))

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  /** 弹层挂载位置；元素全屏或旋转时需挂到该元素内 */
  to: { type: [String, Object], default: 'body' },
  side: { type: Boolean, default: false },
  /** 标题左侧显示返回按钮，用于面板内的二级页面 */
  back: { type: Boolean, default: false },
})

defineEmits(['back'])
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal :to="to">
      <DialogOverlay class="fixed inset-0 z-40 animate-fade-in bg-black/40" />
      <DialogContent
        :class="[
          'fixed z-50 flex flex-col bg-paper pb-[env(safe-area-inset-bottom)] text-ink shadow-float focus:outline-none',
          side
            ? 'sheet-side inset-y-0 right-0 w-[min(360px,60%)] rounded-l-card pr-[env(safe-area-inset-right)]'
            : 'sheet inset-x-0 bottom-0 mx-auto max-h-[78%] max-w-[560px] rounded-t-card',
        ]"
      >
        <header class="flex items-center gap-3 px-5 pt-4 pb-2">
          <button
            v-if="back"
            type="button"
            class="btn btn-plain btn-icon -mr-1 -ml-3"
            aria-label="返回"
            @click="$emit('back')"
          >
            <ChevronLeft class="size-5" aria-hidden="true" />
          </button>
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

.sheet-side {
  animation: sheet-side 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes sheet-side {
  from {
    transform: translateX(100%);
  }
}

@keyframes sheet-up {
  from {
    transform: translateY(100%);
  }
}
</style>
