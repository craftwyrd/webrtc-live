import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { fetchActiveStreams, fetchAdminRequests, kickStream, reviewRequest } from '@/api/admin'

const REFRESH_INTERVAL = 10000

/** 推流申请与在线直播：两者一起刷新，每 10 秒同步一次 */
export function useModeration() {
  const requests = ref([])
  const streams = ref([])
  const requestsError = ref('')
  const streamsError = ref('')
  const loading = ref(false)
  const loaded = ref(false)
  const updatedAt = ref('')
  let timer = null

  const pendingCount = computed(() => requests.value.filter((item) => item.effectiveStatus === 'pending').length)

  async function refresh() {
    if (loading.value) return
    loading.value = true
    const [requestResult, streamResult] = await Promise.allSettled([fetchAdminRequests(), fetchActiveStreams()])
    if (requestResult.status === 'fulfilled') {
      requests.value = requestResult.value
      requestsError.value = ''
    } else {
      requestsError.value = requestResult.reason.message
    }
    if (streamResult.status === 'fulfilled') {
      streams.value = streamResult.value
      streamsError.value = ''
    } else {
      streams.value = []
      streamsError.value = streamResult.reason.message
    }
    updatedAt.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    loaded.value = true
    loading.value = false
  }

  async function review(id, decision) {
    try {
      await reviewRequest(id, decision)
    } finally {
      await refresh()
    }
  }

  async function kick(stream) {
    try {
      await kickStream(stream.app, stream.stream)
    } finally {
      await refresh()
    }
  }

  onMounted(() => {
    refresh()
    timer = window.setInterval(refresh, REFRESH_INTERVAL)
  })
  onBeforeUnmount(() => window.clearInterval(timer))

  return {
    requests,
    streams,
    requestsError,
    streamsError,
    loading,
    loaded,
    updatedAt,
    pendingCount,
    refresh,
    review,
    kick,
  }
}
