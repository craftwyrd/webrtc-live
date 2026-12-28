import { ref, watchEffect } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { fetchAppConfig } from '@/api/media'
import { loadAuth } from '@/composables/useAuth'
import { useAppConfig } from '@/composables/useAppConfig'
import { watchNavigation } from '@/composables/useBackClose'
import { useToast } from '@/composables/useToast'

const RELOAD_STORAGE_KEY = 'craftwyrd-live.reloaded-at'
const RELOAD_COOLDOWN = 60000

const config = useAppConfig()
const { toast } = useToast()

/** 刚打开网站、第一个页面就没加载出来的原因，由 App 显示 */
export const startError = ref('')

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
  {
    path: '/:pathMatch(.*)*',
    redirect: () => {
      toast('没有找到这个页面，先来直播大厅看看吧')
      return '/'
    },
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (to, from, saved) => saved || (to.path === from.path ? undefined : { top: 0 }),
})

watchNavigation(router)
router.beforeEach(async (to, from) => {
  // 关掉图片预览会退一条地址相同的历史记录，也走到这里。不能再查登录：查失败时会多退一页，正在直播就断了
  if (!to.meta.account || to.fullPath === from.fullPath) return true
  try {
    const auth = await loadAuth(true)
    if (!auth.user) return { path: '/login', query: { next: to.fullPath } }
    if (to.meta.admin && auth.user.role !== 'admin') return '/publish'
    return true
  } catch (reason) {
    // 连不上服务器不等于没有登录，不能送去登录页
    reportFailure(reason.message, from)
    return false
  }
})

// 站点配置可能比页面晚到，站名变化时标题也要跟着更新
watchEffect(() => {
  const { title } = router.currentRoute.value.meta
  document.title = title ? `${title} · ${config.siteName}` : config.siteName
})

/* ── 发新版后，旧页面要加载的文件已经不在服务器上：直接打开目标地址，换成新版页面 ── */
let missingFile = null
window.addEventListener('vite:preloadError', (event) => {
  missingFile = event.payload
})

router.onError(async (error, to, from) => {
  if (error !== missingFile) {
    console.error(error)
    return
  }
  try {
    // 断网时也会加载失败，这时刷新只会看到浏览器的错误页
    await fetchAppConfig()
  } catch (reason) {
    reportFailure(reason.message, from)
    return
  }
  if (!claimReload()) reportFailure('页面加载失败，请稍后刷新再试', from)
  else if (from.matched.length) window.location.assign(to.fullPath)
  else window.location.reload()
})

/** 一分钟内只自动刷新一次，避免服务器上的文件不完整时反复刷新 */
function claimReload() {
  try {
    if (Date.now() - Number(window.sessionStorage.getItem(RELOAD_STORAGE_KEY)) < RELOAD_COOLDOWN) return false
    window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(Date.now()))
    return true
  } catch {
    // 存储被禁用时记不住刷新过没有，交给用户自己刷新
    return false
  }
}

/** 站内跳转失败时留在原来的页面；刚打开网站时没有原来的页面，由 App 显示原因 */
function reportFailure(message, from) {
  if (from.matched.length) toast.error(message)
  else startError.value = message
}

export default router
