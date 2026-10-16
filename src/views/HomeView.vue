<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowUpRight, LockKeyhole, Radio, RefreshCw, Search } from '@lucide/vue'
import { useAppConfig } from '../composables/useAppConfig'
import { loadAuth, useAuth } from '../composables/useAuth'
import { fetchDirectory } from '../composables/useRoomDirectory'
import '../directory.css'

const config = useAppConfig()
const auth = useAuth()
const rooms = ref([])
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const liveStatusAvailable = ref(false)
const search = ref('')
const onlyLive = ref(false)
const onlineCount = computed(() => liveStatusAvailable.value ? rooms.value.filter((room) => room.live).length : '—')
const visibleRooms = computed(() => {
  const query = search.value.trim().toLowerCase()
  return rooms.value.filter((room) => (!onlyLive.value || (liveStatusAvailable.value && room.live))
    && (!query || `${room.title} ${room.description} ${room.host.name} ${room.id}`.toLowerCase().includes(query)))
})
let timer

async function refresh() {
  if (loading.value) return
  loading.value = true
  try {
    const directory = await fetchDirectory()
    rooms.value = directory.rooms
    liveStatusAvailable.value = directory.liveStatusAvailable
    loaded.value = true
    error.value = ''
  } catch (reason) {
    error.value = reason.message
    liveStatusAvailable.value = false
  } finally { loading.value = false }
}

onMounted(() => { refresh(); loadAuth().catch(() => {}); timer = window.setInterval(refresh, 15000) })
onUnmounted(() => window.clearInterval(timer))
</script>

<template>
  <section class="directory-page">
    <div class="directory-shell">
      <header class="directory-topbar">
        <RouterLink to="/" class="directory-brand"><span><Radio :size="22" /></span>{{ config.siteName }}</RouterLink>
        <nav aria-label="主导航"><RouterLink v-if="!auth.user" :to="{ path: '/login', query: { next: '/' } }">登录 / 注册</RouterLink><RouterLink v-if="auth.user?.role === 'admin'" to="/admin">管理后台</RouterLink><RouterLink class="directory-publish" to="/publish">{{ auth.user ? '我的直播间' : '我要开播' }} <ArrowUpRight :size="16" /></RouterLink></nav>
      </header>
      <header class="directory-hero">
        <div><span class="directory-kicker">LIVE, TOGETHER</span><h1>总有一间，<br>值得一起看。</h1><p>发现正在发生的精彩，也为熟悉的主播留一个位置。<br>选择直播间，即可进入观看。</p></div>
        <div class="directory-counter"><span class="directory-counter-dot" /><strong>{{ onlineCount }}</strong><span>个房间正在直播</span><small>公开房间无需登录，随时入座</small></div>
      </header>
      <div class="directory-tools">
        <div class="directory-tabs" aria-label="筛选直播间"><button type="button" :aria-pressed="!onlyLive" @click="onlyLive = false">全部房间 <span>{{ rooms.length }}</span></button><button type="button" :aria-pressed="onlyLive" @click="onlyLive = true">正在直播</button></div>
        <label class="directory-search"><Search :size="16" /><input v-model="search" type="search" aria-label="搜索直播间或主播" placeholder="找一个房间，或一位主播…"></label>
        <button class="directory-refresh" type="button" :disabled="loading" aria-label="刷新直播间" @click="refresh"><RefreshCw :size="17" :class="{ spinning: loading }" /></button>
      </div>
      <p v-if="error" class="directory-warning" role="alert">{{ error }} <button type="button" @click="refresh">重试</button></p>
      <p v-else-if="loaded && !liveStatusAvailable" class="directory-warning" role="status">暂时无法获取直播状态，固定房间仍可浏览。</p>
      <div v-if="visibleRooms.length" class="directory-grid">
        <RouterLink v-for="room in visibleRooms" :key="room.id" class="directory-room" :to="{ path: '/watch', query: { app: room.app, stream: room.stream } }">
          <div class="directory-room-cover" :data-color="room.host.color"><span class="directory-room-monogram" aria-hidden="true">{{ room.host.avatar }}</span><span class="directory-status" :class="{ live: liveStatusAvailable && room.live }"><i />{{ !liveStatusAvailable ? '状态未知' : room.live ? '正在直播' : '暂未开播' }}</span><span v-if="room.visibility === 'private'" class="directory-private"><LockKeyhole :size="12" aria-hidden="true" />私密</span><span class="directory-room-type">{{ room.permanent ? '常驻直播间' : '本场直播' }}</span><ArrowUpRight class="directory-room-arrow" :size="23" /></div>
          <div class="directory-room-info"><h2>{{ room.title }}</h2><p>{{ room.description || '主播还没有填写简介。' }}</p><footer><span>{{ room.host.name }}</span><span>{{ liveStatusAvailable && room.live ? `${room.viewers} 人观看` : '进入房间 →' }}</span></footer></div>
        </RouterLink>
      </div>
      <div v-else class="directory-empty"><Radio :size="32" /><h2>{{ loading && !loaded ? '正在寻找直播间…' : search ? '没有找到匹配的房间' : onlyLive ? liveStatusAvailable ? '此刻没有正在进行的直播' : '直播状态暂不可用' : '第一间直播，等待开场' }}</h2><p>{{ search ? '试试其他名称，或清空搜索条件。' : '长期授权的主播拥有固定房间，临时直播开播后会出现在这里。' }}</p><RouterLink v-if="!search && !onlyLive" to="/publish">申请自己的直播间 <ArrowUpRight :size="15" /></RouterLink></div>
      <footer class="directory-footer"><span>{{ config.siteName }}</span><span>每 15 秒更新 · 房间名称可变，熟悉的地址不变</span></footer>
    </div>
  </section>
</template>
