// WebView2 把麦克风授权记在这里，没有界面可以改；应用设置存在 %APPDATA%，删掉它不会丢
const WEBVIEW_PROFILE = '%LOCALAPPDATA%\\top.drivod.craftwyrd.overlay\\EBWebView'

const REASONS = {
  NotFoundError: '没有找到麦克风，接好后再试一次',
  NotReadableError: '麦克风正被其他程序占用，关掉后再试',
}

const CONNECTION_ERRORS = ['PublishTrackError', 'ConnectionError', 'NegotiationError', 'UnexpectedConnectionState']

/** 开麦时没等到语音房的连接；403 是没有发言权限，不算 */
export function isConnectionError(error) {
  return CONNECTION_ERRORS.includes(error?.name) && error.status !== 403
}

/** 把开麦失败的原因换成主播看得懂、知道下一步怎么办的话 */
export function describeMicrophoneError(error) {
  const name = error?.name
  const text = String(error?.message || error)
  if (name === 'NotAllowedError') {
    if (/by system/i.test(text)) return 'Windows 没有允许桌面应用使用麦克风，在系统设置的「隐私 → 麦克风」里打开后再试'
    if (/dismissed/i.test(text)) return '还没有允许使用麦克风，再试一次并在询问里选「允许」'
    return `麦克风权限被拒绝。再试时如果不再询问，请从托盘退出，删掉 ${WEBVIEW_PROFILE} 后重新打开，再选「允许」`
  }
  if (REASONS[name]) return REASONS[name]
  if (name === 'PublishTrackError' && error.status === 403) return '没有发言权限，可能刚被禁麦'
  if (isConnectionError(error)) return '和语音房的连接断开了，等连上后再试'
  return `没能打开麦克风，请重试（${name || text}）`
}
