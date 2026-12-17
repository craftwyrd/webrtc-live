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

function parseCount(value, name, minimum = 0) {
  const count = Number(value);
  if (!Number.isInteger(count) || count < minimum || count > 100000) {
    throw new Error(`${name} must be an integer between ${minimum} and 100000`);
  }
  return count;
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

function parseRtmpOrigin(value, name) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'rtmp:' || url.username || url.password || !['', '/'].includes(url.pathname) || url.search)
      throw new Error('invalid origin');
    return `rtmp://${url.host}`;
  } catch {
    throw new Error(`${name} must be an RTMP origin, for example rtmp://127.0.0.1:1935`);
  }
}

const DEFAULT_OVERLAY_DOWNLOAD_URL = 'https://github.com/craftwyrd/webrtc-live/releases/latest';

function parseDownloadUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('OVERLAY_DOWNLOAD_URL must be an http(s) URL');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('OVERLAY_DOWNLOAD_URL must be an http(s) URL');
  return url.toString();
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
  const srsApiOrigin = parseOrigin(text('SRS_API_ORIGIN') || 'http://127.0.0.1:1985', 'SRS_API_ORIGIN');
  return {
    HOST: text('HOST') || '0.0.0.0',
    PORT: parsePort(text('PORT') || '21080', 'PORT'),
    SITE_NAME: text('SITE_NAME') || 'WebRTC Live',
    // 推流页「桌面弹幕助手」的下载地址；国内访问 GitHub 慢时可以换成自己的 CDN
    OVERLAY_DOWNLOAD_URL: parseDownloadUrl(text('OVERLAY_DOWNLOAD_URL') || DEFAULT_OVERLAY_DOWNLOAD_URL),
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
    // 同一 IP 在时间窗口内最多注册的账号数；0 表示不限制
    REGISTER_LIMIT_PER_IP: parseCount(text('REGISTER_LIMIT_PER_IP') || '3', 'REGISTER_LIMIT_PER_IP'),
    REGISTER_LIMIT_WINDOW_HOURS: parseCount(
      text('REGISTER_LIMIT_WINDOW_HOURS') || '24',
      'REGISTER_LIMIT_WINDOW_HOURS',
      1,
    ),
    UPLOAD_DIR: stateFile('UPLOAD_DIR', 'uploads'),
    SRS_API_ORIGIN: srsApiOrigin,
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
    // 观众可选画质的转码参数；是否开放、开放哪些档位在管理后台设置
    TRANSCODE_MAX_JOBS: parseCount(text('TRANSCODE_MAX_JOBS') || '3', 'TRANSCODE_MAX_JOBS', 1),
    TRANSCODE_IDLE_SECONDS: parseCount(text('TRANSCODE_IDLE_SECONDS') || '60', 'TRANSCODE_IDLE_SECONDS', 10),
    FFMPEG_PATH: text('FFMPEG_PATH') || 'ffmpeg',
    // 直播录像（HLS 片段）的保存目录与同时录制路数上限；哪些房间录制在管理后台设置
    RECORDING_DIR: stateFile('RECORDING_DIR', 'recordings'),
    RECORDING_MAX_JOBS: parseCount(text('RECORDING_MAX_JOBS') || '4', 'RECORDING_MAX_JOBS', 1),
    // 未单独配置时跟随 SRS_API_ORIGIN 的主机，避免容器或独立 SRS 部署时连到本机
    SRS_RTMP_ORIGIN: parseRtmpOrigin(
      text('SRS_RTMP_ORIGIN') || `rtmp://${new URL(srsApiOrigin).hostname}:1935`,
      'SRS_RTMP_ORIGIN',
    ),
  };
}

module.exports = { readConfig, parsePort };
