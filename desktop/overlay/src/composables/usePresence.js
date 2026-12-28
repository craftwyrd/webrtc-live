import { computed, ref, shallowRef } from 'vue'
import TauriWebSocket from '@tauri-apps/plugin-websocket'
import { authHeaders, presenceUrl } from '@/lib/server'

const HISTORY_LIMIT = 300
// 服务端用 1008 拒绝没有观看权限的连接（私密房间、令牌被吊销）
const POLICY_VIOLATION = 1008
const CONNECT_TIMEOUT = 10000
const HEARTBEAT_INTERVAL = 15000

/**
 * 只读身份（observer）连接直播间：接收弹幕和在线名单，不会出现在观众列表里。
 * 浏览器 WebSocket 不能带 Authorization 头，所以走 Tauri 的 WebSocket 插件。
 */
export function usePresence() {
  const state = ref('idle')
  const detail = ref('未连接')
  const messages = shallowRef([])
  const users = shallowRef([])

  let socket = null
  let generation = 0
  let retryTimer = null
  let retryDelay = 1000
  let target = null
  let heartbeat = null
  const seen = new Set()

  function start(next) {
    stop()
    target = { ...next }
    open(generation)
  }

  async function open(current) {
    // 自动重连期间保留断线提示，避免每次重试都闪一下
    if (state.value !== 'error') {
      state.value = 'connecting'
      detail.value = '正在连接'
    }
    try {
      const connection = await connect()
      if (current !== generation) {
        connection.disconnect().catch(() => {})
        return
      }
      socket = connection
      state.value = 'connected'
      detail.value = '实时连接中'
      retryDelay = 1000
      const beat = startHeartbeat(current, connection)
      connection.addListener((message) => {
        if (connection !== socket) return
        beat()
        // 连接被直接掐断（服务重启、断网）时，插件发来的是一段错误文字，不是 Close 消息
        if (typeof message === 'string') closed(current)
        else if (message?.type === 'Text') receive(message.data)
        else if (message?.type === 'Close') closed(current, message.data)
      })
    } catch (error) {
      if (current !== generation) return
      const text = String(error?.message || error)
      fail(current, /401|403/.test(text) ? '没有观看权限，请在网页推流页重新导入' : '弹幕连不上服务器，正在重试')
    }
  }

  /** 插件的 connect 没有超时，服务重启期间可能一直等下去 */
  async function connect() {
    const pending = TauriWebSocket.connect(presenceUrl(target), {
      headers: authHeaders(target.token),
      maxMessageSize: 256 * 1024,
    })
    let timer
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('连接超时')), CONNECT_TIMEOUT)
    })
    try {
      return await Promise.race([pending, timeout])
    } catch (error) {
      // 超时后才连上的连接不再使用
      pending.then((connection) => connection.disconnect()).catch(() => {})
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * 断网、电脑休眠后连接可能已经失效却收不到任何通知，靠 Ping 发现。
   * 按"上次 Ping 之后有没有收到消息"判断，窗口隐藏时定时器变慢也不会误判。
   */
  function startHeartbeat(current, connection) {
    let alive = true
    const lost = () => {
      if (connection !== socket) return
      connection.disconnect().catch(() => {})
      closed(current)
    }
    clearInterval(heartbeat)
    heartbeat = setInterval(() => {
      if (!alive) {
        lost()
        return
      }
      alive = false
      connection.send({ type: 'Ping', data: [] }).catch(lost)
    }, HEARTBEAT_INTERVAL)
    return () => (alive = true)
  }

  function closed(current, frame) {
    socket = null
    clearInterval(heartbeat)
    if (frame?.code === POLICY_VIOLATION) fail(current, '没有观看权限，请在网页推流页重新导入', 15000)
    else fail(current, '弹幕连接中断，正在重连')
  }

  function fail(current, text, delay = retryDelay) {
    users.value = []
    state.value = 'error'
    detail.value = text
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => current === generation && open(current), delay)
    retryDelay = Math.min(retryDelay * 2, 10000)
  }

  function receive(raw) {
    let payload
    try {
      payload = JSON.parse(raw)
    } catch {
      return
    }
    if (payload.type === 'chat_history' && Array.isArray(payload.messages)) append(payload.messages)
    else if (payload.type === 'chat_message' && payload.message) append([payload.message])
    else if (payload.type === 'presence' && Array.isArray(payload.users)) {
      users.value = payload.users.filter((user) => user?.id && user?.name)
    }
  }

  function append(list) {
    const fresh = []
    for (const message of list) {
      // 重连时服务端会重发历史记录，按 id 去重
      if (!message?.id || seen.has(message.id)) continue
      seen.add(message.id)
      fresh.push({ ...message, receivedAt: Date.now() })
    }
    if (!fresh.length) return
    const next = messages.value.concat(fresh)
    messages.value = next.length > HISTORY_LIMIT ? next.slice(-HISTORY_LIMIT) : next
  }

  function clear() {
    messages.value = []
  }

  function stop() {
    generation += 1
    clearTimeout(retryTimer)
    clearInterval(heartbeat)
    socket?.disconnect().catch(() => {})
    socket = null
    users.value = []
    state.value = 'idle'
    detail.value = '未连接'
  }

  /** 换房间时清空弹幕和去重记录 */
  function reset() {
    stop()
    seen.clear()
    messages.value = []
  }

  return {
    state,
    detail,
    messages,
    users,
    connected: computed(() => state.value === 'connected'),
    start,
    stop,
    reset,
    clear,
  }
}
