// 通过 OBS 内置的 obs-websocket（v5 协议，OBS 28+）把 WHIP 推流设置写进本机 OBS。
// 协议说明：https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md

export const DEFAULT_OBS_PORT = 4455
const CONNECT_TIMEOUT = 8000
const REQUEST_TIMEOUT = 8000
// WHIP 推流服务从 OBS 30 开始提供
const MIN_OBS_MAJOR = 30

const OP = { hello: 0, identify: 1, identified: 2, request: 6, response: 7 }
const CLOSE_AUTH_FAILED = 4009

/**
 * 写入 WHIP 服务器地址和 Bearer 令牌。
 * @param {{ port?: number, password?: string, server: string, token: string }} options
 * @returns {Promise<{ obsVersion: string }>}
 */
export async function configureObsWhip({ port = DEFAULT_OBS_PORT, password = '', server, token }) {
  const client = await connect(port, password)
  try {
    const { obsVersion } = await client.call('GetVersion')
    if (Number.parseInt(obsVersion, 10) < MIN_OBS_MAJOR) {
      throw new Error(`当前 OBS 版本是 ${obsVersion}，WHIP 推流需要 OBS ${MIN_OBS_MAJOR} 或更新版本`)
    }
    const status = await client.call('GetStreamStatus')
    if (status.outputActive) throw new Error('OBS 正在推流，请先在 OBS 里停止直播再写入')
    await client.call('SetStreamServiceSettings', {
      streamServiceType: 'whip_custom',
      streamServiceSettings: { server, bearer_token: token },
    })
    return { obsVersion }
  } finally {
    client.close()
  }
}

function connect(port, password) {
  return new Promise((resolve, reject) => {
    let socket
    try {
      socket = new WebSocket(`ws://127.0.0.1:${port}`, 'obswebsocket.json')
    } catch {
      reject(new Error('端口无效，请检查 OBS WebSocket 服务器设置'))
      return
    }
    const pending = new Map()
    let identified = false
    let nextId = 1
    const timer = window.setTimeout(() => fail(unreachable()), CONNECT_TIMEOUT)

    function fail(error) {
      window.clearTimeout(timer)
      for (const request of pending.values()) request.reject(error)
      pending.clear()
      if (socket.readyState <= WebSocket.OPEN) socket.close()
      reject(error)
    }

    const client = {
      call(requestType, requestData) {
        return new Promise((resolveCall, rejectCall) => {
          const requestId = String(nextId++)
          const callTimer = window.setTimeout(() => {
            pending.delete(requestId)
            rejectCall(new Error('OBS 没有响应，请稍后再试'))
          }, REQUEST_TIMEOUT)
          pending.set(requestId, {
            resolve: (value) => {
              window.clearTimeout(callTimer)
              resolveCall(value)
            },
            reject: (error) => {
              window.clearTimeout(callTimer)
              rejectCall(error)
            },
          })
          socket.send(JSON.stringify({ op: OP.request, d: { requestType, requestId, requestData } }))
        })
      },
      close() {
        socket.close()
      },
    }

    socket.addEventListener('message', async (event) => {
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (message.op === OP.hello) {
        const auth = message.d?.authentication
        if (auth && !password) {
          fail(new Error('OBS 开启了身份验证，请填写 WebSocket 连接密码'))
          return
        }
        const identify = { rpcVersion: 1 }
        // 订阅掩码 0：只发请求，不接收 OBS 事件
        identify.eventSubscriptions = 0
        if (auth) identify.authentication = await authenticate(password, auth.salt, auth.challenge)
        socket.send(JSON.stringify({ op: OP.identify, d: identify }))
      } else if (message.op === OP.identified) {
        identified = true
        window.clearTimeout(timer)
        resolve(client)
      } else if (message.op === OP.response) {
        const { requestId, requestStatus, responseData } = message.d || {}
        const request = pending.get(requestId)
        if (!request) return
        pending.delete(requestId)
        if (requestStatus?.result) request.resolve(responseData || {})
        else request.reject(new Error(`OBS 拒绝了请求：${requestStatus?.comment || requestStatus?.code || '未知原因'}`))
      }
    })

    socket.addEventListener('close', (event) => {
      if (event.code === CLOSE_AUTH_FAILED) fail(new Error('OBS WebSocket 密码不正确'))
      else if (!identified) fail(unreachable())
      else {
        for (const request of pending.values()) request.reject(new Error('与 OBS 的连接已断开'))
        pending.clear()
      }
    })
  })
}

function unreachable() {
  return new Error(
    '连不上 OBS：请确认 OBS 已打开，并在「工具 → WebSocket 服务器设置」里勾选了「开启 WebSocket 服务器」，端口与这里一致；浏览器询问是否允许访问本地网络时请选择允许',
  )
}

/** base64(sha256(base64(sha256(password + salt)) + challenge)) */
async function authenticate(password, salt, challenge) {
  const secret = await sha256Base64(password + salt)
  return sha256Base64(secret + challenge)
}

async function sha256Base64(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
}
