export const EMPTY_CONNECTION = Object.freeze({
  remoteEndpoint: '',
  transport: '',
  addressFamily: '',
  relay: false,
  rtt: '-',
})

export function readConnectionStats(reports) {
  let pair
  // A selected transport is authoritative when several nominated pairs exist.
  for (const report of reports.values()) {
    if (report.type === 'transport' && report.selectedCandidatePairId) {
      const selected = reports.get(report.selectedCandidatePairId)
      if (selected?.state === 'succeeded') {
        pair = selected
        break
      }
    }
  }
  if (!pair)
    pair = [...reports.values()].find(
      (report) => report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated,
    )
  if (!pair) return { ...EMPTY_CONNECTION }
  const remote = reports.get(pair.remoteCandidateId)
  const local = reports.get(pair.localCandidateId)
  const address = remote?.address || remote?.ip || ''
  const family = address.includes(':') ? 'IPv6' : /^\d+\.\d+\.\d+\.\d+$/.test(address) ? 'IPv4' : ''
  const host = family === 'IPv6' && !address.startsWith('[') ? `[${address}]` : address
  return {
    remoteEndpoint: host ? `${host}${remote?.port ? `:${remote.port}` : ''}` : '',
    transport: (remote?.protocol || local?.protocol || '').toUpperCase(),
    addressFamily: family,
    relay: local?.candidateType === 'relay' || remote?.candidateType === 'relay',
    rtt: pair.currentRoundTripTime == null ? '-' : `${Math.round(pair.currentRoundTripTime * 1000)} ms`,
  }
}
