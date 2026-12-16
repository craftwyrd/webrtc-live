// 通过 OBS 内置的 obs-websocket（v5 协议，OBS 28+）把 WHIP 推流设置写进本机 OBS。
// 协议说明：https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md

export const DEFAULT_OBS_PORT = 4455
const CONNECT_TIMEOUT = 8000
const REQUEST_TIMEOUT = 8000
// WHIP 推流服务从 OBS 30 开始提供
const MIN_OBS_MAJOR = 30

const OP = { hello: 0, identify: 1, identified: 2, request: 6, response: 7 }
const CLOSE_AUTH_FAILED = 4009

/** 一键写入画质：分辨率档位（'canvas' 表示跟随 OBS 画布，最高 4K） */
export const OBS_RESOLUTIONS = Object.freeze([
  { value: 'canvas', label: '跟随画布（推荐）' },
  { value: 1080, label: '1080p' },
  { value: 1440, label: '1440p（2K）' },
  { value: 2160, label: '2160p（4K）' },
])
export const OBS_FRAME_RATES = Object.freeze([60, 30])
const MAX_OUTPUT_HEIGHT = 2160

// 16:9 下的推荐码率（kbps）：[H.264, HEVC]，HEVC 同画质约省 30%
const BITRATES = {
  1080: { 30: [4500, 3000], 60: [6000, 4500] },
  1440: { 30: [6500, 4500], 60: [9000, 6500] },
  2160: { 30: [13000, 9000], 60: [18000, 13000] },
}

/** 按实际输出尺寸推荐码率：取不高于输出高度的档位，再按像素数折算宽屏 / 非 16:9 画面 */
export function recommendBitrate({ width, height, fps, codec }) {
  const tier = height >= 2160 ? 2160 : height >= 1440 ? 1440 : 1080
  const base = BITRATES[tier][fps >= 50 ? 60 : 30][codec === 'hevc' ? 1 : 0]
  const scale = (width * height) / ((tier * 16) / 9) / tier
  return Math.max(1500, Math.round((base * scale) / 500) * 500)
}

/**
 * 写入 WHIP 服务器地址和 Bearer 令牌；可选顺带写入输出分辨率 / 帧率、视频码率。
 * 推流地址里的编码参数以 OBS 当前视频编码器为准，避免 SRS 按错误的编码协商。
 * @param {{ port?: number, password?: string, codec: string, serverFor: (codec: string) => string, token: string,
 *   quality?: { video?: { resolution: 'canvas' | number, fps: number }, bitrate?: boolean } }} options
 * @returns {Promise<{ obsVersion: string, codec: string, encoder: { mode: string, id: string } | null,
 *   quality?: QualityResult, qualityError?: string }>}
 */
export async function configureObsWhip({ port = DEFAULT_OBS_PORT, password = '', codec, serverFor, token, quality }) {
  const client = await connect(port, password)
  try {
    const { obsVersion } = await client.call('GetVersion')
    if (Number.parseInt(obsVersion, 10) < MIN_OBS_MAJOR) {
      throw new Error(`当前 OBS 版本是 ${obsVersion}，WHIP 推流需要 OBS ${MIN_OBS_MAJOR} 或更新版本`)
    }
    const status = await client.call('GetStreamStatus')
    if (status.outputActive) throw new Error('OBS 正在推流，请先在 OBS 里停止直播再写入')
    const encoder = await readEncoder(client).catch(() => null)
    if (encoder?.codec === 'av1') {
      throw new Error('OBS 当前用的是 AV1 编码器，这里只支持 H.264 / HEVC，请先在 OBS「设置 → 输出」里换一个编码器')
    }
    const finalCodec = encoder?.codec || codec
    await client.call('SetStreamServiceSettings', {
      streamServiceType: 'whip_custom',
      streamServiceSettings: { server: serverFor(finalCodec), bearer_token: token },
    })
    const result = { obsVersion, codec: finalCodec, encoder: encoder && { mode: encoder.mode, id: encoder.id } }
    if (!quality?.video && !quality?.bitrate) return result
    // 地址已写好，画质写入失败时单独报告，不影响开播
    try {
      return { ...result, quality: await applyQuality(client, { ...quality, codec: finalCodec, mode: encoder?.mode }) }
    } catch (reason) {
      return { ...result, qualityError: reason.message }
    }
  } finally {
    client.close()
  }
}

async function profileValue(client, parameterCategory, parameterName) {
  const result = await client.call('GetProfileParameter', { parameterCategory, parameterName })
  return result.parameterValue || result.defaultParameterValue || ''
}

/**
 * 读取 OBS 当前直播用的视频编码器，判断编码格式。
 * 简单模式如 x264 / nvenc / nvenc_hevc / qsv_hevc / amd_hevc / apple_hevc；
 * 高级模式如 obs_x264 / jim_hevc_nvenc / obs_nvenc_hevc_tex / h265_texture_amf / obs_qsv11_hevc。
 */
async function readEncoder(client) {
  const mode = (await profileValue(client, 'Output', 'Mode')) || 'Simple'
  const id =
    mode === 'Advanced'
      ? await profileValue(client, 'AdvOut', 'Encoder')
      : await profileValue(client, 'SimpleOutput', 'StreamEncoder')
  if (!id) return null
  const name = id.toLowerCase()
  const codec = /av1/.test(name) ? 'av1' : /hevc|h265|265/.test(name) ? 'hevc' : 'h264'
  return { mode, id, codec }
}

/**
 * @typedef {{ width: number, height: number, fps: number, changed: boolean,
 *   canvas: { width: number, height: number } }} VideoResult
 * @typedef {{ video: VideoResult, bitrate: { value: number, applied: boolean } | null }} QualityResult
 * bitrate.applied 为 false 表示 OBS 处于高级输出模式，码率需手动设置
 */
async function applyQuality(client, { video: target, bitrate, codec, mode }) {
  const current = await client.call('GetVideoSettings')
  const canvas = { width: current.baseWidth, height: current.baseHeight }
  let video = {
    width: current.outputWidth,
    height: current.outputHeight,
    fps: Math.round(current.fpsNumerator / current.fpsDenominator),
    changed: false,
    canvas,
  }
  if (target) {
    // 只改输出（缩放）分辨率，不动画布：不放大、保持画布宽高比、宽高取偶数
    const limit = target.resolution === 'canvas' ? MAX_OUTPUT_HEIGHT : target.resolution
    const height = even(Math.min(limit, canvas.height))
    const width = even((canvas.width * height) / canvas.height)
    await client.call('SetVideoSettings', {
      outputWidth: width,
      outputHeight: height,
      fpsNumerator: target.fps,
      fpsDenominator: 1,
    })
    video = { width, height, fps: target.fps, changed: true, canvas }
  }
  if (!bitrate) return { video, bitrate: null }
  // 码率按（写入后的）实际输出尺寸计算
  const value = recommendBitrate({ ...video, codec })
  const outputMode = mode || (await profileValue(client, 'Output', 'Mode')) || 'Simple'
  // 高级模式的编码器参数存在 streamEncoder.json，obs-websocket 改不到；也不替用户切换输出模式
  if (outputMode !== 'Simple') return { video, bitrate: { value, applied: false } }
  await client.call('SetProfileParameter', {
    parameterCategory: 'SimpleOutput',
    parameterName: 'VBitrate',
    parameterValue: String(value),
  })
  return { video, bitrate: { value, applied: true } }
}

function even(value) {
  return Math.max(2, Math.round(value / 2) * 2)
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
