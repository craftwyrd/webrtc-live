'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

test('reports the selected transport instead of another nominated candidate pair', async () => {
  const { readConnectionStats } = await import('../src/lib/connectionStats.mjs');
  const reports = new Map([
    ['old', { type: 'candidate-pair', state: 'succeeded', nominated: true, remoteCandidateId: 'ipv4' }],
    ['ipv4', { type: 'remote-candidate', address: '203.0.113.5', port: 8003, protocol: 'udp' }],
    ['transport', { type: 'transport', selectedCandidatePairId: 'selected' }],
    [
      'selected',
      {
        type: 'candidate-pair',
        state: 'succeeded',
        remoteCandidateId: 'ipv6',
        localCandidateId: 'local',
        currentRoundTripTime: 0.025,
      },
    ],
    ['ipv6', { type: 'remote-candidate', address: '2001:db8::5', port: 8003, protocol: 'udp' }],
    ['local', { candidateType: 'host' }],
  ]);
  assert.deepEqual(readConnectionStats(reports), {
    remoteEndpoint: '[2001:db8::5]:8003',
    transport: 'UDP',
    addressFamily: 'IPv6',
    relay: false,
    rtt: '25 ms',
  });
});

test('handles older candidate reports, relay transports and missing address data', async () => {
  const { readConnectionStats, EMPTY_CONNECTION } = await import('../src/lib/connectionStats.mjs');
  assert.deepEqual(readConnectionStats(new Map()), EMPTY_CONNECTION);
  const reports = new Map([
    [
      'pair',
      {
        type: 'candidate-pair',
        nominated: true,
        state: 'succeeded',
        remoteCandidateId: 'remote',
        localCandidateId: 'local',
      },
    ],
    ['remote', { ip: '203.0.113.7', port: 9000 }],
    ['local', { protocol: 'tcp', candidateType: 'relay' }],
  ]);
  assert.deepEqual(readConnectionStats(reports), {
    remoteEndpoint: '203.0.113.7:9000',
    transport: 'TCP',
    addressFamily: 'IPv4',
    relay: true,
    rtt: '-',
  });
  reports.delete('remote');
  assert.equal(
    readConnectionStats(reports).remoteEndpoint,
    '',
    'never substitute a requested eip for an observed address',
  );
});
