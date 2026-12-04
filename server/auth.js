'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const express = require('express');
const { installRoomAccess } = require('./room-access');

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const OBS_CREDENTIAL_MS = 30 * 24 * 60 * 60 * 1000;
const COOKIE = 'live_session';
const digest = (value) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const fail = (status, message) => Object.assign(new Error(message), { status });
const publicUser = ({ id, username, role }) => ({ id, username, role });
const active = (grant) =>
  grant?.status === 'approved' && (!grant.expiresAt || Date.parse(grant.expiresAt) > Date.now());
const roomId = (app, stream) => `${app}/${stream}`;
const ticketActive = (ticket) =>
  Boolean(ticket && ((ticket.kind === 'obs' && ticket.expiresAt === null) || ticket.expiresAt > Date.now()));

function srsRtcQuery(url) {
  // SRS reads eip without URL-decoding it. Keep only address delimiters literal;
  // decoding the whole query could turn encoded values into additional parameters.
  return url.search.replace(
    /([?&]eip=)([^&]*)/g,
    (_, prefix, value) => prefix + value.replace(/%3A/gi, ':').replace(/%5B/gi, '[').replace(/%5D/gi, ']'),
  );
}

function segment(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/.test(value)) {
    throw fail(400, '房间标识须为 1–64 位字母、数字、点、下划线或连字符，且不能以点开头');
  }
  return value;
}

// All mutations are serialized and atomically persisted. Run one Node instance per state file.
class AuthStore {
  constructor(config) {
    this.filename = config.AUTH_STATE_FILE;
    this.ready = this.initialize(config);
    this.queue = this.ready.catch(() => {});
  }

