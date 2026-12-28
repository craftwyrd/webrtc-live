'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { once } = require('node:events');
const Database = require('better-sqlite3');
const WebSocket = require('ws');
const { readConfig } = require('../server/config');

const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'webrtc-live-test-'));

/** 只读打开测试数据库，取出断言需要的数据；raw 为全部表内容，用于检查敏感信息是否落盘 */
function readDatabase(file) {
  const db = new Database(file, { readonly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    return {
      users: db.prepare('SELECT id, username, password, role FROM users').all(),
      tickets: db.prepare('SELECT kind, room_id AS roomId, user_id AS userId FROM tickets').all(),
      audit: db
        .prepare('SELECT detail FROM audit_log ORDER BY id')
        .all()
        .map((row) => JSON.parse(row.detail)),
      raw: JSON.stringify(tables.map(({ name }) => db.prepare(`SELECT * FROM "${name}"`).all())),
    };
  } finally {
    db.close();
  }
}
const requests = [];
let liveStreams = [];
let liveClients = [];
let srsUnavailable = false;
let admin;
const fakeSrs = http.createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    requests.push({
      method: request.method,
      url: request.url,
      contentType: request.headers['content-type'],
      authorization: request.headers.authorization,
      body: Buffer.concat(chunks).toString('utf8'),
    });
    if (request.url.startsWith('/api/v1/')) {
      response.setHeader('Content-Type', 'application/json');
      if (srsUnavailable) {
        response.writeHead(503);
        response.end('{"code":503}');
        return;
      }
      if (request.headers.authorization !== 'Bearer test-srs-api-secret') {
        response.writeHead(401);
        response.end('{"code":401}');
        return;
      }
      if (request.method === 'DELETE') {
        const cid = decodeURIComponent(request.url.split('/').at(-1));
        liveStreams = liveStreams.filter((item) => item.publish.cid !== cid);
        liveClients = liveClients.filter((item) => item.id !== cid);
        response.end('{"code":0}');
        fakeSrs.emit('publisher-removed', cid);
        fakeSrs.emit('client-removed', cid);
        return;
      }
      response.end(
        JSON.stringify(
          request.url.startsWith('/api/v1/clients')
            ? { code: 0, clients: liveClients }
            : { code: 0, streams: liveStreams },
        ),
      );
      return;
    }
    if (request.url.startsWith('/rtc/v1/') && request.headers.authorization !== 'Bearer test-srs-api-secret') {
      response.writeHead(401);
      response.end('SRS bearer required');
      return;
    }
    response.writeHead(201, { 'Content-Type': 'application/sdp' });
    response.end('v=0\r\na=ice-lite\r\n');
  });
});

let appServer;
let baseUrl;

test.before(async () => {
  await listen(fakeSrs);
  const fakeSrsPort = fakeSrs.address().port;
  await fetch(`http://127.0.0.1:${fakeSrsPort}/api/v1/versions`).catch((error) => {
    throw new Error(`SRS test fixture on port ${fakeSrsPort} is unreachable: ${error.cause?.message || error.message}`);
  });
  process.env.SRS_NATMAP_STATE_FILE = path.join(testRoot, 'srs-natmap.json');
  process.env.LIVEKIT_NATMAP_STATE_FILE = path.join(testRoot, 'livekit-natmap.json');
  process.env.ROOMS_STATE_FILE = path.join(testRoot, 'rooms.json');
  process.env.AUTH_STATE_FILE = path.join(testRoot, 'auth.json');
  process.env.DATABASE_FILE = path.join(testRoot, 'app.db');
  process.env.ADMIN_USERNAME = 'test_admin';
  process.env.ADMIN_PASSWORD = 'test-admin-password-123';
  process.env.AUTH_COOKIE_SECURE = 'false';
  process.env.TRUST_PROXY = 'loopback';
  process.env.SRS_API_TOKEN = 'test-srs-api-secret';
  process.env.UPLOAD_DIR = path.join(testRoot, 'uploads');
  process.env.RECORDING_DIR = path.join(testRoot, 'recordings');
  process.env.SRS_API_ORIGIN = `http://127.0.0.1:${fakeSrsPort}`;
  process.env.SRS_HTTP_ORIGIN = `http://127.0.0.1:${fakeSrsPort}`;
  process.env.SRS_RTC_EIP = '';
  process.env.SRS_IPV6_EIP = '';
  process.env.SITE_NAME = 'Test Live';
  process.env.NATMAP_SYNC_TOKEN = 'test-natmap-secret';
  for (const name of [
    'LIVEKIT_PUBLIC_URL',
    'LIVEKIT_API_URL',
    'LIVEKIT_API_KEY',
    'LIVEKIT_API_SECRET',
    'VOICE_MODERATOR_TOKEN',
  ]) {
    process.env[name] = '';
  }

  const { createServer } = require('../server/app');
  appServer = createServer().listen(0, '127.0.0.1');
  await new Promise((resolve) => appServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${appServer.address().port}`;
  admin = await account('login', 'test_admin', 'test-admin-password-123');
});

test.after(async () => {
  await close(appServer);
  await close(fakeSrs);
  fs.rmSync(testRoot, { recursive: true, force: true });
});

test('serves the Vue application at the watch, admin, and publish routes', async () => {
  for (const route of ['/', '/rtc/whep', '/rtc/whep/', '/watch', '/admin', '/publish']) {
    const page = await fetch(`${baseUrl}${route}`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<div id="app"><\/div>/);
    assert.match(html, /\/assets\/index-[^"']+\.js/);
  }
});

test('caches hashed assets long term, revalidates the page and reports missing assets as 404', async () => {
  const [asset] = /\/assets\/index-[^"']+\.js/.exec(await (await fetch(`${baseUrl}/`)).text());
  const script = await fetch(`${baseUrl}${asset}`);
  assert.equal(script.status, 200);
  assert.equal(script.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  for (const route of ['/', '/index.html', '/watch', '/rtc/whep/', '/admin']) {
    const page = await fetch(`${baseUrl}${route}`);
    assert.equal(page.headers.get('cache-control'), 'no-cache', route);
    // fetch 带 If-None-Match 时会自动加上 Cache-Control: no-cache，变成强制刷新，所以直接用 http
    const request = http.get(`${baseUrl}${route}`, { headers: { 'If-None-Match': page.headers.get('etag') } });
    const [unchanged] = await once(request, 'response');
    unchanged.resume();
    assert.equal(unchanged.statusCode, 304, route);
  }
  assert.equal((await fetch(`${baseUrl}/`, { method: 'HEAD' })).status, 200);

  // 发新版后旧文件已经不在，返回首页会让浏览器把 HTML 当脚本解析
  const missing = await fetch(`${baseUrl}/assets/WatchView-previous.js`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'not found' });
});

test('compresses the page and static assets only', async () => {
  const [asset] = /\/assets\/index-[^"']+\.js/.exec(await (await fetch(`${baseUrl}/`)).text());
  for (const route of [asset, '/watch']) {
    const compressed = await fetch(`${baseUrl}${route}`, { headers: { 'Accept-Encoding': 'gzip' } });
    const plain = await fetch(`${baseUrl}${route}`, { headers: { 'Accept-Encoding': 'identity' } });
    assert.match(compressed.headers.get('vary'), /Accept-Encoding/i, route);
    assert.equal(plain.headers.get('content-encoding'), null, route);
    assert.equal(await compressed.text(), await plain.text(), route);
  }
  assert.equal(
    (await fetch(`${baseUrl}${asset}`, { headers: { 'Accept-Encoding': 'gzip' } })).headers.get('content-encoding'),
    'gzip',
  );
  const api = await fetch(`${baseUrl}/api/config`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.doesNotMatch(api.headers.get('vary') || '', /Accept-Encoding/i);
});

test('returns only public runtime configuration', async () => {
  const response = await fetch(`${baseUrl}/api/config`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    siteName: 'Test Live',
    overlayDownloadUrl: 'https://github.com/craftwyrd/webrtc-live/releases/latest',
    srs: { directEip: '', ipv6Eip: '' },
    transcode: { enabled: false, tiers: [] },
  });
});

test('lets administrators choose which quality tiers viewers can select', async (t) => {
  const user = await account('register', 'tier_viewer');
  assert.equal((await api('/api/admin/transcode')).status, 401);
  assert.equal((await api('/api/admin/transcode', user)).status, 403);
  assert.equal((await api('/api/admin/transcode', user, 'PUT', { enabled: true, tiers: [] })).status, 403);

  const initial = await (await api('/api/admin/transcode', admin)).json();
  assert.equal(initial.enabled, false);
  assert.equal(initial.preset, 'medium');
  assert.equal(initial.tiers.length, 4);
  assert.deepEqual(initial.options.presets.includes('slow'), true);
  t.after(() => api('/api/admin/transcode', admin, 'PUT', { enabled: false, tiers: [] }));

  const invalid = await api('/api/admin/transcode', admin, 'PUT', {
    enabled: true,
    tiers: [{ height: 720, fps: 30, bitrate: 1 }],
  });
  assert.equal(invalid.status, 400);

  const saved = await api('/api/admin/transcode', admin, 'PUT', {
    enabled: true,
    preset: 'fast',
    tiers: [
      { height: 1080, fps: 60, bitrate: 6000, enabled: false },
      { height: 1080, fps: 60, bitrate: 2800 },
    ],
  });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).preset, 'fast');
  const config = await (await fetch(`${baseUrl}/api/config`)).json();
  assert.deepEqual(config.transcode, {
    enabled: true,
    tiers: [{ id: '1080p60b2800', height: 1080, fps: 60, bitrate: 2800 }],
  });

  // 未开放的档位不能拉流
  const closed = await whep('live', 'someone-q1080p60b6000');
  assert.equal(closed.status, 404);
  assert.match((await closed.json()).error, /档位未开放/);
});

test('reserves quality variant stream names for the server transcoder', async () => {
  // 没有内部令牌时，任何人都不能推画质档位流
  const variant = await hook('forged-token', 'someone-q720p30b3000');
  assert.equal(variant.status, 403);
  assert.match((await variant.json()).error, /只能由服务器推送/);
  // 未开启转码时，请求画质档位直接返回 404，不会转发给 SRS
  const before = requests.length;
  const response = await whep('live', 'someone-q720p30b3000');
  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /未开放画质选择/);
  assert.equal(
    requests.slice(before).some((item) => item.url.startsWith('/rtc/')),
    false,
  );
});

test('reports missing NATMap state and rejects unauthenticated callbacks including the legacy route', async () => {
  const missing = await fetch(`${baseUrl}/rtc/srs-natmap.json`);
  assert.equal(missing.status, 503);
  for (const route of ['/internal/srs-natmap', '/internal/livekit-natmap', '/internal/natmap']) {
    const rejected = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-NATMap-Token': 'wrong-token' },
      body: JSON.stringify({ ip: '203.0.113.1', port: 8003 }),
    });
    assert.equal(rejected.status, 403);
  }
  assert.equal(fs.existsSync(path.join(testRoot, 'srs-natmap.json')), false);
});

test('serves fixed media endpoints without NATMap and ignores stale mapping files', async () => {
  const { createServer } = require('../server/app');
  const stateFile = path.join(testRoot, 'stale-map.json');
  fs.writeFileSync(stateFile, JSON.stringify({ ip: '203.0.113.1', port: 10000, eip: '203.0.113.1:10000' }));
  for (const endpoint of ['media.example.com:9000', '[2001:db8::10]:8003']) {
    const server = createServer(
      readConfig({
        ...process.env,
        SRS_RTC_EIP: endpoint,
        SRS_NATMAP_STATE_FILE: stateFile,
        SRS_IPV6_EIP: '[2001:db8::20]:8003',
        LIVEKIT_API_SECRET: 'private-livekit-secret',
      }),
    );
    await listen(server);
    try {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const mapping = await fetch(`${origin}/rtc/srs-natmap.json`);
      assert.equal(mapping.status, 200);
      assert.equal((await mapping.json()).eip, endpoint);
      const publicConfig = await (await fetch(`${origin}/api/config`)).json();
      assert.deepEqual(publicConfig, {
        siteName: 'Test Live',
        overlayDownloadUrl: 'https://github.com/craftwyrd/webrtc-live/releases/latest',
        srs: { directEip: endpoint, ipv6Eip: '[2001:db8::20]:8003' },
        transcode: { enabled: false, tiers: [] },
      });
    } finally {
      await close(server);
    }
  }
});

test('keeps legacy callbacks working when the optional NATMap token is empty', async () => {
  const { createServer } = require('../server/app');
  const server = createServer(
    readConfig({
      ...process.env,
      NATMAP_SYNC_TOKEN: '',
      SRS_NATMAP_STATE_FILE: path.join(testRoot, 'legacy-map.json'),
    }),
  );
  await listen(server);
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${origin}/internal/natmap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip: '203.0.113.10', port: 8003 }),
    });
    assert.equal(response.status, 200);
    const mapping = await (await fetch(`${origin}/rtc/natmap.json`)).json();
    assert.equal(mapping.eip, '203.0.113.10:8003');
  } finally {
    await close(server);
  }
});

test('persists room metadata by app and stream', async () => {
  const unconfigured = await fetch(`${baseUrl}/api/rooms/live/new-stream`);
  assert.equal(unconfigured.status, 200);
  assert.equal((await unconfigured.json()).configured, false);

  const room = {
    title: 'Alice 的游戏夜',
    description: '今晚双人合作，不剧透',
    host: { name: 'Alice', color: 'mint' },
  };
  const saved = await fetch(`${baseUrl}/api/rooms/live/alice`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
    body: JSON.stringify(room),
  });
  assert.equal(saved.status, 200);
  const savedRoom = await saved.json();
  assert.deepEqual(
    { ...savedRoom, updatedAt: '<timestamp>' },
    {
      id: 'live/alice',
      app: 'live',
      stream: 'alice',
      title: room.title,
      description: room.description,
      category: '游戏',
      capacity: 8,
      host: { id: 'host:live/alice', name: 'Alice', avatar: 'A', color: 'mint' },
      updatedAt: '<timestamp>',
      configured: true,
    },
  );
  assert.match(savedRoom.updatedAt, /^\d{4}-\d{2}-\d{2}T/);

  const current = await fetch(`${baseUrl}/api/rooms/live/alice`);
  assert.equal(current.status, 200);
  assert.equal((await current.json()).host.name, 'Alice');

  const list = await fetch(`${baseUrl}/api/rooms`);
  assert.equal(list.status, 200);
  assert.equal((await list.json()).rooms[0].id, 'live/alice');
  assert.match(readDatabase(path.join(testRoot, 'app.db')).raw, /Alice 的游戏夜/);
});

test('scopes signed voice tokens to the requested live room across web and desktop participants', async () => {
  const { createServer } = require('../server/app');
  const { TokenVerifier } = require('livekit-server-sdk');
  const config = readConfig({
    ...process.env,
    DATABASE_FILE: path.join(testRoot, 'voice.db'),
    LIVEKIT_PUBLIC_URL: 'wss://voice.example.test',
    LIVEKIT_API_KEY: 'test-voice-key',
    LIVEKIT_API_SECRET: 'test-voice-secret-for-room-isolation',
  });
  const server = createServer(config);
  await listen(server);
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
    const requestToken = (body) =>
      fetch(`${origin}/api/voice/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'live', stream: 'alice', identity: 'viewer:shared', name: '同名用户', ...body }),
      });
    const rooms = [];
    for (const [body, expectedRoom] of [
      [{}, 'live/alice'],
      [{ identity: 'overlay:host' }, 'live/alice'],
      [{ stream: 'bob' }, 'live/bob'],
      [{ app: 'other' }, 'other/alice'],
      [{ roomName: 'live/bob' }, 'live/alice'],
    ]) {
      const response = await requestToken(body);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const payload = await response.json();
      const claims = await verifier.verify(payload.token);
      assert.equal(payload.url, config.LIVEKIT_PUBLIC_URL);
      assert.equal(payload.roomName, expectedRoom);
      assert.equal(claims.video.room, expectedRoom, 'the signed grant restricts LiveKit entry to this room');
      assert.equal(claims.video.roomJoin, true);
      assert.equal(claims.sub, body.identity || 'viewer:shared');
      rooms.push(claims.video.room);
    }
    assert.equal(rooms[0], rooms[1], 'web and desktop join the same room');
    assert.notEqual(rooms[0], rooms[2], 'matching identities and nicknames cannot merge different streams');
    assert.notEqual(rooms[0], rooms[3], 'matching stream names cannot merge different apps');
    for (const stream of ['', 'alice/other', 'alice:access:revision']) {
      assert.equal((await requestToken({ stream })).status, 400, 'invalid rooms never fall back to a shared default');
    }
  } finally {
    await close(server);
  }
});

