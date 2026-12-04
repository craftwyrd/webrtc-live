import { createRouter, createWebHistory } from 'vue-router'
import { loadAuth } from '@/composables/useAuth'
import { useAppConfig } from '@/composables/useAppConfig'

/**
 * meta.title   页面标题
 * meta.account 需要登录
 * meta.admin   需要管理员
 * meta.header  false 时不显示全局顶栏（页面自己渲染）
 */
const routes = [
  { path: '/', component: () => import('@/views/HomeView.vue'), meta: { title: '直播大厅' } },
  {
    path: '/watch',
    alias: ['/rtc/whep', '/rtc/whep/'],
    component: () => import('@/views/WatchView.vue'),
    meta: { title: '看直播', header: false },
  },
  { path: '/login', component: () => import('@/views/LoginView.vue'), meta: { title: '登录' } },
  {
    path: '/publish',
    alias: ['/rtc/whip', '/rtc/whip/'],
    component: () => import('@/views/PublishView.vue'),
    meta: { title: '我的直播间', account: true },
  },
  {
    path: '/admin',
    component: () => import('@/views/AdminView.vue'),
    meta: { title: '管理后台', account: true, admin: true },
  },
  { path: '/:pathMatch(.*)*', redirect: '/watch' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (to, from, saved) => saved || (to.path === from.path ? undefined : { top: 0 }),
})

router.beforeEach(async (to) => {
  if (!to.meta.account) return true
  const toLogin = { path: '/login', query: { next: to.fullPath } }
  try {
    const auth = await loadAuth(true)
    if (!auth.user) return toLogin
    if (to.meta.admin && auth.user.role !== 'admin') return '/publish'
    return true
  } catch {
    return toLogin
  }
})

router.afterEach((to) => {
  const { siteName } = useAppConfig()
  document.title = to.meta.title ? `${to.meta.title} · ${siteName}` : siteName
})

export default router
