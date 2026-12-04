// 统一的 JSON 请求封装：错误转为 ApiError，非 GET 请求自动带上 CSRF 令牌

const hooks = {
  /** 发起需要登录态的请求前调用，用于确保已读取会话 */
  prepare: null,
  /** 返回当前会话的 CSRF 令牌 */
  csrf: () => '',
  /** 需要登录态的请求返回 401 时调用 */
  unauthorized: null,
}

export function configureHttp(next) {
  Object.assign(hooks, next)
}

export class ApiError extends Error {
  constructor(message, status = 0, body = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

/**
 * @param {string} url
 * @param {object} [options]
 * @param {string} [options.method]
 * @param {unknown} [options.body] 普通对象按 JSON 发送，FormData 原样发送
 * @param {AbortSignal} [options.signal]
 * @param {number} [options.timeout] 毫秒
 * @param {boolean} [options.session] 是否依赖登录会话（默认：非 GET 请求为 true）
 * @param {string} [options.fallback] 服务端没有返回错误信息时的提示
 */
export async function request(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const readOnly = method === 'GET' || method === 'HEAD'
  const session = options.session ?? !readOnly
  if (session) await hooks.prepare?.()

  const headers = { Accept: 'application/json', ...options.headers }
  let body
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  const csrf = hooks.csrf()
  if (!readOnly && csrf) headers['X-CSRF-Token'] = csrf

  let response
  try {
    response = await fetch(url, {
      method,
      body,
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
      keepalive: options.keepalive,
      signal: combineSignals(options.signal, options.timeout),
    })
  } catch (reason) {
    if (reason?.name === 'AbortError' && options.signal?.aborted) throw reason
    if (reason?.name === 'TimeoutError' || reason?.name === 'AbortError') {
      throw new ApiError('请求超时，请检查网络后重试')
    }
    throw new ApiError('网络连接失败，请检查网络后重试')
  }

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && session) hooks.unauthorized?.()
    const fallback = options.fallback || '请求失败'
    throw new ApiError(payload.error || `${fallback}（${response.status}）`, response.status, payload)
  }
  return payload
}

function combineSignals(signal, timeout) {
  const signals = []
  if (signal) signals.push(signal)
  if (timeout) signals.push(AbortSignal.timeout(timeout))
  if (signals.length === 0) return undefined
  if (signals.length === 1) return signals[0]
  return AbortSignal.any(signals)
}

/** 拼接路径片段，逐段编码 */
export function path(...segments) {
  return segments.map((segment) => encodeURIComponent(String(segment ?? '').trim())).join('/')
}