test('lets room owners issue revocable desktop overlay tokens that open their private room', async (t) => {
  const owner = await account('register', 'overlay_owner');
  const outsider = await account('register', 'overlay_outsider');
  const route = '/api/publish/rooms/live/overlay_owner/overlay-tokens';
  assert.equal((await api(route, owner, 'POST', {})).status, 403, 'pending owners cannot issue tokens');

  const grant = await (await api('/api/publish/requests', owner, 'POST', { reason: 'Overlay room' })).json();
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  const accessRoute = '/api/publish/rooms/live/overlay_owner/access';
  assert.equal((await api(accessRoute, owner, 'PUT', { visibility: 'private', allowedUsernames: [] })).status, 200);
  t.after(() => api(accessRoute, admin, 'PUT', { visibility: 'public', allowedUsernames: [] }));

  assert.equal((await api(route)).status, 401);
  assert.equal((await api(route, outsider)).status, 403);
  assert.equal((await api(route, outsider, 'POST', {})).status, 403);

  const issued = await api(route, owner, 'POST', { label: '直播电脑' });
  assert.equal(issued.status, 200);
  const credential = await issued.json();
  assert.match(credential.token, /^[A-Za-z0-9_-]{32,}$/);
  assert.equal(credential.label, '直播电脑');
  const listed = await (await api(route, owner)).json();
  assert.deepEqual(
    listed.tokens.map(({ id, label }) => ({ id, label })),
    [{ id: credential.id, label: '直播电脑' }],
  );
  assert.ok(!JSON.stringify(listed).includes(credential.token), 'the token is shown only once');

  const bearer = { Authorization: `Bearer ${credential.token}` };
  const voice = (headers) =>
    fetch(`${baseUrl}/api/voice/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ app: 'live', stream: 'overlay_owner', identity: 'overlay:test', name: 'Overlay' }),
    });
  assert.equal((await voice({})).status, 401);
  assert.equal((await voice(bearer)).status, 503, 'the token passes the private room check');
  assert.equal(
    (await fetch(`${baseUrl}/api/watch/access?app=live&stream=overlay_owner`, { headers: bearer })).status,
    200,
  );

  const guest = await connectRoomSocket(
    new URLSearchParams({
      app: 'live',
      stream: 'overlay_owner',
      userId: 'token-viewer',
      connectionId: 'token-viewer-1',
      name: '主播',
      color: 'gold',
    }),
    null,
    bearer,
  );
  const [listedGuest] = (await guest.next((message) => message.type === 'presence')).users;
  assert.equal(listedGuest.name, '主播2', 'the token opens the room but does not make its holder the host');
  assert.equal('host' in listedGuest, false);
  await closeWebSocket(guest.socket);
  const observer = await connectObserver('live', 'overlay_owner', 'overlay-token-1', bearer);
  assert.equal((await observer.next((message) => message.type === 'chat_history')).roomId, 'live/overlay_owner');
  await closeWebSocket(observer.socket);

  // 令牌只对签发它的直播间有效
  const otherAccess = '/api/publish/rooms/live/overlay_other/access';
  assert.equal((await api(otherAccess, admin, 'PUT', { visibility: 'private', allowedUsernames: [] })).status, 200);
  t.after(() => api(otherAccess, admin, 'PUT', { visibility: 'public', allowedUsernames: [] }));
  const other = await fetch(`${baseUrl}/api/watch/access?app=live&stream=overlay_other`, { headers: bearer });
  assert.equal(other.status, 401);

  // 数量有上限，超出时淘汰最早的令牌
  const extra = [];
  for (let index = 0; index < 5; index++) extra.push(await (await api(route, owner, 'POST', {})).json());
  const ids = (await (await api(route, owner)).json()).tokens.map((token) => token.id);
  assert.equal(ids.length, 5);
  assert.ok(!ids.includes(credential.id));
  assert.equal((await voice(bearer)).status, 401, 'evicted tokens stop working');

  const latest = extra.at(-1);
  assert.equal((await api(`${route}/${latest.id}`, outsider, 'DELETE')).status, 403);
  assert.equal((await api(`${route}/${latest.id}`, owner, 'DELETE')).status, 200);
  assert.equal((await api(`${route}/${latest.id}`, owner, 'DELETE')).status, 404);
  assert.equal((await voice({ Authorization: `Bearer ${latest.token}` })).status, 401, 'revoked tokens stop working');
  assert.equal((await voice({ Authorization: `Bearer ${extra[0].token}` })).status, 503);
  await assertSocketDenied('live', 'overlay_owner', null, 'observer');
});

test('keeps voice moderation unavailable until its server credentials are configured', async () => {
  const response = await fetch(`${baseUrl}/api/voice/moderation/microphone`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Voice-Moderator-Token': 'not-configured',
    },
    body: JSON.stringify({ app: 'live', stream: 'livestream', identity: 'viewer:test', muted: true }),
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'LiveKit moderation service is not configured');
});

test('stores validated chat images and serves them with their detected type', async () => {
  const uploaded = await uploadTestPng();
  assert.match(uploaded.url, /^\/uploads\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.png$/);
  assert.equal(uploaded.mimeType, 'image/png');

  const image = await fetch(`${baseUrl}${uploaded.url}`);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(
    image.headers.get('cross-origin-resource-policy'),
    'cross-origin',
    'the desktop overlay shows chat images from its own origin',
  );
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), testPng());

  const invalid = new FormData();
  invalid.append('image', new Blob(['<svg></svg>'], { type: 'image/svg+xml' }), 'unsafe.svg');
  const rejected = await fetch(`${baseUrl}/api/chat/images`, { method: 'POST', body: invalid });
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json()).error, 'image must be JPEG, PNG, or WebP');
});

test('scopes online users by room and deduplicates tabs by user', async () => {
  const aliceFirst = await connectPresence('live', 'alice', 'viewer-1', 'tab-1', '小樱花');
  assert.equal((await aliceFirst.next((message) => message.type === 'presence')).users[0].connections, 1);

  const aliceSecond = await connectPresence('live', 'alice', 'viewer-1', 'tab-2', '小樱花');
  const aliceWithTwoTabs = await aliceSecond.next((message) => message.type === 'presence');
  assert.equal(aliceWithTwoTabs.roomId, 'live/alice');
  assert.equal(aliceWithTwoTabs.users.length, 1);
  assert.equal(aliceWithTwoTabs.users[0].connections, 2);

  const bob = await connectPresence('live', 'bob', 'viewer-1', 'tab-3', '小樱花');
  const bobPresence = await bob.next((message) => message.type === 'presence');
  assert.equal(bobPresence.roomId, 'live/bob');
  assert.equal(bobPresence.users.length, 1);
  assert.equal(bobPresence.users[0].connections, 1);

  aliceSecond.socket.send(
    JSON.stringify({ type: 'profile', requestId: 'rename-shared-user', name: '新昵称', color: 'mint' }),
  );
  const renameResult = await aliceSecond.next(
    (message) => message.type === 'profile_result' && message.requestId === 'rename-shared-user',
  );
  assert.equal(renameResult.ok, true);
  const renamed = await aliceFirst.next(
    (message) => message.type === 'presence' && message.users[0]?.name === '新昵称',
  );
  assert.equal(renamed.users[0].color, 'mint');

  aliceSecond.socket.close();
  const aliceWithOneTab = await aliceFirst.next(
    (message) => message.type === 'presence' && message.users[0]?.connections === 1,
  );
  assert.equal(aliceWithOneTab.users.length, 1);

  await Promise.all([closeWebSocket(aliceFirst.socket), closeWebSocket(bob.socket)]);
});

test('allows read-only observers without adding them to room presence', async () => {
  const alice = await connectPresence('live', 'observer-room', 'viewer-alice', 'tab-alice', '小樱花');
  await alice.next((message) => message.type === 'chat_message' && message.message.type === 'system');

  const observer = await connectObserver('live', 'observer-room', 'overlay-1');
  const history = await observer.next((message) => message.type === 'chat_history');
  assert.equal(history.roomId, 'live/observer-room');
  assert.equal(history.messages.length, 0);

  const presence = await observer.next((message) => message.type === 'presence');
  assert.deepEqual(
    presence.users.map((user) => user.name),
    ['小樱花'],
  );
  await assert.rejects(
    alice.next((message) => message.type === 'chat_message' && message.message.type === 'system', 100),
    /presence message timeout/,
  );

  observer.socket.send(JSON.stringify({ type: 'chat', text: 'observer cannot speak' }));
  await assert.rejects(
    alice.next((message) => message.type === 'chat_message' && message.message.text === 'observer cannot speak', 100),
    /presence message timeout/,
  );

  alice.socket.send(JSON.stringify({ type: 'chat', text: '主播能看到这条弹幕' }));
  const received = await observer.next(
    (message) => message.type === 'chat_message' && message.message.text === '主播能看到这条弹幕',
  );
  assert.equal(received.message.name, '小樱花');

  await closeWebSocket(observer.socket);
  await assert.rejects(
    alice.next((message) => message.type === 'chat_message' && message.message.type === 'system', 100),
    /presence message timeout/,
  );
  await closeWebSocket(alice.socket);
});

test('closes presence sockets with a restart code on shutdown so clients reconnect immediately', async () => {
  const { createServer } = require('../server/app');
  const server = createServer({ ...readConfig(), DATABASE_FILE: path.join(testRoot, 'shutdown.db') });
  await server.ready;
  await listen(server);
  const url = `ws://127.0.0.1:${server.address().port}/ws/presence`;
  const socket = new WebSocket(`${url}?app=live&stream=restart-room&connectionId=overlay-restart&role=observer`);
  await once(socket, 'message');

  const closed = once(socket, 'close');
  const stopped = new Promise((resolve) => server.shutdown(resolve));
  const [code] = await closed;
  assert.equal(code, 1012);
  await stopped;
});

test('rejects a profile name already used by another online user', async () => {
  const alice = await connectPresence('live', 'unique-names', 'viewer-alice', 'tab-alice', '小樱花');
  const bob = await connectPresence('live', 'unique-names', 'viewer-bob', 'tab-bob', '糖糖');

  bob.socket.send(JSON.stringify({ type: 'profile', requestId: 'duplicate-name', name: '小樱花', color: 'mint' }));
  const rejected = await bob.next(
    (message) => message.type === 'profile_result' && message.requestId === 'duplicate-name',
  );
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error, '该用户名已被其他用户使用');

  bob.socket.send(JSON.stringify({ type: 'chat', text: '我的名字没有变' }));
  const chatAfterRejection = await alice.next(
    (message) => message.type === 'chat_message' && message.message.text === '我的名字没有变',
  );
  assert.equal(chatAfterRejection.message.name, '糖糖');

  bob.socket.send(JSON.stringify({ type: 'profile', requestId: 'available-name', name: '新昵称', color: 'mint' }));
  const accepted = await bob.next(
    (message) => message.type === 'profile_result' && message.requestId === 'available-name',
  );
  assert.equal(accepted.ok, true);
  const presence = await alice.next(
    (message) => message.type === 'presence' && message.users.some((user) => user.name === '新昵称'),
  );
  assert.equal(presence.users.find((user) => user.id === 'viewer-bob').color, 'mint');

  await Promise.all([closeWebSocket(alice.socket), closeWebSocket(bob.socket)]);
});

test('marks only the signed-in owner as host and keeps others from using the host name', async () => {
  const owner = await account('register', 'badge_host');
  const profile = { title: '主播标识测试', description: '', host: { name: '小雨', color: 'pink' } };
  assert.equal((await api('/api/rooms/live/badge_host', admin, 'PUT', profile)).status, 200);
  const users = async (client, id) => {
    const presence = await client.next(
      (message) => message.type === 'presence' && message.users.some((user) => user.id === id),
    );
    return Object.fromEntries(presence.users.map((user) => [user.id, user]));
  };
  const said = (client, text) =>
    client.next((message) => message.type === 'chat_message' && message.message.text === text).then((m) => m.message);

  // 没有登录的人用主播名进房：照常进入，但名字会加后缀
  const fake = await connectPresence('live', 'badge_host', 'viewer-fake', 'tab-fake', '小雨');
  await said(fake, '小雨2 加入了房间');
  const host = await connectPresence('live', 'badge_host', 'viewer-owner', 'tab-owner', '小雨', owner);
  const online = await users(fake, 'viewer-owner');
  assert.equal(online['viewer-owner'].name, '小雨');
  assert.equal(online['viewer-owner'].host, true);
  assert.equal(online['viewer-fake'].name, '小雨2');
  assert.equal('host' in online['viewer-fake'], false);

  host.socket.send(JSON.stringify({ type: 'chat', text: '我是主播' }));
  const fromHost = await said(fake, '我是主播');
  assert.equal(fromHost.host, true);
  assert.equal(fromHost.name, '小雨');
  fake.socket.send(JSON.stringify({ type: 'chat', text: '我也是主播', host: true }));
  const fromFake = await said(host, '我也是主播');
  assert.equal('host' in fromFake, false);
  assert.equal(fromFake.name, '小雨2');

  // 换成看起来一样的写法也不行；主播改了名字，“主播”这个称呼也还是留着
  for (const name of ['小雨', '小\u200b雨', '小雨\u3164', '小雨 \u200b', '小\u2800雨', '主播', '主 播']) {
    fake.socket.send(JSON.stringify({ type: 'profile', requestId: name, name, color: 'mint' }));
    const result = await fake.next((message) => message.type === 'profile_result' && message.requestId === name);
    assert.equal(result.ok, false);
    assert.equal(result.error, '这个名字是主播专用的，请换一个');
  }

  // 观众 ID 对房间里所有人可见，借用房主的 ID 既拿不到标识，也改不了房主的名字
  const borrowed = await connectPresence('live', 'badge_host', 'viewer-owner', 'tab-borrowed', '捣乱的人');
  borrowed.socket.send(JSON.stringify({ type: 'profile', requestId: 'rename', name: '假的', color: 'mint' }));
  await borrowed.next((message) => message.type === 'profile_result' && message.ok);
  borrowed.socket.send(JSON.stringify({ type: 'chat', text: '借用房主的 ID' }));
  assert.equal('host' in (await said(host, '借用房主的 ID')), false);
  host.socket.send(JSON.stringify({ type: 'chat', text: '名字没变' }));
  assert.equal((await said(borrowed, '名字没变')).name, '小雨');
  const visitor = await connectPresence('live', 'badge_host', 'viewer-visitor', 'tab-visitor', '路人');
  assert.equal((await users(visitor, 'viewer-visitor'))['viewer-owner'].name, '小雨');

  // 退出登录后不再是房主
  assert.equal((await api('/api/auth/logout', owner, 'POST')).status, 200);
  host.socket.send(JSON.stringify({ type: 'chat', text: '已经退出登录' }));
  assert.equal('host' in (await said(fake, '已经退出登录')), false);
  await visitor.next(
    (message) => message.type === 'presence' && message.users.some((user) => user.id === 'viewer-owner' && !user.host),
  );
  await Promise.all([fake, host, borrowed, visitor].map(({ socket }) => closeWebSocket(socket)));
});

test('numbers duplicate names on entry without treating tabs of one viewer as duplicates', async () => {
  const longName = '一二三四五六七八九十一二三四五六七八';
  const nameOf = async (client, id) => {
    const presence = await client.next(
      (message) => message.type === 'presence' && message.users.some((user) => user.id === id),
    );
    return presence.users.find((user) => user.id === id).name;
  };
  const clients = [];
  const join = async (userId, tab, name) => {
    const client = await connectPresence('live', 'numbered-names', userId, tab, name);
    clients.push(client);
    return nameOf(client, userId);
  };
  assert.equal(await join('viewer-a', 'tab-a', '糖糖'), '糖糖');
  assert.equal(await join('viewer-b', 'tab-b', '糖糖'), '糖糖2');
  assert.equal(await join('viewer-c', 'tab-c', '糖糖'), '糖糖3');
  assert.equal(await join('viewer-a', 'tab-a-2', '糖糖'), '糖糖', 'another tab of the same viewer keeps the name');
  assert.equal(await join('viewer-b', 'tab-b-2', '糖糖2'), '糖糖2', 'reconnecting with the assigned name keeps it');
  assert.equal(await join('viewer-d', 'tab-d', longName), longName);
  assert.equal(await join('viewer-e', 'tab-e', longName), `${longName.slice(0, 17)}2`);
  assert.equal(await join('viewer-f', 'tab-f', '主播'), '主播2', 'the default host name is reserved as well');
  await Promise.all(clients.map(({ socket }) => closeWebSocket(socket)));
});

