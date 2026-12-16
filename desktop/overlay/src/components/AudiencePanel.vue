<script setup>
import { computed, ref } from 'vue'
import { Mic, MicOff, ShieldBan, ShieldCheck, Volume2, VolumeX } from '@lucide/vue'
import { initial, nameColor } from '@/lib/format'
import RangeField from './RangeField.vue'
import SidePanel from './SidePanel.vue'

const props = defineProps({
  users: { type: Array, required: true },
  voice: { type: Object, required: true },
  /** 绑定了房主令牌才能禁麦 */
  canModerate: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'notice'])

const voice = computed(() => props.voice)
const inVoice = computed(() => voice.value.state.value === 'connected')
const pending = ref('')

// 在线观众与语音成员按 id 合并；只进了语音房的成员也列出来
const members = computed(() => {
  const byId = new Map(voice.value.participants.value.map((participant) => [participant.id, participant]))
  const list = props.users.map((user) => ({ ...user, voice: byId.get(user.id) || null }))
  const known = new Set(props.users.map((user) => user.id))
  for (const participant of byId.values()) {
    if (!known.has(participant.id))
      list.push({ id: participant.id, name: participant.name, color: 'peach', voice: participant })
  }
  // 语音成员排在前面
  return list.sort((a, b) => Number(Boolean(b.voice)) - Number(Boolean(a.voice)))
})
const voiceCount = computed(() => members.value.filter((member) => member.voice).length)

async function toggleBlocked(member) {
  pending.value = member.id
  try {
    const blocked = !member.voice.microphoneBlocked
    await voice.value.setMicrophoneBlocked(member.id, blocked)
    emit('notice', blocked ? `已禁止 ${member.name} 开麦` : `已允许 ${member.name} 开麦`)
  } catch (error) {
    emit('notice', error.message)
  } finally {
    pending.value = ''
  }
}

const percent = (value) => `${Math.round(value * 100)}%`
</script>

<template>
  <SidePanel
    title="观众与连麦"
    :subtitle="`${users.length} 人在线${inVoice ? ` · ${voiceCount} 人在语音房` : ''}`"
    @close="emit('close')"
  >
    <div v-if="inVoice" class="mb-4 grid gap-2.5 rounded-2xl bg-glass p-3 ring-1 ring-line">
      <p class="section-title">我的语音</p>
      <RangeField
        :model-value="voice.microphoneGain.value"
        label="麦克风音量"
        :max="2"
        :format="percent"
        @update:model-value="voice.setMicrophoneGain"
      />
      <RangeField
        :model-value="voice.roomVolume.value"
        label="语音房音量"
        :format="percent"
        @update:model-value="voice.setRoomVolume"
      />
    </div>

    <p v-if="!members.length" class="py-10 text-center text-sm text-muted">
      <span class="mb-2 block text-lg" aria-hidden="true">(｡•ᴗ•｡)</span>还没有观众进来
    </p>
    <ul v-else class="grid gap-1">
      <li v-for="member in members" :key="member.id" class="rounded-2xl px-2 py-1.5 hover:bg-glass">
        <div class="flex items-center gap-2.5">
          <span
            :class="[
              'grid size-8 flex-none place-items-center rounded-full text-sm font-bold text-[#2a1020]',
              member.voice?.speaking && 'ring-2 ring-mint ring-offset-2 ring-offset-[#1c0f19]',
            ]"
            :style="{ background: nameColor(member.color) }"
            aria-hidden="true"
            >{{ initial(member.name) }}</span
          >
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px] font-semibold">
              {{ member.name }}<span v-if="member.voice?.isLocal" class="ml-1 text-[11px] text-pink-300">（我）</span>
            </p>
            <p class="text-[11px] text-muted">
              <template v-if="!member.voice">正在观看</template>
              <template v-else-if="member.voice.microphoneBlocked">已被禁麦</template>
              <template v-else>{{ member.voice.microphoneEnabled ? '麦克风开启' : '麦克风关闭' }}</template>
            </p>
          </div>
          <span
            v-if="member.voice"
            :class="[
              'grid size-7 place-items-center rounded-full',
              member.voice.microphoneEnabled ? 'bg-mint/15 text-mint' : 'bg-white/8 text-faint',
            ]"
            :title="member.voice.microphoneEnabled ? '麦克风开启' : '麦克风关闭'"
          >
            <component :is="member.voice.microphoneEnabled ? Mic : MicOff" class="size-3.5" aria-hidden="true" />
          </span>
          <template v-if="member.voice && !member.voice.isLocal">
            <button
              type="button"
              :class="['icon-btn size-7', member.voice.volume <= 0 && 'text-danger']"
              :aria-label="member.voice.volume <= 0 ? `恢复 ${member.name} 的声音` : `静音 ${member.name}`"
              @click="voice.toggleParticipantMuted(member.id)"
            >
              <component :is="member.voice.volume <= 0 ? VolumeX : Volume2" class="size-3.5" aria-hidden="true" />
            </button>
            <button
              v-if="canModerate"
              type="button"
              :class="['icon-btn size-7', member.voice.microphoneBlocked && 'text-danger']"
              :disabled="pending === member.id"
              :aria-label="member.voice.microphoneBlocked ? `允许 ${member.name} 开麦` : `禁止 ${member.name} 开麦`"
              :title="member.voice.microphoneBlocked ? '解除禁麦' : '禁麦（重进语音房也保持）'"
              @click="toggleBlocked(member)"
            >
              <component
                :is="member.voice.microphoneBlocked ? ShieldCheck : ShieldBan"
                class="size-3.5"
                aria-hidden="true"
              />
            </button>
          </template>
        </div>
        <RangeField
          v-if="member.voice && !member.voice.isLocal"
          class="mt-1 pl-[42px]"
          :model-value="member.voice.volume"
          :label="`${member.name} 的音量`"
          :format="percent"
          compact
          @update:model-value="voice.setParticipantVolume(member.id, $event)"
        />
      </li>
    </ul>
    <p v-if="!inVoice && users.length" class="mt-4 text-center text-[11px] text-faint">
      进入语音房后可以单独调节每位成员的音量
    </p>
  </SidePanel>
</template>
