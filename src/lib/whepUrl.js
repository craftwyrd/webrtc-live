// WHEP 拉流地址：/rtc/v1/whep/?app=live&stream=xxx&eip=host:port&codec=h264

export const DEFAULT_WHEP_PATH = '/rtc/v1/whep/'

/**
 * @typedef {object} SourceConfig
 * @property {string} [rawUrl]   原始地址，作为路径与其他参数的基础
 * @property {string} [protocol] 'https:' | 'http:'，配合 host 使用
 * @property {string} [host]     为空表示当前站点
 * @property {string} [app]
 * @property {string} [stream]
 * @property {string} [eip]
 * @property {string} [codec]    '' 表示自动协商
 */

/** 按配置生成拉流地址；格式无效时返回空字符串 */
export function buildSourceUrl(config) {
  try {
    const raw = config.rawUrl?.trim() || DEFAULT_WHEP_PATH
    const url = new URL(raw, window.location.href)
    const host = config.host?.trim()
    const absolute = Boolean(host) || isAbsoluteUrl(raw)
    if (host) {
      const origin = new URL(`${config.protocol || window.location.protocol}//${host}`)
      url.protocol = origin.protocol
      url.hostname = origin.hostname
      url.port = origin.port
    }
    setQueryParameter(url, 'app', config.app?.trim())
    setQueryParameter(url, 'stream', config.stream?.trim())
    setQueryParameter(url, 'eip', config.eip?.trim())
    setQueryParameter(url, 'codec', config.codec)
    return formatSourceUrl(url, absolute)
  } catch {
    return ''
  }
}

/** 从地址中解析出配置，解析失败时抛出错误 */
export function parseSourceUrl(rawUrl) {
  const url = new URL(rawUrl, window.location.href)
  const absolute = isAbsoluteUrl(rawUrl)
  return {
    protocol: absolute ? url.protocol : window.location.protocol,
    host: absolute ? url.host : window.location.host,
    app: url.searchParams.get('app') || '',
    stream: url.searchParams.get('stream') || '',
    eip: url.searchParams.get('eip') || '',
    codec: url.searchParams.get('codec') ?? null,
  }
}

// eip 中的冒号和方括号保持原样，方便阅读，SRS 也能正确解析
function formatSourceUrl(url, absolute) {
  let output = absolute ? url.toString() : `${url.pathname}${url.search}${url.hash}`
  const endpoint = url.searchParams.get('eip')
  if (endpoint) output = output.replace(`eip=${encodeURIComponent(endpoint)}`, `eip=${endpoint}`)
  return output
}

export function isAbsoluteUrl(value) {
  return /^[a-z][a-z\d+.-]*:\/\//i.test(value) || value.startsWith('//')
}

/** host 为空或与当前站点相同 */
export function isCurrentSiteHost(value) {
  const host = value?.trim().toLowerCase()
  return !host || host === window.location.host.toLowerCase()
}

function setQueryParameter(url, name, value) {
  if (value) url.searchParams.set(name, value)
  else url.searchParams.delete(name)
}

const SEGMENT_PATTERN = /^[A-Za-z0-9._-]{1,64}$/

/** 读取路由 query 中的 app / stream，不合法时使用默认值 */
export function routeSegment(value, fallback) {
  const normalized = Array.isArray(value) ? value[0] : value
  return typeof normalized === 'string' && SEGMENT_PATTERN.test(normalized) ? normalized : fallback
}

export const CODEC_OPTIONS = Object.freeze([
  { value: 'h264', label: 'H.264' },
  { value: 'hevc', label: 'HEVC / H.265' },
  { value: '', label: '自动协商' },
])

export function codecLabel(codec) {
  return CODEC_OPTIONS.find((option) => option.value === codec)?.label || '自动协商'
}
