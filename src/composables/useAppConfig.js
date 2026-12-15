import { reactive, readonly } from 'vue'
import { fetchAppConfig } from '@/api/media'

const config = reactive({
  siteName: 'WebRTC Live',
  srs: { directEip: '', ipv6Eip: '' },
  /** 服务端转码画质档位：[{ id, height, fps, bitrate }] */
  transcode: { enabled: false, tiers: [] },
})

export async function loadAppConfig() {
  try {
    const value = await fetchAppConfig()
    config.siteName = value.siteName || config.siteName
    Object.assign(config.srs, value.srs)
    if (value.transcode) Object.assign(config.transcode, value.transcode)
  } catch (error) {
    console.warn('读取站点配置失败', error)
  }
  document.title = config.siteName
}

export function useAppConfig() {
  return readonly(config)
}
