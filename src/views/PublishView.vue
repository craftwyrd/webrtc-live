<script setup>
import AdvancedCard from '@/features/publish/AdvancedCard.vue'
import ApplyCard from '@/features/publish/ApplyCard.vue'
import AudioStep from '@/features/publish/AudioStep.vue'
import ChannelHeader from '@/features/publish/ChannelHeader.vue'
import PreflightCard from '@/features/publish/PreflightCard.vue'
import PreviewFrame from '@/features/publish/PreviewFrame.vue'
import QualityCard from '@/features/publish/QualityCard.vue'
import SourceStep from '@/features/publish/SourceStep.vue'
import { providePublishSession } from '@/features/publish/usePublishSession'

const session = providePublishSession()
const { currentGrant, isAdmin } = session
</script>

<template>
  <div class="mx-auto max-w-[1200px] px-4 pt-[34px] pb-14 sm:px-7">
    <ChannelHeader v-if="currentGrant" />
    <ApplyCard v-else-if="!isAdmin" />

    <div class="mt-1.5 flex flex-wrap items-start gap-7">
      <section class="min-w-0 flex-[999_1_560px]" aria-label="画面与声音">
        <h2 class="sticker-text mt-7 mb-3.5 flex items-center gap-2.5 text-[22px]">
          <span class="step-no">1</span>今天想播什么？
        </h2>
        <SourceStep />
        <PreviewFrame class="mt-[22px]" />

        <h2 class="sticker-text mt-7 mb-3.5 flex items-center gap-2.5 text-[22px]">
          <span class="step-no">2</span>声音
        </h2>
        <AudioStep />
      </section>

      <aside class="mt-7 flex min-w-[300px] flex-[1_1_340px] flex-col gap-[22px]" aria-label="画质与开播">
        <QualityCard />
        <PreflightCard />
        <AdvancedCard />
      </aside>
    </div>
  </div>
</template>
