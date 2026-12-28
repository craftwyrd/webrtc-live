<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { ArrowUpRight, Check, Plus, RefreshCw } from '@lucide/vue'
import { fetchRoom, fetchRooms, saveRoom } from '@/api/rooms'
import { useToast } from '@/composables/useToast'
import { colorTheme, createDefaultRoom, roomKey, ROOM_COLORS, watchLocation } from '@/lib/rooms'
import { SEGMENT_PATTERN } from '@/lib/publish'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import UiField from '@/components/ui/UiField.vue'

const emit = defineEmits(['count'])

const ERROR_MESSAGES = [
  [/app must use/, '应用名只能使用字母、数字、点、下划线或连字符'],
  [/stream must use/, '流名称只能使用字母、数字、点、下划线或连字符'],
  [/title must use/, '直播标题需要填写，最多 80 个字符'],
  [/description must use/, '直播简介最多 240 个字符'],
  [/host name must use/, '主播名称需要填写，最多 32 个字符'],
]

const { toast } = useToast()
const rooms = ref([])
const listLoading = ref(false)
const listError = ref('')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const isNew = ref(false)
const draft = reactive({ app: '', stream: '', title: '', description: '', hostName: '', color: 'pink' })
/** 最近一次读取或保存时的内容 */
const original = ref({ ...draft })
const discardOpen = ref(false)
/** 确认框里还没做出的选择：true 放弃修改，false 继续编辑，null 不用选了 */
let decision = null
let settle = null

const changedFields = computed(() => Object.keys(draft).filter((key) => draft[key] !== original.value[key]))
/** 请求返回时会覆盖表单，这期间不能换房间，也不能继续改 */
const busy = computed(() => saving.value || loading.value)
const selectedKey = computed(() => roomKey(draft.app, draft.stream))
const keyValid = computed(() => SEGMENT_PATTERN.test(draft.app) && SEGMENT_PATTERN.test(draft.stream))

function translateError(message) {
  return ERROR_MESSAGES.find(([pattern]) => pattern.test(message))?.[1] || message
}

function hydrate(room) {
  Object.assign(draft, {
    app: room.app,
    stream: room.stream,
    title: room.title,
    description: room.description,
    hostName: room.host.name,
    color: room.host.color,
  })
  original.value = { ...draft }
}

function answer(discard) {
  settle?.(discard)
  settle = null
}

/** 有没保存的修改时先问一句，返回能不能丢掉它们 */
function canDiscard(fields = changedFields.value) {
  if (!fields.length) return true
  discardOpen.value = true
  // 弹窗开着时又按了一次后退，就和前一次共用同一个选择，否则地址栏和页面会对不上
  if (!settle) decision = new Promise((resolve) => (settle = resolve))
  return decision
}

// 没有确认就关掉弹窗，算作继续编辑
watch(discardOpen, (open) => {
  if (!open) answer(false)
})

onBeforeRouteLeave(() => canDiscard())
// 切换后台页签只改 query，不会触发 leave
onBeforeRouteUpdate((to, from) => {
  if (to.query.section !== from.query.section) return canDiscard()
  // 弹窗开着时又按前进回到了这里，刚才的后退已经作废。这里不能答 false，路由会再撤回一次，下次后退就不问了
  answer(null)
  discardOpen.value = false
  return true
})

async function refreshList() {
  if (listLoading.value) return
  listLoading.value = true
  try {
    rooms.value = await fetchRooms()
    listError.value = ''
    emit('count', rooms.value.length)
  } catch (reason) {
    listError.value = reason.message
  } finally {
    listLoading.value = false
  }
}

async function selectRoom(room) {
  const editing = !isNew.value && room.id === selectedKey.value && changedFields.value.length > 0
  if (editing || !(await canDiscard())) return
  isNew.value = false
  error.value = ''
  hydrate(room)
}

