'use strict';

// 桌面弹幕助手的长期令牌：主播在推流页签发，桌面端用 Authorization: Bearer 携带，
// 代替浏览器登录态进入私密直播间（弹幕、语音），并允许房主在桌面端禁麦。
// 令牌只对签发它的直播间有效，数据库只保存哈希，可以随时吊销。

const MAX_TOKENS_PER_ROOM = 5;
const MAX_LABEL_LENGTH = 32;
const ID_LENGTH = 16;

function installOverlayTokens(app, { store, requireUser, actor, wrap, json, segment, fail, secret, digest, active }) {
  const roomId = (appName, stream) => `${appName}/${stream}`;
  const publicId = (ticket) => ticket.hash.slice(0, ID_LENGTH);
  const describe = (ticket) => ({ id: publicId(ticket), label: ticket.label || '', createdAt: ticket.createdAt });

  /** 管理员，或该直播间有效授权的主播 */
  function ownsRoom(state, user, id) {
    return (
      user.role === 'admin' ||
      state.grants.some((grant) => grant.roomId === id && grant.userId === user.id && active(grant))
    );
  }

  function bearer(request) {
    const match = /^Bearer\s+(\S{1,128})$/i.exec(
      String(request.get?.('Authorization') || request.headers?.authorization || ''),
    );
    return match ? match[1] : null;
  }

  /** 请求携带的令牌对应的账号；令牌必须属于这个直播间 */
  function overlayUser(state, request, id) {
    const token = bearer(request);
    if (!token) return null;
    const hash = digest(token);
    const ticket = state.tickets.find((item) => item.kind === 'overlay' && item.hash === hash && item.roomId === id);
    return (ticket && state.users.find((user) => user.id === ticket.userId && !user.disabled)) || null;
  }

  /** 令牌持有人当前是否仍是这个直播间的房主（禁麦等管理操作） */
  async function overlayModerator(request, appName, stream) {
    const id = roomId(segment(appName), segment(stream));
    const state = await store.read();
    const user = overlayUser(state, request, id);
    return Boolean(user && ownsRoom(state, user, id));
  }

  function target(request) {
    return roomId(segment(request.params.app), segment(request.params.stream));
  }

  function ownedTokens(state, user, id) {
    return state.tickets.filter((item) => item.kind === 'overlay' && item.roomId === id && item.userId === user.id);
  }

  function editor(state, request, id) {
    const user = actor(state, request);
    if (!ownsRoom(state, user, id)) throw fail(403, '仅房主或管理员可以连接桌面弹幕助手');
    return user;
  }

  app.get(
    '/api/publish/rooms/:app/:stream/overlay-tokens',
    requireUser,
    wrap(async (request, response) => {
      const id = target(request);
      const state = await store.read();
      const user = editor(state, request, id);
      response.set('Cache-Control', 'no-store').json({ tokens: ownedTokens(state, user, id).map(describe) });
    }),
  );

  app.post(
    '/api/publish/rooms/:app/:stream/overlay-tokens',
    requireUser,
    json,
    wrap(async (request, response) => {
      const id = target(request);
      const label = String(request.body?.label ?? '')
        .trim()
        .slice(0, MAX_LABEL_LENGTH);
      const result = await store.change((state) => {
        const user = editor(state, request, id);
        const token = secret();
        const ticket = {
          hash: digest(token),
          kind: 'overlay',
          userId: user.id,
          roomId: id,
          label,
          createdAt: new Date().toISOString(),
          expiresAt: null,
        };
        // 超出数量时淘汰最早签发的令牌
        const stale = new Set(ownedTokens(state, user, id).slice(0, -(MAX_TOKENS_PER_ROOM - 1)));
        state.tickets = state.tickets.filter((item) => !stale.has(item)).concat(ticket);
        state.audit.push({ action: 'issue_overlay_token', actor: user.id, roomId: id, at: ticket.createdAt });
        return { token, ...describe(ticket) };
      });
      response.set('Cache-Control', 'no-store').json(result);
    }),
  );

  app.delete(
    '/api/publish/rooms/:app/:stream/overlay-tokens/:id',
    requireUser,
    wrap(async (request, response) => {
      const id = target(request);
      await store.change((state) => {
        const user = editor(state, request, id);
        const ticket = ownedTokens(state, user, id).find((item) => publicId(item) === request.params.id);
        if (!ticket) throw fail(404, '令牌不存在或已吊销');
        state.tickets = state.tickets.filter((item) => item !== ticket);
        state.audit.push({ action: 'revoke_overlay_token', actor: user.id, roomId: id, at: new Date().toISOString() });
      });
      response.json({ ok: true });
    }),
  );

  return { overlayUser, overlayModerator };
}

module.exports = { installOverlayTokens };
