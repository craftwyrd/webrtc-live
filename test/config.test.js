'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { readConfig } = require('../server/config');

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
