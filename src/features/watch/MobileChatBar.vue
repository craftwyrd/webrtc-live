<script setup>
import { computed } from 'vue'
import { ImagePlus, LoaderCircle, Send, X } from '@lucide/vue'
import { CHAT_TEXT_MAX_LENGTH } from '@/composables/useWatchRoom'
import { useWatchContext } from './context'
import { useChatComposer } from './useChatComposer'

/** 手机直播间的底部栏：平时左右是快捷按钮（leading 与默认插槽），输入时只留发送按钮 */
const typing = defineModel('typing', { type: Boolean, default: false })
defineProps({
  /** 横屏时和播放按钮排成一行，不再给每个按钮加底色 */
  flat: { type: Boolean, default: false },
})

const emit = defineEmits(['sent'])

const { room } = useWatchContext()
const { text, imageDraft, busy, textInput, fileInput, clearImageDraft, pickImage, pasteImage, submit } =
  useChatComposer(room, () => emit('sent'))
const composing = computed(() => typing.value || Boolean(text.value.trim() || imageDraft.value))

defineExpose({ clear: clearImageDraft })
</script>

<template>
  <form @submit.prevent="submit">
    <div v-if="imageDraft" class="mb-2 flex w-fit items-center gap-3 rounded-2xl bg-black/50 p-2 text-xs">
      <img :src="imageDraft.previewUrl" alt="待发送的图片" class="size-14 rounded-xl object-cover" />
      <span>可以再配一句话</span>
      <button
        type="button"
        class="grid size-9 place-items-center"
        aria-label="移除待发送的图片"
        @click="clearImageDraft"
      >
        <X class="size-4" aria-hidden="true" />
      </button>
    </div>
    <div :class="['flex items-center', flat && !composing ? 'gap-0.5' : 'gap-2']">
      <slot v-if="!composing" name="leading" />
      <div
        :class="[
          'flex min-w-0 flex-1 items-center rounded-full pl-4 focus-within:bg-black/55 focus-within:ring-2 focus-within:ring-pink-300',
          flat ? 'mx-1.5 h-10 bg-white/18' : 'h-11 bg-black/35',
        ]"
      >
        <!-- 字号不能小于 16px，否则 iOS 聚焦时会放大整个页面 -->
        <input
          ref="textInput"
          v-model="text"
          type="text"
          enterkeyhint="send"
          :maxlength="CHAT_TEXT_MAX_LENGTH"
          autocomplete="off"
          aria-label="聊天消息"
          :placeholder="imageDraft ? '给图片配句话' : '说点什么…'"
          class="min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-white/70"
          @focus="typing = true"
          @blur="typing = false"
          @paste="pasteImage"
        />
        <button
          type="button"
          class="grid size-11 flex-none place-items-center text-white/85"
          aria-label="发送图片"
          :disabled="busy"
          @click="fileInput?.click()"
        >
          <LoaderCircle v-if="busy" class="size-5 animate-spin" aria-hidden="true" />
          <ImagePlus v-else class="size-5" aria-hidden="true" />
        </button>
        <input
          ref="fileInput"
          type="file"
          class="hidden"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          @change="pickImage"
        />
      </div>
      <!-- 阻止按下时抢走焦点，连续发言时键盘不会收起 -->
      <button
        v-if="composing"
        type="submit"
        class="flex h-11 flex-none items-center gap-1.5 rounded-full bg-pink-300 px-4 text-sm font-bold text-candy disabled:opacity-50"
        :disabled="busy || (!text.trim() && !imageDraft)"
        @pointerdown.prevent
        @mousedown.prevent
      >
        <Send class="size-4" aria-hidden="true" />发送
      </button>
      <slot v-else />
    </div>
  </form>
</template>