async function newRoom() {
  if (!(await canDiscard())) return
  isNew.value = true
  error.value = ''
  hydrate({ ...createDefaultRoom('live', ''), stream: '', title: '', description: '' })
}

/** 新建时输入已有的应用名/流名称，读取已保存的资料 */
async function loadByKey() {
  if (!keyValid.value) {
    error.value = '应用名和流名称只能使用字母、数字、点、下划线或连字符'
    return
  }
  if (!(await canDiscard(changedFields.value.filter((key) => key !== 'app' && key !== 'stream')))) return
  loading.value = true
  error.value = ''
  try {
    const room = (await fetchRoom(draft.app, draft.stream)) || createDefaultRoom(draft.app, draft.stream)
    hydrate(room)
    isNew.value = !room.configured
  } catch (reason) {
    error.value = translateError(reason.message)
  } finally {
    loading.value = false
  }
}

async function submit() {
  if (saving.value) return
  if (!keyValid.value) {
    error.value = '应用名和流名称只能使用字母、数字、点、下划线或连字符'
    return
  }
  saving.value = true
  error.value = ''
  try {
    const saved = await saveRoom(draft.app, draft.stream, {
      title: draft.title,
      description: draft.description,
      host: { name: draft.hostName, color: draft.color },
    })
    hydrate(saved)
    isNew.value = false
    // 保存期间点了离开：已经没有可丢的内容，直接放行
    answer(true)
    discardOpen.value = false
    toast.success('直播间资料已保存')
    await refreshList()
  } catch (reason) {
    error.value = translateError(reason.message)
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await refreshList()
  // 列表读完之前已经点了新建，就留在新建
  if (isNew.value) return
  if (rooms.value.length) selectRoom(rooms.value[0])
  else newRoom()
})
</script>

