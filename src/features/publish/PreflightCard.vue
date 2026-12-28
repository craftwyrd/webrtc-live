<script setup>
import { ref } from 'vue'
import { CircleStop, Heart } from '@lucide/vue'
import { burstFrom } from '@/lib/fx'
import UiButton from '@/components/ui/UiButton.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import { usePublishSession } from './usePublishSession'

const session = usePublishSession()
const startButton = ref(null)
const confirmStop = ref(false)

async function start() {
  if (await session.start()) burstFrom(startButton.value?.$el, { count: 20 })
}
</script>

<template>
  <section class="card stitch tape tape-lilac px-6 pt-[26px] pb-6">
    <h2 class="sticker-text text-[22px]">
      {{ session.onAir.value || session.liveElsewhere.value ? '直播进行中 ♡' : '开播前检查' }}
    </h2>
    <ul class="mt-4 grid gap-3.5">
      <li v-for="check in session.checks.value" :key="check.id" class="flex items-start gap-3 text-sm">
        <span
          :class="[
            'grid size-[26px] flex-none place-items-center rounded-full',
            check.ok ? 'bg-pink-100 text-pink-500' : 'border-2 border-dashed border-pink-300',
          ]"
        >
          <Heart v-if="check.ok" class="size-3.5" fill="currentColor" aria-label="已完成" />
          <span v-else class="sr-only">{{ check.optional ? '可选' : '未完成' }}</span>
        </span>
        <span class="min-w-0">
          {{ check.title }}
          <small class="mt-0.5 block text-xs break-all text-muted">{{ check.detail }}</small>
        </span>
      </li>
    </ul>

    <UiButton
      v-if="!session.onAir.value"
      ref="startButton"
      variant="candy"
      size="lg"
      class="mt-[22px] w-full font-display !font-normal tracking-[0.1em]"
      :disabled="!session.canStart.value"
      :loading="session.starting.value"
      @click="start"
    >
      {{ session.starting.value ? '正在准备…' : '开始直播 ♡' }}
    </UiButton>
    <UiButton
      v-else
      variant="danger"
      size="lg"
      class="mt-[22px] w-full font-display !font-normal tracking-[0.1em]"
      @click="confirmStop = true"
    >
      <CircleStop class="size-5" aria-hidden="true" />结束直播
    </UiButton>
    <p v-if="session.blockedReason.value && !session.onAir.value" class="mt-2.5 text-center text-xs text-muted">
      {{ session.blockedReason.value }}
    </p>

    <UiConfirm
      v-model:open="confirmStop"
      title="要结束直播吗？"
      description="观众会看到直播已结束，聊天和语音房不受影响。"
      confirm-text="结束直播"
      danger
      @confirm="session.stop()"
    />
  </section>
</template>
