import { computed, readonly, ref } from 'vue'
import { fetchSrsMapping } from '@/api/media'
import { isValidEip } from '@/lib/eip'

const mapping = ref(null)
const loading = ref(false)
const error = ref('')

async function refresh() {
  loading.value = true
  error.value = ''
  try {
    const value = await fetchSrsMapping()
    const endpoint = value.eip || `${value.ip}:${Number(value.port)}`
    if (!isValidEip(endpoint)) throw new Error('映射接口返回了无效地址')
    mapping.value = { ...value, port: Number(value.port), eip: endpoint }
    return mapping.value
  } catch (reason) {
    error.value = reason.message || String(reason)
    throw reason
  } finally {
    loading.value = false
  }
}

/** URL 没有 eip 参数时，补上当前 NATMap 映射的公网地址 */
async function withCurrentEip(input) {
  const url = new URL(input, window.location.href)
  const endpoint = url.searchParams.get('eip')
  if (endpoint) {
    if (!isValidEip(endpoint)) throw new Error('eip 必须是有效的 IP 或域名:端口')
    return url.toString()
  }
  const current = await refresh()
  url.searchParams.set('eip', current.eip)
  return url.toString()
}

export function useNatMap() {
  return {
    mapping: readonly(mapping),
    loading: readonly(loading),
    error: readonly(error),
    endpoint: computed(() => mapping.value?.eip || ''),
    refresh,
    withCurrentEip,
  }
}
