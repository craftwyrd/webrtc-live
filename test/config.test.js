'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { readConfig } = require('../server/config');
const { audienceOf, normalizeTranscodeSettings, parseVariant } = require('../server/lib/variants');

test('uses local defaults and supports a custom API port', () => {
  const config = readConfig({ PORT: '22080' });
  assert.equal(config.PORT, 22080);
  assert.equal(config.SRS_API_ORIGIN, 'http://127.0.0.1:1985');
  assert.equal(config.SRS_STATIC_MAPPING, null);
  assert.match(config.DATABASE_FILE, /[\\/]\.data[\\/]webrtc-live\.db$/);
  assert.match(config.ROOMS_STATE_FILE, /[\\/]\.data[\\/]rooms\.json$/);
});

test('requires complete administrator bootstrap settings and secure production cookies', () => {
  assert.throws(() => readConfig({ ADMIN_USERNAME: 'admin' }), /ADMIN_PASSWORD/);
  assert.throws(() => readConfig({ ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'short12' }), /ADMIN_PASSWORD/);
  const config = readConfig({ ADMIN_USERNAME: 'Admin', ADMIN_PASSWORD: 'valid123', NODE_ENV: 'production' });
  assert.equal(config.ADMIN_USERNAME, 'admin');
  assert.equal(config.AUTH_COOKIE_SECURE, true);
  assert.equal(config.TRUST_PROXY, false);
});

test('limits registrations per IP by default and validates the limit settings', () => {
  const config = readConfig({});
  assert.equal(config.REGISTER_LIMIT_PER_IP, 3);
  assert.equal(config.REGISTER_LIMIT_WINDOW_HOURS, 24);
  assert.equal(readConfig({ REGISTER_LIMIT_PER_IP: '0' }).REGISTER_LIMIT_PER_IP, 0);
  assert.throws(() => readConfig({ REGISTER_LIMIT_PER_IP: '-1' }), /REGISTER_LIMIT_PER_IP/);
  assert.throws(() => readConfig({ REGISTER_LIMIT_PER_IP: 'abc' }), /REGISTER_LIMIT_PER_IP/);
  assert.throws(() => readConfig({ REGISTER_LIMIT_WINDOW_HOURS: '0' }), /REGISTER_LIMIT_WINDOW_HOURS/);
});

test('accepts IPv4, hostname, and bracketed IPv6 media endpoints', () => {
  for (const endpoint of ['203.0.113.10:8003', 'media.example.com:9000', '[2001:db8::10]:8003']) {
    const config = readConfig({ SRS_RTC_EIP: endpoint, SRS_IPV6_EIP: '[2001:db8::20]:8003' });
    assert.equal(config.SRS_STATIC_MAPPING.eip, endpoint);
    assert.equal(config.SRS_STATIC_MAPPING.protocol, 'UDP');
    assert.equal(config.SRS_IPV6_EIP, '[2001:db8::20]:8003');
  }
});

test('rejects invalid endpoints, ports, and SRS origins at startup', () => {
  for (const endpoint of [
    'https://media.example.com:8003',
    'host:0',
    'host:65536',
    '2001:db8::1:8003',
    '999.1.1.1:8003',
    'host:1/path',
  ]) {
    assert.throws(() => readConfig({ SRS_RTC_EIP: endpoint }), /SRS_RTC_EIP/);
  }
  assert.throws(() => readConfig({ PORT: 'invalid' }), /PORT/);
  assert.throws(() => readConfig({ SRS_API_ORIGIN: 'file:///tmp/srs' }), /SRS_API_ORIGIN/);
  assert.throws(() => readConfig({ SRS_HTTP_ORIGIN: 'http://user:secret@example.com' }), /SRS_HTTP_ORIGIN/);
});

test('defaults the desktop overlay download to GitHub releases and accepts a custom http(s) URL', () => {
  assert.equal(readConfig({}).OVERLAY_DOWNLOAD_URL, 'https://github.com/craftwyrd/webrtc-live/releases/latest');
  assert.equal(
    readConfig({ OVERLAY_DOWNLOAD_URL: 'https://cdn.example.com/CraftWyrdOverlay.exe' }).OVERLAY_DOWNLOAD_URL,
    'https://cdn.example.com/CraftWyrdOverlay.exe',
  );
  for (const value of ['ftp://cdn.example.com/a.exe', 'not a url', 'javascript:alert(1)']) {
    assert.throws(() => readConfig({ OVERLAY_DOWNLOAD_URL: value }), /OVERLAY_DOWNLOAD_URL/);
  }
});

