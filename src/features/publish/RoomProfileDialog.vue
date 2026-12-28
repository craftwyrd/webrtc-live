<script setup>
import { reactive, ref, watch } from 'vue'
import { ArrowUpRight, Check } from '@lucide/vue'
import { fetchRoom, saveRoom } from '@/api/rooms'
import { useToast } from '@/composables/useToast'
import { colorTheme, createDefaultRoom, ROOM_COLORS, watchLocation } from '@/lib/rooms'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  /** { app, stream } */
  target: { type: Object, required: true },
})
const emit = defineEmits(['saved'])

const { toast } = useToast()
const draft = reactive({ title: '', description: '', hostName: '', color: 'pink' })
const loading = ref(false)
const loaded = ref(false)
const saving = ref(false)
const error = ref('')
let version = 0

watch(open, (isOpen) => {
  if (isOpen) load()
  else version += 1
})

async function load() {
  const current = ++version
  loading.value = true
  loaded.value = false
  error.value = ''
  try {
    const room =
      (await fetchRoom(props.target.app, props.target.stream)) ||
      createDefaultRoom(props.target.app, props.target.stream)
    if (current !== version) return
    Object.assign(draft, {
      title: room.title,
      description: room.description,
      hostName: room.host.name,
      color: room.host.color,
    })
    loaded.value = true
  } catch (reason) {
    if (current === version) error.value = reason.message
  } finally {
    if (current === version) loading.value = false
  }
}

async function save() {
  if (!loaded.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const room = await saveRoom(props.target.app, props.target.stream, {
      title: draft.title,
      description: draft.description,
      host: { name: draft.hostName, color: draft.color },
    })
    open.value = false
    toast.success('房间资料已保存，大厅和观看页都会更新')
    emit('saved', room)
  } catch (reason) {
    error.value = reason.message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    title="房间资料"
    description="给直播间起个好听的名字，让观众认识你"
    :persistent="saving"
  >
    <p v-if="loading" class="py-8 text-center text-sm text-muted" role="status">正在读取房间资料…</p>
    <div v-else-if="!loaded" class="grid justify-items-center gap-3 py-6">
      <p class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error || '读取失败' }}</p>
      <UiButton size="sm" @click="load">重新读取</UiButton>
    </div>
    <form v-else id="room-profile-form" class="grid gap-4" @submit.prevent="save">
      <UiField v-slot="{ id }" label="直播间名称">
        <input
          :id="id"
          v-model.trim="draft.title"
          class="field-input"
          required
          maxlength="80"
          placeholder="给直播间起个名字"
        />
      </UiField>
      <UiField v-slot="{ id }" label="主播显示名">
        <input :id="id" v-model.trim="draft.hostName" class="field-input" required maxlength="32" />
      </UiField>
      <UiField v-slot="{ id }" label="直播间简介" hint="介绍直播内容和开播时间，最多 240 字">
        <textarea
          :id="id"
          v-model.trim="draft.description"
          class="field-input"
          maxlength="240"
          rows="3"
          placeholder="例如：每周五晚上八点，一起看老电影～"
        />
      </UiField>
      <fieldset>
        <legend class="mb-2 text-[13px] font-medium text-muted">房间配色</legend>
        <div class="flex flex-wrap gap-2.5">
          <button
            v-for="option in ROOM_COLORS"
            :key="option.id"
            type="button"
            :class="[
              'grid size-10 place-items-center rounded-full border-2 border-white shadow-[0_0_0_2px_var(--color-line)] transition-transform hover:scale-110',
              colorTheme(option.id),
              draft.color === option.id && '!shadow-[0_0_0_3px_var(--color-pink-400)]',
            ]"
            :aria-label="option.label"
            :aria-pressed="draft.color === option.id"
            :title="option.label"
            @click="draft.color = option.id"
          >
            <Check v-if="draft.color === option.id" class="size-4" aria-hidden="true" />
          </button>
        </div>
      </fieldset>
      <p v-if="error" class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <!-- 新标签页打开：在当前页跳转会断开正在进行的直播 -->
      <UiButton variant="plain" :to="watchLocation(target.app, target.stream)" target="_blank" class="mr-auto">
        预览直播间<ArrowUpRight class="size-4" aria-hidden="true" />
      </UiButton>
      <UiButton variant="ghost" :disabled="saving" @click="open = false">取消</UiButton>
      <UiButton variant="candy" type="submit" form="room-profile-form" :loading="saving" :disabled="!loaded"
        >保存</UiButton
      >
    </template>
  </UiDialog>
</template>
