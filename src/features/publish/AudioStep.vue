<script setup>
import { computed } from 'vue'
import { useToast } from '@/composables/useToast'
import UiButton from '@/components/ui/UiButton.vue'
import UiSwitch from '@/components/ui/UiSwitch.vue'
import { usePublishSession } from './usePublishSession'

const session = usePublishSession()
const { settings, publisher } = session
const { toast } = useToast()

/** 浏览器授权前设备名是空的，需要先请求一次权限 */
const labelsMissing = computed(() =>
  [...publisher.devices.microphones, ...publisher.devices.cameras].every((device) =>
    /^(麦克风|摄像头) \d+$/.test(device.label),
  ),
)

async function requestLabels() {
  try {
    await publisher.requestDeviceLabels()
  } catch (reason) {
    toast.error(reason?.message || '没有拿到设备权限')
  }
}
</script>

<template>
  <div class="card divide-y-2 divide-dashed divide-line">
    <div v-if="settings.source === 'screen'" class="px-[22px] py-4">
      <UiSwitch
        v-model="settings.systemAudio"
        label="系统声音"
        description="共享画面里的声音，比如视频和游戏音效"
        :disabled="session.locked.value"
      />
    </div>
    <div class="grid gap-3 px-[22px] py-4">
      <UiSwitch
        v-model="settings.microphone"
        label="麦克风"
        description="你说话的声音"
        :disabled="session.locked.value"
      />
      <div v-if="settings.microphone" class="flex items-center gap-2">
        <select
          v-model="settings.microphoneId"
          class="field-input"
          aria-label="麦克风设备"
          :disabled="session.locked.value"
        >
          <option value="">系统默认麦克风</option>
          <option v-for="device in publisher.devices.microphones" :key="device.id" :value="device.id">
            {{ device.label }}
          </option>
        </select>
        <UiButton v-if="labelsMissing" size="sm" variant="plain" class="flex-none" @click="requestLabels">
          读取设备名
        </UiButton>
      </div>
    </div>
  </div>
</template>
