<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { Eye, EyeOff, KeyRound, RefreshCw, Search, ShieldCheck, UserRound, Users, X } from '@lucide/vue'
import { useRouter } from 'vue-router'
import { authRequest, formatTime, grantLabels, loadAuth, useAuth } from '../composables/useAuth'
import '../account.css'

const auth = useAuth()
const emit = defineEmits(['summary'])
const router = useRouter()
const users = ref([])
const search = ref('')
const status = ref('all')
const loading = ref(false)
const loaded = ref(false)
const busyId = ref('')
const panel = ref(null)
const password = ref('')
const showPassword = ref(false)
const error = ref('')
const notice = ref('')
const errorElement = ref(null)
const filteredUsers = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return users.value.filter((user) => {
    const matchesStatus = status.value === 'all' || (status.value === 'disabled' ? user.disabled : !user.disabled)
    return matchesStatus && (!query || user.username.toLocaleLowerCase().includes(query)
      || user.rooms.some((room) => room.roomId.toLocaleLowerCase().includes(query)))
  })
})
const disabledCount = computed(() => users.value.filter((user) => user.disabled).length)

async function refresh() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await authRequest('/api/admin/users')
    users.value = result.users.map((user) => ({ ...user, rooms: user.rooms || [] }))
    loaded.value = true
    emit('summary', users.value.length)
  } catch (reason) { error.value = reason.message; emit('summary', null) }
  finally { loading.value = false }
}

function closePanel() {
  panel.value = null
  password.value = ''
  showPassword.value = false
}

function togglePanel(type, user) {
  const closing = panel.value?.type === type && panel.value?.id === user.id
  closePanel()
  error.value = ''
  notice.value = ''
  if (!closing) panel.value = { type, id: user.id }
}

async function updateUser(user, changes) {
  if (busyId.value) return
  busyId.value = user.id
  error.value = ''
  notice.value = ''
  try {
    await authRequest(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'PATCH', body: changes })
    closePanel()
    notice.value = 'password' in changes ? `${user.username} 的密码已重置，旧登录会话已失效。` : `${user.username} 已${changes.disabled ? '禁用' : '启用'}。`
    if ('password' in changes && user.id === auth.user?.id) {
      await loadAuth(true)
      if (!auth.user) { await router.replace('/login?next=/admin'); return }
    }
    await refresh()
  } catch (reason) {
    error.value = reason.message
    await nextTick()
    errorElement.value?.focus()
  } finally { busyId.value = '' }
}

onMounted(refresh)
</script>

