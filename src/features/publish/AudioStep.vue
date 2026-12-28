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

/** 直播中（开播成功后）开关只是临时静音；开播时没有采集到的声音，中途加不进来 */
const adjusting = computed(() => session.onAir.value && !session.starting.value)

function audioSwitch(source) {
  return computed({
    get: () => (adjusting.value ? publisher.audio[source] === 'on' : settings[source]),
    set: (on) => {
      if (adjusting.value) publisher.setMuted(source, !on)
      else settings[source] = on
    },
  })
}
const systemAudio = audioSwitch('systemAudio')
const microphone = audioSwitch('microphone')
const switchLocked = (source) => session.starting.value || (adjusting.value && publisher.audio[source] === 'none')

function describe(source, description) {
  if (!adjusting.value) return description
  if (publisher.audio[source] === 'on') return description
  if (publisher.audio[source] === 'muted') return '已经关掉，观众现在听不到'
  if (source === 'systemAudio' && settings.systemAudio)
    return '这次共享的画面没有声音。重新开播时选标签页或整个屏幕，并打开“分享音频”；Firefox 和 Safari 不支持'
  return '现在没有采集到，要用的话需要重新开播'
}

async function requestLabels() {
  try {
    await publisher.requestDeviceLabels({ camera: settings.source === 'camera' })
  } catch (reason) {
    toast.error(reason.message)
  }
}
</script>

<template>
  <div class="card divide-y-2 divide-dashed divide-line">
    <div v-if="settings.source === 'screen'" class="px-[22px] py-4">
      <UiSwitch
        v-model="systemAudio"
        label="系统声音"
        :description="describe('systemAudio', '共享画面里的声音，比如视频和游戏音效')"
        :disabled="switchLocked('systemAudio')"
      />
    </div>
    <div class="grid gap-3 px-[22px] py-4">
      <UiSwitch
        v-model="microphone"
        label="麦克风"
        :description="describe('microphone', '你说话的声音')"
        :disabled="switchLocked('microphone')"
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
