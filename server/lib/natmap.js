'use strict';

const net = require('node:net');
const { parsePort } = require('../config');

/** 校验路由器 NATMap 脚本上报的 UDP 映射 */
function validateMapping(payload) {
  const ip = String(payload.ip || '');
  if (!net.isIPv4(ip)) throw new Error('ip must be an IPv4 address');

  const port = parsePort(payload.port, 'port');
  const protocol = String(payload.protocol || 'UDP').toUpperCase();
  if (protocol !== 'UDP') throw new Error('protocol must be UDP');

  return { ip, port, eip: `${ip}:${port}`, protocol, updatedAt: new Date().toISOString() };
}

module.exports = { validateMapping };
