import { reactive, readonly } from 'vue'

const config = reactive({
  siteName: 'WebRTC Live',
  srs: { directEip: '', ipv6Eip: '' },
})

export async function loadAppConfig() {
  try {
    const response = await fetch('/api/config', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    if (!response.ok) throw new Error(`配置接口返回 ${response.status}`)
    const value = await response.json()
    config.siteName = value.siteName || config.siteName
    Object.assign(config.srs, value.srs)
  } catch (error) {
    console.warn('读取站点配置失败', error)
  }
  document.title = config.siteName
}

export function useAppConfig() {
  return readonly(config)
}
