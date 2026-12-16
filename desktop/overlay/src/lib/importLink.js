// 网页推流页生成的导入链接：craftwyrd-overlay://import?d=<base64url(JSON)>
// 格式与主项目 src/lib/overlayLink.js 保持一致

export const OVERLAY_SCHEME = 'craftwyrd-overlay'

/**
 * @returns {{ ok: true, value: { serverUrl: string, app: string, stream: string, token: string, siteName: string } }
 *   | { ok: false, error: string }}
 */
export function parseImportLink(text) {
  const invalid = { ok: false, error: '不是有效的导入链接，请在网页推流页重新生成' }
  const value = String(text || '')
    .trim()
    .replace(/^"|"$/g, '')
  if (!value.toLowerCase().startsWith(`${OVERLAY_SCHEME}://`)) return invalid
  try {
    const query = value.slice(value.indexOf('?') + 1)
    const encoded = new URLSearchParams(query).get('d')
    if (!encoded || encoded.length > 4096) return invalid
    const payload = JSON.parse(decodeBase64Url(encoded))
    if (payload?.v !== 1) return { ok: false, error: '导入链接版本过新，请更新弹幕助手' }
    const server = new URL(String(payload.server || ''))
    const app = String(payload.app || '').trim()
    const stream = String(payload.stream || '').trim()
    const token = String(payload.token || '').trim()
    if (!['http:', 'https:'].includes(server.protocol) || !app || !stream) return invalid
    if (token.length < 16 || token.length > 128) return invalid
    return {
      ok: true,
      value: { serverUrl: server.origin, app, stream, token, siteName: String(payload.site || '').trim() },
    }
  } catch {
    return invalid
  }
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
  const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}
