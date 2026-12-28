<script setup>
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { Camera, MonitorUp } from '@lucide/vue'
import UiField from '@/components/ui/UiField.vue'
import { usePublishSession } from './usePublishSession'

const session = usePublishSession()
const { settings, publisher } = session

function screenDetail() {
  if (publisher.screenSupported) return '窗口、标签页或整个屏幕'
  return window.isSecureContext ? '这个浏览器不支持，请用电脑开播' : '要用 https 开头的网址打开才能用'
}

const SOURCES = [
  {
    value: 'screen',
    icon: MonitorUp,
    title: '共享屏幕',
    detail: screenDetail(),
    disabled: !publisher.screenSupported,
    tone: 't-pink',
  },
  { value: 'camera', icon: Camera, title: '摄像头', detail: '出镜聊天、才艺直播', tone: 't-lilac' },
]

function select(value) {
  if (value === settings.source) return
  settings.source = value
  publisher.releasePreview()
}
</script>

<template>
  <div class="grid gap-3.5">
    <RadioGroupRoot
      :model-value="settings.source"
      :disabled="session.locked.value"
      class="grid grid-cols-2 gap-3.5"
      aria-label="直播内容来源"
      @update:model-value="select"
    >
      <RadioGroupItem
        v-for="source in SOURCES"
        :key="source.value"
        :value="source.value"
        :disabled="source.disabled"
        class="option-card text-left"
      >
        <span
          :class="[
            'mb-2.5 grid size-[46px] place-items-center rounded-full border-2 border-white shadow-[0_2px_6px_rgb(245_122_174/0.15)]',
            source.tone,
          ]"
        >
          <component :is="source.icon" class="size-[22px]" aria-hidden="true" />
        </span>
        <strong class="block text-[15px]">{{ source.title }}</strong>
        <span class="mt-0.5 block text-xs text-muted">{{ source.detail }}</span>
      </RadioGroupItem>
    </RadioGroupRoot>

    <UiField v-if="settings.source === 'camera'" v-slot="{ id }" label="摄像头">
      <select :id="id" v-model="settings.cameraId" class="field-input" :disabled="session.locked.value">
        <option value="">系统默认</option>
        <option v-for="device in publisher.devices.cameras" :key="device.id" :value="device.id">
          {{ device.label }}
        </option>
      </select>
    </UiField>
  </div>
</template>
