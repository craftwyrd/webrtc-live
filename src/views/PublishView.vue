<script setup>
import AdvancedCard from '@/features/publish/AdvancedCard.vue'
import ApplyCard from '@/features/publish/ApplyCard.vue'
import AudioStep from '@/features/publish/AudioStep.vue'
import ChannelHeader from '@/features/publish/ChannelHeader.vue'
import PreflightCard from '@/features/publish/PreflightCard.vue'
import PreviewFrame from '@/features/publish/PreviewFrame.vue'
import QualityCard from '@/features/publish/QualityCard.vue'
import RoomFeedCard from '@/features/publish/RoomFeedCard.vue'
import SourceStep from '@/features/publish/SourceStep.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import { useLeaveGuard } from '@/features/publish/useLeaveGuard'
import { providePublishSession } from '@/features/publish/usePublishSession'

const session = providePublishSession()
const { currentGrant, isAdmin, onAir, liveSince, liveElsewhere } = session
const { leaveOpen, confirmLeave } = useLeaveGuard(onAir, session.stop)
</script>

<template>
  <div class="mx-auto max-w-[1200px] px-4 pt-[34px] pb-14 sm:px-7">
    <ChannelHeader v-if="currentGrant" />
    <ApplyCard v-else-if="!isAdmin" />

    <div class="mt-1.5 flex flex-col gap-7 min-[940px]:flex-row min-[940px]:items-start">
      <section class="min-w-0 min-[940px]:flex-[999_1_560px]" aria-label="画面与声音">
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

      <!-- 宽屏时开播按钮放在最上面，不用滚动就能点到；手机上按 1、2、3 的步骤往下走，排到画质后面 -->
      <aside
        class="flex min-w-0 flex-col gap-[22px] min-[940px]:mt-7 min-[940px]:flex-[1_1_340px]"
        aria-label="画质与开播"
      >
        <PreflightCard class="max-[940px]:order-1" />
        <RoomFeedCard v-if="liveSince || liveElsewhere" />
        <!-- 播起来以后不能改画质，位置让给弹幕 -->
        <QualityCard v-if="!liveSince" />
        <AdvancedCard class="max-[940px]:order-2" />
      </aside>
    </div>

    <UiConfirm
      v-model:open="leaveOpen"
      title="离开会结束直播"
      description="直播要靠这个页面推流，离开后观众会看到直播已结束。"
      confirm-text="结束直播并离开"
      cancel-text="继续直播"
      danger
      @confirm="confirmLeave"
    />
  </div>
</template>
