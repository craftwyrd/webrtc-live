// 桌面弹幕助手的导入链接：craftwyrd-overlay://import?d=<base64url(JSON)>
// 桌面端启动时注册这个协议，点击链接即可导入；协议唤起失败时也可以把整条链接粘贴到桌面端设置里。

export const OVERLAY_SCHEME = 'craftwyrd-overlay'

/** @param {{ server: string, app: string, stream: string, token: string, site?: string }} config */
export function buildOverlayLink({ server, app, stream, token, site = '' }) {
  const payload = JSON.stringify({ v: 1, server, app, stream, token, site })
  const bytes = new TextEncoder().encode(payload)
  const base64 = btoa(String.fromCharCode(...bytes))
  const encoded = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${OVERLAY_SCHEME}://import?d=${encoded}`
}