  async initialize(config) {
    try {
      this.state = JSON.parse(await fs.readFile(this.filename, 'utf8'));
      if (
        this.state.version !== 1 ||
        !Array.isArray(this.state.users) ||
        !Array.isArray(this.state.grants) ||
        !Array.isArray(this.state.sessions) ||
        !Array.isArray(this.state.tickets) ||
        !Array.isArray(this.state.audit) ||
        !this.state.roomAccess ||
        !this.state.publishers
      ) {
        throw new Error('Invalid auth state file');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.state = {
        version: 1,
        users: [],
        sessions: [],
        grants: [],
        tickets: [],
        audit: [],
        roomAccess: {},
        publishers: {},
      };
    }
    if (config.ADMIN_USERNAME && !this.state.users.some((user) => user.role === 'admin')) {
      if (this.state.users.some((user) => user.username === config.ADMIN_USERNAME)) {
        throw new Error('ADMIN_USERNAME belongs to an existing user; choose a different bootstrap account');
      }
      this.state.users.push({
        id: randomUUID(),
        username: config.ADMIN_USERNAME,
        role: 'admin',
        password: config.ADMIN_PASSWORD,
        createdAt: new Date().toISOString(),
      });
      await this.persist(this.state);
    }
  }

  async persist(state) {
    await fs.mkdir(path.dirname(this.filename), { recursive: true });
    const temporary = `${this.filename}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await fs.rename(temporary, this.filename);
  }

  async read() {
    await this.ready;
    await this.queue;
    return this.state;
  }

  change(operation) {
    const task = this.queue.then(async () => {
      await this.ready;
      const state = structuredClone(this.state);
      state.sessions = state.sessions.filter((item) => item.expiresAt > Date.now());
      state.tickets = state.tickets.filter(ticketActive);
      const result = await operation(state);
      state.audit = state.audit.slice(-1000);
      await this.persist(state);
      this.state = state;
      return result;
    });
    // A failed operation must not poison later writes, but initialization failures stay fatal.
    this.queue = task.catch(() => {});
    return task;
  }
}

function installAuth(app, config) {
  const store = new AuthStore(config);
  const json = express.json({ limit: '8kb' });
  const attempts = new Map();
  const wrap = (handler) => async (request, response, next) => {
    try {
      await handler(request, response, next);
    } catch (error) {
      next(error);
    }
  };
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.AUTH_COOKIE_SECURE,
    path: '/',
    maxAge: SESSION_MS,
  };

  async function session(request) {
    const token = request.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
    if (!token || token.length > 128) return null;
    const state = await store.read();
    const entry = state.sessions.find((item) => item.hash === digest(token) && item.expiresAt > Date.now());
    const user = entry && state.users.find((item) => item.id === entry.userId);
    return user && !user.disabled ? { entry, user } : null;
  }

  function sameOrigin(request) {
    if (request.get('Sec-Fetch-Site') === 'cross-site') throw fail(403, '不允许跨站请求');
    const origin = request.get('Origin');
    if (origin) {
      let host;
      try {
        host = new URL(origin).host;
      } catch {
        throw fail(403, '请求来源无效');
      }
      if (host !== request.get('Host')) throw fail(403, '不允许跨站请求');
    }
  }

  const requireUser = wrap(async (request, response, next) => {
    const current = await session(request);
    if (!current) throw fail(401, '请先登录');
    request.account = current.user;
    request.loginSession = current.entry;
    if (!['GET', 'HEAD'].includes(request.method)) {
      sameOrigin(request);
      if (request.get('X-CSRF-Token') !== current.entry.csrf) throw fail(403, '会话校验失败，请刷新页面');
    }
    next();
  });
  const requireAdmin = [
    requireUser,
    (request, response, next) => {
      if (request.account.role !== 'admin') return next(fail(403, '需要管理员权限'));
      next();
    },
  ];
  function actor(state, request, administrator = false) {
    const entry = state.sessions.find(
      (item) => item.hash === request.loginSession?.hash && item.expiresAt > Date.now(),
    );
    const user = entry && state.users.find((item) => item.id === entry.userId && !item.disabled);
    if (!user || user.id !== request.account?.id) throw fail(401, '会话已失效，请重新登录');
    if (administrator && user.role !== 'admin') throw fail(403, '需要管理员权限');
    return user;
  }
  function editableRoom(state, request) {
    const user = actor(state, request);
    if (user.role === 'admin') return;
    const id = roomId(segment(request.params.app), segment(request.params.stream));
    const grant = state.grants.find((item) => item.roomId === id && item.userId === user.id);
    if (!active(grant) || grant.mode !== 'permanent') throw fail(403, '仅长期授权的房主可以编辑自己的直播间');
  }
  const requireRoomEditor = [
    requireUser,
    wrap(async (request, response, next) => {
      editableRoom(await store.read(), request);
      next();
    }),
  ];

  function rateLimit(request, response, next) {
    try {
      sameOrigin(request);
      if (!request.is('application/json')) throw fail(415, '请使用 JSON 请求');
      const now = Date.now();
      for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      const key = request.ip;
      const entry = attempts.get(key) || { count: 0, until: now + 15 * 60 * 1000 };
      attempts.set(key, entry);
      if (++entry.count > 30) {
        response.set('Retry-After', String(Math.ceil((entry.until - now) / 1000)));
        throw fail(429, '操作过于频繁，请稍后重试');
      }
      next();
    } catch (error) {
      next(error);
    }
  }

  async function login(response, user) {
    const token = secret();
    const csrf = secret();
    await store.change((state) => {
      const current = state.users.find((entry) => entry.id === user.id);
      if (!current || current.disabled || current.password !== user.password)
        throw fail(403, '账号状态已变更，请重新登录');
      // Bound sessions per account without affecting other users.
      const prior = state.sessions.filter((item) => item.userId === user.id).slice(-9);
      state.sessions = state.sessions.filter((item) => item.userId !== user.id).concat(prior);
      state.sessions.push({ hash: digest(token), csrf, userId: user.id, expiresAt: Date.now() + SESSION_MS });
    });
    response.cookie(COOKIE, token, cookieOptions).json({ user: publicUser(user), csrf });
  }

  app.use(
    ['/api/auth', '/api/publish', '/api/admin', '/api/watch', '/api/rooms', '/api/directory', '/rtc/v1'],
    (request, response, next) => {
      response.set('Cache-Control', 'no-store');
      response.vary('Cookie');
      next();
    },
  );
  app.get(
    '/api/auth/me',
    wrap(async (request, response) => {
      const current = await session(request);
      response.json(current ? { user: publicUser(current.user), csrf: current.entry.csrf } : { user: null, csrf: '' });
    }),
  );
  app.post(
    '/api/auth/register',
    rateLimit,
    json,
    wrap(async (request, response) => {
      const username = String(request.body?.username || '')
        .trim()
        .toLowerCase();
      const password = request.body?.password;
      if (!/^[a-z0-9_]{3,32}$/.test(username)) throw fail(400, '账号须为 3–32 位字母、数字或下划线');
      if (typeof password !== 'string' || password.length < 8 || password.length > 128)
        throw fail(400, '密码须为 8–128 个字符');
      const user = await store.change((state) => {
        if (username === config.ADMIN_USERNAME || state.users.some((item) => item.username === username))
          throw fail(409, '账号已存在');
        if (state.grants.some((grant) => grant.roomId === `live/${username}`))
          throw fail(409, '该账号对应的直播间已被使用，请更换账号');
        const user = { id: randomUUID(), username, password, role: 'user', createdAt: new Date().toISOString() };
        state.users.push(user);
        return user;
      });
      response.status(201);
      await login(response, user);
    }),
  );
  app.post(
    '/api/auth/login',
    rateLimit,
    json,
    wrap(async (request, response) => {
      const username = String(request.body?.username || '')
        .trim()
        .toLowerCase();
      const password = request.body?.password;
      if (typeof password !== 'string' || password.length > 128) throw fail(400, '账号或密码格式无效');
      const user = (await store.read()).users.find((item) => item.username === username);
      if (!user || user.password !== password) throw fail(401, '账号或密码错误');
      if (user.disabled) throw fail(403, '账号已被停用，请联系管理员');
      await login(response, user);
    }),
  );
  app.post(
    '/api/auth/logout',
    requireUser,
    wrap(async (request, response) => {
      await store.change((state) => {
        state.sessions = state.sessions.filter((item) => item.hash !== request.loginSession.hash);
      });
      response.clearCookie(COOKIE, cookieOptions).json({ ok: true });
    }),
  );

  function revokeAccountAccess(state, user) {
    const grantIds = new Set(state.grants.filter((grant) => grant.userId === user.id).map((grant) => grant.id));
    const hashes = new Set(state.sessions.filter((entry) => entry.userId === user.id).map((entry) => entry.hash));
    state.sessions = state.sessions.filter((entry) => entry.userId !== user.id);
    state.tickets = state.tickets.filter(
      (ticket) => ticket.userId !== user.id && !grantIds.has(ticket.grantId) && !hashes.has(ticket.sessionHash),
    );
    for (const publisher of Object.values(state.publishers)) {
      if (publisher.userId === user.id) publisher.revoked = true;
    }
    // Previously signed voice JWTs may otherwise recreate a deleted private room.
    for (const [id, policy] of Object.entries(state.roomAccess)) {
      if (
        policy.visibility === 'private' &&
        (user.role === 'admin' ||
          policy.ownerId === user.id ||
          policy.allowedUserIds.includes(user.id) ||
          state.grants.some((grant) => grant.userId === user.id && grant.roomId === id))
      )
        policy.revision = randomUUID();
    }
  }

  app.patch(
    '/api/auth/password',
    requireUser,
    rateLimit,
    json,
    wrap(async (request, response) => {
      const { currentPassword, newPassword } = request.body || {};
      if (typeof currentPassword !== 'string' || !currentPassword || currentPassword.length > 128)
        throw fail(400, '请填写当前密码');
      if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128)
        throw fail(400, '新密码须为 8–128 个字符');
      if (Object.keys(request.body).some((key) => !['currentPassword', 'newPassword'].includes(key)))
        throw fail(400, '仅支持修改当前账号的密码');
      await store.change((state) => {
        const user = actor(state, request);
        if (user.password !== currentPassword) throw fail(400, '当前密码不正确，请重新输入');
        if (newPassword === currentPassword) throw fail(400, '新密码不能与当前密码相同');
        user.password = newPassword;
        revokeAccountAccess(state, user);
        state.audit.push({ action: 'change_password', userId: user.id, actor: user.id, at: new Date().toISOString() });
      });
      const cleanup = await Promise.allSettled([enforceExpiry(), access.changed()]);
      response
        .clearCookie(COOKIE, cookieOptions)
        .json({ ok: true, cleanupPending: cleanup.some((result) => result.status === 'rejected') });
    }),
  );

  function describe(grant, state) {
    return {
      ...grant,
      username: state.users.find((user) => user.id === grant.userId)?.username || '未知用户',
      effectiveStatus: grant.status === 'approved' && !active(grant) ? 'expired' : grant.status,
    };
  }
  function createAdminGrant(state, user, appName, stream) {
    const id = roomId(appName, stream);
    const existing = state.grants.find((grant) => grant.roomId === id);
    // Administrators may publish into an existing room without taking its ownership.
    if (existing) return existing;
    const reserved = state.users.find((entry) => id === `live/${entry.username}` && entry.id !== user.id);
    if (reserved) return null;
    const grant = {
      id: randomUUID(),
      roomId: id,
      app: appName,
      stream,
      userId: user.id,
      reason: '管理员免审批',
      status: 'approved',
      mode: 'permanent',
      expiresAt: null,
      note: '',
      revision: randomUUID(),
      requestedAt: new Date().toISOString(),
    };
    state.grants.push(grant);
    return grant;
  }
  app.get(
    '/api/publish/requests',
    requireUser,
    wrap(async (request, response) => {
      if (request.account.role === 'admin') {
        const state = await store.read();
        if (!state.grants.some((item) => item.roomId === `live/${request.account.username}`)) {
          await store.change((state) => createAdminGrant(state, request.account, 'live', request.account.username));
        }
      }
      const state = await store.read();
      response.json({
        requests: state.grants
          .filter((item) => item.userId === request.account.id)
          .map((item) => describe(item, state)),
      });
    }),
  );
  app.post(
    '/api/publish/requests',
    requireUser,
    json,
    wrap(async (request, response) => {
      const appName = 'live';
      const stream = request.account.username;
      if (
        (request.body?.app !== undefined && request.body.app !== appName) ||
        (request.body?.stream !== undefined && request.body.stream !== stream)
      ) {
        throw fail(400, '应用名固定为 live，流名称必须与登录用户名一致');
      }
      const reason = String(request.body?.reason || '').trim();
      if (!reason || reason.length > 500) throw fail(400, '请填写申请说明，最多 500 字');
      const grant = await store.change((state) => {
        actor(state, request);
        if (request.account.role === 'admin') return createAdminGrant(state, request.account, appName, stream);
        const id = roomId(appName, stream);
        const existing = state.grants.find((item) => item.roomId === id);
        if (existing && existing.userId !== request.account.id)
          throw fail(409, '该用户名对应的直播间已被占用，请联系管理员');
        const owned = state.grants.filter((item) => item.userId === request.account.id);
        if (owned.some((item) => active(item) || item.status === 'pending'))
          throw fail(409, '已有有效授权或待审申请，每个账号只能申请一个直播间');
        if (owned.length && !existing) throw fail(409, '每个账号只能申请一个直播间，请重新申请原直播间');
        const grant = {
          id: existing?.id || randomUUID(),
          roomId: id,
          app: appName,
          stream,
          userId: request.account.id,
          reason,
          status: 'pending',
          mode: null,
          expiresAt: null,
          note: '',
          revision: randomUUID(),
          requestedAt: new Date().toISOString(),
        };
        state.grants = state.grants.filter((item) => item.id !== grant.id).concat(grant);
        return grant;
      });
      response.status(201).json(grant);
    }),
  );
  app.get(
    '/api/admin/requests',
    requireAdmin,
    wrap(async (request, response) => {
      const state = await store.read();
      response.json({
        requests: state.grants
          .map((item) => describe(item, state))
          .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)),
      });
    }),
  );

  app.get(
    '/api/admin/users',
    requireAdmin,
    wrap(async (request, response) => {
      const state = await store.read();
      response.json({
        users: state.users.map((user) => ({
          ...publicUser(user),
          disabled: Boolean(user.disabled),
          createdAt: user.createdAt,
          rooms: state.grants
            .filter((grant) => grant.userId === user.id)
            .map((grant) => {
              const { roomId, status, effectiveStatus, mode } = describe(grant, state);
              return { roomId, status, effectiveStatus, mode };
            }),
        })),
      });
    }),
  );
  app.patch(
    '/api/admin/users/:id',
    requireAdmin,
    json,
    wrap(async (request, response) => {
      const { disabled, password } = request.body || {};
      if (
        (disabled === undefined && password === undefined) ||
        (disabled !== undefined && typeof disabled !== 'boolean') ||
        (password !== undefined && (typeof password !== 'string' || password.length < 8 || password.length > 128)) ||
        Object.keys(request.body).some((key) => !['disabled', 'password'].includes(key))
      )
        throw fail(400, '请设置账号状态，或提供 8–128 个字符的新密码');
      const user = await store.change((state) => {
        actor(state, request, true);
        const user = state.users.find((entry) => entry.id === request.params.id);
        if (!user) throw fail(404, '账号不存在');
        if (disabled && user.id === request.account.id) throw fail(400, '不能停用当前登录的管理员账号');
        if (
          disabled &&
          user.role === 'admin' &&
          !state.users.some((entry) => entry.id !== user.id && entry.role === 'admin' && !entry.disabled)
        )
          throw fail(400, '必须保留至少一个可用的管理员账号');
        if (disabled !== undefined) user.disabled = disabled;
        if (password !== undefined) user.password = password;
        revokeAccountAccess(state, user);
        state.audit.push({
          action: password !== undefined ? 'reset_password' : 'set_user_status',
          userId: user.id,
          disabled: user.disabled,
          actor: request.account.id,
          at: new Date().toISOString(),
        });
        return { ...publicUser(user), disabled: Boolean(user.disabled) };
      });
      try {
        await Promise.all([enforceExpiry(), access.changed()]);
      } catch {
        throw fail(502, '账号设置已保存，旧会话已失效，但直播连接清理失败，请检查 SRS 后重试');
      }
      response.json({ user });
    }),
  );

  async function srsRequest(route, method = 'GET') {
    try {
      const response = await fetch(`${config.SRS_API_ORIGIN}${route}`, {
        method,
        signal: AbortSignal.timeout(8000),
        headers: config.SRS_API_TOKEN ? { Authorization: `Bearer ${config.SRS_API_TOKEN}` } : {},
      });
      const body = await response.json();
      if (!response.ok || body.code !== 0) throw new Error('SRS rejected request');
      return body;
    } catch {
      throw fail(502, '无法连接 SRS 管理接口，请检查地址和管理凭证');
    }
  }
  async function liveStreams() {
    const streams = [];
    for (let start = 0; ; start += 100) {
      const body = await srsRequest(`/api/v1/streams/?start=${start}&count=100`);
      if (!Array.isArray(body.streams)) throw fail(502, 'SRS 返回了无效的直播列表');
      streams.push(...body.streams.filter((item) => item.publish?.active));
      if (body.streams.length < 100) return streams;
    }
  }

  let directorySnapshot;
  let directoryPending;
  async function publicDirectory(request) {
    if (!directorySnapshot || directorySnapshot.until <= Date.now()) {
      if (!directoryPending) {
        directoryPending = liveStreams()
          .then(
            (streams) => ({ streams, available: true }),
            () => ({ streams: [], available: false }),
          )
          .then((result) => {
            directorySnapshot = { ...result, checkedAt: new Date().toISOString(), until: Date.now() + 5000 };
          })
          .finally(() => {
            directoryPending = null;
          });
      }
      await directoryPending;
    }
    const snapshot = directorySnapshot;
    const current = new Map(snapshot.streams.map((item) => [roomId(item.app, item.name), item]));
    const state = await store.read();
    // Publishing credentials and approval notes never enter the public directory.
    const rooms = state.grants
      .filter(
        (grant) =>
          active(grant) &&
          state.users.some((user) => user.id === grant.userId && !user.disabled) &&
          (grant.mode === 'permanent' || current.has(grant.roomId)),
      )
      .map((grant) => {
        const stream = current.get(grant.roomId);
        return {
          app: grant.app,
          stream: grant.stream,
          permanent: grant.mode === 'permanent',
          live: snapshot.available ? Boolean(stream) : null,
          viewers: snapshot.available ? Math.max(0, (stream?.clients || 1) - 1) : null,
        };
      });
    // Include administrator streams into reserved rooms without transferring the room.
    for (const stream of snapshot.streams) {
      const publisher = state.publishers[stream.publish?.cid];
      if (
        publisher &&
        state.users.some((user) => user.id === publisher.userId && user.role === 'admin' && !user.disabled) &&
        !rooms.some((room) => room.app === stream.app && room.stream === stream.name)
      ) {
        rooms.push({
          app: stream.app,
          stream: stream.name,
          permanent: false,
          live: true,
          viewers: Math.max(0, (stream.clients || 1) - 1),
        });
      }
    }
    return {
      rooms: await access.filterRooms(request, rooms),
      liveStatusAvailable: snapshot.available,
      checkedAt: snapshot.checkedAt,
    };
  }
  async function disconnect(id) {
    const streams = (await liveStreams()).filter((item) => roomId(item.app, item.name) === id);
    for (const stream of streams) {
      if (!stream.publish?.cid) throw fail(502, 'SRS 未返回推流连接标识');
      await srsRequest(`/api/v1/clients/${encodeURIComponent(stream.publish.cid)}`, 'DELETE');
    }
    return streams.length;
  }

  app.patch(
    '/api/admin/requests/:id',
    requireAdmin,
    json,
    wrap(async (request, response) => {
      const { decision, mode, hours } = request.body || {};
      const note = String(request.body?.note || '').trim();
      if (!['approved', 'rejected', 'suspended'].includes(decision) || note.length > 500)
        throw fail(400, '审批参数无效');
      if (
        decision === 'approved' &&
        (!['permanent', 'temporary'].includes(mode) ||
          (mode === 'temporary' && (!Number.isInteger(hours) || hours < 1 || hours > 720)))
      )
        throw fail(400, '临时授权需设置 1–720 小时');
      const grant = await store.change((state) => {
        actor(state, request, true);
        const grant = state.grants.find((item) => item.id === request.params.id);
        if (!grant) throw fail(404, '申请不存在');
        Object.assign(grant, {
          status: decision,
          mode: decision === 'approved' ? mode : grant.mode,
          expiresAt:
            decision === 'approved' && mode === 'temporary'
              ? new Date(Date.now() + hours * 3600000).toISOString()
              : null,
          note,
          reviewedAt: new Date().toISOString(),
          reviewedBy: request.account.id,
          revision: randomUUID(),
        });
        state.tickets = state.tickets.filter((item) => item.grantId !== grant.id);
        state.audit.push({
          action: decision,
          grantId: grant.id,
          actor: request.account.id,
          at: grant.reviewedAt,
          note,
        });
        return grant;
      });
      if (decision !== 'approved') {
        try {
          await disconnect(grant.roomId);
        } catch {
          throw fail(502, '权限已撤销，但 SRS 断流失败，请检查服务后重试');
        }
      }
      response.json(grant);
    }),
  );

  app.post(
    '/api/publish/credentials',
    requireUser,
    json,
    wrap(async (request, response) => {
      const appName = segment(request.body?.app);
      const stream = segment(request.body?.stream);
      const id = roomId(appName, stream);
      const { purpose = 'browser', rotate = false } = request.body || {};
      if (!['browser', 'obs'].includes(purpose) || typeof rotate !== 'boolean' || (rotate && purpose !== 'obs'))
        throw fail(400, '推流凭证参数无效');
      const result = await store.change((state) => {
        const user = actor(state, request);
        const administrator = user.role === 'admin';
        const grant = administrator
          ? createAdminGrant(state, user, appName, stream)
          : state.grants.find((item) => item.roomId === id && item.userId === user.id);
        if (!administrator && (!active(grant) || id !== `live/${user.username}`))
          throw fail(403, '该直播间尚未获批、已到期或已被暂停');
        if (purpose === 'obs') {
          const sameTarget = (item) => item.kind === 'obs' && item.roomId === id && item.userId === user.id;
          const existing = state.tickets.find(
            (item) => sameTarget(item) && (administrator || item.revision === grant.revision),
          );
          if (existing && !rotate) return { token: existing.token, expiresAt: existing.expiresAt };
          const previous = new Set(state.tickets.filter(sameTarget).map((item) => item.hash));
          state.tickets = state.tickets.filter((item) => !sameTarget(item) && !previous.has(item.credentialHash));
          const token = secret();
          // OBS credentials survive web logout and are unique per account and room.
          const credential = {
            token,
            hash: digest(token),
            kind: 'obs',
            userId: user.id,
            roomId: id,
            grantId: administrator ? undefined : grant.id,
            revision: administrator ? undefined : grant.revision,
            expiresAt: administrator
              ? null
              : grant.mode === 'temporary'
                ? Date.parse(grant.expiresAt)
                : Date.now() + OBS_CREDENTIAL_MS,
          };
          state.tickets.push(credential);
          state.audit.push({
            action: rotate ? 'rotate_obs_credential' : 'issue_obs_credential',
            actor: user.id,
            roomId: id,
            at: new Date().toISOString(),
          });
          return { token, expiresAt: credential.expiresAt };
        }
        const token = secret();
        const ticket = {
          hash: digest(token),
          kind: 'publish',
          userId: user.id,
          roomId: id,
          sessionHash: request.loginSession.hash,
          grantId: grant?.id,
          revision: grant?.revision,
          expiresAt: Math.min(
            Date.now() + 12 * 3600000,
            !administrator && grant.expiresAt ? Date.parse(grant.expiresAt) : Infinity,
          ),
        };
        const sameTarget = (item) => item.kind === 'publish' && item.roomId === id && item.userId === user.id;
        const previous = state.tickets.filter(sameTarget).slice(-9);
        state.tickets = state.tickets.filter((item) => !sameTarget(item)).concat(previous, ticket);
        return { token, expiresAt: ticket.expiresAt };
      });
      response.json({
        token: result.token,
        expiresAt: result.expiresAt === null ? null : new Date(result.expiresAt).toISOString(),
      });
    }),
  );

  function checkPublishTicket(state, ticket, id) {
    const grant =
      ticket && state.grants.find((item) => item.id === ticket.grantId && item.revision === ticket.revision);
    const user = ticket && state.users.find((item) => item.id === ticket.userId && !item.disabled);
    const persistent =
      ticket?.kind === 'obs' ||
      (ticket?.kind === 'hook' &&
        state.tickets.some(
          (item) =>
            item.kind === 'obs' &&
            item.hash === ticket.credentialHash &&
            item.userId === ticket.userId &&
            item.roomId === id &&
            ticketActive(item),
        ));
    if (
      !ticketActive(ticket) ||
      !user ||
      !['publish', 'obs', 'hook'].includes(ticket.kind) ||
      ticket.roomId !== id ||
      (!persistent &&
        !state.sessions.some((entry) => entry.hash === ticket.sessionHash && entry.expiresAt > Date.now())) ||
      (user.role !== 'admin' && (!active(grant) || grant.userId !== user.id || id !== `live/${user.username}`))
    ) {
      throw fail(403, '推流授权无效或已到期');
    }
    return { ticket, grant, user, roomId: id };
  }

  async function verifyTicket(token, appName, stream, consumeHook = false, clientId) {
    if (typeof token !== 'string' || token.length > 128 || !token) throw fail(403, '推流凭证无效');
    const check = (state) => {
      const ticket = state.tickets.find((item) => item.hash === digest(token));
      const result = checkPublishTicket(state, ticket, roomId(appName, stream));
      if (ticket.kind === 'hook' && !consumeHook) throw fail(403, '推流凭证不可重复用于协商');
      if (ticket.kind === 'hook') state.tickets = state.tickets.filter((item) => item.hash !== ticket.hash);
      if (consumeHook && clientId)
        state.publishers[clientId] = {
          userId: result.user.id,
          roomId: result.roomId,
          sessionHash: ticket.sessionHash,
          grantId: result.grant?.id,
          revision: result.grant?.revision,
        };
      return result;
    };
    return consumeHook ? store.change(check) : check(await store.read());
  }

  // Install before the NATMap middleware: SRS authenticates with a room-scoped publish token.
  app.post(
    '/internal/srs/on-publish',
    json,
    wrap(async (request, response) => {
      const body = request.body || {};
      if (body.action !== 'on_publish' || body.vhost !== '__defaultVhost__') throw fail(403, '推流回调无效');
      const params = new URLSearchParams(String(body.param || '').replace(/^\?/, ''));
      const clientId = body.client_id === undefined ? '' : String(body.client_id);
      if (clientId && !/^[A-Za-z0-9_-]{1,128}$/.test(clientId)) throw fail(403, '推流回调连接无效');
      await verifyTicket(params.get('publish_token'), segment(body.app), segment(body.stream), true, clientId);
      response.json({ code: 0 });
    }),
  );

  const protectRtc = wrap(async (request, response, next) => {
    const url = new URL(request.url, 'http://localhost');
    if (['vhost', 'action'].some((key) => url.searchParams.getAll(key).length > 1)) throw fail(400, '媒体参数重复');
    // SRS authenticates resource deletion using its own unguessable session token.
    // This is distinct from the account's publishing credential and permits OBS to stop cleanly.
    if (/^\/whip\/?$/.test(url.pathname) && request.method === 'DELETE') {
      if (
        url.searchParams.get('action') !== 'delete' ||
        !/^[A-Za-z0-9_+/:=-]{1,256}$/.test(url.searchParams.get('session') || '') ||
        !/^[A-Za-z0-9_+/=-]{1,256}$/.test(url.searchParams.get('token') || '')
      )
        throw fail(403, '推流会话凭证无效');
      request.url = `/whip/${srsRtcQuery(url)}`;
      delete request.headers.cookie;
      delete request.headers.authorization;
      return next();
    }
    // Explicit allowlist blocks legacy publishing endpoints and alternate actions.
    if (/^\/whep\/?$/.test(url.pathname) && request.method === 'POST') {
      if (url.searchParams.has('action') && url.searchParams.get('action') !== 'play')
        throw fail(403, '观看接口只允许播放');
      if (url.searchParams.has('vhost') && url.searchParams.get('vhost') !== '__defaultVhost__')
        throw fail(403, '不允许自定义 vhost');
      if (url.searchParams.getAll('app').length !== 1 || url.searchParams.getAll('stream').length !== 1)
        throw fail(400, '房间参数重复');
      const playToken = await access.issuePlayToken(
        request,
        segment(url.searchParams.get('app')),
        segment(url.searchParams.get('stream')),
      );
      url.searchParams.set('play_token', playToken);
      // SRS selects play mode based on the trailing slash in this path.
      request.url = `/whep/${srsRtcQuery(url)}`;
      delete request.headers.cookie;
      delete request.headers.authorization;
      return next();
    }
    if (!/^\/whip\/?$/.test(url.pathname) || request.method !== 'POST') throw fail(403, '该媒体接口未开放');
    if (url.searchParams.has('action') && url.searchParams.get('action') !== 'publish')
      throw fail(403, '推流接口只允许发布');
    if (url.searchParams.has('vhost') && url.searchParams.get('vhost') !== '__defaultVhost__')
      throw fail(403, '不允许自定义 vhost');
    const appName = segment(url.searchParams.get('app'));
    const stream = segment(url.searchParams.get('stream'));
    if (url.searchParams.getAll('app').length !== 1 || url.searchParams.getAll('stream').length !== 1)
      throw fail(400, '房间参数重复');
    const token = request.get('Authorization')?.replace(/^Bearer /, '') || url.searchParams.get('publish_token');
    const permit = await verifyTicket(token, appName, stream);
    // SRS logs query parameters. Forward only a single-use, short-lived hook ticket.
    const hookToken = secret();
    await store.change((state) => {
      const current = state.tickets.find((item) => item.hash === permit.ticket.hash);
      checkPublishTicket(state, current, permit.roomId);
      state.tickets.push({
        hash: digest(hookToken),
        kind: 'hook',
        userId: current.userId,
        roomId: current.roomId,
        sessionHash: current.sessionHash,
        grantId: current.grantId,
        revision: current.revision,
        credentialHash: current.kind === 'obs' ? current.hash : undefined,
        expiresAt: Date.now() + 60000,
      });
    });
    url.searchParams.set('publish_token', hookToken);
    request.url = `/whip/${srsRtcQuery(url)}`;
    delete request.headers.authorization;
    delete request.headers.cookie;
    next();
  });

  app.get(
    '/api/admin/streams',
    requireAdmin,
    wrap(async (request, response) => {
      const streams = await liveStreams();
      const state = await store.read();
      response.json({
        streams: streams.map((item) => {
          const id = roomId(item.app, item.name);
          const grant = state.grants.find((entry) => entry.roomId === id);
          return {
            id: item.id,
            roomId: id,
            app: item.app,
            stream: item.name,
            clients: Math.max(0, (item.clients || 1) - 1),
            visibility: access.policy(state, id).visibility,
            kbps: item.kbps?.recv_30s || 0,
            grant: grant ? describe(grant, state) : null,
          };
        }),
      });
    }),
  );
  app.post(
    '/api/admin/streams/kick',
    requireAdmin,
    json,
    wrap(async (request, response) => {
      const id = roomId(segment(request.body?.app), segment(request.body?.stream));
      await store.change((state) => {
        actor(state, request, true);
        const grant = state.grants.find((item) => item.roomId === id);
        if (grant) {
          grant.status = 'suspended';
          grant.note = '管理员强制下播，需重新审批';
          grant.revision = randomUUID();
          state.tickets = state.tickets.filter((item) => item.grantId !== grant.id);
        }
        const credentials = new Set(
          state.tickets.filter((item) => item.kind === 'obs' && item.roomId === id).map((item) => item.hash),
        );
        state.tickets = state.tickets.filter(
          (item) => !credentials.has(item.hash) && !credentials.has(item.credentialHash),
        );
        state.audit.push({ action: 'kick', roomId: id, actor: request.account.id, at: new Date().toISOString() });
      });
      try {
        response.json({ ok: true, disconnected: await disconnect(id) });
      } catch {
        throw fail(502, '推流权限已暂停，但 SRS 断流失败，请重试');
      }
    }),
  );

  let enforcing = false;
  async function enforceExpiry() {
    if (enforcing) return;
    enforcing = true;
    try {
      const streams = await liveStreams();
      for (const stream of streams) {
        // Re-read after network awaits so a concurrent approval is respected.
        const grant = (await store.read()).grants.find((item) => item.roomId === roomId(stream.app, stream.name));
        const state = await store.read();
        const recorded = state.publishers[stream.publish?.cid];
        const publisher = recorded?.roomId === roomId(stream.app, stream.name) ? recorded : null;
        const user = state.users.find((entry) => entry.id === (publisher?.userId || grant?.userId) && !entry.disabled);
        const sessionValid =
          !publisher?.sessionHash ||
          state.sessions.some((entry) => entry.hash === publisher.sessionHash && entry.expiresAt > Date.now());
        if (
          (!user ||
            publisher?.revoked ||
            !sessionValid ||
            (user.role !== 'admin' && (!active(grant) || (publisher && publisher.revision !== grant.revision)))) &&
          stream.publish?.cid
        ) {
          await srsRequest(`/api/v1/clients/${encodeURIComponent(stream.publish.cid)}`, 'DELETE');
        }
      }
      await access.enforceViewers();
    } finally {
      enforcing = false;
    }
  }
  const access = installRoomAccess(app, {
    store,
    session,
    requireUser,
    actor,
    wrap,
    json,
    segment,
    fail,
    secret,
    digest,
    active,
    srsRequest,
    liveStreams,
  });
  return {
    requireUser,
    requireAdmin,
    requireRoomEditor,
    publicDirectory,
    protectRtc,
    enforceExpiry,
    ...access,
    writeRoom(request, writer) {
      return store.change(async (state) => {
        editableRoom(state, request);
        return writer();
      });
    },
    ready: store.ready,
  };
}

module.exports = { installAuth };
