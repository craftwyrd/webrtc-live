<script setup>
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'

const open = defineModel('open', { type: Boolean, default: false })

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  confirmText: { type: String, default: '确定' },
  cancelText: { type: String, default: '再想想' },
  danger: { type: Boolean, default: false },
})

const emit = defineEmits(['confirm'])
</script>

<template>
  <AlertDialogRoot v-model:open="open">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-40 bg-[rgb(107_58_85/0.28)] backdrop-blur-[3px] animate-fade-in" />
      <AlertDialogContent
        class="card stitch fixed left-1/2 top-1/2 z-50 w-[calc(100vw-24px)] max-w-[400px] -translate-x-1/2 -translate-y-1/2 p-7 text-center shadow-float animate-pop-in focus:outline-none"
      >
        <p class="kao text-lg" aria-hidden="true">{{ danger ? '(｡•́︿•̀｡)' : '(•ᴗ•)?' }}</p>
        <AlertDialogTitle class="mt-1 font-display text-2xl text-pink-ink">{{ title }}</AlertDialogTitle>
        <AlertDialogDescription v-if="description" class="mt-2 text-sm leading-relaxed text-muted">
          {{ description }}
        </AlertDialogDescription>
        <div class="mt-6 flex justify-center gap-2.5">
          <AlertDialogCancel class="btn btn-ghost">{{ cancelText }}</AlertDialogCancel>
          <AlertDialogAction :class="['btn', danger ? 'btn-danger' : 'btn-candy']" @click="emit('confirm')">
            {{ confirmText }}
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