<template>
  <div class="flex flex-wrap items-start gap-6">
    <!-- 房间列表 -->
    <UiCard stitch as="aside" class="min-w-0 flex-[1_1_280px] px-4 pt-5 pb-4" aria-label="直播间列表">
      <header class="flex items-center justify-between gap-2 px-2">
        <h2 class="sticker-text text-xl">
          已配置房间 <small class="text-sm text-muted">{{ rooms.length }}</small>
        </h2>
        <div class="flex gap-1">
          <UiButton icon size="sm" variant="plain" aria-label="刷新列表" :disabled="listLoading" @click="refreshList">
            <RefreshCw :class="['size-4', listLoading && 'animate-spin']" aria-hidden="true" />
          </UiButton>
          <UiButton icon size="sm" variant="soft" aria-label="新建房间" :disabled="busy" @click="newRoom">
            <Plus class="size-4" aria-hidden="true" />
          </UiButton>
        </div>
      </header>
      <p v-if="listError" class="mx-2 mt-3 rounded-2xl t-danger px-3 py-2 text-xs" role="alert">{{ listError }}</p>
      <ul v-if="rooms.length" class="mt-3 grid max-h-[520px] grid-cols-1 gap-1.5 overflow-y-auto">
        <li v-for="room in rooms" :key="room.id">
          <button
            type="button"
            :class="[
              'flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors hover:bg-pink-50',
              !isNew && room.id === selectedKey && 'bg-pink-100 hover:bg-pink-100',
            ]"
            :aria-current="!isNew && room.id === selectedKey ? 'true' : undefined"
            :disabled="busy"
            @click="selectRoom(room)"
          >
            <UiAvatar :name="room.host.name" :color="room.host.color" :size="36" />
            <span class="min-w-0">
              <strong class="block truncate text-sm">{{ room.title }}</strong>
              <small class="block truncate text-xs text-muted">{{ room.id }} · {{ room.host.name }}</small>
            </span>
          </button>
        </li>
      </ul>
      <UiEmpty v-else title="还没有房间" description="新建房间后会显示在这里" kao="(˘ω˘)" />
    </UiCard>

    <!-- 编辑区 -->
    <UiCard stitch tape="lilac" as="section" class="min-w-0 flex-[999_1_480px] px-6 pt-7 pb-6" aria-label="直播间资料">
      <div class="flex flex-wrap items-center gap-4">
        <UiAvatar :name="draft.hostName || '主'" :color="draft.color" :size="56" ears />
        <div class="min-w-0 flex-1">
          <h2 class="sticker-text text-[22px] break-words">{{ isNew ? '新建直播间' : draft.title || '直播间资料' }}</h2>
          <p class="font-mono text-xs break-all text-muted">{{ selectedKey }}</p>
        </div>
      </div>

      <form class="mt-5 grid gap-4" @submit.prevent="submit">
        <div class="grid grid-cols-[1fr_1fr_auto] items-end gap-2.5 max-sm:grid-cols-2">
          <UiField v-slot="{ id }" label="应用名">
            <input
              :id="id"
              v-model.trim="draft.app"
              class="field-input font-mono"
              autocomplete="off"
              spellcheck="false"
              required
              :readonly="!isNew || busy"
            />
          </UiField>
          <UiField v-slot="{ id }" label="流名称">
            <input
              :id="id"
              v-model.trim="draft.stream"
              class="field-input font-mono"
              autocomplete="off"
              spellcheck="false"
              placeholder="例如 xiaoming"
              required
              :readonly="!isNew || busy"
            />
          </UiField>
          <UiButton v-if="isNew" variant="ghost" :loading="loading" class="max-sm:col-span-full" @click="loadByKey">
            读取已有资料
          </UiButton>
        </div>
        <p v-if="!isNew" class="-mt-2 text-xs text-muted">
          房间地址保存后不能修改；要配置其他房间请点房间列表的「+」。
        </p>

        <UiField v-slot="{ id }" label="直播标题" :hint="`${draft.title.length} / 80`">
          <input
            :id="id"
            v-model="draft.title"
            class="field-input"
            maxlength="80"
            required
            :readonly="busy"
            placeholder="例如：今晚继续推《双人成行》"
          />
        </UiField>
        <UiField v-slot="{ id }" label="直播简介" :hint="`${draft.description.length} / 240`">
          <textarea
            :id="id"
            v-model="draft.description"
            class="field-input"
            maxlength="240"
            rows="3"
            :readonly="busy"
            placeholder="写一点直播安排或房间约定…"
          />
        </UiField>
        <UiField v-slot="{ id }" label="主播显示名" :hint="`${draft.hostName.length} / 32`">
          <input
            :id="id"
            v-model="draft.hostName"
            class="field-input"
            maxlength="32"
            required
            :readonly="busy"
            placeholder="例如：小明"
          />
        </UiField>

        <fieldset>
          <legend class="mb-2 text-[13px] font-medium text-muted">主播头像配色</legend>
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
              :disabled="busy"
              @click="draft.color = option.id"
            >
              <Check v-if="draft.color === option.id" class="size-4" aria-hidden="true" />
            </button>
          </div>
        </fieldset>

        <p v-if="error" class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>

        <footer class="flex flex-wrap items-center justify-end gap-2.5">
          <UiButton
            variant="plain"
            class="mr-auto"
            :to="keyValid ? watchLocation(draft.app, draft.stream) : null"
            :target="keyValid ? '_blank' : undefined"
            :disabled="!keyValid"
          >
            预览观看页<ArrowUpRight class="size-4" aria-hidden="true" />
          </UiButton>
          <UiButton type="submit" variant="candy" :loading="saving">保存直播间</UiButton>
        </footer>
      </form>
    </UiCard>

    <UiConfirm
      v-model:open="discardOpen"
      title="放弃没保存的修改？"
      description="这个直播间的资料改过但还没保存，放弃后无法找回。"
      confirm-text="放弃修改"
      cancel-text="继续编辑"
      danger
      @confirm="answer(true)"
    />
  </div>
</template>
