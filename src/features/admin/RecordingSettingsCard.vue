<script setup>
import { computed, onMounted, ref } from 'vue'
import { HardDrive } from '@lucide/vue'
import { fetchRecordingSettings, saveRecordingSettings, setRoomRecording } from '@/api/admin'
import { useToast } from '@/composables/useToast'
import { formatBytes } from '@/lib/format'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiField from '@/components/ui/UiField.vue'
import UiSwitch from '@/components/ui/UiSwitch.vue'

const emit = defineEmits(['rooms'])

const { toast } = useToast()
const settings = ref(null)
const retentionDays = ref(7)
const loading = ref(true)
const saving = ref(false)
const pending = ref(new Set())
const error = ref('')

const dirty = computed(() => settings.value && Number(retentionDays.value) !== settings.value.retentionDays)
const enabledCount = computed(() => settings.value?.rooms.filter((room) => room.enabled).length || 0)

function apply(next) {
  settings.value = next
  retentionDays.value = next.retentionDays
  emit('rooms', next.rooms)
}

async function load() {
  loading.value = true
  try {
    apply(await fetchRecordingSettings())
    error.value = ''
  } catch (reason) {
    error.value = reason.message
  } finally {
    loading.value = false
  }
}

async function saveRetention() {
  if (saving.value) return
  saving.value = true
  try {
    apply(await saveRecordingSettings({ retentionDays: Number(retentionDays.value) }))
    error.value = ''
    toast.success(`录像保留 ${settings.value.retentionDays} 天，过期的会自动清理`)
  } catch (reason) {
    error.value = reason.message
  } finally {
    saving.value = false
  }
}

async function toggleRoom(room, enabled) {
  pending.value = new Set(pending.value).add(room.id)
  try {
    await setRoomRecording(room.app, room.stream, enabled)
    room.enabled = enabled
    emit('rooms', settings.value.rooms)
    toast.success(enabled ? `${room.id} 开播后会自动录制` : `${room.id} 已关闭录制`)
  } catch (reason) {
    toast.error(reason.message)
  } finally {
    const next = new Set(pending.value)
    next.delete(room.id)
    pending.value = next
  }
}

defineExpose({ reload: load })
onMounted(load)
</script>

<template>
  <UiCard stitch tape="lilac" class="px-6 pt-6 pb-5">
    <h2 class="sticker-text text-[22px]">录制设置</h2>
    <p class="mt-1 text-[13px] text-muted">
      开启录制的房间每次开播都会自动录像，直接保存原画质，不占用额外 CPU。录像只有管理员能回放。
    </p>

    <p v-if="error" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
    <p v-else-if="loading && !settings" class="mt-4 text-sm text-muted">正在读取录制设置…</p>

    <template v-if="settings">
      <form class="mt-4" @submit.prevent="saveRetention">
        <UiField v-slot="{ id, describedby }" label="录像保留天数" hint="超过天数的录像自动删除，开播记录会一直保留">
          <div class="flex gap-2.5">
            <input
              :id="id"
              v-model.number="retentionDays"
              type="number"
              min="1"
              max="365"
              step="1"
              class="field-input"
              :aria-describedby="describedby"
              required
            />
            <UiButton type="submit" variant="candy" :loading="saving" :disabled="!dirty" class="flex-none"
              >保存</UiButton
            >
          </div>
        </UiField>
      </form>

      <p class="mt-3 flex items-center gap-2 rounded-2xl bg-pink-50 px-4 py-2.5 text-sm">
        <HardDrive class="size-4 flex-none text-pink-400" aria-hidden="true" />
        <span>
          录像共占用 <strong>{{ formatBytes(settings.storage.usedBytes) }}</strong>
          <template v-if="settings.storage.freeBytes != null">
            · 硬盘剩余 <strong>{{ formatBytes(settings.storage.freeBytes) }}</strong>
          </template>
        </span>
      </p>

      <h3 class="mt-5 text-sm font-bold text-ink">
        录制哪些房间 <small class="font-normal text-muted">已开启 {{ enabledCount }} 个</small>
      </h3>
      <p v-if="!settings.rooms.length" class="mt-2 text-sm text-muted">还没有授权开播的房间。</p>
      <ul v-else class="mt-2 grid max-h-[360px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 break-words">
        <li v-for="room in settings.rooms" :key="room.id" class="rounded-2xl border-2 border-line px-3.5 py-2.5">
          <UiSwitch
            :model-value="room.enabled"
            :label="room.title || room.id"
            :description="[room.title && room.id, room.owner && `主播 ${room.owner}`].filter(Boolean).join(' · ')"
            :disabled="pending.has(room.id)"
            @update:model-value="toggleRoom(room, $event)"
          />
        </li>
      </ul>
    </template>
  </UiCard>
</template>