test('loads the application root .env and preserves explicit process environment values', () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'webrtc-env-test-'));
  const fixtureServer = path.join(fixtureRoot, 'server');
  const projectRoot = path.resolve(__dirname, '..');
  try {
    fs.cpSync(path.join(projectRoot, 'server'), fixtureServer, { recursive: true });
    fs.writeFileSync(
      path.join(fixtureRoot, '.env'),
      'SITE_NAME=Fixture Live\nPORT=22080\nSRS_RTC_EIP=203.0.113.10:8003\n',
    );
    const environment = {
      ...process.env,
      NODE_PATH: path.join(projectRoot, 'node_modules'),
      PORT: '22081',
      SRS_IPV6_EIP: '',
    };
    delete environment.SITE_NAME;
    delete environment.SRS_RTC_EIP;
    const output = execFileSync(
      process.execPath,
      [
        '-e',
        "require('./server/app'); const config = require('./server/config').readConfig(); console.log(JSON.stringify({port: config.PORT, site: config.SITE_NAME, eip: config.SRS_STATIC_MAPPING.eip}));",
      ],
      { cwd: fixtureRoot, env: environment, encoding: 'utf8' },
    );
    assert.deepEqual(JSON.parse(output), { port: 22081, site: 'Fixture Live', eip: '203.0.113.10:8003' });
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test('parses transcoding options and RTMP origin', () => {
  const defaults = readConfig({});
  assert.equal(defaults.SRS_RTMP_ORIGIN, 'rtmp://127.0.0.1:1935');
  assert.equal(readConfig({ SRS_RTMP_ORIGIN: 'rtmp://srs:1935/' }).SRS_RTMP_ORIGIN, 'rtmp://srs:1935');
  assert.equal(readConfig({ SRS_API_ORIGIN: 'http://srs:1985' }).SRS_RTMP_ORIGIN, 'rtmp://srs:1935');
  assert.throws(() => readConfig({ SRS_RTMP_ORIGIN: 'http://srs:1935' }), /SRS_RTMP_ORIGIN/);
});

test('normalizes administrator transcoding settings', () => {
  // 没保存过设置：默认不开放，档位以保留分辨率、降码率为主
  const defaults = normalizeTranscodeSettings(null);
  assert.equal(defaults.enabled, false);
  assert.equal(defaults.preset, 'medium');
  assert.deepEqual(
    defaults.tiers.map((tier) => tier.id),
    ['1080p60b8000', '1080p60b5000', '1080p30b3000', '720p30b1500'],
  );

  // 同一分辨率可以有多个码率，按分辨率、帧率、码率从高到低排列
  const saved = normalizeTranscodeSettings(
    {
      enabled: true,
      preset: 'slow',
      tiers: [
        { height: 1080, fps: 60, bitrate: 3000, enabled: false },
        { height: 720, fps: 30, bitrate: 1200 },
        { height: 1080, fps: 60, bitrate: 6000 },
      ],
    },
    true,
  );
  assert.equal(saved.preset, 'slow');
  assert.deepEqual(
    saved.tiers.map((tier) => [tier.id, tier.enabled]),
    [
      ['1080p60b6000', true],
      ['1080p60b3000', false],
      ['720p30b1200', true],
    ],
  );

  const strict = (input) => normalizeTranscodeSettings({ enabled: true, ...input }, true);
  assert.throws(() => normalizeTranscodeSettings({ tiers: [] }, true), /是否开放/);
  assert.throws(() => strict({ preset: 'placebo', tiers: [] }), /编码预设/);
  assert.throws(() => strict({ tiers: [{ height: 1000, fps: 30, bitrate: 2000 }] }), /分辨率/);
  assert.throws(() => strict({ tiers: [{ height: 720, fps: 120, bitrate: 2000 }] }), /帧率/);
  assert.throws(() => strict({ tiers: [{ height: 720, fps: 30, bitrate: 50 }] }), /码率/);
  assert.throws(
    () =>
      strict({
        tiers: [
          { height: 720, fps: 30, bitrate: 2000 },
          { height: 720, fps: 30, bitrate: 2000, enabled: false },
        ],
      }),
    /重复/,
  );
  assert.throws(
    () => strict({ tiers: Array.from({ length: 9 }, (_, i) => ({ height: 720, fps: 30, bitrate: 1000 + i })) }),
    /最多/,
  );

  // 读取第一版保存的数据：按旧 id 还原分辨率和帧率，跳过无效项
  const legacy = normalizeTranscodeSettings({
    enabled: true,
    tiers: [
      { id: '720p30', enabled: true, bitrate: 2800 },
      { id: '480p60', enabled: false, bitrate: 50 },
    ],
  });
  assert.equal(legacy.preset, 'medium');
  assert.deepEqual(
    legacy.tiers.map((tier) => [tier.id, tier.height, tier.fps, tier.enabled]),
    [['720p30b2800', 720, 30, true]],
  );
});

test('recognizes quality variants and counts their audience with the source room', () => {
  assert.deepEqual(parseVariant('alice-q720p30b3000'), { base: 'alice', tier: '720p30b3000' });
  assert.equal(parseVariant('alice'), null);
  assert.equal(parseVariant('alice-q720p30'), null);

  const streams = [
    // 原流：主播 1 + 两路转码拉流 + 观众 2
    { app: 'live', name: 'alice', clients: 5 },
    { app: 'live', name: 'alice-q1080p60b5000', clients: 3 },
    { app: 'live', name: 'alice-q720p30b1500', clients: 1 },
    { app: 'live', name: 'bob', clients: 2 },
  ];
  assert.equal(audienceOf(streams, 'live', 'alice'), 4);
  assert.equal(audienceOf(streams, 'live', 'bob'), 1);
});
