<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ArrowUpRight, Check, ChevronRight, ClipboardCheck, House, LayoutDashboard, MonitorUp, Plus, Radio, RadioTower, RefreshCw, Save, Settings2, ShieldCheck, Users } from '@lucide/vue'
import { RouterLink, useRoute } from 'vue-router'
import { createDefaultRoom, fetchRoom, fetchRooms, roomColors, roomKey, saveRoom } from '../composables/useRoomDirectory'
import { useAppConfig } from '../composables/useAppConfig'
import '../admin.css'
import AdminModeration from '../components/AdminModeration.vue'
import AdminUsers from '../components/AdminUsers.vue'
import AccountMenu from '../components/AccountMenu.vue'

const rooms = ref([])
const route = useRoute()
const config = useAppConfig()
const summary = reactive({ live: null, pending: null, users: null, updatedAt: '' })
const sections = [
  { id: 'overview', label: '直播概览', icon: LayoutDashboard, description: '查看当前直播状态，管理在线直播间。' },
  { id: 'requests', label: '推流审批', icon: ClipboardCheck, description: '处理开播申请，管理临时与长期推流权限。' },
  { id: 'users', label: '用户管理', icon: Users, description: '查看注册账户、关联房间与账户状态。' },
  { id: 'rooms', label: '房间资料', icon: Settings2, description: '编辑直播标题、简介与主播信息。' },
]
const activeSection = computed(() => sections.find((item) => item.id === route.query.section) || sections[0])
const metrics = computed(() => [
  { id: 'overview', label: '正在直播', value: summary.live, icon: Radio, hint: '当前在线直播间', tone: 'teal' },
  { id: 'requests', label: '待审批', value: summary.pending, icon: ClipboardCheck, hint: summary.pending ? '有新的开播申请待处理' : '所有申请已处理', tone: 'amber' },
  { id: 'users', label: '注册用户', value: summary.users, icon: Users, hint: '查看与管理账户', tone: 'blue' },
  { id: 'rooms', label: '已配置房间', value: rooms.value.length, icon: House, hint: '维护直播间展示资料', tone: 'slate' },
])
function sectionLocation(id) { return { path: '/admin', query: id === 'overview' ? {} : { section: id } } }
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const selection = reactive({ app: 'live', stream: 'livestream' })
const draft = reactive(createDefaultRoom())

const selectedKey = computed(() => roomKey(selection.app, selection.stream))
const watchLocation = computed(() => ({ path: '/watch', query: { app: selection.app.trim(), stream: selection.stream.trim() } }))
const avatarLetter = computed(() => Array.from(draft.host.name.trim() || '主')[0])

onMounted(async () => {
  await refreshRooms()
  await loadSelectedRoom()
})


async function refreshRooms() {
  loading.value = true
  error.value = ''
  try {
    rooms.value = await fetchRooms()
  } catch (reason) {
    error.value = reason.message || String(reason)
  } finally {
    loading.value = false
  }
}

async function loadSelectedRoom() {
  loading.value = true
  error.value = ''
  notice.value = ''
  try {
    const room = await fetchRoom(selection.app, selection.stream)
    hydrateDraft(room || createDefaultRoom(selection.app, selection.stream))
    if (!room?.configured) notice.value = '这是一个尚未保存的新房间'
  } catch (reason) {
    error.value = translateError(reason.message || String(reason))
  } finally {
    loading.value = false
  }
}

function selectRoom(room) {
  selection.app = room.app
  selection.stream = room.stream
  hydrateDraft(room)
  error.value = ''
  notice.value = ''
}

function newRoom() {
  selection.app = 'live'
  selection.stream = ''
  hydrateDraft(createDefaultRoom('live', 'new-stream'))
  draft.stream = ''
  draft.title = ''
  draft.description = ''
  error.value = ''
  notice.value = '填写应用名和流名称后保存新房间'
}

async function submitRoom() {
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const saved = await saveRoom(selection.app, selection.stream, {
      title: draft.title,
      description: draft.description,
      host: { name: draft.host.name, color: draft.host.color },
    })
    hydrateDraft(saved)
    await refreshRooms()
    notice.value = '直播间资料已保存'
  } catch (reason) {
    error.value = translateError(reason.message || String(reason))
  } finally {
    saving.value = false
  }
}

function hydrateDraft(room) {
  Object.assign(draft, room)
  Object.assign(draft.host, room.host)
}

