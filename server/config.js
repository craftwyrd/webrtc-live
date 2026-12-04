'use strict';

const net = require('node:net');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

function parsePort(value, name) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer between 1 and 65535`);
  }
  return port;
}

function parseEndpoint(value, name) {
  if (!value) return null;
  const match = value.match(/^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/);
  const ip = match?.[1] || match?.[2];
  const validHost =
    ip &&
    !/^[\d.]+$/.test(ip) &&
    ip.length <= 253 &&
    ip.split('.').every((label) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label));
  if (!match || (match[1] ? !net.isIPv6(ip) : !net.isIPv4(ip) && !validHost)) {
    throw new Error(`${name} must be an IP or hostname with a port (IPv6: [address]:port)`);
  }
  return { ip, port: parsePort(match[3], name), eip: value, protocol: 'UDP', static: true, updatedAt: null };
}

function parseOrigin(value, name) {
  try {
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new Error('invalid origin');
    return url.origin;
  } catch {
    throw new Error(`${name} must be an HTTP(S) origin, for example http://127.0.0.1:1985`);
  }
}

function readConfig(environment = process.env) {
  const text = (name, fallback = '') => String(environment[name] ?? fallback).trim();
  const stateFile = (name, filename) => text(name) || path.join(ROOT_DIR, '.data', filename);
  const ipv6Mapping = parseEndpoint(text('SRS_IPV6_EIP'), 'SRS_IPV6_EIP');
  const adminUsername = text('ADMIN_USERNAME').toLowerCase();
  const adminPassword = String(environment.ADMIN_PASSWORD || '');
  if (
    (adminUsername || adminPassword) &&
    (!/^[a-z0-9_]{3,32}$/.test(adminUsername) || adminPassword.length < 8 || adminPassword.length > 128)
  ) {
    throw new Error(
      'ADMIN_USERNAME (3-32 letters, digits, underscores) and ADMIN_PASSWORD (8-128 characters) must both be configured',
    );
  }
  return {
    HOST: text('HOST') || '0.0.0.0',
    PORT: parsePort(text('PORT') || '21080', 'PORT'),
    SITE_NAME: text('SITE_NAME') || 'WebRTC Live',
    SRS_NATMAP_STATE_FILE:
      text('SRS_NATMAP_STATE_FILE') ||
      text('NATMAP_STATE_FILE') ||
      stateFile('SRS_NATMAP_STATE_FILE', 'srs-natmap.json'),
    LIVEKIT_NATMAP_STATE_FILE: stateFile('LIVEKIT_NATMAP_STATE_FILE', 'livekit-natmap.json'),
    // 账号、授权、直播间资料等业务数据
    DATABASE_FILE: stateFile('DATABASE_FILE', 'webrtc-live.db'),
    // 旧版本的 JSON 数据文件：仅在数据库首次创建时导入一次
    VOICE_MODERATION_STATE_FILE: stateFile('VOICE_MODERATION_STATE_FILE', 'voice-moderation.json'),
    ROOMS_STATE_FILE: stateFile('ROOMS_STATE_FILE', 'rooms.json'),
    AUTH_STATE_FILE: stateFile('AUTH_STATE_FILE', 'auth.json'),
    ADMIN_USERNAME: adminUsername,
    ADMIN_PASSWORD: adminPassword,
    AUTH_COOKIE_SECURE: text('AUTH_COOKIE_SECURE', environment.NODE_ENV === 'production' ? 'true' : 'false') === 'true',
    TRUST_PROXY: text('TRUST_PROXY') || false,
    UPLOAD_DIR: stateFile('UPLOAD_DIR', 'uploads'),
    SRS_API_ORIGIN: parseOrigin(text('SRS_API_ORIGIN') || 'http://127.0.0.1:1985', 'SRS_API_ORIGIN'),
    SRS_API_TOKEN: text('SRS_API_TOKEN'),
    SRS_HTTP_ORIGIN: parseOrigin(text('SRS_HTTP_ORIGIN') || 'http://127.0.0.1:8080', 'SRS_HTTP_ORIGIN'),
    SRS_STATIC_MAPPING: parseEndpoint(text('SRS_RTC_EIP'), 'SRS_RTC_EIP'),
    SRS_IPV6_EIP: ipv6Mapping?.eip || '',
    NATMAP_SYNC_TOKEN: text('NATMAP_SYNC_TOKEN'),
    LIVEKIT_PUBLIC_URL: text('LIVEKIT_PUBLIC_URL'),
    LIVEKIT_API_URL: text('LIVEKIT_API_URL'),
    LIVEKIT_API_KEY: text('LIVEKIT_API_KEY'),
    LIVEKIT_API_SECRET: text('LIVEKIT_API_SECRET'),
    VOICE_MODERATOR_TOKEN: text('VOICE_MODERATOR_TOKEN'),
  };
}

module.exports = { readConfig, parsePort };
