import { request } from './http'

/** 站点配置：{ siteName, srs: { directEip, ipv6Eip } } */
export function fetchAppConfig() {
  return request('/api/config', { timeout: 5000, fallback: '读取站点配置失败' })
}

/** SRS 的 NATMap 公网映射：{ ip, port, eip? } */
export function fetchSrsMapping() {
  return request('/rtc/srs-natmap.json', { fallback: '映射接口异常' })
}

/** 观众也能调用，不依赖登录会话 */
export function fetchVoiceToken({ app, stream, identity, name }, signal) {
  return request('/api/voice/token', {
    method: 'POST',
    session: false,
    signal,
    body: { app, stream, identity, name },
    fallback: '语音服务异常',
  })
}

export function uploadChatImage(blob, filename) {
  const form = new FormData()
  form.append('image', blob, filename)
  return request('/api/chat/images', { method: 'POST', session: false, body: form, fallback: '图片上传失败' })
}