function translateError(message) {
  if (/app must use/.test(message)) return '应用名需要使用字母、数字、点、下划线或连字符'
  if (/stream must use/.test(message)) return '流名称需要使用字母、数字、点、下划线或连字符'
  if (/title must use/.test(message)) return '直播标题需要填写，最多 80 个字符'
  if (/description must use/.test(message)) return '直播描述最多 240 个字符'
  if (/host name must use/.test(message)) return '主播名称需要填写，最多 32 个字符'
  return message
}
</script>

<template>
  <section class="admin-page">
      <header class="admin-topbar">
        <RouterLink to="/" class="admin-brand"><span class="admin-brand-mark"><RadioTower :size="20" aria-hidden="true" /></span><strong>{{ config.siteName }}</strong><span class="admin-brand-label">控制台</span></RouterLink>
        <nav class="admin-header-nav" aria-label="账户与页面导航">
          <RouterLink to="/"><House :size="16" aria-hidden="true" />大厅</RouterLink>
          <RouterLink to="/publish"><MonitorUp :size="16" aria-hidden="true" />开播</RouterLink>
          <AccountMenu class="admin-user-menu" />
        </nav>
      </header>
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <div class="admin-sidebar-label">工作空间</div>
        <nav aria-label="管理功能">
          <RouterLink v-for="item in sections" :key="item.id" :to="sectionLocation(item.id)" :class="{ active: activeSection.id === item.id }" :aria-current="activeSection.id === item.id ? 'page' : undefined">
            <component :is="item.icon" :size="18" aria-hidden="true" /><span>{{ item.label }}</span><span v-if="item.id === 'requests' && summary.pending" class="admin-nav-count">{{ summary.pending }}</span><ChevronRight v-else-if="activeSection.id === item.id" :size="14" class="admin-nav-chevron" aria-hidden="true" />
          </RouterLink>
        </nav>
        <div class="admin-sidebar-note"><ShieldCheck :size="20" aria-hidden="true" /><strong>管理员工作空间</strong><p>管理开播权限，让每场直播有序进行。</p></div>
        <RouterLink class="admin-sidebar-back" to="/">返回直播大厅<ArrowUpRight :size="15" aria-hidden="true" /></RouterLink>
      </aside>
      <div class="admin-main">
        <div class="admin-heading">
          <div><span class="admin-kicker">管理控制台 <ChevronRight :size="12" aria-hidden="true" /> {{ activeSection.label }}</span><h1>{{ activeSection.label }}</h1><p>{{ activeSection.description }}</p></div>
          <div v-if="activeSection.id === 'overview'" class="admin-update-status"><span />每 10 秒更新<span v-if="summary.updatedAt" class="admin-update-time">最近 {{ summary.updatedAt }}</span></div>
          <button v-if="activeSection.id === 'rooms'" type="button" class="admin-button admin-button-primary" @click="newRoom"><Plus :size="16" aria-hidden="true" />新建房间</button>
        </div>
        <div v-if="activeSection.id === 'overview'" class="admin-metrics">
          <RouterLink v-for="metric in metrics" :key="metric.id" :to="sectionLocation(metric.id)" class="admin-metric" :data-tone="metric.tone">
            <div><span>{{ metric.label }}</span><component :is="metric.icon" :size="18" aria-hidden="true" /></div><strong>{{ metric.value ?? '—' }}</strong><small>{{ metric.value === null ? '正在读取…' : metric.hint }}<ArrowUpRight v-if="metric.id !== 'overview'" :size="13" aria-hidden="true" /></small>
          </RouterLink>
        </div>
        <AdminModeration v-show="['overview', 'requests'].includes(activeSection.id)" :view="activeSection.id" @summary="Object.assign(summary, $event)" />
        <AdminUsers v-show="activeSection.id === 'users'" @summary="summary.users = $event" />
        <div v-if="activeSection.id === 'overview'" class="admin-shortcuts">
          <RouterLink :to="sectionLocation('requests')"><span class="admin-shortcut-icon"><ClipboardCheck :size="21" aria-hidden="true" /></span><div><strong>开播申请与授权</strong><p>审核新申请，设置长期或临时开播权限。</p></div><ArrowUpRight :size="18" aria-hidden="true" /></RouterLink>
          <RouterLink :to="sectionLocation('rooms')"><span class="admin-shortcut-icon"><Settings2 :size="21" aria-hidden="true" /></span><div><strong>完善直播间资料</strong><p>设置直播标题、简介和主播展示信息。</p></div><ArrowUpRight :size="18" aria-hidden="true" /></RouterLink>
        </div>
      <div v-show="activeSection.id === 'rooms'" class="admin-layout">
        <aside class="admin-room-rail" aria-label="直播间列表">
          <div class="admin-rail-head">
            <div><strong>已配置房间</strong><span>{{ rooms.length }} 个</span></div>
            <button type="button" title="新建房间" aria-label="新建房间" @click="newRoom"><Plus :size="17" /></button>
          </div>
          <div v-if="rooms.length" class="admin-room-list">
            <button v-for="room in rooms" :key="room.id" type="button" :class="{ active: room.id === selectedKey }" @click="selectRoom(room)">
              <span class="admin-list-avatar" :data-color="room.host.color">{{ room.host.avatar }}</span>
              <span><strong>{{ room.title }}</strong><small>{{ room.id }} · {{ room.host.name }}</small></span>
            </button>
          </div>
          <div v-else class="admin-empty-room"><House :size="24" aria-hidden="true" /><span>暂无已配置房间</span><small>新建房间后将显示在这里</small></div>
          <button class="admin-refresh-button" type="button" :disabled="loading" @click="refreshRooms"><RefreshCw :size="14" :class="{ spinning: loading }" />刷新列表</button>
        </aside>

        <form class="admin-editor" @submit.prevent="submitRoom">
          <header class="admin-editor-head">
            <div><span>ROOM PROFILE</span><h2>直播间资料</h2></div>
            <span class="admin-save-state" role="status" :class="{ success: notice === '直播间资料已保存' && !error }"><Check v-if="notice === '直播间资料已保存' && !error" :size="14" aria-hidden="true" />{{ error || notice || '编辑后保存' }}</span>
          </header>

          <div class="admin-key-fields">
            <label><span>应用名 <small>OBS / SRS app</small></span><input v-model.trim="selection.app" name="room-app" autocomplete="off" spellcheck="false" required></label>
            <label><span>流名称 <small>OBS / SRS stream</small></span><input v-model.trim="selection.stream" name="room-stream" autocomplete="off" spellcheck="false" required></label>
            <button type="button" :disabled="loading" @click="loadSelectedRoom">读取</button>
          </div>

          <div class="admin-divider"><span>观众会看到这些内容</span></div>

          <label class="admin-field"><span>直播标题 <small>{{ draft.title.length }} / 80</small></span><input v-model="draft.title" name="room-title" maxlength="80" autocomplete="off" placeholder="例如：今晚继续推《双人成行》…" required></label>
          <label class="admin-field"><span>直播描述 <small>{{ draft.description.length }} / 240</small></span><textarea v-model="draft.description" name="room-description" maxlength="240" rows="4" autocomplete="off" placeholder="写一点今晚的安排或房间约定…" /></label>

          <div class="admin-host-section">
            <div class="admin-host-preview">
              <span class="admin-host-avatar" :data-color="draft.host.color">{{ avatarLetter }}</span>
              <div><small>本房间主播</small><strong>{{ draft.host.name || '等待填写' }}</strong><span>{{ selectedKey }}</span></div>
            </div>
            <div class="admin-host-fields">
              <label class="admin-field"><span>主播显示名 <small>{{ draft.host.name.length }} / 32</small></span><input v-model="draft.host.name" name="host-name" maxlength="32" autocomplete="off" spellcheck="false" placeholder="例如：小明" required></label>
              <fieldset><legend>主播头像配色</legend><div><button v-for="color in roomColors" :key="color.id" type="button" :title="color.label" :aria-label="color.label" :aria-pressed="draft.host.color === color.id" :data-color="color.id" @click="draft.host.color = color.id" /></div></fieldset>
            </div>
          </div>

          <p v-if="error" class="admin-error" role="alert">{{ error }}</p>
          <footer class="admin-actions">
            <RouterLink :to="watchLocation">预览观看页</RouterLink>
            <button type="submit" :disabled="saving"><Save :size="16" />{{ saving ? '保存中…' : '保存直播间' }}</button>
          </footer>
        </form>
      </div>
      <footer class="admin-page-footer"><span>{{ config.siteName }} / 管理控制台</span><span>直播 · 连接 · 分享</span></footer>
      </div>
    </div>
  </section>
</template>
