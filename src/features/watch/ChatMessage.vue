<script setup>
import { computed } from 'vue'
import UiAvatar from '@/components/ui/UiAvatar.vue'

const props = defineProps({
  message: { type: Object, required: true },
  mine: { type: Boolean, default: false },
})

defineEmits(['preview'])

const aspectRatio = computed(() => {
  const { width, height } = props.message
  if (!width || !height) return '1'
  return String(Math.min(1.5, Math.max(0.75, width / height)))
})
</script>

<template>
  <p v-if="message.type === 'system'" class="self-center rounded-full bg-pink-50 px-3 py-1 text-xs text-muted">
    ✿ {{ message.text }}
  </p>
  <article v-else :class="['flex items-end gap-2', mine && 'flex-row-reverse']">
    <UiAvatar :name="message.name" :color="message.color" :size="32" />
    <div :class="['flex max-w-[78%] min-w-0 flex-col', mine ? 'items-end' : 'items-start']">
      <p class="mx-1 mb-0.5 flex items-center gap-1.5 text-[11px] text-muted">
        <span class="font-bold">{{ message.name }}</span>
        <span v-if="message.host" class="flex-none rounded-full t-pink px-1.5 text-[10px] font-bold">主播</span>
        <time>{{ message.time }}</time>
      </p>
      <div
        :class="[
          'overflow-hidden border-2 text-sm leading-relaxed break-words',
          mine
            ? 'rounded-[20px_20px_6px_20px] border-pink-200 bg-pink-200 text-candy'
            : 'rounded-[20px_20px_20px_6px] border-line bg-white text-ink',
          message.contentType === 'image' ? 'p-1' : 'px-3.5 py-2',
        ]"
      >
        <template v-if="message.contentType === 'image'">
          <button
            type="button"
            class="block w-48 max-w-full overflow-hidden rounded-2xl"
            :style="{ aspectRatio }"
            :aria-label="`查看 ${message.name} 发送的图片`"
            @click="$emit('preview', message)"
          >
            <img
              :src="message.imageUrl"
              :alt="`${message.name} 发送的图片`"
              loading="lazy"
              class="size-full object-cover"
            />
          </button>
          <p v-if="message.text" class="px-2.5 pt-1 pb-1.5">{{ message.text }}</p>
        </template>
        <template v-else>{{ message.text }}</template>
      </div>
    </div>
  </article>
</template>
