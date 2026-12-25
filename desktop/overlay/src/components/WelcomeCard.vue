<script setup>
import { ref, useId } from 'vue'
import { MessageCircleHeart } from '@lucide/vue'

const emit = defineEmits(['import', 'settings'])
const id = useId()
const link = ref('')

function submit() {
  emit('import', link.value)
  link.value = ''
}
</script>

<template>
  <div class="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4">
    <!-- 用 my-auto 居中：窗口很矮时内容仍能从顶部开始滚动 -->
    <div class="my-auto rounded-3xl bg-black/35 p-5 ring-1 ring-line animate-rise" data-no-drag>
      <span class="grid size-11 place-items-center rounded-2xl bg-pink-500/20 text-pink-300">
        <MessageCircleHeart class="size-6" aria-hidden="true" />
      </span>
      <h1 class="mt-3 text-lg font-bold">连接你的直播间</h1>
      <ol class="mt-3 grid gap-2 text-[13px] leading-relaxed text-soft">
        <li class="flex gap-2">
          <span
            class="grid size-5 flex-none place-items-center rounded-full bg-pink-500/25 text-[11px] font-bold text-pink-200"
            >1</span
          >
          打开网页的推流页，点「桌面弹幕助手」
        </li>
        <li class="flex gap-2">
          <span
            class="grid size-5 flex-none place-items-center rounded-full bg-pink-500/25 text-[11px] font-bold text-pink-200"
            >2</span
          >
          生成导入链接，点「打开弹幕助手」就自动连好了
        </li>
      </ol>
      <form class="mt-4 grid gap-1.5" @submit.prevent="submit">
        <label :for="id" class="label">没有自动打开？把链接粘贴到这里</label>
        <div class="flex gap-2">
          <input
            :id="id"
            v-model="link"
            class="field font-mono text-xs"
            placeholder="craftwyrd-overlay://import?d=…"
            spellcheck="false"
            autocomplete="off"
          />
          <button type="submit" class="pill-btn pill-primary flex-none" :disabled="!link.trim()">导入</button>
        </div>
      </form>
      <button
        type="button"
        class="mt-3 cursor-pointer text-xs text-muted underline-offset-2 hover:text-ink hover:underline"
        @click="emit('settings')"
      >
        或者手动填写服务器和房间
      </button>
    </div>
  </div>
</template>