test('broadcasts chat while keeping unique-user join messages out of history', async () => {
  const alice = await connectPresence('live', 'chat', 'viewer-alice', 'tab-alice', '小樱花');
  const aliceJoined = await alice.next((message) => message.type === 'chat_message');
  assert.equal(aliceJoined.message.text, '小樱花 加入了房间');

  const aliceSecondTab = await connectPresence('live', 'chat', 'viewer-alice', 'tab-alice-2', '小樱花');
  const sameUserHistory = await aliceSecondTab.next((message) => message.type === 'chat_history');
  assert.equal(sameUserHistory.messages.length, 0);

  const bob = await connectPresence('live', 'chat', 'viewer-bob', 'tab-bob', '糖糖');
  const bobHistory = await bob.next((message) => message.type === 'chat_history');
  assert.equal(bobHistory.messages.length, 0);

  const bobJoinedForAlice = await alice.next(
    (message) => message.type === 'chat_message' && message.message.type === 'system',
  );
  assert.equal(bobJoinedForAlice.message.text, '糖糖 加入了房间');

  await closeWebSocket(aliceSecondTab.socket);
  await bob.next(
    (message) =>
      message.type === 'presence' && message.users.find((user) => user.id === 'viewer-alice')?.connections === 1,
  );
  await assert.rejects(
    alice.next((message) => message.type === 'chat_message' && message.message.text === '小樱花 离开了房间', 100),
    /presence message timeout/,
  );

  alice.socket.send(JSON.stringify({ type: 'chat', text: '晚上好，能看到吗？' }));
  const received = await bob.next((message) => message.type === 'chat_message' && !message.message.type);
  assert.equal(received.roomId, 'live/chat');
  assert.equal(received.message.authorId, 'viewer-alice');
  assert.equal(received.message.name, '小樱花');
  assert.equal(received.message.text, '晚上好，能看到吗？');

  const longMessage = '长'.repeat(60);
  alice.socket.send(JSON.stringify({ type: 'chat', text: longMessage }));
  const truncated = await bob.next(
    (message) => message.type === 'chat_message' && message.message.text.startsWith('长'),
  );
  assert.equal(truncated.message.text, '长'.repeat(50));

  const uploaded = await uploadTestPng();
  alice.socket.send(
    JSON.stringify({ type: 'chat_image', imageUrl: uploaded.url, width: 1, height: 1, text: '这是刚才的截图' }),
  );
  const receivedImage = await bob.next(
    (message) => message.type === 'chat_message' && message.message.contentType === 'image',
  );
  assert.equal(receivedImage.message.imageUrl, uploaded.url);
  assert.equal(receivedImage.message.width, 1);
  assert.equal(receivedImage.message.height, 1);
  assert.equal(receivedImage.message.text, '这是刚才的截图');

  const charlie = await connectPresence('live', 'chat', 'viewer-charlie', 'tab-charlie', '阿北');
  const charlieHistory = await charlie.next((message) => message.type === 'chat_history');
  assert.equal(
    charlieHistory.messages.some((message) => message.type === 'system'),
    false,
  );
  assert.equal(
    charlieHistory.messages.some((message) => message.text === '晚上好，能看到吗？'),
    true,
  );
  assert.equal(charlieHistory.messages.at(-1).imageUrl, uploaded.url);

  await closeWebSocket(alice.socket);
  const aliceLeft = await bob.next(
    (message) => message.type === 'chat_message' && message.message.text === '小樱花 离开了房间',
  );
  assert.equal(aliceLeft.message.text, '小樱花 离开了房间');

  await Promise.all([closeWebSocket(bob.socket), closeWebSocket(charlie.socket)]);
});

test('persists separate SRS and LiveKit NATMap state', async () => {
  const srsPayload = { ip: '175.155.112.28', port: 29575, protocol: 'UDP' };
  const srsUpdated = await fetch(`${baseUrl}/internal/srs-natmap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NATMap-Token': 'test-natmap-secret' },
    body: JSON.stringify(srsPayload),
  });
  assert.equal(srsUpdated.status, 200);
  assert.equal((await srsUpdated.json()).eip, '175.155.112.28:29575');

  const liveKitPayload = { ip: '175.155.112.28', port: 31234, protocol: 'UDP' };
  const liveKitUpdated = await fetch(`${baseUrl}/internal/livekit-natmap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NATMap-Token': 'test-natmap-secret' },
    body: JSON.stringify(liveKitPayload),
  });
  assert.equal(liveKitUpdated.status, 200);
  assert.equal((await liveKitUpdated.json()).eip, '175.155.112.28:31234');

  const srsCurrent = await fetch(`${baseUrl}/rtc/srs-natmap.json`);
  assert.equal(srsCurrent.status, 200);
  assert.equal(srsCurrent.headers.get('cache-control'), 'no-store');
  assert.equal((await srsCurrent.json()).eip, '175.155.112.28:29575');
  assert.equal(fs.existsSync(path.join(testRoot, 'srs-natmap.json')), true);

  const liveKitCurrent = await fetch(`${baseUrl}/rtc/livekit-natmap.json`);
  assert.equal(liveKitCurrent.status, 200);
  assert.equal(liveKitCurrent.headers.get('cache-control'), 'no-store');
  assert.equal((await liveKitCurrent.json()).eip, '175.155.112.28:31234');
  assert.equal(fs.existsSync(path.join(testRoot, 'livekit-natmap.json')), true);
});

test('keeps WHEP anonymous while authenticating the unchanged SDP request to SRS', async () => {
  const offer = 'v=0\r\na=ice-ufrag:test\r\n';
  const response = await fetch(`${baseUrl}/rtc/v1/whep/?app=live&stream=livestream&eip=175.155.112.28%3A29575`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: offer,
  });

  assert.equal(response.status, 201);
  assert.equal(await response.text(), 'v=0\r\na=ice-lite\r\n');
  const playToken = new URL(requests.at(-1).url, baseUrl).searchParams.get('play_token');
  assert.ok(playToken);
  assert.deepEqual(requests.at(-1), {
    method: 'POST',
    url: `/rtc/v1/whep/?app=live&stream=livestream&eip=175.155.112.28:29575&play_token=${playToken}`,
    contentType: 'application/sdp',
    authorization: 'Bearer test-srs-api-secret',
    body: offer,
  });
});

test('answers at once with a readable reason when SRS is unreachable', async (t) => {
  const stopped = http.createServer();
  await listen(stopped);
  const SRS_API_ORIGIN = `http://127.0.0.1:${stopped.address().port}`;
  await close(stopped);
  const { createServer } = require('../server/app');
  const server = createServer({ ...readConfig(), DATABASE_FILE: path.join(testRoot, 'srs-down.db'), SRS_API_ORIGIN });
  await listen(server);
  t.after(() => close(server));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/rtc/v1/whep/?app=live&stream=livestream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: 'v=0\r\n',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: '直播服务器暂时连不上，请稍后再试' });
});

test('logs proxied requests under their public path and without credentials', async (t) => {
  const lines = [];
  t.mock.method(console, 'log', (...args) => lines.push(args.slice(1).join(' ')));
  await (await whep('live', 'livestream')).text();
  await (await fetch(`${baseUrl}/players/js/x.js?token=secret`)).text();
  assert.deepEqual(lines, ['POST /rtc/v1/whep/ 201', 'GET /players/js/x.js 201']);
});

test('keeps the upstream service token out of static proxies and public configuration', async () => {
  const direct = await fetch(`http://127.0.0.1:${fakeSrs.address().port}/rtc/v1/whip/?app=live&stream=direct`, {
    method: 'POST',
  });
  assert.equal(direct.status, 401);
  const priorRequests = requests.length;
  const forbidden = await fetch(`${baseUrl}/rtc/v1/whip/?app=live&stream=direct`, {
    method: 'POST',
    headers: { Authorization: 'Bearer test-srs-api-secret' },
  });
  assert.equal(forbidden.status, 403, 'the service token is not a room publishing credential');
  assert.equal(requests.length, priorRequests, 'rejected publishing must not reach SRS');
  await fetch(`${baseUrl}/players/probe`);
  assert.equal(requests.at(-1).authorization, undefined, 'static resources do not receive the service token');
  const publicConfig = await (await fetch(`${baseUrl}/api/config`)).text();
  assert.ok(!publicConfig.includes('test-srs-api-secret'));
});