<template>
  <section class="moderation-panel admin-users" aria-label="用户管理">
    <header class="moderation-heading"><div><h2><Users :size="18" aria-hidden="true" />全部账户 <small>{{ loaded ? users.length : '—' }}</small></h2><p>管理账户状态与登录权限。</p></div><button type="button" :disabled="loading || Boolean(busyId)" @click="refresh"><RefreshCw :size="14" :class="{ spinning: loading }" aria-hidden="true" />{{ loading ? '刷新中…' : '刷新账户' }}</button></header>
    <div class="admin-user-filters">
      <label class="admin-user-search"><span>搜索账户或房间</span><div><Search :size="16" aria-hidden="true" /><input v-model="search" name="user-search" type="search" placeholder="输入用户名或房间地址" autocomplete="off"></div></label>
      <label><span>账户状态</span><select v-model="status" name="user-status"><option value="all">全部账户</option><option value="enabled">正常</option><option value="disabled">已禁用</option></select></label>
      <p v-if="loaded">{{ users.length - disabledCount }} 个正常 · {{ disabledCount }} 个已禁用</p>
    </div>
    <p v-if="error" ref="errorElement" class="account-error" role="alert" tabindex="-1">{{ error }}</p>
    <p v-if="notice" class="account-notice" role="status">{{ notice }}</p>
    <div v-if="loading && !loaded" class="admin-empty-state" role="status"><strong>正在读取账户…</strong></div>
    <div v-else-if="loaded && !filteredUsers.length" class="admin-empty-state"><span><Search :size="24" aria-hidden="true" /></span><strong>{{ search || status !== 'all' ? '未找到匹配的账户' : '暂无账户' }}</strong><p>尝试其他用户名或调整状态筛选。</p></div>
    <div v-if="filteredUsers.length" class="admin-user-columns" aria-hidden="true"><span>账户 / 注册时间</span><span>关联房间</span><span>状态</span><span>操作</span></div>
    <article v-for="user in filteredUsers" :key="user.id" class="admin-user-card">
      <div class="admin-user-overview">
        <div class="admin-user-account">
        <span class="admin-user-avatar" aria-hidden="true"><ShieldCheck v-if="user.role === 'admin'" :size="20" /><UserRound v-else :size="20" /></span>
        <div class="admin-user-identity"><div><h3>{{ user.username }}</h3><span class="admin-user-role">{{ user.role === 'admin' ? '管理员' : '普通账户' }}</span><span v-if="user.id === auth.user?.id" class="admin-user-self">当前账户</span></div><p>注册于 {{ formatTime(user.createdAt) }}</p></div>
        </div>
        <div class="admin-user-rooms"><ul v-if="user.rooms.length"><li v-for="room in user.rooms" :key="room.roomId"><strong>{{ room.roomId }}</strong><span>{{ grantLabels[room.effectiveStatus] || grantLabels[room.status] || room.status }}<template v-if="room.mode"> · {{ room.mode === 'temporary' ? '临时' : '长期' }}</template></span></li></ul><p v-else>{{ user.role === 'admin' ? '管理员可直接开播' : '尚未申请直播间' }}</p></div>
        <span class="grant-badge" :data-status="user.disabled ? 'suspended' : 'approved'">{{ user.disabled ? '已禁用' : '正常' }}</span>
        <div class="grant-actions"><button type="button" :disabled="Boolean(busyId)" :aria-expanded="panel?.id === user.id && panel?.type === 'password'" :aria-controls="`reset-password-${user.id}`" @click="togglePanel('password', user)"><KeyRound :size="14" aria-hidden="true" />重置密码</button><button type="button" :disabled="Boolean(busyId) || user.id === auth.user?.id" :title="user.id === auth.user?.id ? '不能禁用当前登录账户' : undefined" @click="user.disabled ? updateUser(user, { disabled: false }) : togglePanel('disable', user)">{{ user.disabled ? '启用账户' : '禁用账户' }}</button></div>
      </div>
      <div v-if="panel?.id === user.id && panel?.type === 'disable'" class="admin-user-confirm"><p>禁用 {{ user.username }} 后，该账户将无法登录或推流。</p><div class="grant-actions"><button class="account-danger" type="button" :disabled="Boolean(busyId)" @click="updateUser(user, { disabled: true })">{{ busyId === user.id ? '处理中…' : '确认禁用' }}</button><button type="button" :disabled="Boolean(busyId)" @click="closePanel">取消</button></div></div>
      <form v-if="panel?.id === user.id && panel?.type === 'password'" :id="`reset-password-${user.id}`" class="admin-password-form" @submit.prevent="updateUser(user, { password })">
        <header><strong>重置 {{ user.username }} 的密码</strong><button type="button" class="panel-close" :disabled="Boolean(busyId)" aria-label="取消重置密码" @click="closePanel"><X :size="16" aria-hidden="true" /></button></header>
        <label :for="`new-password-${user.id}`">新密码<div class="admin-password-input"><input :id="`new-password-${user.id}`" v-model="password" name="new-password" :type="showPassword ? 'text' : 'password'" autocomplete="new-password" minlength="8" maxlength="128" required :disabled="Boolean(busyId)" :aria-describedby="`password-hint-${user.id}`"><button type="button" :aria-label="showPassword ? '隐藏新密码' : '显示新密码'" :aria-pressed="showPassword" @click="showPassword = !showPassword"><EyeOff v-if="showPassword" :size="16" aria-hidden="true" /><Eye v-else :size="16" aria-hidden="true" /></button></div></label>
        <footer><p :id="`password-hint-${user.id}`">使用 8–128 个字符。保存后，此账户需要重新登录。</p><button class="account-primary" type="submit" :disabled="Boolean(busyId) || password.length < 8">{{ busyId === user.id ? '保存中…' : '保存新密码' }}</button></footer>
      </form>
    </article>
    <footer v-if="loaded && filteredUsers.length" class="admin-panel-footer"><span>显示 {{ filteredUsers.length }} 个账户，共 {{ users.length }} 个</span><span>禁用账户后将立即停止其登录与推流</span></footer>
  </section>
</template>
