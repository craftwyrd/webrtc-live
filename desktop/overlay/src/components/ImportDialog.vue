<script setup>
import { onMounted, ref } from 'vue'
import { MessageCircleHeart } from '@lucide/vue'

defineProps({
  /** { serverUrl, app, stream, siteName } */
  request: { type: Object, required: true },
  /** 锁定又开着鼠标穿透时点不到这里，快捷键也用不了的话写明怎么解锁 */
  warning: { type: String, default: '' },
})
const emit = defineEmits(['confirm', 'cancel'])

// 动态插入的元素上 autofocus 不可靠，手动聚焦后回车、Esc 才有效
const confirmButton = ref(null)
onMounted(() => confirmButton.value?.focus())
</script>

<template>
  <div class="absolute inset-0 z-30 grid place-items-center bg-black/55 p-4 animate-fade" @keydown.esc="emit('cancel')">
    <div
      class="w-full max-w-[320px] rounded-3xl bg-[#25131f] p-5 text-center shadow-[0_20px_50px_rgb(0_0_0/0.5)] ring-1 ring-pink-300/25 animate-rise"
      role="alertdialog"
      aria-labelledby="import-title"
      aria-describedby="import-detail"
    >
      <span class="mx-auto grid size-12 place-items-center rounded-full bg-pink-500/20 text-pink-300">
        <MessageCircleHeart class="size-6" aria-hidden="true" />
      </span>
      <h2 id="import-title" class="mt-3 text-base font-bold">连接到这个直播间？</h2>
      <dl id="import-detail" class="mt-3 grid gap-1.5 rounded-2xl bg-black/25 p-3 text-left text-xs">
        <div class="flex gap-2">
          <dt class="w-9 flex-none text-muted">站点</dt>
          <dd class="min-w-0 break-all">{{ request.siteName || request.serverUrl }}</dd>
        </div>
        <div v-if="request.siteName" class="flex gap-2">
          <dt class="w-9 flex-none text-muted">地址</dt>
          <dd class="min-w-0 font-mono break-all">{{ request.serverUrl }}</dd>
        </div>
        <div class="flex gap-2">
          <dt class="w-9 flex-none text-muted">房间</dt>
          <dd class="min-w-0 font-mono break-all">{{ request.app }}/{{ request.stream }}</dd>
        </div>
      </dl>
      <p
        v-if="warning"
        class="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-left text-[11px] leading-snug text-danger ring-1 ring-danger/30"
        role="alert"
      >
        {{ warning }}
      </p>
      <p v-else class="mt-3 text-[11px] leading-relaxed text-faint">只导入你自己在网页上生成的链接。</p>
      <div class="mt-4 flex justify-center gap-2">
        <button type="button" class="pill-btn pill-ghost" @click="emit('cancel')">取消</button>
        <button ref="confirmButton" type="button" class="pill-btn pill-primary" @click="emit('confirm')">连接</button>
      </div>
    </div>
  </div>
</template>