test('requires login, room approval and a scoped credential to publish without changing SDP', async () => {
  const publisher = await account('register', 'publisher');
  const guest = await fetch(`${baseUrl}/rtc/v1/whip/?app=live&stream=publisher`, { method: 'POST' });
  assert.equal(guest.status, 403);
  assert.equal(
    (await api('/api/publish/credentials', publisher, 'POST', { app: 'live', stream: 'publisher' })).status,
    403,
  );
  const application = await api('/api/publish/requests', publisher, 'POST', {
    app: 'live',
    stream: 'publisher',
    reason: 'Camera stream',
  });
  assert.equal(application.status, 201);
  const grant = await application.json();
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, publisher, 'PATCH', { decision: 'approved', mode: 'permanent' }))
      .status,
    403,
  );
  assert.equal(
    (await api('/api/publish/credentials', publisher, 'POST', { app: 'live', stream: 'publisher' })).status,
    403,
  );
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  const credentials = await (
    await api('/api/publish/credentials', publisher, 'POST', { app: 'live', stream: 'publisher' })
  ).json();
  assert.ok(credentials.token);
  const offer = 'v=0\r\na=sendonly\r\n';
  const response = await fetch(`${baseUrl}/rtc/v1/whip/?app=live&stream=publisher&eip=175.155.112.28%3A29575`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${credentials.token}` },
    body: offer,
  });

  assert.equal(response.status, 201);
  assert.equal(await response.text(), 'v=0\r\na=ice-lite\r\n');
  const hookToken = new URL(requests.at(-1).url, baseUrl).searchParams.get('publish_token');
  assert.ok(hookToken);
  assert.notEqual(hookToken, credentials.token);
  assert.deepEqual(requests.at(-1), {
    method: 'POST',
    url: `/rtc/v1/whip/?app=live&stream=publisher&eip=175.155.112.28:29575&publish_token=${hookToken}`,
    contentType: 'application/sdp',
    authorization: 'Bearer test-srs-api-secret',
    body: offer,
  });
  assert.equal((await hook(hookToken, 'publisher')).status, 200);
  assert.equal((await hook(hookToken, 'publisher')).status, 403, 'SRS hook tickets are single-use');
  assert.equal((await hook(credentials.token, 'publisher')).status, 200);
  assert.equal((await hook(credentials.token, 'someone-else')).status, 403);
  assert.equal((await hook('forged', 'publisher')).status, 403);
  assert.equal((await fetch(`${baseUrl}/rtc/v1/publish/`, { method: 'POST' })).status, 403);
  assert.equal((await fetch(`${baseUrl}/rtc/v1/whep/?action=publish`, { method: 'POST' })).status, 403);
  assert.equal((await fetch(`${baseUrl}/srs/api/v1/clients/`)).status, 403);
  const other = await account('register', 'other_publisher');
  assert.equal(
    (await api('/api/publish/requests', other, 'POST', { app: 'live', stream: 'publisher', reason: 'Steal room' }))
      .status,
    400,
  );
  assert.equal(
    (await api('/api/publish/credentials', other, 'POST', { app: 'live', stream: 'publisher' })).status,
    403,
  );
  assert.equal((await api('/api/rooms/live/another-room', publisher, 'PUT', {})).status, 403);
  assert.equal((await api('/api/admin/streams', publisher)).status, 403);

  liveStreams = [
    {
      id: 'stream-camera',
      app: 'live',
      name: 'publisher',
      clients: 4,
      kbps: { recv_30s: 3200 },
      publish: { active: true, cid: 'camera-client' },
    },
  ];
  const listing = await (await api('/api/admin/streams', admin)).json();
  assert.equal(listing.streams[0].grant.username, 'publisher');
  assert.equal(listing.streams[0].clients, 3);
  assert.equal((await api('/api/admin/streams/kick', admin, 'POST', { app: 'live', stream: 'publisher' })).status, 200);
  assert.equal(liveStreams.length, 0);
  assert.equal((await hook(credentials.token, 'publisher')).status, 403);
  assert.equal(
    (await api('/api/publish/credentials', publisher, 'POST', { app: 'live', stream: 'publisher' })).status,
    403,
  );
  const self = await (await api('/api/publish/requests', publisher)).json();
  assert.equal(self.requests[0].effectiveStatus, 'suspended');
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  assert.equal((await hook(credentials.token, 'publisher')).status, 403, 'reapproval must not revive old credentials');
  assert.equal(
    (await api('/api/publish/credentials', publisher, 'POST', { app: 'live', stream: 'publisher' })).status,
    200,
  );
});

test('forwards literal media endpoints to SRS for both publishing and playback without decoding other query values', async () => {
  const publisher = await account('login', 'publisher');
  const { token } = await (
    await api('/api/publish/credentials', publisher, 'POST', { app: 'live', stream: 'publisher' })
  ).json();
  for (const endpoint of ['192.168.100.101:8003', 'media.example.com:8003', '[2001:db8::101]:8003']) {
    for (const value of [endpoint, encodeURIComponent(endpoint)]) {
      for (const route of ['whip', 'whep']) {
        const response = await fetch(
          `${baseUrl}/rtc/v1/${route}/?app=live&stream=publisher&eip=${value}&note=keep%26this%3Dvalue`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
            body: 'v=0\r\n',
          },
        );
        assert.equal(response.status, 201);
        // SRS reads eip directly from the query rather than URL-decoding it.
        const upstreamQuery = requests.at(-1).url.split('?')[1];
        assert.equal(
          upstreamQuery.split('&').find((part) => part.startsWith('eip=')),
          `eip=${endpoint}`,
        );
        assert.ok(upstreamQuery.split('&').includes('note=keep%26this%3Dvalue'));
        assert.equal(requests.at(-1).authorization, 'Bearer test-srs-api-secret');
      }
    }
  }
});

test('derives the room from the account, rejects forged identities, and serializes duplicate applications', async () => {
  const user = await account('register', 'single_room_user');
  const apply = (stream, app = 'live') =>
    api('/api/publish/requests', user, 'POST', { app, stream, reason: 'One room only' });
  assert.equal((await apply('one-room-a')).status, 400, 'a client cannot choose another stream');
  assert.equal((await apply(user.user.username, 'another-app')).status, 400, 'a client cannot choose another app');
  const results = await Promise.all([
    api('/api/publish/requests', user, 'POST', { reason: 'Canonical room' }),
    apply(user.user.username),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [201, 409]);
  const first = await results.find((response) => response.status === 201).json();
  assert.equal(first.app, 'live');
  assert.equal(first.stream, 'single_room_user');
  assert.equal(first.roomId, 'live/single_room_user');
  const readRequests = async () => (await (await api('/api/publish/requests', user)).json()).requests;
  assert.equal((await readRequests()).length, 1);
  assert.equal((await apply(first.stream)).status, 409, 'a pending application cannot be duplicated');
  assert.equal((await apply('second-room')).status, 400);
  assert.equal((await apply(first.stream, 'another-app')).status, 400, 'changing app cannot create another room');

  for (const mode of ['permanent', 'temporary']) {
    assert.equal(
      (await api(`/api/admin/requests/${first.id}`, admin, 'PATCH', { decision: 'approved', mode, hours: 1 })).status,
      200,
    );
    assert.equal((await apply('second-room')).status, 400, `${mode} approval cannot change the account room`);
    assert.equal((await apply(first.stream)).status, 409, 'active approval cannot be overwritten by an application');
  }
  let revision = first.revision;
  for (const decision of ['rejected', 'suspended']) {
    assert.equal((await api(`/api/admin/requests/${first.id}`, admin, 'PATCH', { decision })).status, 200);
    assert.equal((await apply('second-room')).status, 400, 'an inactive grant still belongs to the account room');
    const retry = await apply(first.stream);
    assert.equal(retry.status, 201);
    const renewed = await retry.json();
    assert.equal(renewed.id, first.id);
    assert.equal(renewed.roomId, first.roomId);
    assert.equal(renewed.status, 'pending');
    assert.notEqual(renewed.revision, revision);
    revision = renewed.revision;
    assert.equal((await readRequests()).length, 1);
  }

  const other = await account('register', 'single_room_other');
  assert.equal(
    (
      await api('/api/publish/requests', other, 'POST', {
        app: first.app,
        stream: first.stream,
        reason: 'Claim occupied room',
      })
    ).status,
    400,
  );
  assert.equal((await api('/api/publish/requests', other, 'POST', { reason: 'Own room' })).status, 201);
});

test('protects sessions and admin mutations against forgery and cross-site requests', async () => {
  assert.equal((await api('/api/admin/requests')).status, 401);
  const csrf = await fetch(`${baseUrl}/api/rooms/live/test`, {
    method: 'PUT',
    headers: { Cookie: admin.cookie, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(csrf.status, 403);
  const crossSite = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ username: 'test_admin', password: 'test-admin-password-123' }),
  });
  assert.equal(crossSite.status, 403);
  const formLogin = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', body: 'username=test_admin' });
  assert.equal(formLogin.status, 415);
  const user = await account('register', 'session_user');
  assert.match(user.setCookie, /HttpOnly/i);
  assert.match(user.setCookie, /SameSite=Strict/i);
  assert.equal((await api('/api/auth/me', user)).status, 200);
  const response = await api('/api/auth/logout', user, 'POST');
  assert.equal(response.status, 200);
  assert.equal((await api('/api/publish/requests', user)).status, 401);
  const stored = readDatabase(path.join(testRoot, 'app.db')).raw;
  assert.ok(!stored.includes(user.cookie.split('=')[1]));
});

test('renews a web session in use so its broadcast outlives seven days, and still ends idle or signed-out ones', async (t) => {
  const fixture = await obsFixture(t);
  // 主服务的定时检查也会读 liveStreams，并断开它不认识的推流
  t.mock.method(appServer.listeners('request')[0].locals.auth, 'enforceExpiry', async () => {});
  t.after(() => {
    liveStreams = [];
  });
  const { user } = await fixture.approve('renew_host');
  const day = 86400000;
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const me = async (session) => {
    const response = await fixture.send('/api/auth/me', session);
    return { cookie: response.headers.get('set-cookie'), ...(await response.json()) };
  };

  assert.equal((await me(user)).cookie, null, 'a recent login is not rewritten on every request');
  const { token } = await (
    await fixture.send('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'renew_host' })
  ).json();
  assert.equal((await fixture.publishHook(token, 'renew_host', 'renew-client')).status, 200);
  liveStreams = [
    { id: 'renew-stream', app: 'live', name: 'renew_host', publish: { active: true, cid: 'renew-client' } },
  ];

  now = start + 6 * day;
  // 写不进数据库时（例如磁盘满了）照常认这次登录，下次再续
  const database = new Database(fixture.stateFile);
  database.exec("CREATE TRIGGER disk_full BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  const unsaved = await me(user);
  assert.equal(unsaved.user.username, 'renew_host');
  assert.equal(unsaved.cookie, null);
  database.exec('DROP TRIGGER disk_full');
  database.close();

  const renewed = await me(user);
  assert.equal(renewed.cookie.split(';')[0], user.cookie, 'renewal keeps the session the broadcast belongs to');
  assert.match(renewed.cookie, /Max-Age=604800;/);
  assert.equal(renewed.csrf, user.csrf);
  assert.equal((await me(user)).cookie, null);
  now = start + 8 * day;
  await fixture.enforce();
  assert.equal(liveStreams.length, 1, 'a renewed session keeps its broadcast');

  // 退出登录和续期同时发生时，会话不能被续回来
  const leaving = await fixture.account('login', 'renew_host');
  now += 2 * day;
  await Promise.all([fixture.send('/api/auth/logout', leaving, 'POST'), me(leaving)]);
  assert.equal((await me(leaving)).user, null);

  // 上次续期是第 6 天，闲置满 7 天后失效，直播也随之断开
  const removed = once(fakeSrs, 'publisher-removed', { signal: AbortSignal.timeout(8000) });
  now = start + 13 * day;
  const expired = await me(user);
  assert.equal(expired.user, null);
  assert.equal(expired.cookie, null);
  await fixture.enforce();
  await removed;
  assert.equal(liveStreams.length, 0);
});

test('accepts 8–128 character registration passwords and rejects invalid lengths', async () => {
  for (const password of [
    'short12',
    'x'.repeat(129),
    12345678,
    '中文密码12345678',
    'ｆｕｌｌｗｉｄｔｈ',
    'tab\tpassword',
  ]) {
    const response = await api('/api/auth/register', null, 'POST', { username: 'password_length_user', password });
    assert.equal(response.status, 400);
  }
  for (const length of [8, 128]) {
    const username = `password_length_${length}`;
    const password = 'x'.repeat(length);
    const registered = await account('register', username, password);
    const loggedIn = await account('login', username, password);
    assert.equal(loggedIn.user.id, registered.user.id);
  }
});

test('limits registrations per IP across restarts while legacy non-ASCII passwords still log in', async () => {
  const { createServer } = require('../server/app');
  const filename = path.join(fs.mkdtempSync(path.join(testRoot, 'register-limit-')), 'app.db');
  const config = readConfig({ ...process.env, DATABASE_FILE: filename, REGISTER_LIMIT_PER_IP: '2' });
  let server = createServer(config);
  await listen(server);
  const send = (route, body, ip) =>
    fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
      body: JSON.stringify(body),
    });
  const register = (username, ip) => send('/api/auth/register', { username, password: 'limit-password-1' }, ip);
  try {
    assert.equal((await register('limit_a', '203.0.113.50')).status, 201);
    assert.equal((await register('limit_a', '203.0.113.50')).status, 409, 'failed attempts do not count');
    assert.equal((await register('limit_b', '203.0.113.50')).status, 201);
    const limited = await register('limit_c', '203.0.113.50');
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error || '', /注册/);
    assert.equal((await register('limit_d', '203.0.113.51')).status, 201, 'other visitors can still register');
    await close(server);
    server = createServer(config);
    await listen(server);
    assert.equal((await register('limit_e', '203.0.113.50')).status, 429, 'the limit survives a restart');
    const audit = readDatabase(filename).audit.filter((entry) => entry.action === 'register');
    assert.deepEqual(
      audit.map((entry) => entry.ip),
      ['203.0.113.50', '203.0.113.50', '203.0.113.51'],
    );

    // 早期注册的中文密码账号：登录与改密时的当前密码不受新格式限制
    const db = new Database(filename);
    db.prepare("UPDATE users SET password = '中文旧密码123' WHERE username = 'limit_d'").run();
    db.close();
    await close(server);
    server = createServer(config);
    await listen(server);
    const loggedIn = await send('/api/auth/login', { username: 'limit_d', password: '中文旧密码123' }, '203.0.113.52');
    assert.equal(loggedIn.status, 200);
    const { csrf } = await loggedIn.json();
    const change = (newPassword) =>
      fetch(`http://127.0.0.1:${server.address().port}/api/auth/password`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
          Cookie: loggedIn.headers.get('set-cookie').split(';')[0],
        },
        body: JSON.stringify({ currentPassword: '中文旧密码123', newPassword }),
      });
    assert.equal((await change('新的中文密码abc')).status, 400);
    assert.equal((await change('ascii-password-2')).status, 200);
  } finally {
    await close(server);
  }
});

