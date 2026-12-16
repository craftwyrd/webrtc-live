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
  assert.equal(defaults.TRANSCODE_PRESET, 'veryfast');
  assert.equal(readConfig({ SRS_RTMP_ORIGIN: 'rtmp://srs:1935/' }).SRS_RTMP_ORIGIN, 'rtmp://srs:1935');
  assert.equal(readConfig({ SRS_API_ORIGIN: 'http://srs:1985' }).SRS_RTMP_ORIGIN, 'rtmp://srs:1935');
  assert.throws(() => readConfig({ TRANSCODE_PRESET: 'placebo' }), /TRANSCODE_PRESET/);
  assert.throws(() => readConfig({ SRS_RTMP_ORIGIN: 'http://srs:1935' }), /SRS_RTMP_ORIGIN/);
});

test('normalizes administrator transcoding settings', () => {
  // 没保存过设置：默认不开放，6 个档位都勾选
  const defaults = normalizeTranscodeSettings(null);
  assert.equal(defaults.enabled, false);
  assert.deepEqual(
    defaults.tiers.map((tier) => [tier.id, tier.enabled, tier.bitrate]),
    [
      ['1080p60', true, 8000],
      ['1080p30', true, 5000],
      ['720p60', true, 4500],
      ['720p30', true, 3000],
      ['480p60', true, 2000],
      ['480p30', true, 1200],
    ],
  );

  const saved = normalizeTranscodeSettings(
    {
      enabled: true,
      tiers: [
        { id: '1080p60', enabled: false },
        { id: '480p30', enabled: true, bitrate: 900 },
      ],
    },
    true,
  );
  assert.equal(saved.tiers.find((tier) => tier.id === '1080p60').enabled, false);
  assert.equal(saved.tiers.find((tier) => tier.id === '480p30').bitrate, 900);

  assert.throws(() => normalizeTranscodeSettings({ tiers: [] }, true), /是否开放/);
  assert.throws(() => normalizeTranscodeSettings({ enabled: true, tiers: [{ id: '360p30' }] }, true), /档位无效/);
  assert.throws(
    () => normalizeTranscodeSettings({ enabled: true, tiers: [{ id: '720p30', bitrate: 50 }] }, true),
    /码率/,
  );
  // 读取已保存数据时不抛错，回退默认码率
  assert.equal(
    normalizeTranscodeSettings({ enabled: true, tiers: [{ id: '720p30', bitrate: 50 }] }).tiers[3].bitrate,
    3000,
  );
});

test('recognizes quality variants and counts their audience with the source room', () => {
  assert.deepEqual(parseVariant('alice-q720p30'), { base: 'alice', tier: '720p30' });
  assert.equal(parseVariant('alice'), null);
  assert.equal(parseVariant('alice-q360p30'), null);

  const streams = [
    // 原流：主播 1 + 两路转码拉流 + 观众 2
    { app: 'live', name: 'alice', clients: 5 },
    { app: 'live', name: 'alice-q720p30', clients: 3 },
    { app: 'live', name: 'alice-q480p30', clients: 1 },
    { app: 'live', name: 'bob', clients: 2 },
  ];
  assert.equal(audienceOf(streams, 'live', 'alice'), 4);
  assert.equal(audienceOf(streams, 'live', 'bob'), 1);
});
