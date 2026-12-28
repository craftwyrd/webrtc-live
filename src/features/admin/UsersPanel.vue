<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Eye, KeyRound, RefreshCw, Search, ShieldCheck, Trash2 } from '@lucide/vue'
import { deleteUser, fetchUsers, updateUser } from '@/api/admin'
import { loadAuth, useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import { formatDateTime, GRANT_LABELS, GRANT_TONES } from '@/lib/format'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiConfirm from '@/components/ui/UiConfirm.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import ResetPasswordDialog from './ResetPasswordDialog.vue'
import ViewPasswordDialog from './ViewPasswordDialog.vue'

const emit = defineEmits(['count'])

const router = useRouter()
const { user: currentUser } = useAuth()
const { toast } = useToast()
const users = ref([])
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const search = ref('')
const status = ref('all')
const busyId = ref('')
const deletingId = ref('')
const target = ref(null)
const dialog = ref('')

const disabledCount = computed(() => users.value.filter((user) => user.disabled).length)
const statusOptions = computed(() => [
  { value: 'all', label: '全部' },
  { value: 'enabled', label: `正常 ${users.value.length - disabledCount.value}` },
  { value: 'disabled', label: `已禁用 ${disabledCount.value}` },
])
const filteredUsers = computed(() => {
  const query = search.value.trim().toLowerCase()
  return users.value.filter((user) => {
    if (status.value !== 'all' && user.disabled !== (status.value === 'disabled')) return false
    if (!query) return true
    return (
      user.username.toLowerCase().includes(query) ||
      user.rooms.some((room) => room.roomId.toLowerCase().includes(query))
    )
  })
})

const passwordOpen = computed({
  get: () => dialog.value === 'password',
  set: (open) => (dialog.value = open ? 'password' : ''),
})
const viewPasswordOpen = computed({
  get: () => dialog.value === 'view-password',
  set: (open) => (dialog.value = open ? 'view-password' : ''),
})
const disableOpen = computed({
  get: () => dialog.value === 'disable',
  set: (open) => (dialog.value = open ? 'disable' : ''),
})
const deleteOpen = computed({
  get: () => dialog.value === 'delete',
  set: (open) => (dialog.value = open ? 'delete' : ''),
})

async function refresh() {
  if (loading.value) return
  loading.value = true
  try {
    users.value = (await fetchUsers()).map((user) => ({ ...user, rooms: user.rooms || [] }))
    loaded.value = true
    error.value = ''
    emit('count', users.value.length)
  } catch (reason) {
    error.value = reason.message
  } finally {
    loading.value = false
  }
}

function isSelf(user) {
  return user.id === currentUser.value?.id
}

function open(kind, user) {
  target.value = user
  dialog.value = kind
}

/** 供重置密码对话框调用：失败时抛出错误，由对话框显示 */
async function resetPassword(user, changes) {
  await updateUser(user.id, changes)
  toast.success(`${user.username} 的密码已重置，旧登录已失效`)
  if (isSelf(user)) {
    await loadAuth(true)
    await router.replace({ path: '/login', query: { next: '/admin' } })
    return
  }
  await refresh()
}

async function setDisabled(user, disabled) {
  if (busyId.value) return
  busyId.value = user.id
  try {
    await updateUser(user.id, { disabled })
    toast.success(`${user.username} 已${disabled ? '禁用' : '启用'}`)
  } catch (reason) {
    toast.error(reason.message)
  } finally {
    busyId.value = ''
    await refresh()
  }
}

async function removeUser(user) {
  if (busyId.value || !user) return
  busyId.value = deletingId.value = user.id
  try {
    await deleteUser(user.id)
    toast.success(`${user.username} 已删除`)
  } catch (reason) {
    toast.error(reason.message)
  } finally {
    busyId.value = deletingId.value = ''
    await refresh()
  }
}

onMounted(refresh)
</script>

<template>
  <UiCard stitch class="px-6 pt-6 pb-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="sticker-text text-[22px]">全部账户</h2>
        <p class="mt-1 text-[13px] text-muted">管理账户状态与登录权限，禁用后会立即停止登录与推流。</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UiSegmented v-model="status" :options="statusOptions" label="账户状态" size="sm" />
        <label
          class="flex min-h-[38px] items-center gap-2 rounded-full border-2 border-line bg-white px-3.5 text-pink-400 focus-within:border-pink-300"
        >
          <Search class="size-4" aria-hidden="true" />
          <input
            v-model="search"
            type="search"
            aria-label="搜索用户名或房间"
            placeholder="用户名或房间"
            class="w-40 bg-transparent text-sm text-ink outline-none pointer-coarse:text-base"
          />
        </label>
        <UiButton icon size="sm" variant="ghost" aria-label="刷新账户" :disabled="loading" @click="refresh">
          <RefreshCw :class="['size-4', loading && 'animate-spin']" aria-hidden="true" />
        </UiButton>
      </div>
    </header>

    <p v-if="error" class="mt-4 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>

    <UiEmpty
      v-if="!filteredUsers.length"
      :title="!loaded ? '正在读取账户…' : search || status !== 'all' ? '没有找到匹配的账户' : '还没有账户'"
      :description="loaded && (search || status !== 'all') ? '换个用户名或状态筛选试试吧' : ''"
      :kao="loaded ? '(｡•́︿•̀｡)' : '(っ˘ω˘ς )'"
    />

    <ul v-else class="mt-4 grid grid-cols-1 gap-2.5">
      <li
        v-for="user in filteredUsers"
        :key="user.id"
        :class="[
          'flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-[20px] border-2 border-line bg-white px-4 py-3',
          user.disabled && 'opacity-70',
        ]"
      >
        <UiAvatar :name="user.username" :color="user.role === 'admin' ? 'lavender' : 'pink'" :size="42" />
        <div class="min-w-0 flex-[1_1_180px]">
          <div class="flex flex-wrap items-center gap-1.5">
            <strong class="break-all">{{ user.username }}</strong>
            <UiBadge v-if="user.role === 'admin'" tone="lilac">
              <ShieldCheck class="size-3" aria-hidden="true" />管理员
            </UiBadge>
            <UiBadge v-if="isSelf(user)" tone="sky">当前账户</UiBadge>
            <UiBadge v-if="user.disabled" tone="danger">已禁用</UiBadge>
          </div>
          <p class="mt-0.5 text-xs text-muted">注册于 {{ formatDateTime(user.createdAt, '—') }}</p>
        </div>

        <div class="min-w-0 flex-[1_1_200px] text-xs">
          <ul v-if="user.rooms.length" class="flex flex-wrap gap-1.5">
            <li
              v-for="room in user.rooms"
              :key="room.roomId"
              class="inline-flex max-w-full items-center gap-1.5 rounded-full bg-pink-50 py-0.5 pr-1 pl-2.5"
            >
              <code class="font-mono break-all">{{ room.roomId }}</code>
              <UiBadge :tone="GRANT_TONES[room.effectiveStatus] || 'pink'">
                {{ GRANT_LABELS[room.effectiveStatus] || room.status }}
                <template v-if="room.mode"> · {{ room.mode === 'temporary' ? '临时' : '长期' }}</template>
              </UiBadge>
            </li>
          </ul>
          <p v-else class="text-muted">{{ user.role === 'admin' ? '管理员可直接开播' : '尚未申请直播间' }}</p>
        </div>

        <div class="ml-auto flex flex-wrap gap-2">
          <UiButton size="sm" variant="ghost" @click="open('view-password', user)">
            <Eye class="size-4" aria-hidden="true" />查看密码
          </UiButton>
          <UiButton size="sm" variant="ghost" :disabled="Boolean(busyId)" @click="open('password', user)">
            <KeyRound class="size-4" aria-hidden="true" />重置密码
          </UiButton>
          <UiButton
            v-if="user.disabled"
            size="sm"
            :loading="busyId === user.id && !deletingId"
            :disabled="Boolean(busyId)"
            @click="setDisabled(user, false)"
          >
            启用
          </UiButton>
          <UiButton
            v-else
            size="sm"
            variant="danger"
            :loading="busyId === user.id && !deletingId"
            :disabled="Boolean(busyId) || isSelf(user)"
            :title="isSelf(user) ? '不能禁用当前登录的账户' : undefined"
            @click="open('disable', user)"
          >
            禁用
          </UiButton>
          <UiButton
            size="sm"
            variant="danger"
            :loading="deletingId === user.id"
            :disabled="Boolean(busyId) || isSelf(user)"
            :title="isSelf(user) ? '不能删除当前登录的账户' : undefined"
            @click="open('delete', user)"
          >
            <Trash2 class="size-4" aria-hidden="true" />删除
          </UiButton>
        </div>
      </li>
    </ul>

    <footer v-if="filteredUsers.length" class="mt-4 text-xs text-muted">
      显示 {{ filteredUsers.length }} 个账户，共 {{ users.length }} 个
    </footer>

    <ViewPasswordDialog v-model:open="viewPasswordOpen" :user="target" />
    <ResetPasswordDialog v-model:open="passwordOpen" :user="target" :submit="resetPassword" />
    <UiConfirm
      v-model:open="disableOpen"
      :title="`禁用 ${target?.username || ''}？`"
      description="禁用后该账户将无法登录或推流，正在进行的直播也会断开。"
      confirm-text="确认禁用"
      danger
      @confirm="setDisabled(target, true)"
    />
    <UiConfirm
      v-model:open="deleteOpen"
      :title="`删除 ${target?.username || ''}？`"
      description="删除后无法恢复：账户、登录会话、推流凭证和直播间授权都会被移除，正在进行的直播也会断开。"
      confirm-text="确认删除"
      danger
      @confirm="removeUser(target)"
    />
  </UiCard>
</template>
