import { onScopeDispose, ref, watch } from 'vue'
import { formatClock } from '@/lib/format'
import { uniqueId } from '@/lib/ids'
import { reconnectDelay } from '@/lib/reconnect'

const MESSAGE_LIMIT = 200

/**
 * 开播页看到的弹幕和在线人数：以 observer 身份连接 /ws/presence，只接收，不计入在线名单
 * @param {import('vue').Ref<string>} roomId 例如 live/xiaoyu
 */
export function useRoomFeed(roomId) {
  const viewers = ref(0)
  const messages = ref([])
  const connected = ref(false)
  let socket = null
  let timer = null
  let attempts = 0

  function connect() {
    const [app, stream] = roomId.value.split('/')
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const query = new URLSearchParams({ app, stream, role: 'observer', connectionId: uniqueId('publish') })
    const current = new WebSocket(`${protocol}//${window.location.host}/ws/presence?${query}`)
    socket = current
    current.addEventListener('message', (event) => {
      if (current !== socket) return
      // 没有权限时服务器是先接通再断开，收到消息才算连上，否则会每秒重试一次
      connected.value = true
      attempts = 0
      try {
        receive(JSON.parse(event.data))
      } catch {
        // 忽略格式错误的消息
      }
    })
    current.addEventListener('close', () => {
      if (current !== socket) return
      connected.value = false
      timer = window.setTimeout(connect, reconnectDelay(attempts++))
    })
  }

  function receive(message) {
    if (message.type === 'presence') viewers.value = message.users.length
    else if (message.type === 'chat_history') append(message.messages)
    else if (message.type === 'chat_message') append([message.message])
  }

  /** 重连后服务器会把最近的聊天再发一遍，只补上没有的 */
  function append(incoming) {
    const known = new Set(messages.value.map((message) => message.id))
    const fresh = incoming.filter((message) => !known.has(message.id))
    messages.value = [
      ...messages.value,
      ...fresh.map((message) => ({ ...message, time: formatClock(message.sentAt) })),
    ].slice(-MESSAGE_LIMIT)
  }

  function disconnect() {
    window.clearTimeout(timer)
    const current = socket
    socket = null
    current?.close()
    connected.value = false
  }

  watch(
    roomId,
    () => {
      disconnect()
      viewers.value = 0
      messages.value = []
      attempts = 0
      if (roomId.value) connect()
    },
    { immediate: true },
  )
  onScopeDispose(disconnect)

  return { viewers, messages, connected }
}
