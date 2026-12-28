import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { applyForPublish, fetchPublishRequests } from '@/api/publish'
import { loadAuth } from '@/composables/useAuth'
import { backCloseSettled } from '@/composables/useBackClose'

const REFRESH_INTERVAL = 10000

/**
 * 主播自己的直播间申请与授权，每 10 秒刷新一次
 *
 * grant: { id, app, stream, roomId, status, effectiveStatus, mode, expiresAt, reason, note, revision }
 * effectiveStatus: pending · approved · rejected · suspended · expired
 * @param {object} options
 * @param {() => void} options.beforeLogin 登录已失效、跳去登录页之前调用
 */
export function usePublishGrants({ beforeLogin }) {
  const router = useRouter()
  const grants = ref([])
  const loaded = ref(false)
  const error = ref('')
  const submitting = ref(false)
  let timer = null
  let pending = null

  const approved = computed(() => grants.value.filter((grant) => grant.effectiveStatus === 'approved'))
  const hasOpenRequest = computed(() =>
    grants.value.some((grant) => ['pending', 'approved'].includes(grant.effectiveStatus)),
  )
  /** 最近的一条申请（服务端按创建顺序返回），用于展示审核状态 */
  const latest = computed(() => grants.value.at(-1) || null)

  function refresh() {
    pending ||= load().finally(() => {
      pending = null
    })
    return pending
  }

  async function load() {
    try {
      const auth = await loadAuth(true)
      if (!auth.user) {
        beforeLogin()
        grants.value = []
        // 正在看的弹幕大图会跟着关掉，先等它退掉自己的历史记录
        await backCloseSettled()
        await router.replace({ path: '/login', query: { next: '/publish' } })
        return
      }
      grants.value = await fetchPublishRequests()
      loaded.value = true
      error.value = ''
    } catch (reason) {
      error.value = reason.message
    }
  }

  async function apply(reason) {
    if (submitting.value) return
    submitting.value = true
    try {
      await applyForPublish(reason)
      await pending // 等之前的轮询结束，再读取新提交的申请
      await refresh()
    } finally {
      submitting.value = false
    }
  }

  onMounted(() => {
    refresh()
    timer = window.setInterval(refresh, REFRESH_INTERVAL)
  })
  onBeforeUnmount(() => window.clearInterval(timer))

  return { grants, approved, latest, loaded, error, submitting, hasOpenRequest, refresh, apply }
}