test('persists plaintext account passwords and authenticates them after restart without exposing them', async () => {
  const { createServer } = require('../server/app');
  const filename = path.join(testRoot, 'plaintext.db');
  const config = readConfig({ ...process.env, DATABASE_FILE: filename });
  let server = createServer(config);
  await listen(server);
  const password = ' literal:"ascii"-password ';
  const send = (route, body) =>
    fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  try {
    const registered = await send('/api/auth/register', { username: 'plain_user', password });
    assert.equal(registered.status, 201);
    const registeredUser = (await registered.json()).user;
    assert.deepEqual(Object.keys(registeredUser).sort(), ['id', 'role', 'username']);
    assert.equal(registeredUser.role, 'user');
    const state = readDatabase(filename);
    assert.equal(state.users.find((user) => user.username === 'plain_user').password, password);
    assert.equal(state.users.find((user) => user.role === 'admin').password, config.ADMIN_PASSWORD);
    await close(server);
    server = createServer({ ...config, ADMIN_PASSWORD: 'changed-bootstrap-password' });
    await listen(server);
    const rejected = await send('/api/auth/login', { username: 'plain_user', password: password.trim() });
    assert.equal(rejected.status, 401, 'password matching preserves whitespace');
    assert.equal((await send('/api/auth/login', { username: 'missing_user', password })).status, 401);
    const loggedIn = await send('/api/auth/login', { username: 'plain_user', password });
    assert.equal(loggedIn.status, 200);
    assert.deepEqual((await loggedIn.json()).user, registeredUser);
    const me = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/me`, {
      headers: { Cookie: loggedIn.headers.get('set-cookie').split(';')[0] },
    });
    assert.deepEqual((await me.json()).user, registeredUser);
    const adminLogin = await send('/api/auth/login', {
      username: config.ADMIN_USERNAME,
      password: config.ADMIN_PASSWORD,
    });
    assert.equal(adminLogin.status, 200, 'restart must not overwrite the saved administrator password');
    assert.equal((await adminLogin.json()).user.role, 'admin');
  } finally {
    await close(server);
  }
});

test('lets administrators reveal an account password on demand and audits each reveal', async () => {
  const user = await account('register', 'reveal_user', 'reveal-password-123');
  const route = `/api/admin/users/${user.user.id}/password`;
  const list = await (await api('/api/admin/users', admin)).text();
  assert.ok(!list.includes('reveal-password-123'), 'the user list never carries passwords');
  assert.equal((await api(route, null)).status, 401);
  assert.equal((await api(route, user)).status, 403);
  assert.equal((await api('/api/admin/users/missing-user/password', admin)).status, 404);
  const revealed = await api(route, admin);
  assert.equal(revealed.status, 200);
  assert.equal(revealed.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await revealed.json(), { password: 'reveal-password-123' });
  const audit = readDatabase(path.join(testRoot, 'app.db')).audit.filter(
    (entry) => entry.action === 'view_password' && entry.userId === user.user.id,
  );
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor, admin.user.id);
  assert.ok(!JSON.stringify(audit).includes('reveal-password-123'));
});

test('imports legacy JSON state into a new database once and leaves the files untouched', async () => {
  const { createServer } = require('../server/app');
  const directory = fs.mkdtempSync(path.join(testRoot, 'legacy-'));
  const authFile = path.join(directory, 'auth.json');
  const roomsFile = path.join(directory, 'rooms.json');
  const legacyAuth = {
    version: 1,
    users: [
      {
        id: 'legacy-admin',
        username: 'legacy_admin',
        password: 'legacy-admin-pass',
        role: 'admin',
        createdAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 'legacy-user',
        username: 'legacy_user',
        password: 'legacy-user-pass',
        role: 'user',
        createdAt: '2025-01-02T00:00:00.000Z',
      },
    ],
    sessions: [],
    grants: [
      {
        id: 'legacy-grant',
        roomId: 'live/legacy_user',
        app: 'live',
        stream: 'legacy_user',
        userId: 'legacy-user',
        reason: '旧数据',
        status: 'approved',
        mode: 'permanent',
        expiresAt: null,
        note: '',
        revision: 'legacy-revision',
        requestedAt: '2025-01-03T00:00:00.000Z',
      },
    ],
    tickets: [],
    audit: [{ action: 'approved', grantId: 'legacy-grant', actor: 'legacy-admin', at: '2025-01-03T00:00:00.000Z' }],
    roomAccess: {
      'live/legacy_user': {
        visibility: 'private',
        allowedUserIds: ['legacy-admin'],
        ownerId: 'legacy-user',
        revision: 'r1',
      },
    },
    publishers: {},
  };
  const legacyRooms = {
    version: 1,
    rooms: {
      'live/legacy_user': {
        id: 'live/legacy_user',
        app: 'live',
        stream: 'legacy_user',
        title: '旧房间',
        description: '从 JSON 导入',
        category: '游戏',
        capacity: 8,
        host: { id: 'host:live/legacy_user', name: '旧主播', avatar: '旧', color: 'sky' },
        updatedAt: '2025-01-04T00:00:00.000Z',
      },
    },
  };
  fs.writeFileSync(authFile, JSON.stringify(legacyAuth));
  fs.writeFileSync(roomsFile, JSON.stringify(legacyRooms));
  const config = readConfig({
    ...process.env,
    DATABASE_FILE: path.join(directory, 'app.db'),
    AUTH_STATE_FILE: authFile,
    ROOMS_STATE_FILE: roomsFile,
  });
  let server = createServer(config);
  await listen(server);
  const origin = () => `http://127.0.0.1:${server.address().port}`;
  const login = async (username, password) => {
    const response = await fetch(`${origin()}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(response.status, 200);
    return { ...(await response.json()), cookie: response.headers.get('set-cookie').split(';')[0] };
  };
  try {
    const owner = await login('legacy_user', 'legacy-user-pass');
    const requests = await (
      await fetch(`${origin()}/api/publish/requests`, { headers: { Cookie: owner.cookie } })
    ).json();
    assert.deepEqual(
      requests.requests.map((grant) => [grant.id, grant.effectiveStatus]),
      [['legacy-grant', 'approved']],
    );
    const room = await (
      await fetch(`${origin()}/api/rooms/live/legacy_user`, { headers: { Cookie: owner.cookie } })
    ).json();
    assert.equal(room.title, '旧房间');
    assert.equal(room.visibility, 'private');
    assert.equal((await fetch(`${origin()}/api/rooms/live/legacy_user`)).status, 401);
    assert.equal(readDatabase(config.DATABASE_FILE).audit[0].grantId, 'legacy-grant');

    // 导入只发生一次：之后修改 JSON 文件不影响数据库
    await close(server);
    fs.writeFileSync(authFile, JSON.stringify({ ...legacyAuth, users: [] }));
    server = createServer(config);
    await listen(server);
    await login('legacy_admin', 'legacy-admin-pass');
    assert.ok(fs.existsSync(roomsFile), 'legacy files are kept for rollback');
  } finally {
    await close(server);
  }
});

test('isolates login rate limits by the client IP behind a trusted proxy', async () => {
  const attempt = (ip) =>
    fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
      body: JSON.stringify({ username: 'missing_account', password: 'incorrect-password' }),
    });
  for (let index = 0; index < 30; index++) assert.equal((await attempt('203.0.113.20')).status, 401);
  const limited = await attempt('203.0.113.20');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await attempt('203.0.113.21')).status, 401, 'another visitor is not locked out');
  assert.equal(
    (await attempt('198.51.100.1, 203.0.113.20')).status,
    429,
    'forged leftmost forwarding entries cannot bypass the limit',
  );
});

test('allows WHIP resource cleanup while denying uncredentialed deletion', async () => {
  const missing = await fetch(`${baseUrl}/rtc/v1/whip/?action=delete`, { method: 'DELETE' });
  assert.equal(missing.status, 403);
  const resource =
    '/rtc/v1/whip/?action=delete&token=srs-session-secret&app=live&stream=publisher&session=local:remote';
  const cleanup = await fetch(`${baseUrl}${resource}`, { method: 'DELETE' });
  assert.equal(cleanup.status, 201, 'SRS validates its resource token; the proxy must forward cleanup');
  assert.equal(requests.at(-1).url, resource);
  assert.equal(requests.at(-1).method, 'DELETE');
  assert.equal(requests.at(-1).authorization, 'Bearer test-srs-api-secret');
  const whep = await fetch(`${baseUrl}/rtc/v1/whep?app=live&stream=publisher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp' },
    body: 'v=0\r\n',
  });
  assert.equal(whep.status, 201);
  const playToken = new URL(requests.at(-1).url, baseUrl).searchParams.get('play_token');
  assert.ok(playToken);
  assert.equal(requests.at(-1).url, `/rtc/v1/whep/?app=live&stream=publisher&play_token=${playToken}`);
});

test('expires temporary approval and disconnects an already publishing stream', async (t) => {
  const user = await account('register', 'temporary');
  const grant = await (
    await api('/api/publish/requests', user, 'POST', { app: 'live', stream: 'temporary', reason: 'Temporary event' })
  ).json();
  assert.equal(
    (
      await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', {
        decision: 'approved',
        mode: 'temporary',
        hours: 0,
      })
    ).status,
    400,
  );
  const approved = await (
    await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'temporary', hours: 1 })
  ).json();
  assert.ok(Date.parse(approved.expiresAt) > Date.now() + 3500000);
  const credentials = await (
    await api('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'temporary' })
  ).json();
  assert.equal((await hook(credentials.token, 'temporary')).status, 200);
  liveStreams = [
    { id: 'temporary-stream', app: 'live', name: 'temporary', publish: { active: true, cid: 'temporary-client' } },
  ];
  const realNow = Date.now;
  t.mock.method(Date, 'now', () => realNow() + 2 * 3600000);
  assert.equal((await hook(credentials.token, 'temporary')).status, 403);
  assert.equal((await api('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'temporary' })).status, 403);
  assert.equal((await (await api('/api/publish/requests', user)).json()).requests[0].effectiveStatus, 'expired');
  if (liveStreams.length) await once(fakeSrs, 'publisher-removed', { signal: AbortSignal.timeout(8000) });
  assert.equal(liveStreams.length, 0);
  assert.equal(
    (
      await api('/api/publish/requests', user, 'POST', {
        app: 'live',
        stream: 'different-temporary',
        reason: 'Try another room',
      })
    ).status,
    400,
  );
  const reapplied = await api('/api/publish/requests', user, 'POST', {
    app: 'live',
    stream: 'temporary',
    reason: 'Next event in the same room',
  });
  assert.equal(reapplied.status, 201);
  assert.equal((await reapplied.json()).id, grant.id);
  assert.equal((await (await api('/api/publish/requests', user)).json()).requests.length, 1);
});

test('keeps revocation durable when SRS is unavailable and preserves it across restart', async () => {
  const user = await account('register', 'durable');
  const grant = await (
    await api('/api/publish/requests', user, 'POST', { app: 'live', stream: 'durable', reason: 'Persist me' })
  ).json();
  await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' });
  const credentials = await (
    await api('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'durable' })
  ).json();
  srsUnavailable = true;
  try {
    assert.equal((await api('/api/admin/streams', admin)).status, 502);
    assert.equal((await api('/api/admin/streams/kick', admin, 'POST', { app: 'live', stream: 'durable' })).status, 502);
    assert.equal((await hook(credentials.token, 'durable')).status, 403);
  } finally {
    srsUnavailable = false;
  }
  const { createServer } = require('../server/app');
  const restarted = createServer();
  await listen(restarted);
  try {
    const url = `http://127.0.0.1:${restarted.address().port}`;
    const response = await fetch(`${url}/api/publish/requests`, { headers: { Cookie: user.cookie } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).requests[0].effectiveStatus, 'suspended');
    const denied = await fetch(`${url}/rtc/v1/whip/?app=live&stream=durable`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credentials.token}` },
    });
    assert.equal(denied.status, 403);
  } finally {
    await close(restarted);
  }
});

test('lets permanent room owners edit their own profiles and exposes an anonymous live directory', async (t) => {
  const owner = await account('register', 'room_owner');
  const other = await account('register', 'other_owner');
  const fixed = await (
    await api('/api/publish/requests', owner, 'POST', {
      app: 'live',
      stream: 'room_owner',
      reason: 'private application reason',
    })
  ).json();
  const temporary = await (
    await api('/api/publish/requests', other, 'POST', {
      app: 'live',
      stream: 'other_owner',
      reason: 'private event reason',
    })
  ).json();
  const profile = {
    title: '游戏小屋',
    description: '每晚一起玩游戏',
    host: { name: '房主小明', color: 'mint' },
    app: 'forged-app',
    ownerId: other.user.id,
  };
  assert.equal((await api('/api/rooms/live/room_owner', owner, 'PUT', profile)).status, 403);
  await api(`/api/admin/requests/${fixed.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' });
  await api(`/api/admin/requests/${temporary.id}`, admin, 'PATCH', {
    decision: 'approved',
    mode: 'temporary',
    hours: 2,
  });
  const saved = await api('/api/rooms/live/room_owner', owner, 'PUT', profile);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).id, 'live/room_owner', 'metadata cannot change room identity');
  assert.equal((await api('/api/rooms/live/room_owner', other, 'PUT', profile)).status, 403);
  assert.equal((await api('/api/rooms/live/other_owner', other, 'PUT', profile)).status, 403);
  assert.equal((await api('/api/rooms/live/room_owner', null, 'PUT', profile)).status, 401);

  const actualNow = Date.now;
  let advance = 0;
  t.mock.method(Date, 'now', () => actualNow() + advance);
  try {
    liveStreams = [];
    const offline = await (await api('/api/directory')).json();
    assert.equal(offline.liveStatusAvailable, true);
    const room = offline.rooms.find((item) => item.id === 'live/room_owner');
    assert.equal(room.title, profile.title);
    assert.equal(room.host.name, profile.host.name);
    assert.equal(room.live, false);
    assert.equal(room.permanent, true);
    assert.ok(!offline.rooms.some((item) => item.id === 'live/other_owner'));
    assert.ok(!JSON.stringify(offline).includes('private application reason'));
    assert.ok(!JSON.stringify(offline).includes(owner.user.id));
    assert.ok(!JSON.stringify(offline).includes('revision'));
    const watchLive = async () => (await (await api('/api/watch/access?app=live&stream=room_owner')).json()).live;
    assert.equal(await watchLive(), false);

    liveStreams = [
      {
        id: 'fixed-stream',
        app: 'live',
        name: 'room_owner',
        clients: 8,
        publish: { active: true, cid: 'fixed-client' },
      },
      {
        id: 'event-stream',
        app: 'live',
        name: 'other_owner',
        clients: 3,
        publish: { active: true, cid: 'event-client' },
      },
      {
        id: 'rogue-stream',
        app: 'live',
        name: 'unapproved',
        clients: 5,
        publish: { active: true, cid: 'rogue-client' },
      },
    ];
    advance += 6000;
    const online = await (await api('/api/directory')).json();
    assert.equal(online.rooms[0].id, 'live/room_owner');
    assert.equal(online.rooms[0].viewers, 7);
    assert.equal(online.rooms[0].live, true);
    assert.equal(await watchLive(), true);
    assert.equal(online.rooms.find((item) => item.id === 'live/other_owner').permanent, false);
    assert.ok(!online.rooms.some((item) => item.id === 'live/unapproved'));
    const lookups = requests.filter((entry) => entry.url.startsWith('/api/v1/streams/')).length;
    await Promise.all(Array.from({ length: 6 }, () => api('/api/directory')));
    assert.equal(
      requests.filter((entry) => entry.url.startsWith('/api/v1/streams/')).length,
      lookups,
      'directory polls share the cached SRS snapshot',
    );

    advance += 6000;
    srsUnavailable = true;
    const unavailable = await (await api('/api/directory')).json();
    assert.equal(unavailable.liveStatusAvailable, false);
    assert.equal(unavailable.rooms.find((item) => item.id === 'live/room_owner').live, null);
    assert.equal(await watchLive(), null);
    srsUnavailable = false;
    await api(`/api/admin/requests/${fixed.id}`, admin, 'PATCH', { decision: 'suspended' });
    assert.equal((await api('/api/rooms/live/room_owner', owner, 'PUT', profile)).status, 403);
    const suspended = await (await api('/api/directory')).json();
    assert.ok(!suspended.rooms.some((item) => item.id === 'live/room_owner'));
    assert.equal(
      (await (await api('/api/rooms/live/room_owner')).json()).title,
      profile.title,
      'suspension preserves profile data',
    );
  } finally {
    liveStreams = [];
    srsUnavailable = false;
  }
});

test('preserves all room profiles during concurrent edits', async () => {
  const results = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      api(`/api/rooms/live/concurrent-${index}`, admin, 'PUT', {
        title: `Room ${index}`,
        description: '',
        host: { name: `Host ${index}`, color: 'pink' },
      }),
    ),
  );
  assert.ok(results.every((response) => response.status === 200));
  const listing = await (await api('/api/rooms')).json();
  for (let index = 0; index < 8; index++)
    assert.ok(listing.rooms.some((room) => room.id === `live/concurrent-${index}`));
});

test('gives administrators an approved personal room and scopes their publishing credentials to a target room', async () => {
  const listing = await (await api('/api/publish/requests', admin)).json();
  const ownRoom = listing.requests.find((item) => item.roomId === 'live/test_admin');
  assert.ok(ownRoom);
  assert.equal(ownRoom.status, 'approved');
  assert.equal(ownRoom.effectiveStatus, 'approved');
  assert.equal(ownRoom.mode, 'permanent');
  assert.equal(ownRoom.expiresAt, null);
  const repeated = await (await api('/api/publish/requests', admin)).json();
  assert.equal(repeated.requests.filter((item) => item.roomId === 'live/test_admin').length, 1);

  const target = { app: 'admin-events', stream: 'direct-camera' };
  const credential = await api('/api/publish/credentials', admin, 'POST', target);
  assert.equal(credential.status, 200);
  const { token } = await credential.json();
  assert.ok(token);
  const other = await account('register', 'admin_scope_user');
  assert.equal((await api('/api/publish/credentials', other, 'POST', target)).status, 403);
  const request = (stream) =>
    fetch(`${baseUrl}/rtc/v1/whip/?app=${target.app}&stream=${stream}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
      body: 'v=0\r\n',
    });
  assert.equal((await request('other-camera')).status, 403);
  assert.equal((await request(target.stream)).status, 201);
  const upstream = new URL(requests.at(-1).url, baseUrl);
  const hookToken = upstream.searchParams.get('publish_token');
  assert.ok(hookToken);
  assert.notEqual(hookToken, token);
  const hookBody = { action: 'on_publish', vhost: '__defaultVhost__', ...target, param: `?publish_token=${hookToken}` };
  assert.equal(
    (await api('/internal/srs/on-publish', null, 'POST', { ...hookBody, vhost: 'other-vhost' })).status,
    403,
  );
  assert.equal((await api('/internal/srs/on-publish', null, 'POST', hookBody)).status, 200);
  assert.equal((await api('/internal/srs/on-publish', null, 'POST', hookBody)).status, 403);
  assert.equal((await api('/api/publish/credentials', admin, 'POST', { app: '../bad', stream: 'room' })).status, 400);
});

test('keeps an account room reserved for its owner when an administrator publishes there first', async () => {
  const owner = await account('register', 'reserved_owner');
  const credential = await api('/api/publish/credentials', admin, 'POST', { app: 'live', stream: 'reserved_owner' });
  assert.equal(credential.status, 200);
  const { token } = await credential.json();
  assert.equal((await hook(token, 'reserved_owner')).status, 200);
  assert.deepEqual((await (await api('/api/publish/requests', owner)).json()).requests, []);
  const application = await api('/api/publish/requests', owner, 'POST', { reason: 'My reserved room' });
  assert.equal(application.status, 201, 'admin publishing must not claim another account room');
  const grant = await application.json();
  assert.equal(grant.userId, owner.user.id);
  assert.equal(grant.roomId, 'live/reserved_owner');
  assert.equal(
    (await api('/api/publish/credentials', owner, 'POST', { app: 'live', stream: 'reserved_owner' })).status,
    403,
  );
  assert.equal((await hook(token, 'reserved_owner')).status, 200, 'admin bypass remains valid after the owner applies');
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  assert.equal(
    (await api('/api/publish/credentials', owner, 'POST', { app: 'live', stream: 'reserved_owner' })).status,
    200,
  );
  const administrator = await (await api('/api/publish/requests', admin)).json();
  assert.ok(!administrator.requests.some((item) => item.roomId === 'live/reserved_owner'));
});

test('protects private room profiles, listings, playback, voice and presence for approved viewers only', async (t) => {
  const owner = await account('register', 'private_owner');
  const viewer = await account('register', 'private_viewer');
  const outsider = await account('register', 'private_outsider');
  const disabled = await account('register', 'private_disabled');
  const grant = await (await api('/api/publish/requests', owner, 'POST', { reason: 'Private room' })).json();
  const accessRoute = '/api/publish/rooms/live/private_owner/access';
  const access = { visibility: 'private', allowedUsernames: ['private_viewer'] };
  assert.equal((await api(accessRoute, owner, 'PUT', access)).status, 403, 'pending owners cannot set access');
  assert.equal(
    (
      await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', {
        decision: 'approved',
        mode: 'temporary',
        hours: 2,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await api('/api/rooms/live/private_owner', admin, 'PUT', {
        title: 'Private profile marker',
        description: 'Private description marker',
        host: { name: 'Private host', color: 'mint' },
      })
    ).status,
    200,
  );
  assert.equal((await api(accessRoute, null, 'PUT', access)).status, 401);
  assert.equal((await api(accessRoute, outsider)).status, 403);
  assert.equal((await api(accessRoute, outsider, 'PUT', access)).status, 403);
  assert.equal((await api(accessRoute, owner, 'PUT', { ...access, visibility: 'unknown' })).status, 400);
  assert.equal((await api(accessRoute, owner, 'PUT', { ...access, allowedUsernames: ['missing_viewer'] })).status, 400);
  assert.equal((await api(`/api/admin/users/${disabled.user.id}`, admin, 'PATCH', { disabled: true })).status, 200);
  assert.equal(
    (await api(accessRoute, owner, 'PUT', { ...access, allowedUsernames: ['private_disabled'] })).status,
    400,
  );
  const saved = await api(accessRoute, owner, 'PUT', access);
  assert.equal(saved.status, 200, 'temporary owners can manage viewing access');
  assert.equal((await saved.json()).visibility, 'private');
  const current = await (await api(accessRoute, owner)).json();
  assert.equal(current.visibility, 'private');
  assert.deepEqual(current.allowedUsernames, ['private_viewer']);
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  assert.equal(
    (await api(accessRoute, owner, 'PUT', access)).status,
    200,
    'permanent owners can manage viewing access',
  );

  const beforePlayback = requests.filter((item) => item.url.startsWith('/rtc/v1/whep')).length;
  for (const [session, expectedStatus] of [
    [null, 401],
    [outsider, 403],
  ]) {
    assert.equal((await api('/api/watch/access?app=live&stream=private_owner', session)).status, expectedStatus);
    assert.equal((await api('/api/rooms/live/private_owner', session)).status, expectedStatus);
    assert.equal((await whep('live', 'private_owner', session)).status, expectedStatus);
    assert.equal(
      (
        await api('/api/voice/token', session, 'POST', {
          app: 'live',
          stream: 'private_owner',
          identity: 'viewer:test',
          name: 'Viewer',
        })
      ).status,
      expectedStatus,
      'privacy is checked before missing LiveKit configuration',
    );
    for (const route of ['/api/directory', '/api/rooms']) {
      const listing = await (await api(route, session)).json();
      assert.ok(!listing.rooms.some((room) => room.id === 'live/private_owner'));
      assert.ok(!JSON.stringify(listing).includes('Private profile marker'));
      assert.ok(!JSON.stringify(listing).includes('Private description marker'));
    }
    await assertSocketDenied('live', 'private_owner', session);
    await assertSocketDenied('live', 'private_owner', session, 'observer');
    await assertSocketDenied('live', 'private_owner', session, 'viewer', viewer.user.id);
  }
  assert.equal(
    requests.filter((item) => item.url.startsWith('/rtc/v1/whep')).length,
    beforePlayback,
    'unauthorized offers never reach SRS',
  );

  for (const session of [viewer, owner, admin]) {
    const permission = await api('/api/watch/access?app=live&stream=private_owner', session);
    assert.equal(permission.status, 200);
    assert.equal((await permission.json()).canWatch, true);
    assert.equal(
      (await (await api('/api/watch/access?app=live&stream=private_owner', session)).json()).visibility,
      'private',
    );
    assert.equal((await api('/api/rooms/live/private_owner', session)).status, 200);
    assert.equal((await whep('live', 'private_owner', session)).status, 201);
    assert.equal(
      (
        await api('/api/voice/token', session, 'POST', {
          app: 'live',
          stream: 'private_owner',
          identity: 'viewer:test',
          name: 'Viewer',
        })
      ).status,
      503,
    );
    for (const route of ['/api/directory', '/api/rooms']) {
      assert.ok((await (await api(route, session)).json()).rooms.some((room) => room.id === 'live/private_owner'));
    }
    const socket = await connectPresence(
      'live',
      'private_owner',
      session.user.id,
      `tab-${session.user.id}`,
      session.user.username,
      session,
    );
    t.after(() => closeWebSocket(socket.socket));
    assert.equal((await socket.next((message) => message.type === 'presence')).roomId, 'live/private_owner');
    await closeWebSocket(socket.socket);
  }
  assert.equal(
    (
      await api('/api/publish/rooms/live/admin_private_room/access', admin, 'PUT', {
        visibility: 'private',
        allowedUsernames: [],
      })
    ).status,
    200,
    'administrators can manage any local room',
  );
  assert.equal((await api('/api/watch/access?app=live&stream=admin_private_room', admin)).status, 200);
  assert.equal((await api('/api/watch/access?app=live&stream=admin_private_room')).status, 401);
});

test('requires short-lived one-use playback tickets scoped to the room and viewer session', async (t) => {
  const viewer = await account('login', 'private_viewer');
  assert.equal((await playHook('', 'private_owner')).status, 403);
  assert.equal(
    (await playHook('', 'public_token_room')).status,
    403,
    'direct callbacks need a proxy-issued ticket even for public rooms',
  );
  assert.equal((await playHook('forged', 'private_owner')).status, 403);

  const publicToken = await playbackTicket('public_token_room');
  assert.equal((await playHook(publicToken, 'public_token_room')).status, 200);
  assert.equal((await playHook(publicToken, 'public_token_room')).status, 403, 'public tickets cannot be replayed');
  const forgedParameter = await fetch(
    `${baseUrl}/rtc/v1/whep/?app=live&stream=public_token_room&play_token=forged&play_token=another`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp' },
      body: 'v=0\r\n',
    },
  );
  assert.equal(forgedParameter.status, 201);
  const forwardedTokens = new URL(requests.at(-1).url, baseUrl).searchParams.getAll('play_token');
  assert.equal(forwardedTokens.length, 1, 'the proxy replaces user-provided play tokens');
  assert.notEqual(forwardedTokens[0], 'forged');
  assert.notEqual(forwardedTokens[0], 'another');
  let ticket = await playbackTicket('private_owner', viewer);
  assert.equal((await playHook(ticket, 'different_room')).status, 403);
  ticket = await playbackTicket('private_owner', viewer);
  assert.equal((await playHook(ticket, 'private_owner', { app: 'other-app' })).status, 403);
  ticket = await playbackTicket('private_owner', viewer);
  assert.equal((await playHook(ticket, 'private_owner', { vhost: 'other-vhost' })).status, 403);
  ticket = await playbackTicket('private_owner', viewer);
  assert.equal((await playHook(ticket, 'private_owner', { action: 'on_publish' })).status, 403);
  ticket = await playbackTicket('private_owner', viewer);
  assert.equal((await playHook(ticket, 'private_owner')).status, 200);
  assert.equal((await playHook(ticket, 'private_owner')).status, 403, 'private tickets cannot be replayed');

  const logoutTicket = await playbackTicket('private_owner', viewer);
  assert.equal((await api('/api/auth/logout', viewer, 'POST')).status, 200);
  assert.equal(
    (await playHook(logoutTicket, 'private_owner')).status,
    403,
    'logout invalidates an unused session ticket',
  );
  const expiring = await playbackTicket('public_token_room');
  const realNow = Date.now;
  t.mock.method(Date, 'now', () => realNow() + 2 * 3600000);
  assert.equal((await playHook(expiring, 'public_token_room')).status, 403, 'anonymous playback tickets expire too');
});

test('disconnects existing viewers and presence when the room becomes private or an allowlist entry is removed', async (t) => {
  t.after(() => {
    liveClients = [];
  });
  const owner = await account('login', 'private_owner');
  const viewer = await account('login', 'private_viewer');
  const accessRoute = '/api/publish/rooms/live/private_owner/access';
  assert.equal((await api(accessRoute, owner, 'PUT', { visibility: 'public', allowedUsernames: [] })).status, 200);
  const anonymous = await connectObserver('live', 'private_owner', 'anon-before-private');
  t.after(() => closeWebSocket(anonymous.socket));
  await anonymous.next((message) => message.type === 'presence');
  const anonymousToken = await playbackTicket('private_owner');
  assert.equal((await playHook(anonymousToken, 'private_owner', { client_id: 'anonymous-player' })).status, 200);
  const anonymousUnused = await playbackTicket('private_owner');
  liveClients = [{ id: 'anonymous-player', app: 'live', stream: 'private_owner', type: 'rtc-play', publish: false }];
  const anonymousClosed = once(anonymous.socket, 'close', { signal: AbortSignal.timeout(8000) });
  assert.equal(
    (await api(accessRoute, owner, 'PUT', { visibility: 'private', allowedUsernames: ['private_viewer'] })).status,
    200,
  );
  await anonymousClosed;
  if (liveClients.length) await once(fakeSrs, 'client-removed', { signal: AbortSignal.timeout(8000) });
  assert.equal(liveClients.length, 0);
  assert.equal(
    (await playHook(anonymousUnused, 'private_owner')).status,
    403,
    'privacy changes invalidate pending anonymous offers',
  );

  const allowed = await connectPresence(
    'live',
    'private_owner',
    viewer.user.id,
    'allowed-before-remove',
    'Allowed viewer',
    viewer,
  );
  t.after(() => closeWebSocket(allowed.socket));
  await allowed.next((message) => message.type === 'presence');
  const allowedToken = await playbackTicket('private_owner', viewer);
  assert.equal((await playHook(allowedToken, 'private_owner', { client_id: 'allowed-player' })).status, 200);
  const allowedUnused = await playbackTicket('private_owner', viewer);
  liveClients = [{ id: 'allowed-player', app: 'live', stream: 'private_owner', type: 'rtc-play', publish: false }];
  const allowedClosed = once(allowed.socket, 'close', { signal: AbortSignal.timeout(8000) });
  assert.equal((await api(accessRoute, owner, 'PUT', { visibility: 'private', allowedUsernames: [] })).status, 200);
  await allowedClosed;
  if (liveClients.length) await once(fakeSrs, 'client-removed', { signal: AbortSignal.timeout(8000) });
  assert.equal(liveClients.length, 0);
  assert.equal(
    (await playHook(allowedUnused, 'private_owner')).status,
    403,
    'allowlist changes invalidate pending offers',
  );
  assert.equal((await whep('live', 'private_owner', viewer)).status, 403);
  assert.equal(
    (await api(accessRoute, owner, 'PUT', { visibility: 'private', allowedUsernames: ['private_viewer'] })).status,
    200,
  );
});

test('limits user administration to admins and invalidates disabled accounts and their publishing credentials', async (t) => {
  t.after(() => {
    liveStreams = [];
  });
  const user = await account('register', 'managed_user');
  const grant = await (await api('/api/publish/requests', user, 'POST', { reason: 'Managed publisher' })).json();
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  const { token } = await (
    await api('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'managed_user' })
  ).json();
  assert.equal((await api('/api/admin/users')).status, 401);
  assert.equal((await api('/api/admin/users', user)).status, 403);
  assert.equal((await api(`/api/admin/users/${admin.user.id}`, user, 'PATCH', { disabled: true })).status, 403);
  assert.equal((await api(`/api/admin/users/${admin.user.id}`, admin, 'PATCH', { disabled: true })).status, 400);
  assert.equal((await api(`/api/admin/users/${user.user.id}`, admin, 'PATCH', { disabled: 'yes' })).status, 400);
  const listed = await api('/api/admin/users', admin);
  assert.equal(listed.status, 200);
  assert.equal(listed.headers.get('cache-control'), 'no-store');
  const body = await listed.json();
  assert.ok(
    body.users.some((item) => item.id === user.user.id && item.username === 'managed_user' && item.role === 'user'),
  );
  assert.ok(!JSON.stringify(body).includes('test-publisher-password-123'));
  assert.ok(!JSON.stringify(body).includes(user.cookie.split('=')[1]));
  for (const item of body.users) {
    assert.ok(
      !Object.keys(item).some((key) => /password|session|ticket|token|csrf/i.test(key)),
      'user listings expose safe account fields only',
    );
  }
  liveStreams = [
    { id: 'managed-stream', app: 'live', name: 'managed_user', publish: { active: true, cid: 'managed-client' } },
  ];
  assert.equal((await api(`/api/admin/users/${user.user.id}`, admin, 'PATCH', { disabled: true })).status, 200);
  if (liveStreams.length) await once(fakeSrs, 'publisher-removed', { signal: AbortSignal.timeout(8000) });
  assert.equal(liveStreams.length, 0, 'disabling an account disconnects its existing publisher');
  assert.equal((await api('/api/publish/requests', user)).status, 401);
  assert.equal((await hook(token, 'managed_user')).status, 403);
  assert.equal(
    (await api('/api/auth/login', null, 'POST', { username: 'managed_user', password: 'test-publisher-password-123' }))
      .status,
    403,
  );
  assert.equal((await api(`/api/admin/users/${user.user.id}`, admin, 'PATCH', { disabled: false })).status, 200);
  const enabled = await account('login', 'managed_user');
  assert.equal((await api('/api/publish/requests', enabled)).status, 200);
  assert.equal((await hook(token, 'managed_user')).status, 403, 're-enabling cannot revive old credentials');
});

test('lets administrators delete accounts, revoking their rooms, credentials and live publishers', async (t) => {
  t.after(() => {
    liveStreams = [];
  });
  const user = await account('register', 'deleted_user');
  const grant = await (await api('/api/publish/requests', user, 'POST', { reason: 'Soon deleted' })).json();
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  const { token } = await (
    await api('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'deleted_user' })
  ).json();
  const route = `/api/admin/users/${user.user.id}`;
  assert.equal((await api(route, null, 'DELETE')).status, 401);
  assert.equal((await api(route, user, 'DELETE')).status, 403);
  assert.equal((await api(`/api/admin/users/${admin.user.id}`, admin, 'DELETE')).status, 400, 'cannot delete self');
  assert.equal((await api('/api/admin/users/missing-user', admin, 'DELETE')).status, 404);
  liveStreams = [
    { id: 'deleted-stream', app: 'live', name: 'deleted_user', publish: { active: true, cid: 'deleted-client' } },
  ];
  assert.equal((await api(route, admin, 'DELETE')).status, 200);
  if (liveStreams.length) await once(fakeSrs, 'publisher-removed', { signal: AbortSignal.timeout(8000) });
  assert.equal(liveStreams.length, 0, 'deleting an account disconnects its live publisher');
  const users = (await (await api('/api/admin/users', admin)).json()).users;
  assert.ok(!users.some((item) => item.id === user.user.id));
  const requests = (await (await api('/api/admin/requests', admin)).json()).requests;
  assert.ok(!requests.some((item) => item.id === grant.id), 'the account room grants are removed');
  assert.equal((await api('/api/publish/requests', user)).status, 401);
  assert.equal((await hook(token, 'deleted_user')).status, 403);
  assert.equal(
    (await api('/api/auth/login', null, 'POST', { username: 'deleted_user', password: 'test-publisher-password-123' }))
      .status,
    401,
  );
  assert.equal((await api(route, admin, 'DELETE')).status, 404);
});

test('validates admin password resets and revokes sessions, publishing credentials and private playback', async (t) => {
  t.after(() => {
    liveClients = [];
  });
  const viewer = await account('login', 'private_viewer');
  const owner = await account('login', 'private_owner');
  const readAccessVersion = async () => {
    const versions = [];
    for (const session of [owner, admin]) {
      const response = await api('/api/watch/access?app=live&stream=private_owner', session);
      assert.equal(response.status, 200, 'owner and admin remain authorized after an invited account changes');
      const access = await response.json();
      assert.equal(access.canWatch, true);
      assert.equal(access.visibility, 'private');
      assert.equal(typeof access.accessVersion, 'string');
      assert.ok(access.accessVersion.length > 0);
      versions.push(access.accessVersion);
    }
    assert.equal(versions[0], versions[1], 'authorized participants join the same current voice scope');
    return versions[0];
  };
  const grant = await (
    await api('/api/publish/requests', viewer, 'POST', { reason: 'Viewer who also publishes' })
  ).json();
  assert.equal(
    (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' })).status,
    200,
  );
  const credential = await (
    await api('/api/publish/credentials', viewer, 'POST', { app: 'live', stream: 'private_viewer' })
  ).json();
  const resetRoute = `/api/admin/users/${viewer.user.id}`;
  for (const password of ['short12', 'x'.repeat(129), 123456789012]) {
    assert.equal((await api(resetRoute, admin, 'PATCH', { password })).status, 400);
  }
  assert.equal((await api(resetRoute, viewer, 'PATCH', { password: 'forged-new-password' })).status, 403);
  const connected = await connectPresence(
    'live',
    'private_owner',
    viewer.user.id,
    'viewer-before-reset',
    'Viewer',
    viewer,
  );
  t.after(() => closeWebSocket(connected.socket));
  await connected.next((message) => message.type === 'presence');
  const playToken = await playbackTicket('private_owner', viewer);
  assert.equal((await playHook(playToken, 'private_owner', { client_id: 'reset-player' })).status, 200);
  const unusedTicket = await playbackTicket('private_owner', viewer);
  liveClients = [{ id: 'reset-player', app: 'live', stream: 'private_owner', type: 'rtc-play', publish: false }];
  const viewerClosed = once(connected.socket, 'close', { signal: AbortSignal.timeout(8000) });
  const password = 'reset123';
  const beforeResetVersion = await readAccessVersion();
  assert.equal((await api(resetRoute, admin, 'PATCH', { password })).status, 200);
  const afterResetVersion = await readAccessVersion();
  assert.notEqual(afterResetVersion, beforeResetVersion, 'resetting an invited user rotates the private voice scope');
  await viewerClosed;
  if (liveClients.length) await once(fakeSrs, 'client-removed', { signal: AbortSignal.timeout(8000) });
  assert.equal(liveClients.length, 0);
  assert.equal((await api('/api/publish/requests', viewer)).status, 401);
  assert.equal((await hook(credential.token, 'private_viewer')).status, 403);
  assert.equal((await playHook(unusedTicket, 'private_owner')).status, 403);
  assert.equal(
    (
      await api('/api/auth/login', null, 'POST', {
        username: 'private_viewer',
        password: 'test-publisher-password-123',
      })
    ).status,
    401,
  );
  const renewed = await account('login', 'private_viewer', password);
  assert.equal((await api('/api/watch/access?app=live&stream=private_owner', renewed)).status, 200);
  const reconnected = await connectPresence(
    'live',
    'private_owner',
    renewed.user.id,
    'viewer-before-disable',
    'Viewer',
    renewed,
  );
  t.after(() => closeWebSocket(reconnected.socket));
  await reconnected.next((message) => message.type === 'presence');
  const enabledToken = await playbackTicket('private_owner', renewed);
  assert.equal((await playHook(enabledToken, 'private_owner', { client_id: 'disabled-player' })).status, 200);
  liveClients = [{ id: 'disabled-player', app: 'live', stream: 'private_owner', type: 'rtc-play', publish: false }];
  const disabledClosed = once(reconnected.socket, 'close', { signal: AbortSignal.timeout(8000) });
  assert.equal((await api(resetRoute, admin, 'PATCH', { disabled: true })).status, 200);
  assert.notEqual(
    await readAccessVersion(),
    afterResetVersion,
    'disabling an invited user rotates the private voice scope again',
  );
  await disabledClosed;
  if (liveClients.length) await once(fakeSrs, 'client-removed', { signal: AbortSignal.timeout(8000) });
  assert.equal(liveClients.length, 0);
  assert.equal((await api('/api/watch/access?app=live&stream=private_owner', renewed)).status, 401);
  assert.equal((await api('/api/auth/login', null, 'POST', { username: 'private_viewer', password })).status, 403);
  const stored = readDatabase(path.join(testRoot, 'app.db'));
  assert.equal(stored.users.find((user) => user.id === renewed.user.id).password, password);
});

test('preserves private room access and disabled accounts after restart', async () => {
  const { createServer } = require('../server/app');
  const restarted = createServer();
  await listen(restarted);
  try {
    const origin = `http://127.0.0.1:${restarted.address().port}`;
    assert.equal((await fetch(`${origin}/api/watch/access?app=live&stream=private_owner`)).status, 401);
    assert.equal((await fetch(`${origin}/api/rooms/live/private_owner`)).status, 401);
    const ownAccess = await fetch(`${origin}/api/publish/rooms/live/private_owner/access`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(ownAccess.status, 200);
    assert.deepEqual((await ownAccess.json()).allowedUsernames, ['private_viewer']);
    const login = await fetch(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'private_viewer', password: 'reset123' }),
    });
    assert.equal(login.status, 403);
  } finally {
    await close(restarted);
  }
});

