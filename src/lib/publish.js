// 开播页用到的常量与纯函数

export const WHIP_PATH = '/rtc/v1/whip/'

/** app / stream 命名规则，与服务端一致 */
export const SEGMENT_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/

export const QUALITY_PRESETS = Object.freeze([
  { id: '720p30', title: '流畅 720p', detail: '30 帧', width: 1280, height: 720, fps: 30, bitrate: 2500 },
  { id: '1080p30', title: '高清 1080p', detail: '30 帧', width: 1920, height: 1080, fps: 30, bitrate: 4000 },
  { id: '1080p60', title: '高清 1080p', detail: '60 帧 · 推荐', width: 1920, height: 1080, fps: 60, bitrate: 6000 },
])
export const DEFAULT_PRESET = '1080p60'

export const PUBLISH_LINES = Object.freeze({
  default: '默认线路',
  ipv6: 'IPv6 直连',
  custom: '自定义媒体地址',
})

/** 生成本站 WHIP 推流地址；eip 中的冒号保持原样 */
export function buildWhipUrl({ app, stream, eip, codec }, absolute = false) {
  const url = new URL(WHIP_PATH, window.location.origin)
  for (const [name, value] of Object.entries({ app, stream, eip, codec })) {
    if (value) url.searchParams.set(name, value)
  }
  let output = absolute ? url.toString() : `${url.pathname}${url.search}`
  if (eip) output = output.replace(`eip=${encodeURIComponent(eip)}`, `eip=${eip}`)
  return output
}

export function formatBitrate(kbps) {
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(kbps % 1000 ? 1 : 0)} Mb/s` : `${kbps} kb/s`
}
