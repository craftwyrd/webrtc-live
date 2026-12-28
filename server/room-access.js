'use strict';

const { randomUUID } = require('node:crypto');
const { parseVariant } = require('./lib/variants');

// Account identities come only from the signed-in session, never from viewer display names.
function installRoomAccess(
  app,
  {
    overlayUser,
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
    roomLive,
    transcoder,
  },
) {
  const watchers = new Map();
  const listeners = new Set();
  const roomId = (appName, stream) => `${appName}/${stream}`;
  // 画质档位流归属于原直播间
  const baseRoomId = (appName, stream) => roomId(appName, parseVariant(stream)?.base ?? stream);
  const policy = (state, id) => state.roomAccess[id] || { visibility: 'public', allowedUserIds: [] };
  const owner = (state, id) =>
    state.grants.find((grant) => grant.roomId === id)?.userId ||
    state.users.find((user) => id === `live/${user.username}`)?.id ||
    policy(state, id).ownerId;
  const canView = (state, user, id) =>
    policy(state, id).visibility !== 'private' ||
    Boolean(
      user &&
      !user.disabled &&
      (user.role === 'admin' || owner(state, id) === user.id || policy(state, id).allowedUserIds.includes(user.id)),
    );

  function sessionUser(state, hash) {
    const entry = hash && state.sessions.find((item) => item.hash === hash && item.expiresAt > Date.now());
    const user = entry && state.users.find((item) => item.id === entry.userId && !item.disabled);
    return user || null;
  }

  function assertViewer(state, user, id) {
    if (!canView(state, user, id))
      throw fail(
        user ? 403 : 401,
        user ? '这是私密直播间，你不在允许观看的用户名单中' : '这是私密直播间，请先登录获邀账号',
      );
  }

  async function watchContext(request, appName, stream) {
    const id = roomId(segment(appName), segment(stream));
    const current = await session(request);
    const state = await store.read();
    const signedIn = sessionUser(state, current?.entry.hash);
    // 桌面弹幕助手没有登录 Cookie，用房主签发的令牌代表房主
    const user = signedIn || overlayUser(state, request, id);
    assertViewer(state, user, id);
    const revision = policy(state, id).revision;
    return {
      id,
      visibility: policy(state, id).visibility,
      accessVersion: revision || 'public',
      voiceRoomName: revision ? `${id}:access:${revision}` : id,
      userId: user?.id || null,
      // 只认登录会话：令牌可能交给别人用，不能凭它带上主播标识
      isOwner: Boolean(signedIn && owner(state, id) === signedIn.id),
      sessionHash: current && user?.id === current.user.id ? current.entry.hash : null,
    };
  }

  async function filterRooms(request, rooms) {
    const current = await session(request);
    const state = await store.read();
    const user = sessionUser(state, current?.entry.hash);
    return rooms
      .filter((room) => canView(state, user, room.id || roomId(room.app, room.stream)))
      .map((room) => ({ ...room, visibility: policy(state, room.id || roomId(room.app, room.stream)).visibility }));
  }

  function editable(state, user, id) {
    if (user.role === 'admin') return;
    if (!state.grants.some((grant) => grant.roomId === id && grant.userId === user.id && active(grant))) {
      throw fail(403, '仅房主或管理员可以设置观看权限');
    }
  }

  function describe(state, id) {
    const entry = policy(state, id);
    return {
      visibility: entry.visibility,
      allowedUsernames: entry.allowedUserIds
        .map((userId) => state.users.find((user) => user.id === userId)?.username)
        .filter(Boolean),
    };
  }

  app.get(
    '/api/watch/access',
    wrap(async (request, response) => {
      const access = await watchContext(request, request.query.app, request.query.stream);
      response.set('Cache-Control', 'no-store').json({
        canWatch: true,
        visibility: access.visibility,
        accessVersion: access.accessVersion,
        live: await roomLive(access.id),
      });
    }),
  );

  app.get(
    '/api/publish/rooms/:app/:stream/access',
    requireUser,
    wrap(async (request, response) => {
      const id = roomId(segment(request.params.app), segment(request.params.stream));
      const state = await store.read();
      editable(state, request.account, id);
      response.json(describe(state, id));
    }),
  );

  app.put(
    '/api/publish/rooms/:app/:stream/access',
    requireUser,
    json,
    wrap(async (request, response) => {
      const id = roomId(segment(request.params.app), segment(request.params.stream));
      const { visibility, allowedUsernames } = request.body || {};
      if (
        !['public', 'private'].includes(visibility) ||
        !Array.isArray(allowedUsernames) ||
        allowedUsernames.length > 200 ||
        allowedUsernames.some((name) => typeof name !== 'string' || !/^[a-z0-9_]{3,32}$/.test(name))
      )
        throw fail(400, '请选择观看范围，并填写有效的注册用户名（最多 200 个）');
      const result = await store.change((state) => {
        editable(state, actor(state, request), id);
        const users = [...new Set(allowedUsernames)].map((name) => {
          const user = state.users.find((entry) => entry.username === name && !entry.disabled);
          if (!user) throw fail(400, `账号 ${name} 不存在或已被停用`);
          return user.id;
        });
        state.roomAccess[id] = {
          visibility,
          allowedUserIds: users,
          ownerId: owner(state, id) || request.account.id,
          revision: randomUUID(),
        };
        state.audit.push({
          action: 'room_access',
          roomId: id,
          actor: request.account.id,
          visibility,
          at: new Date().toISOString(),
        });
        return describe(state, id);
      });
      try {
        await changed(id);
      } catch {
        throw fail(502, '观看权限已保存，但现有连接清理失败，请检查 SRS 后重试保存');
      }
      response.json(result);
    }),
  );

  async function issuePlayToken(request, appName, stream) {
    const context = await watchContext(request, appName, stream);
    const token = secret();
    await store.change((state) => {
      assertViewer(state, sessionUser(state, context.sessionHash), context.id);
      state.tickets.push({
        hash: digest(token),
        kind: 'play',
        roomId: context.id,
        sessionHash: context.sessionHash,
        expiresAt: Date.now() + 60000,
      });
    });
    return token;
  }

  app.post(
    '/internal/srs/on-play',
    json,
    wrap(async (request, response) => {
      const body = request.body || {};
      if (body.action !== 'on_play' || body.vhost !== '__defaultVhost__') throw fail(403, '观看回调无效');
      const stream = segment(body.stream);
      const id = baseRoomId(segment(body.app), stream);
      const token = new URLSearchParams(String(body.param || '').replace(/^\?/, '')).get('play_token');
      const clientId = String(body.client_id || '');
      if (!token || token.length > 128 || !/^[A-Za-z0-9_-]{1,128}$/.test(clientId)) throw fail(403, '观看凭证无效');
      // 服务端转码进程拉原流
      if (!parseVariant(stream) && transcoder.isInternalToken(token)) {
        watchers.set(clientId, { roomId: id, internal: true });
        response.json({ code: 0 });
        return;
      }
      await store.change((state) => {
        const ticket = state.tickets.find(
          (item) =>
            item.kind === 'play' && item.hash === digest(token) && item.expiresAt > Date.now() && item.roomId === id,
        );
        if (!ticket) throw fail(403, '观看凭证无效或已到期');
        if (!canView(state, sessionUser(state, ticket.sessionHash), id))
          throw fail(403, '观看授权已变更，请重新进入直播间');
        state.tickets = state.tickets.filter((item) => item !== ticket);
        watchers.set(clientId, { roomId: id, sessionHash: ticket.sessionHash });
      });
      response.json({ code: 0 });
    }),
  );

  async function enforceViewers(onlyRoom) {
    const initial = await store.read();
    if (!watchers.size && !Object.values(initial.roomAccess).some((entry) => entry.visibility === 'private')) return;
    const streams = await liveStreams();
    const ids = new Map(streams.map((stream) => [stream.id, baseRoomId(stream.app, stream.name)]));
    const clients = [];
    for (let start = 0; ; start += 100) {
      const body = await srsRequest(`/api/v1/clients/?start=${start}&count=100`);
      if (!Array.isArray(body.clients)) throw fail(502, 'SRS 返回了无效的观看连接列表');
      clients.push(...body.clients);
      if (body.clients.length < 100) break;
    }
    const online = new Set(clients.map((client) => String(client.id)));
    for (const id of watchers.keys()) if (!online.has(id)) watchers.delete(id);
    for (const client of clients) {
      if (
        client.publish ||
        /publish/i.test(client.type || '') ||
        streams.some((stream) => stream.publish?.cid === client.id)
      )
        continue;
      const observedId =
        ids.get(client.stream) || (client.app && client.stream ? baseRoomId(client.app, client.stream) : null);
      const recorded = watchers.get(String(client.id));
      if (recorded?.internal) continue;
      const watcher = !observedId || recorded?.roomId === observedId ? recorded : null;
      const id = observedId || watcher?.roomId;
      if (!id || (onlyRoom && id !== onlyRoom)) continue;
      const state = await store.read();
      if (!canView(state, sessionUser(state, watcher?.sessionHash), id)) {
        await srsRequest(`/api/v1/clients/${encodeURIComponent(client.id)}`, 'DELETE');
        watchers.delete(String(client.id));
      }
    }
  }

  async function changed(id) {
    const results = await Promise.allSettled([
      enforceViewers(id),
      ...Array.from(listeners, (listener) => listener(id)),
    ]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  async function voiceRoomName(appName, stream) {
    const id = roomId(appName, stream);
    const entry = policy(await store.read(), id);
    return entry.revision ? `${id}:access:${entry.revision}` : id;
  }

  return {
    watchContext,
    filterRooms,
    issuePlayToken,
    enforceViewers,
    changed,
    canView,
    policy,
    voiceRoomName,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

module.exports = { installRoomAccess };