for (const mutation of ['disable', 'reset']) {
  test(`rejects a delayed privacy update if an administrator ${mutation}s the owner after its headers arrive`, async (t) => {
    const username = `delayed_${mutation}_owner`;
    const owner = await account('register', username);
    const application = await api('/api/publish/requests', owner, 'POST', { reason: 'Delayed privacy update' });
    assert.equal(application.status, 201);
    const grant = await application.json();
    assert.equal(
      (await api(`/api/admin/requests/${grant.id}`, admin, 'PATCH', { decision: 'approved', mode: 'permanent' }))
        .status,
      200,
    );
    const accessRoute = `/api/publish/rooms/live/${username}/access`;
    assert.equal((await api(accessRoute, owner, 'PUT', { visibility: 'private', allowedUsernames: [] })).status, 200);

    let observeRequest;
    const receivedHeaders = new Promise((resolve) => {
      observeRequest = (request) => {
        if (request.method !== 'PUT' || request.url !== accessRoute) return;
        appServer.off('request', observeRequest);
        // Let authentication finish while the JSON parser is still waiting for the body.
        setImmediate(resolve);
      };
      appServer.on('request', observeRequest);
    });
    t.after(() => appServer.off('request', observeRequest));
    const body = JSON.stringify({ visibility: 'public', allowedUsernames: [] });
    let pending;
    const responsePromise = new Promise((resolve, reject) => {
      pending = http.request(
        `${baseUrl}${accessRoute}`,
        {
          method: 'PUT',
          agent: false,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            Cookie: owner.cookie,
            'X-CSRF-Token': owner.csrf,
          },
        },
        (response) => {
          response.resume();
          response.once('end', () => resolve(response));
          response.once('error', reject);
        },
      );
      pending.on('error', reject);
      pending.setTimeout(5000, () => pending.destroy(new Error('delayed privacy request timed out')));
      pending.write(body.slice(0, 1));
    });
    t.after(() => pending.destroy());
    await receivedHeaders;
    assert.equal(
      (await api(accessRoute, owner)).status,
      200,
      'the owner is authorized before the administrative action',
    );
    const update = mutation === 'disable' ? { disabled: true } : { password: 'new-delayed-owner-password' };
    assert.equal((await api(`/api/admin/users/${owner.user.id}`, admin, 'PATCH', update)).status, 200);
    pending.end(body.slice(1));
    assert.equal(
      (await responsePromise).statusCode,
      401,
      'a request authenticated before revocation cannot commit afterward',
    );
    const policy = await api(accessRoute, admin);
    assert.equal(policy.status, 200);
    assert.equal((await policy.json()).visibility, 'private');
    assert.equal(
      (await api(`/api/watch/access?app=live&stream=${username}`)).status,
      401,
      'the rejected request cannot make the room publicly viewable',
    );
  });
}

