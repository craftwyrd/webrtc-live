<script setup>
import { computed, ref, watch } from 'vue'
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'
import { Globe, LockKeyhole } from '@lucide/vue'
import { fetchRoomAccess, saveRoomAccess } from '@/api/rooms'
import { useToast } from '@/composables/useToast'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiField from '@/components/ui/UiField.vue'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  /** { app, stream } */
  target: { type: Object, required: true },
})
const emit = defineEmits(['saved'])

const OPTIONS = [
  { value: 'public', icon: Globe, title: '公开', detail: '所有人都能看' },
  { value: 'private', icon: LockKeyhole, title: '私密', detail: '只有受邀的账号能看' },
]

const { toast } = useToast()
const visibility = ref('public')
const usernames = ref('')
const loading = ref(false)
const loaded = ref(false)
const saving = ref(false)
const error = ref('')
let version = 0

const allowedUsernames = computed(() => [...new Set(usernames.value.split(/[\s,，]+/).filter(Boolean))])

watch(open, (isOpen) => {
  if (isOpen) load()
  else version += 1
})

function apply(access) {
  visibility.value = access.visibility
  usernames.value = (access.allowedUsernames || []).join('\n')
}

async function load() {
  const current = ++version
  loading.value = true
  loaded.value = false
  error.value = ''
  try {
    const access = await fetchRoomAccess(props.target.app, props.target.stream)
    if (current !== version) return
    apply(access)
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
    const access = await saveRoomAccess(props.target.app, props.target.stream, {
      visibility: visibility.value,
      allowedUsernames: visibility.value === 'private' ? allowedUsernames.value : [],
    })
    apply(access)
    open.value = false
    toast.success(access.visibility === 'private' ? '已设为私密房间，只有受邀的账号能看' : '已设为公开房间')
    emit('saved', access)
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
    title="观看权限与邀请"
    description="公开分享，或者只邀请指定的账号。房主和管理员始终可以观看"
    :persistent="saving"
  >
    <p v-if="loading" class="py-8 text-center text-sm text-muted" role="status">正在读取观看权限…</p>
    <div v-else-if="!loaded" class="grid justify-items-center gap-3 py-6">
      <p class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error || '读取失败' }}</p>
      <UiButton size="sm" @click="load">重新读取</UiButton>
    </div>
    <form v-else id="room-access-form" class="grid gap-4" @submit.prevent="save">
      <RadioGroupRoot v-model="visibility" class="grid grid-cols-2 gap-3" aria-label="谁可以观看">
        <RadioGroupItem
          v-for="option in OPTIONS"
          :key="option.value"
          :value="option.value"
          class="option-card flex items-center gap-3 text-left"
        >
          <span
            :class="[
              'grid size-10 flex-none place-items-center rounded-full',
              option.value === 'public' ? 't-mint' : 't-lilac',
            ]"
          >
            <component :is="option.icon" class="size-5" aria-hidden="true" />
          </span>
          <span>
            <strong class="block text-[15px]">{{ option.title }}</strong>
            <span class="mt-0.5 block text-xs text-muted">{{ option.detail }}</span>
          </span>
        </RadioGroupItem>
      </RadioGroupRoot>

      <UiField
        v-if="visibility === 'private'"
        v-slot="{ id, describedby }"
        label="邀请的账号"
        hint="填写已注册的用户名，用逗号、空格或换行分隔。房主和管理员不用填；留空时只有房主和管理员能看"
      >
        <textarea
          :id="id"
          v-model="usernames"
          class="field-input font-mono"
          rows="5"
          spellcheck="false"
          autocomplete="off"
          placeholder="每行一个用户名"
          :aria-describedby="describedby"
        />
      </UiField>

      <p class="rounded-2xl t-butter px-4 py-2.5 text-xs leading-relaxed">
        保存后，没有权限的观众会被断开；正在语音连麦的人需要重新加入。
      </p>
      <p v-if="error" class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <span class="mr-auto self-center text-xs text-muted">
        {{ visibility === 'private' ? `已邀请 ${allowedUsernames.length} 个账号` : '任何人都可以进入' }}
      </span>
      <UiButton variant="ghost" :disabled="saving" @click="open = false">取消</UiButton>
      <UiButton variant="candy" type="submit" form="room-access-form" :loading="saving" :disabled="!loaded">
        保存
      </UiButton>
    </template>
  </UiDialog>
</template>
