import { reactive, readonly } from 'vue'
import { fetchAppConfig } from '@/api/media'

const config = reactive({
  siteName: 'WebRTC Live',
  srs: { directEip: '', ipv6Eip: '' },
})

export async function loadAppConfig() {
  try {
    const value = await fetchAppConfig()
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