test('reuses permanent administrator OBS credentials across sessions and restart, with room-scoped rotation', async (t) => {
  const fixture = await obsFixture(t);
  const original = await fixture.credential(fixture.admin, 'admin_obs');
  assert.equal(original.expiresAt, null);
  const copies = await Promise.all(Array.from({ length: 6 }, () => fixture.credential(fixture.admin, 'admin_obs')));
  assert.ok(copies.every((item) => item.token === original.token));
  const sibling = await fixture.credential(fixture.admin, 'admin_other');
  assert.notEqual(sibling.token, original.token);
  assert.equal((await fixture.publishHook(original.token, 'admin_other')).status, 403);
  const pending = await fixture.whip(original.token, 'admin_obs');
  assert.equal(pending.status, 201);
  const oldHook = new URL(requests.at(-1).url, fixture.origin()).searchParams.get('publish_token');
  assert.notEqual(oldHook, original.token);
  const rotated = await fixture.credential(fixture.admin, 'admin_obs', true);
  assert.notEqual(rotated.token, original.token);
  assert.equal((await fixture.publishHook(original.token, 'admin_obs')).status, 403);
  assert.equal(
    (await fixture.publishHook(oldHook, 'admin_obs')).status,
    403,
    'rotation invalidates pending negotiations too',
  );
  assert.equal((await fixture.publishHook(sibling.token, 'admin_other')).status, 200);
  assert.equal((await fixture.send('/api/auth/logout', fixture.admin, 'POST')).status, 200);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 365 * 86400000);
  assert.equal(
    (await fixture.publishHook(rotated.token, 'admin_obs')).status,
    200,
    'OBS credentials do not expire with web sessions',
  );
  await fixture.restart();
  const signedIn = await fixture.account('login', 'test_admin', 'test-admin-password-123');
  assert.deepEqual(await fixture.credential(signedIn, 'admin_obs'), rotated);
  const stored = readDatabase(fixture.stateFile);
  assert.equal(stored.tickets.filter((item) => item.kind === 'obs' && item.roomId === 'live/admin_obs').length, 1);
  const audit = JSON.stringify(stored.audit);
  assert.ok(!audit.includes(original.token) && !audit.includes(rotated.token));
  const publicUsers = await (await fixture.send('/api/admin/users', signedIn)).text();
  assert.ok(!publicUsers.includes(rotated.token));
});

