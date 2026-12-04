<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { LoaderCircle, LogIn, RefreshCw } from '@lucide/vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'

const props = defineProps({
  /** checking · login · denied · error */
  state: { type: String, required: true },
  message: { type: String, default: '' },
  refreshing: { type: Boolean, default: false },
})

defineEmits(['retry'])

const route = useRoute()

const COPY = {
  checking: { kao: '(っ˘ω˘ς )', title: '正在确认入场资格…', hint: '' },
  login: {
    kao: '(๑•́ ₃ •̀๑)',
    title: '登录后就能进来啦',
    hint: '这是私密房间，请登录主播邀请的账号，登录后会自动回到这里。',
  },
  denied: { kao: '(｡•́︿•̀｡)', title: '暂时进不了这个房间', hint: '如果你已经收到邀请，请联系主播确认账号和邀请状态。' },
  error: { kao: '(；′⌒`)', title: '暂时进不了房间', hint: '' },
}
const copy = computed(() => COPY[props.state] || COPY.error)
</script>

<template>
  <div class="mx-auto max-w-lg px-4 py-16">
    <UiCard
      stitch
      tape="pink"
      class="grid justify-items-center gap-3 px-8 pt-10 pb-9 text-center"
      :aria-busy="state === 'checking' || refreshing"
    >
      <p class="kao text-3xl" aria-hidden="true">{{ copy.kao }}</p>
      <div role="status" aria-live="polite">
        <h1 class="sticker-text text-3xl">{{ copy.title }}</h1>
        <p v-if="state !== 'checking' && message" class="mt-3 text-sm text-muted">{{ message }}</p>
      </div>
      <LoaderCircle v-if="state === 'checking'" class="size-7 animate-spin text-pink-400" aria-hidden="true" />
      <p v-if="copy.hint" class="max-w-sm text-sm leading-relaxed text-muted">{{ copy.hint }}</p>
      <div v-if="state !== 'checking'" class="mt-3 flex flex-wrap justify-center gap-2.5">
        <UiButton v-if="state === 'login'" variant="candy" :to="{ path: '/login', query: { next: route.fullPath } }">
          <LogIn class="size-4" aria-hidden="true" />登录 / 注册
        </UiButton>
        <UiButton :loading="refreshing" @click="$emit('retry')">
          <RefreshCw v-if="!refreshing" class="size-4" aria-hidden="true" />
          {{ refreshing ? '正在检查…' : '重新检查' }}
        </UiButton>
        <UiButton variant="ghost" to="/">回直播大厅</UiButton>
      </div>
    </UiCard>
  </div>
</template>
