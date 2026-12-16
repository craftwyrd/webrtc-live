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

const open = defineModel('open', { type: Boolean, default: false })
/** 右侧参数面板（side 插槽）是否展开：宽屏时弹窗向右加宽，窄屏时覆盖在内容上方 */
const sideOpen = defineModel('sideOpen', { type: Boolean, default: false })

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  /** sm 420px · md 520px · lg 680px */
  size: { type: String, default: 'md' },
  /** 打开时不允许点遮罩关闭（例如表单提交中） */
  persistent: { type: Boolean, default: false },
})

const WIDTHS = { sm: 'max-w-[420px]', md: 'max-w-[520px]', lg: 'max-w-[680px]' }
// 展开侧栏时在原宽度上加 340px 侧栏
const SIDE_WIDTHS = { sm: 'lg:max-w-[760px]', md: 'lg:max-w-[860px]', lg: 'lg:max-w-[1020px]' }
</script>

<template>
  <DialogRoot v-model:open="open">
    <slot name="trigger" />
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-[rgb(107_58_85/0.28)] backdrop-blur-[3px] animate-fade-in" />
      <DialogContent
        :class="[
          'card stitch fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 shadow-float animate-pop-in focus:outline-none motion-safe:transition-[max-width] motion-safe:duration-300',
          WIDTHS[size] || WIDTHS.md,
          sideOpen && $slots.side && (SIDE_WIDTHS[size] || SIDE_WIDTHS.md),
        ]"
        @pointer-down-outside="persistent && $event.preventDefault()"
        @escape-key-down="persistent && $event.preventDefault()"
      >
        <div class="flex min-h-0 min-w-0 flex-1 flex-col">
          <header class="flex items-start gap-3 px-7 pt-7 pb-2">
            <div class="min-w-0 flex-1">
              <DialogTitle class="font-display text-2xl text-pink-ink">{{ title }}</DialogTitle>
              <DialogDescription v-if="description" class="mt-1 text-sm text-muted">
                {{ description }}
              </DialogDescription>
            </div>
            <DialogClose class="btn btn-plain btn-icon btn-sm -mr-2 -mt-1" aria-label="关闭">
              <X class="size-5" aria-hidden="true" />
            </DialogClose>
          </header>
          <div class="min-h-0 flex-1 overflow-y-auto px-7 py-3">
            <slot />
          </div>
          <footer v-if="$slots.footer" class="flex flex-wrap justify-end gap-2.5 px-7 pt-2 pb-7">
            <slot name="footer" />
          </footer>
          <div v-else class="pb-5" />
        </div>
        <!-- 侧栏不参与高度计算（内层绝对定位、自身滚动），展开 / 收起时弹窗高度不变 -->
        <div
          v-if="sideOpen && $slots.side"
          class="absolute inset-0 z-10 lg:relative lg:inset-auto lg:w-[340px] lg:flex-none lg:border-l-2 lg:border-line"
        >
          <div
            class="absolute inset-0 flex flex-col overflow-hidden rounded-card bg-paper lg:rounded-l-none lg:bg-pink-50/40"
          >
            <slot name="side" :close="() => (sideOpen = false)" />
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