test('keeps ordinary permanent OBS credentials for 30 days without sliding renewal', async (t) => {
  const fixture = await obsFixture(t);
  const { user } = await fixture.approve('obs_month');
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const original = await fixture.credential(user, 'obs_month');
  assert.equal(Date.parse(original.expiresAt), start + 30 * 86400000);
  assert.equal(
    (
      await fixture.send('/api/publish/credentials', fixture.admin, 'POST', {
        app: 'live',
        stream: 'obs_month',
        purpose: 'unknown',
      })
    ).status,
    400,
  );
  assert.equal(
    (await fixture.send('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'another', purpose: 'obs' }))
      .status,
    403,
  );
  now += 29 * 86400000;
  const signedIn = await fixture.account('login', 'obs_month');
  assert.deepEqual(
    await fixture.credential(signedIn, 'obs_month'),
    original,
    'visiting the page must not extend expiry',
  );
  assert.equal((await fixture.publishHook(original.token, 'obs_month')).status, 200);
  now = start + 30 * 86400000;
  assert.equal((await fixture.publishHook(original.token, 'obs_month')).status, 403);
  const renewed = await fixture.credential(signedIn, 'obs_month');
  assert.notEqual(renewed.token, original.token);
  assert.equal(Date.parse(renewed.expiresAt), now + 30 * 86400000);
  const stored = readDatabase(fixture.stateFile);
  assert.equal(stored.tickets.filter((item) => item.kind === 'obs' && item.userId === user.user.id).length, 1);
});

test('bounds temporary OBS credentials to the current approval and never revives revoked credentials', async (t) => {
  const fixture = await obsFixture(t);
  const { user, grant } = await fixture.approve('obs_event', 'temporary');
  const original = await fixture.credential(user, 'obs_event');
  assert.equal(original.expiresAt, grant.expiresAt);
  assert.deepEqual(await fixture.credential(user, 'obs_event'), original);
  const rotated = await fixture.credential(user, 'obs_event', true);
  assert.equal(rotated.expiresAt, grant.expiresAt, 'manual reset cannot extend temporary approval');
  assert.notEqual(rotated.token, original.token);
  assert.equal((await fixture.publishHook(original.token, 'obs_event')).status, 403);
  t.mock.method(Date, 'now', () => Date.parse(grant.expiresAt));
  assert.equal((await fixture.publishHook(rotated.token, 'obs_event')).status, 403);
  assert.equal(
    (await fixture.send('/api/publish/credentials', user, 'POST', { app: 'live', stream: 'obs_event', purpose: 'obs' }))
      .status,
    403,
  );
  assert.equal(
    (
      await fixture.send(`/api/admin/requests/${grant.id}`, fixture.admin, 'PATCH', {
        decision: 'approved',
        mode: 'temporary',
        hours: 2,
      })
    ).status,
    200,
  );
  const next = await fixture.credential(user, 'obs_event');
  assert.notEqual(next.token, rotated.token);
  assert.equal((await fixture.publishHook(rotated.token, 'obs_event')).status, 403);
  assert.equal((await fixture.publishHook(next.token, 'obs_event')).status, 200);
  assert.equal(
    (await fixture.send('/api/admin/streams/kick', fixture.admin, 'POST', { app: 'live', stream: 'obs_event' })).status,
    200,
  );
  assert.equal((await fixture.publishHook(next.token, 'obs_event')).status, 403);
});

test('keeps OBS independent of web logout and room viewing policy, and disconnects on account revocation', async (t) => {
  const fixture = await obsFixture(t);
  t.after(() => {
    liveStreams = [];
  });
  for (const mutation of ['password', 'disabled']) {
    const username = `obs_revoke_${mutation}`;
    const { user } = await fixture.approve(username);
    const original = await fixture.credential(user, username);
    const accessRoute = `/api/publish/rooms/live/${username}/access`;
    assert.equal(
      (await fixture.send(accessRoute, user, 'PUT', { visibility: 'private', allowedUsernames: [] })).status,
      200,
    );
    assert.deepEqual(
      await fixture.credential(user, username),
      original,
      'changing viewer access must not rotate the publishing token',
    );
    const rotated = await fixture.credential(user, username, true);
    assert.deepEqual(await (await fixture.send(accessRoute, user)).json(), {
      visibility: 'private',
      allowedUsernames: [],
    });
    assert.equal((await fixture.send(`/api/watch/access?app=live&stream=${username}`)).status, 401);
    assert.equal((await fixture.send('/api/auth/logout', user, 'POST')).status, 200);
    const cid = `obs-client-${mutation}`;
    assert.equal((await fixture.publishHook(rotated.token, username, cid)).status, 200);
    liveStreams = [{ id: `obs-stream-${mutation}`, app: 'live', name: username, publish: { active: true, cid } }];
    const reopened = await fixture.account('login', username);
    const current = await fixture.credential(reopened, username, true);
    await fixture.enforce();
    assert.equal(liveStreams.length, 1, 'rotating a token does not interrupt an established OBS stream');
    assert.equal((await fixture.publishHook(rotated.token, username)).status, 403);
    assert.equal((await fixture.whip(current.token, username)).status, 201);
    const pendingHook = new URL(requests.at(-1).url, fixture.origin()).searchParams.get('publish_token');
    const change = mutation === 'password' ? { password: 'new-obs-owner-password' } : { disabled: true };
    assert.equal((await fixture.send(`/api/admin/users/${user.user.id}`, fixture.admin, 'PATCH', change)).status, 200);
    assert.equal(liveStreams.length, 0, 'revocation disconnects OBS even after its web session has ended');
    assert.equal((await fixture.publishHook(rotated.token, username)).status, 403);
    assert.equal((await fixture.publishHook(current.token, username)).status, 403);
    assert.equal((await fixture.publishHook(pendingHook, username)).status, 403);
    if (mutation === 'disabled')
      assert.equal(
        (await fixture.send(`/api/admin/users/${user.user.id}`, fixture.admin, 'PATCH', { disabled: false })).status,
        200,
      );
    const signedIn = await fixture.account('login', username, change.password);
    const next = await fixture.credential(signedIn, username);
    assert.notEqual(next.token, current.token);
    assert.equal((await fixture.publishHook(rotated.token, username)).status, 403);
  }
});

test('requires the current password and CSRF protection for self-service password changes', async (t) => {
  const fixture = await obsFixture(t);
  const user = await fixture.account('register', 'change_password_user');
  const route = '/api/auth/password';
  const valid = { currentPassword: 'test-publisher-password-123', newPassword: 'changed8' };
  assert.equal((await fixture.send(route, null, 'PATCH', valid)).status, 401);
  assert.equal((await fixture.send(route, { ...user, csrf: 'forged' }, 'PATCH', valid)).status, 403);
  const crossSite = await fetch(`${fixture.origin()}${route}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Cookie: user.cookie,
      'X-CSRF-Token': user.csrf,
      Origin: 'https://evil.example',
    },
    body: JSON.stringify(valid),
  });
  assert.equal(crossSite.status, 403);
  for (const body of [
    { ...valid, currentPassword: 'wrong-password' },
    { ...valid, currentPassword: 12345678 },
    { ...valid, newPassword: 'short12' },
    { ...valid, newPassword: 'x'.repeat(129) },
    { ...valid, newPassword: 12345678 },
    { ...valid, newPassword: valid.currentPassword },
    { ...valid, userId: fixture.admin.user.id },
    {},
  ])
    assert.equal((await fixture.send(route, user, 'PATCH', body)).status, 400);
  assert.equal(
    (await fixture.send('/api/publish/requests', user)).status,
    200,
    'invalid changes preserve the current session',
  );
  await fixture.account('login', user.user.username);
});

test('changes only the signed-in account password and revokes old sessions and media credentials', async (t) => {
  const fixture = await obsFixture(t);
  t.after(() => {
    liveStreams = [];
  });
  const { user, grant } = await fixture.approve('self_password_owner');
  const secondSession = await fixture.account('login', user.user.username);
  const token = await fixture.credential(user, user.user.username);
  assert.equal(
    (
      await fixture.send(`/api/publish/rooms/live/${user.user.username}/access`, user, 'PUT', {
        visibility: 'private',
        allowedUsernames: [],
      })
    ).status,
    200,
  );
  const accessRoute = `/api/watch/access?app=live&stream=${user.user.username}`;
  const before = await (await fixture.send(accessRoute, user)).json();
  assert.equal((await fixture.publishHook(token.token, user.user.username, 'self-password-publisher')).status, 200);
  assert.equal((await fixture.whip(token.token, user.user.username)).status, 201);
  const pendingHook = new URL(requests.at(-1).url, fixture.origin()).searchParams.get('publish_token');
  liveStreams = [
    {
      id: 'self-password-stream',
      app: 'live',
      name: user.user.username,
      publish: { active: true, cid: 'self-password-publisher' },
    },
  ];
  const response = await fixture.send('/api/auth/password', user, 'PATCH', {
    currentPassword: 'test-publisher-password-123',
    newPassword: 'changed8',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, cleanupPending: false });
  assert.match(response.headers.get('set-cookie'), /live_session=;/);
  assert.equal(liveStreams.length, 0);
  for (const session of [user, secondSession])
    assert.equal((await fixture.send('/api/publish/requests', session)).status, 401);
  assert.equal((await fixture.publishHook(token.token, user.user.username)).status, 403);
  assert.equal((await fixture.publishHook(pendingHook, user.user.username)).status, 403);
  assert.equal(
    (
      await fixture.send('/api/auth/login', null, 'POST', {
        username: user.user.username,
        password: 'test-publisher-password-123',
      })
    ).status,
    401,
  );
  assert.equal((await fixture.send('/api/admin/users', fixture.admin)).status, 200, 'other accounts remain signed in');
  await fixture.restart();
  const renewed = await fixture.account('login', user.user.username, 'changed8');
  const after = await (await fixture.send(accessRoute, renewed)).json();
  assert.notEqual(after.accessVersion, before.accessVersion);
  assert.equal(renewed.user.id, user.user.id);
  assert.equal(renewed.user.role, 'user');
  assert.deepEqual(
    (await (await fixture.send('/api/publish/requests', renewed)).json()).requests.map((item) => item.id),
    [grant.id],
  );
  const state = readDatabase(fixture.stateFile);
  const audit = state.audit.find((item) => item.action === 'change_password');
  assert.equal(audit.actor, user.user.id);
  assert.ok(!JSON.stringify(audit).includes('changed8'));
  const adminChange = await fixture.send('/api/auth/password', fixture.admin, 'PATCH', {
    currentPassword: 'test-admin-password-123',
    newPassword: 'adminNew',
  });
  assert.equal(adminChange.status, 200);
  assert.equal((await fixture.account('login', 'test_admin', 'adminNew')).user.role, 'admin');
});

test('reports a saved password even when media cleanup is temporarily unavailable', async (t) => {
  const fixture = await obsFixture(t);
  const user = await fixture.account('register', 'cleanup_password_user');
  t.after(() => {
    srsUnavailable = false;
  });
  srsUnavailable = true;
  const response = await fixture.send('/api/auth/password', user, 'PATCH', {
    currentPassword: 'test-publisher-password-123',
    newPassword: 'changed8',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, cleanupPending: true });
  assert.equal((await fixture.send('/api/publish/requests', user)).status, 401);
  await fixture.account('login', user.user.username, 'changed8');
});

test('rate limits current-password guesses without changing the account password', async (t) => {
  const fixture = await obsFixture(t);
  const user = await fixture.account('register', 'password_rate_limit');
  const attempt = () =>
    fetch(`${fixture.origin()}/api/auth/password`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
        'X-CSRF-Token': user.csrf,
        'X-Forwarded-For': '203.0.113.88',
      },
      body: JSON.stringify({ currentPassword: 'incorrect-password', newPassword: 'changed8' }),
    });
  for (let index = 0; index < 30; index++) assert.equal((await attempt()).status, 400);
  const limited = await attempt();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  await fixture.account('login', user.user.username);
});

test('records broadcast sessions and serves recordings only to administrators', async (t) => {
  const { createServer } = require('../server/app');
  const root = fs.mkdtempSync(path.join(testRoot, 'recording-'));
  const config = readConfig({
    ...process.env,
    DATABASE_FILE: path.join(root, 'app.db'),
    RECORDING_DIR: path.join(root, 'recordings'),
    FFMPEG_PATH: path.join(root, 'missing-ffmpeg'),
  });
  const server = createServer(config);
  await listen(server);
  t.after(async () => {
    liveStreams = [];
    await close(server);
  });
  const recorder = server.listeners('request')[0].locals.auth.recorder;
  const origin = `http://127.0.0.1:${server.address().port}`;
  const send = (route, session, method = 'GET', body) =>
    fetch(`${origin}${route}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(session ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const login = async (mode, username, password = 'test-publisher-password-123') => {
    const response = await send(`/api/auth/${mode}`, null, 'POST', { username, password });
    assert.equal(response.status, mode === 'register' ? 201 : 200);
    return { ...(await response.json()), cookie: response.headers.get('set-cookie').split(';')[0] };
  };
  const owner = await login('register', 'rec_host');
  const administrator = await login('login', 'test_admin', 'test-admin-password-123');
  const application = await send('/api/publish/requests', owner, 'POST', { reason: 'Recording test' });
  assert.equal(application.status, 201);
  const approval = await send(`/api/admin/requests/${(await application.json()).id}`, administrator, 'PATCH', {
    decision: 'approved',
    mode: 'permanent',
  });
  assert.equal(approval.status, 200);

  assert.equal((await send('/api/admin/broadcasts', owner)).status, 403);
  assert.equal((await send('/api/admin/recording/rooms/live/rec_host', owner, 'PUT', { enabled: true })).status, 403);
  assert.equal((await send('/api/admin/recording/rooms/live/rec_host', administrator, 'PUT', {})).status, 400);
  assert.equal(
    (await send('/api/admin/recording/rooms/live/rec_host', administrator, 'PUT', { enabled: true })).status,
    200,
  );
  const settings = await (await send('/api/admin/recording', administrator)).json();
  assert.equal(settings.retentionDays, 7);
  assert.deepEqual(
    settings.rooms.find((room) => room.id === 'live/rec_host'),
    {
      id: 'live/rec_host',
      app: 'live',
      stream: 'rec_host',
      owner: 'rec_host',
      status: 'approved',
      title: null,
      enabled: true,
    },
  );

  // 开播：记下主播和开播时间；FFmpeg 不可用时录制标记为失败
  liveStreams = [
    { id: 'stream-rec', app: 'live', name: 'rec_host', clients: 1, publish: { active: true, cid: 'rec-client' } },
  ];
  await recorder.sync(liveStreams);
  await recorder.sync(liveStreams);
  let listing = await (await send('/api/admin/broadcasts', administrator)).json();
  assert.equal(listing.broadcasts.length, 1, 'one publish connection is one broadcast');
  const [broadcast] = listing.broadcasts;
  assert.equal(broadcast.roomId, 'live/rec_host');
  assert.equal(broadcast.user.username, 'rec_host');
  assert.equal(broadcast.live, true);
  for (let attempt = 0; attempt < 40 && broadcast.recording !== 'failed'; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    listing = await (await send('/api/admin/broadcasts', administrator)).json();
    Object.assign(broadcast, listing.broadcasts[0]);
  }
  assert.equal(broadcast.recording, 'failed');
  assert.match(broadcast.recordError, /FFMPEG_PATH/);

  // 观看页时移：只有管理员能查当前直播的录像进度
  const timeshift = '/api/admin/rooms/live/rec_host/timeshift';
  assert.equal((await send(timeshift, owner)).status, 403);
  assert.equal((await send('/api/admin/rooms/live/bad%20name/timeshift', administrator)).status, 400);
  assert.equal((await (await send(timeshift, administrator)).json()).broadcast.id, broadcast.id);

  // 下播
  liveStreams = [];
  await recorder.sync(liveStreams);
  assert.equal((await (await send(timeshift, administrator)).json()).broadcast, null);
  listing = await (await send('/api/admin/broadcasts', administrator)).json();
  assert.equal(listing.broadcasts[0].live, false);
  assert.ok(Date.parse(listing.broadcasts[0].endedAt) >= Date.parse(listing.broadcasts[0].startedAt));
  assert.equal((await send('/api/admin/broadcasts?room=live/other', administrator)).status, 200);
  assert.equal(
    (await (await send('/api/admin/broadcasts?room=live/other', administrator)).json()).broadcasts.length,
    0,
  );
  assert.equal((await send('/api/admin/broadcasts?limit=1000', administrator)).status, 400);

  // 模拟一份录好的 HLS 录像
  const directory = path.join(config.RECORDING_DIR, broadcast.id);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'index.m3u8'),
    '#EXTM3U\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:6.0,\nseg00000.ts\n#EXT-X-ENDLIST\n',
  );
  fs.writeFileSync(path.join(directory, 'seg00000.ts'), Buffer.alloc(188, 0x47));
  const writer = new Database(config.DATABASE_FILE);
  writer.prepare("UPDATE broadcasts SET recording = 'ready', record_error = NULL WHERE id = ?").run(broadcast.id);
  const media = `/api/admin/broadcasts/${broadcast.id}/media`;
  assert.equal((await send(`${media}/index.m3u8`)).status, 401);
  assert.equal((await send(`${media}/index.m3u8`, owner)).status, 403);
  const playlist = await send(`${media}/index.m3u8`, administrator);
  assert.equal(playlist.status, 200);
  assert.match(playlist.headers.get('content-type'), /mpegurl/);
  assert.match(await playlist.text(), /seg00000\.ts/);
  const segment = await send(`${media}/seg00000.ts`, administrator);
  assert.equal(segment.status, 200);
  assert.equal((await segment.arrayBuffer()).byteLength, 188);
  for (const name of ['..%2F..%2Fapp.db', 'notes.txt', 'seg1.ts'])
    assert.equal((await send(`${media}/${name}`, administrator)).status, 404, name);

  assert.equal((await send(`/api/admin/broadcasts/${broadcast.id}/recording`, owner, 'DELETE')).status, 403);
  assert.equal((await send(`/api/admin/broadcasts/${broadcast.id}/recording`, administrator, 'DELETE')).status, 200);
  assert.equal(fs.existsSync(directory), false);
  assert.equal((await send(`${media}/index.m3u8`, administrator)).status, 404);

  // 超过保留天数的录像自动清理，开播记录保留
  const old = path.join(config.RECORDING_DIR, '00000000-0000-4000-8000-000000000001');
  fs.mkdirSync(old, { recursive: true });
  const longAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
  writer
    .prepare(
      `INSERT INTO broadcasts (id, room_id, app, stream, client_id, started_at, last_seen_at, ended_at, recording, record_bytes)
       VALUES ('00000000-0000-4000-8000-000000000001', 'live/rec_host', 'live', 'rec_host', 'old-client', ?, ?, ?, 'ready', 100)`,
    )
    .run(longAgo, longAgo, longAgo);
  writer.close();
  assert.equal((await send('/api/admin/recording', administrator, 'PUT', { retentionDays: 0 })).status, 400);
  const retention = await send('/api/admin/recording', administrator, 'PUT', { retentionDays: 3 });
  assert.equal(retention.status, 200);
  assert.equal((await retention.json()).storage.usedBytes, 0);
  assert.equal(fs.existsSync(old), false);
  listing = await (await send('/api/admin/broadcasts', administrator)).json();
  assert.deepEqual(
    listing.broadcasts.map((item) => item.recording),
    ['deleted', 'deleted'],
  );
});

async function obsFixture(t) {
  const { createServer } = require('../server/app');
  const stateFile = path.join(fs.mkdtempSync(path.join(testRoot, 'obs-')), 'app.db');
  const config = readConfig({ ...process.env, DATABASE_FILE: stateFile });
  let server = createServer(config);
  await listen(server);
  t.after(() => close(server));
  const origin = () => `http://127.0.0.1:${server.address().port}`;
  const send = (route, session, method = 'GET', body) =>
    fetch(`${origin()}${route}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(session ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const account = async (mode, username, password = 'test-publisher-password-123') => {
    const response = await send(`/api/auth/${mode}`, null, 'POST', { username, password });
    assert.equal(response.status, mode === 'register' ? 201 : 200);
    return { ...(await response.json()), cookie: response.headers.get('set-cookie').split(';')[0] };
  };
  const admin = await account('login', 'test_admin', 'test-admin-password-123');
  return {
    stateFile,
    origin,
    send,
    account,
    admin,
    enforce() {
      return server.listeners('request')[0].locals.auth.enforceExpiry();
    },
    async restart() {
      await close(server);
      server = createServer(config);
      await listen(server);
    },
    async approve(username, mode = 'permanent') {
      const user = await account('register', username);
      const application = await send('/api/publish/requests', user, 'POST', { reason: 'OBS test' });
      assert.equal(application.status, 201);
      const response = await send(`/api/admin/requests/${(await application.json()).id}`, admin, 'PATCH', {
        decision: 'approved',
        mode,
        hours: 2,
      });
      assert.equal(response.status, 200);
      return { user, grant: await response.json() };
    },
    async credential(session, stream, rotate = false) {
      const response = await send('/api/publish/credentials', session, 'POST', {
        app: 'live',
        stream,
        purpose: 'obs',
        rotate,
      });
      assert.equal(response.status, 200);
      return response.json();
    },
    publishHook(token, stream, clientId) {
      return send('/internal/srs/on-publish', null, 'POST', {
        action: 'on_publish',
        vhost: '__defaultVhost__',
        app: 'live',
        stream,
        param: `?publish_token=${token}`,
        client_id: clientId,
      });
    },
    whip(token, stream) {
      return fetch(`${origin()}/rtc/v1/whip/?app=live&stream=${stream}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/sdp' },
        body: 'v=0\r\n',
      });
    },
  };
}

let accountSequence = 1;
async function account(mode, username, password = 'test-publisher-password-123') {
  const response = await fetch(`${baseUrl}/api/auth/${mode}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.51.100.${accountSequence++}` },
    body: JSON.stringify({ username, password, role: 'admin' }),
  });
  assert.equal(response.status, mode === 'register' ? 201 : 200, await response.clone().text());
  const result = await response.json();
  if (mode === 'register') assert.equal(result.user.role, 'user');
  return {
    ...result,
    cookie: response.headers.get('set-cookie').split(';')[0],
    setCookie: response.headers.get('set-cookie'),
  };
}

function api(route, session, method = 'GET', body) {
  return fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function hook(token, stream) {
  return api('/internal/srs/on-publish', null, 'POST', {
    action: 'on_publish',
    vhost: '__defaultVhost__',
    app: 'live',
    stream,
    param: `?publish_token=${token}`,
  });
}

let playSequence = 1;
function playHook(token, stream, extra = {}) {
  return api('/internal/srs/on-play', null, 'POST', {
    action: 'on_play',
    vhost: '__defaultVhost__',
    app: 'live',
    stream,
    client_id: `test-player-${playSequence++}`,
    param: token ? `?play_token=${token}` : '',
    ...extra,
  });
}

function whep(app, stream, session) {
  return fetch(`${baseUrl}/rtc/v1/whep/?${new URLSearchParams({ app, stream })}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp', ...(session ? { Cookie: session.cookie } : {}) },
    body: 'v=0\r\n',
  });
}

async function playbackTicket(stream, session) {
  const response = await whep('live', stream, session);
  assert.equal(response.status, 201);
  const tokens = new URL(requests.at(-1).url, baseUrl).searchParams.getAll('play_token');
  assert.equal(tokens.length, 1);
  assert.match(tokens[0], /^[A-Za-z0-9_-]{32,}$/);
  if (session) assert.notEqual(tokens[0], session.cookie.split('=')[1]);
  return tokens[0];
}

async function assertSocketDenied(app, stream, session, role = 'viewer', userId = session?.user.id || 'anonymous') {
  const query = new URLSearchParams({
    app,
    stream,
    role,
    userId,
    connectionId: `denied-${role}`,
    name: 'private_viewer',
  });
  const socket = new WebSocket(`${baseUrl.replace('http:', 'ws:')}/ws/presence?${query}`, {
    headers: session ? { Cookie: session.cookie } : {},
  });
  const messages = [];
  socket.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  socket.on('error', () => {});
  try {
    const outcome = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('private presence connection was not rejected')), 2000);
      socket.once('unexpected-response', (request, response) => {
        clearTimeout(timer);
        response.resume();
        resolve({ status: response.statusCode });
      });
      socket.once('close', (code) => {
        clearTimeout(timer);
        resolve({ code });
      });
    });
    if (outcome.status) assert.equal(outcome.status, session ? 403 : 401);
    else assert.equal(outcome.code, 1008);
    assert.ok(
      !messages.some((message) => ['presence', 'chat_history', 'chat_message'].includes(message.type)),
      'unauthorized sockets cannot read room data',
    );
  } finally {
    if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
  }
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    if (!server) return resolve();
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function connectPresence(app, stream, userId, connectionId, name, session) {
  const query = new URLSearchParams({ app, stream, userId, connectionId, name, color: 'gold' });
  return connectRoomSocket(query, session);
}

async function connectObserver(app, stream, connectionId, headers) {
  const query = new URLSearchParams({ app, stream, connectionId, role: 'observer' });
  return connectRoomSocket(query, null, headers);
}

async function connectRoomSocket(query, session, headers = {}) {
  const socket = new WebSocket(`${baseUrl.replace('http:', 'ws:')}/ws/presence?${query}`, {
    headers: { ...(session ? { Cookie: session.cookie } : {}), ...headers },
  });
  const queue = [];
  const waiters = [];
  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString());
    const waiterIndex = waiters.findIndex((waiter) => waiter.predicate(message));
    if (waiterIndex >= 0) {
      const [waiter] = waiters.splice(waiterIndex, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      queue.push(message);
    }
  });
  await once(socket, 'open');
  return {
    socket,
    next(predicate = () => true, timeout = 2000) {
      const queuedIndex = queue.findIndex(predicate);
      if (queuedIndex >= 0) return Promise.resolve(queue.splice(queuedIndex, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve, reject };
        waiter.timer = setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error('presence message timeout'));
        }, timeout);
        waiters.push(waiter);
      });
    },
  };
}

async function closeWebSocket(socket) {
  if (socket.readyState === WebSocket.CLOSED) return;
  const closed = once(socket, 'close');
  socket.close();
  await closed;
}

async function uploadTestPng() {
  const form = new FormData();
  form.append('image', new Blob([testPng()], { type: 'image/png' }), 'pixel.png');
  const response = await fetch(`${baseUrl}/api/chat/images`, { method: 'POST', body: form });
  assert.equal(response.status, 201);
  return response.json();
}

function testPng() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}
