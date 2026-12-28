<script setup>
import { computed, onMounted, reactive } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ClipboardCheck, House, Radio, Users } from '@lucide/vue'
import { fetchUsers } from '@/api/admin'
import { fetchRooms } from '@/api/rooms'
import UiTabs from '@/components/ui/UiTabs.vue'
import BroadcastsPanel from '@/features/admin/BroadcastsPanel.vue'
import MonitorPanel from '@/features/admin/MonitorPanel.vue'
import RequestsPanel from '@/features/admin/RequestsPanel.vue'
import RoomsPanel from '@/features/admin/RoomsPanel.vue'
import StreamsPanel from '@/features/admin/StreamsPanel.vue'
import UsersPanel from '@/features/admin/UsersPanel.vue'
import { useModeration } from '@/features/admin/useModeration'

const SECTIONS = ['overview', 'broadcasts', 'monitor', 'requests', 'users', 'rooms']

const route = useRoute()
const router = useRouter()
const moderation = useModeration()
const counts = reactive({ users: null, rooms: null })

const section = computed({
  get: () => (SECTIONS.includes(route.query.section) ? route.query.section : 'overview'),
  set: (value) => router.replace({ query: value === 'overview' ? {} : { section: value } }),
})

const tabs = computed(() => [
  { value: 'overview', label: '直播概览' },
  { value: 'broadcasts', label: '开播记录' },
  { value: 'monitor', label: '负载监控' },
  { value: 'requests', label: '推流审批', count: moderation.pendingCount.value || null },
  { value: 'users', label: '用户管理' },
  { value: 'rooms', label: '房间资料' },
])

const metrics = computed(() => [
  {
    id: 'overview',
    label: '正在直播',
    value: moderation.streamsError.value ? null : moderation.loaded.value ? moderation.streams.value.length : null,
    icon: Radio,
    tone: 't-pink',
  },
  {
    id: 'requests',
    label: '待审批',
    value: moderation.requestsError.value ? null : moderation.loaded.value ? moderation.pendingCount.value : null,
    icon: ClipboardCheck,
    tone: 't-butter',
  },
  { id: 'users', label: '注册用户', value: counts.users, icon: Users, tone: 't-sky' },
  { id: 'rooms', label: '已配置房间', value: counts.rooms, icon: House, tone: 't-lilac' },
])

onMounted(async () => {
  const [users, rooms] = await Promise.allSettled([fetchUsers(), fetchRooms()])
  if (users.status === 'fulfilled') counts.users = users.value.length
  if (rooms.status === 'fulfilled') counts.rooms = rooms.value.length
})
</script>

<template>
  <div class="mx-auto max-w-[1200px] px-4 pt-[34px] pb-14 sm:px-7">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="sticker-text text-[32px]">管理后台</h1>
        <p class="mt-1 text-sm text-muted">
          审批开播、管理账户和直播间，让每场直播都顺顺利利 <span class="kao">(๑•̀ㅂ•́)و✧</span>
        </p>
      </div>
    </header>

    <!-- 切换前可能要先确认，确认框关闭后焦点会回到点过的页签上，所以不能一得到焦点就切换 -->
    <UiTabs
      v-model="section"
      :options="tabs"
      label="管理功能"
      wrap
      list-class="mt-6 mb-5 flex-wrap"
      activation-mode="manual"
    >
      <template #overview>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:gap-4">
          <button
            v-for="metric in metrics"
            :key="metric.id"
            type="button"
            class="card flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5 text-left transition-transform hover:-translate-y-0.5"
            @click="section = metric.id"
          >
            <span :class="['grid size-12 flex-none place-items-center rounded-2xl', metric.tone]">
              <component :is="metric.icon" class="size-6" aria-hidden="true" />
            </span>
            <span>
              <span class="block text-xs text-muted">{{ metric.label }}</span>
              <strong class="font-display text-[28px] leading-tight text-pink-ink">{{ metric.value ?? '—' }}</strong>
            </span>
          </button>
        </div>
        <StreamsPanel class="mt-6" :moderation="moderation" />
      </template>

      <template #broadcasts>
        <BroadcastsPanel />
      </template>

      <template #monitor>
        <MonitorPanel />
      </template>

      <template #requests>
        <RequestsPanel :moderation="moderation" />
      </template>

      <template #users>
        <UsersPanel @count="counts.users = $event" />
      </template>

      <template #rooms>
        <RoomsPanel @count="counts.rooms = $event" />
      </template>
    </UiTabs>
  </div>
</template>
