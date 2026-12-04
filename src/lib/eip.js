// eip：SRS 用来告诉浏览器媒体走哪个公网地址，格式为 host:port 或 [IPv6]:port

export function isValidEip(value) {
  if (typeof value !== 'string') return false
  const bracketedIpv6 = value.match(/^\[([^\]]+)]:(\d+)$/)
  if (bracketedIpv6) return isIPv6(bracketedIpv6[1]) && isValidPort(bracketedIpv6[2])

  const separator = value.lastIndexOf(':')
  if (separator <= 0 || value.indexOf(':') !== separator) return false
  const host = value.slice(0, separator)
  return (isIPv4(host) || isHostname(host)) && isValidPort(value.slice(separator + 1))
}

export function isIPv4(value) {
  if (typeof value !== 'string') return false
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

export function isIPv6(value) {
  try {
    const hostname = new URL(`http://[${value}]/`).hostname
    return hostname.startsWith('[') && hostname.endsWith(']')
  } catch {
    return false
  }
}

export function isHostname(value) {
  if (typeof value !== 'string' || value.length > 253 || /^[\d.]+$/.test(value)) return false
  return value
    .split('.')
    .every((label) => label.length > 0 && label.length <= 63 && /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(label))
}

export function isValidPort(value) {
  const port = Number(value)
  return Number.isInteger(port) && port > 0 && port <= 65535
}
