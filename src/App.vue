<script setup>
import { computed, onMounted } from 'vue'
import { RadioTower } from '@lucide/vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { useAppConfig } from './composables/useAppConfig'
import { loadAuth, useAuth } from './composables/useAuth'
import AccountMenu from './components/AccountMenu.vue'

const config = useAppConfig()
const route = useRoute()
const auth = useAuth()
const immersiveMode = computed(() => route.path === '/' || route.path === '/admin' || route.path === '/watch' || route.path.startsWith('/rtc/whep'))

onMounted(() => { loadAuth().catch(() => {}) })

</script>

<template>
  <div class="app-shell">
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <header v-if="!immersiveMode" class="topbar">
      <RouterLink to="/" class="brand" :aria-label="`${config.siteName} · 直播大厅`">
        <span class="brand-mark"><RadioTower :size="19" aria-hidden="true" /></span>
        <span>{{ config.siteName }}</span>
      </RouterLink>

      <div class="topbar-right">
        <nav class="topbar-links" aria-label="主导航">
          <RouterLink to="/">直播大厅</RouterLink>
          <RouterLink v-if="auth.user?.role === 'admin'" to="/admin">管理后台</RouterLink>
          <RouterLink v-if="!route.meta.account && auth.user" to="/publish">我的直播间</RouterLink>
        </nav>
        <div v-if="auth.user" class="topbar-account">
          <AccountMenu />
        </div>
      </div>
    </header>

    <main id="main-content" class="page-frame" :class="{ 'watch-page-frame': immersiveMode }">
      <RouterView />
    </main>
  </div>
</template>
