import { createRouter, createWebHistory } from 'vue-router'
import WatchView from './views/WatchView.vue'
import PublishView from './views/PublishView.vue'
import AdminView from './views/AdminView.vue'
import LoginView from './views/LoginView.vue'
import HomeView from './views/HomeView.vue'
import { loadAuth } from './composables/useAuth'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/watch', alias: ['/rtc/whep', '/rtc/whep/'], component: WatchView },
    { path: '/login', component: LoginView },
    { path: '/admin', component: AdminView, meta: { account: true, admin: true } },
    { path: '/publish', alias: ['/rtc/whip', '/rtc/whip/'], component: PublishView, meta: { account: true } },
    { path: '/:pathMatch(.*)*', redirect: '/watch' },
  ],
})

router.beforeEach(async (to) => {
  if (!to.meta.account) return
  try {
    const auth = await loadAuth(true)
    if (!auth.user) return { path: '/login', query: { next: to.fullPath } }
    if (to.meta.admin && auth.user.role !== 'admin') return '/publish'
  } catch { return { path: '/login', query: { next: to.fullPath } } }
})

export default router
