<script setup>
import { computed } from 'vue'
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { formatBitrate, QUALITY_PRESETS } from '@/lib/publish'
import UiField from '@/components/ui/UiField.vue'
import UiSlider from '@/components/ui/UiSlider.vue'
import { usePublishSession } from './usePublishSession'

const session = usePublishSession()
const { settings } = session

const OPTIONS = [...QUALITY_PRESETS, { id: 'custom', title: '自定义', detail: '分辨率、帧率、码率' }]
const custom = computed(() => session.preset.value === 'custom')
</script>

<template>
  <section class="card p-6">
    <h2 class="sticker-text flex items-center gap-2.5 text-[22px]"><span class="step-no">3</span>画质</h2>
    <RadioGroupRoot
      :model-value="session.preset.value"
      :disabled="session.locked.value"
      class="mt-4 grid grid-cols-2 gap-3"
      aria-label="画质"
      @update:model-value="session.applyPreset"
    >
      <RadioGroupItem
        v-for="option in OPTIONS"
        :key="option.id"
        :value="option.id"
        class="option-card px-4 py-3.5 text-left"
      >
        <strong class="block text-[15px]">{{ option.title }}</strong>
        <span class="mt-0.5 block text-xs text-muted">{{ option.detail }}</span>
      </RadioGroupItem>
    </RadioGroupRoot>

    <div v-if="custom" class="mt-4 grid grid-cols-3 gap-2.5">
      <UiField v-slot="{ id }" label="宽">
        <input
          :id="id"
          v-model.number="settings.width"
          type="number"
          min="320"
          max="3840"
          class="field-input"
          :disabled="session.locked.value"
        />
      </UiField>
      <UiField v-slot="{ id }" label="高">
        <input
          :id="id"
          v-model.number="settings.height"
          type="number"
          min="240"
          max="2160"
          class="field-input"
          :disabled="session.locked.value"
        />
      </UiField>
      <UiField v-slot="{ id }" label="帧率">
        <input
          :id="id"
          v-model.number="settings.fps"
          type="number"
          min="1"
          max="120"
          class="field-input"
          :disabled="session.locked.value"
        />
      </UiField>
      <div class="col-span-full grid gap-2">
        <p class="flex justify-between text-[13px] font-medium text-muted">
          码率 <span class="font-bold text-pink-ink">{{ settings.bitrate }} kb/s</span>
        </p>
        <UiSlider v-model="settings.bitrate" :min="500" :max="20000" :step="500" label="视频码率" />
      </div>
    </div>

    <p class="mt-3.5 text-[13px] text-muted">
      {{
        custom
          ? '自定义参数，适合熟悉推流的主播'
          : `${settings.width}×${settings.height} · ${settings.fps} 帧 · ${formatBitrate(settings.bitrate)}，网络不太好时选低一档哦`
      }}
    </p>
  </section>
</template>
