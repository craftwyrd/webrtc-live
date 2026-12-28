import { reactive, readonly } from 'vue'
import { fetchAppConfig } from '@/api/media'

const config = reactive({
  siteName: 'WebRTC Live',
  /** 桌面弹幕助手下载地址 */
  overlayDownloadUrl: '',
  srs: { directEip: '', ipv6Eip: '' },
  /** 服务端转码画质档位：[{ id, height, fps, bitrate }] */
  transcode: { enabled: false, tiers: [] },
})

let pending = null

/** 读取站点配置，失败时沿用默认值；重复调用等的是同一次请求 */
export function loadAppConfig() {
  pending ??= readConfig()
  return pending
}

async function readConfig() {
  try {
    const value = await fetchAppConfig()
    config.siteName = value.siteName || config.siteName
    config.overlayDownloadUrl = value.overlayDownloadUrl || ''
    Object.assign(config.srs, value.srs)
    if (value.transcode) Object.assign(config.transcode, value.transcode)
  } catch (error) {
    console.warn('读取站点配置失败', error)
  }
}

export function useAppConfig() {
  return readonly(config)
}
