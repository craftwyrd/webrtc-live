'use strict';

const { randomUUID } = require('node:crypto');

/**
 * 账号、会话、授权、凭证等数据的存储。
 *
 * 业务代码面向一个内存里的 state 对象工作：read() 取快照，change(operation) 在副本上修改。
 * change 结束后与上一次快照逐行比较，只把新增 / 修改 / 删除的行在一个 SQLite 事务里写回。
 * 内存快照只在本进程有效：同一个数据库文件只运行一个服务实例。
 */

/** 从数据库行还原对象时，值为 NULL 的可选字段不出现在对象上（与原先 JSON 存储一致） */
function withOptional(object, optional) {
  for (const [key, value] of Object.entries(optional)) {
    if (value !== null && value !== undefined) object[key] = value;
  }
  return object;
}

const nullable = (value) => (value === undefined ? null : value);

/** 以数组保存、按主键比较的表 */
const LIST_TABLES = [
  {
    field: 'users',
    table: 'users',
    key: 'id',
    columns: ['id', 'username', 'password', 'role', 'disabled', 'created_at'],
    encode: (user) => [user.id, user.username, user.password, user.role, user.disabled ? 1 : 0, user.createdAt],
    decode: (row) =>
      withOptional(
        { id: row.id, username: row.username, password: row.password, role: row.role, createdAt: row.created_at },
        { disabled: row.disabled ? true : null },
      ),
  },
  {
    field: 'sessions',
    table: 'sessions',
    key: 'hash',
    columns: ['hash', 'user_id', 'csrf', 'expires_at'],
    encode: (entry) => [entry.hash, entry.userId, entry.csrf, entry.expiresAt],
    decode: (row) => ({ hash: row.hash, csrf: row.csrf, userId: row.user_id, expiresAt: row.expires_at }),
  },
  {
    field: 'grants',
    table: 'grants',
    key: 'id',
    columns: [
      'id',
      'room_id',
      'app',
      'stream',
      'user_id',
      'reason',
      'status',
      'mode',
      'expires_at',
      'note',
      'revision',
      'requested_at',
      'reviewed_at',
      'reviewed_by',
    ],
    encode: (grant) => [
      grant.id,
      grant.roomId,
      grant.app,
      grant.stream,
      grant.userId,
      grant.reason || '',
      grant.status,
      nullable(grant.mode),
      nullable(grant.expiresAt),
      grant.note || '',
      grant.revision,
      grant.requestedAt,
      nullable(grant.reviewedAt),
      nullable(grant.reviewedBy),
    ],
    decode: (row) =>
      withOptional(
        {
          id: row.id,
          roomId: row.room_id,
          app: row.app,
          stream: row.stream,
          userId: row.user_id,
          reason: row.reason,
          status: row.status,
          mode: row.mode,
          expiresAt: row.expires_at,
          note: row.note,
          revision: row.revision,
          requestedAt: row.requested_at,
        },
        { reviewedAt: row.reviewed_at, reviewedBy: row.reviewed_by },
      ),
  },
  {
    field: 'tickets',
    table: 'tickets',
    key: 'hash',
    columns: [
      'hash',
      'kind',
      'token',
      'user_id',
      'room_id',
      'session_hash',
      'grant_id',
      'revision',
      'credential_hash',
      'expires_at',
      'label',
      'created_at',
    ],
    encode: (ticket) => [
      ticket.hash,
      ticket.kind,
      nullable(ticket.token),
      nullable(ticket.userId),
      ticket.roomId,
      nullable(ticket.sessionHash),
      nullable(ticket.grantId),
      nullable(ticket.revision),
      nullable(ticket.credentialHash),
      // OBS 与桌面助手的长期凭证 expiresAt 为 null
      nullable(ticket.expiresAt),
      nullable(ticket.label),
      nullable(ticket.createdAt),
    ],
    decode: (row) =>
      withOptional(
        { hash: row.hash, kind: row.kind, roomId: row.room_id, expiresAt: row.expires_at },
        {
          token: row.token,
          userId: row.user_id,
          sessionHash: row.session_hash,
          grantId: row.grant_id,
          revision: row.revision,
          credentialHash: row.credential_hash,
          label: row.label,
          createdAt: row.created_at,
        },
      ),
  },
];

/** 以对象保存（键 → 值）的表 */
const MAP_TABLES = [
  {
    field: 'publishers',
    table: 'publishers',
    key: 'client_id',
    columns: ['client_id', 'user_id', 'room_id', 'session_hash', 'grant_id', 'revision', 'revoked'],
    encode: (clientId, publisher) => [
      clientId,
      publisher.userId,
      publisher.roomId,
      nullable(publisher.sessionHash),
      nullable(publisher.grantId),
      nullable(publisher.revision),
      publisher.revoked ? 1 : 0,
    ],
    decode: (row) =>
      withOptional(
        { userId: row.user_id, roomId: row.room_id },
        {
          sessionHash: row.session_hash,
          grantId: row.grant_id,
          revision: row.revision,
          revoked: row.revoked ? true : null,
        },
      ),
  },
  {
    field: 'roomAccess',
    table: 'room_access',
    key: 'room_id',
    columns: ['room_id', 'visibility', 'owner_id', 'revision'],
    encode: (roomId, policy) => [
      roomId,
      policy.visibility,
      nullable(policy.ownerId),
      nullable(policy.revision),
      // 名单不在 room_access 表里，但参与比较：名单变化时重写 room_access_users
      JSON.stringify(policy.allowedUserIds || []),
    ],
    decode: (row) =>
      withOptional(
        { visibility: row.visibility, allowedUserIds: [] },
        { ownerId: row.owner_id, revision: row.revision },
      ),
  },
];

class AuthStore {
  constructor(db, config) {
    this.db = db;
    this.snapshot = {};
    this.statements = prepareStatements(db);
    this.state = this.load();
    this.ready = Promise.resolve().then(() => this.bootstrapAdmin(config));
    this.queue = this.ready.catch(() => {});
  }

  load() {
    const state = { audit: [] };
    for (const spec of LIST_TABLES) {
      const rows = this.db.prepare(`SELECT * FROM ${spec.table} ORDER BY rowid`).all();
      state[spec.field] = rows.map(spec.decode);
      this.snapshot[spec.field] = new Map(state[spec.field].map((item) => [item[spec.key], key(spec.encode(item))]));
    }
    for (const spec of MAP_TABLES) {
      state[spec.field] = {};
      for (const row of this.db.prepare(`SELECT * FROM ${spec.table} ORDER BY rowid`).all()) {
        state[spec.field][row[spec.key]] = spec.decode(row);
      }
    }
    const allowed = this.db.prepare('SELECT room_id, user_id FROM room_access_users ORDER BY room_id, position').all();
    for (const row of allowed) state.roomAccess[row.room_id]?.allowedUserIds.push(row.user_id);
    for (const spec of MAP_TABLES) {
      this.snapshot[spec.field] = new Map(
        Object.entries(state[spec.field]).map(([id, value]) => [id, key(spec.encode(id, value))]),
      );
    }
    return state;
  }

  async bootstrapAdmin(config) {
    if (!config.ADMIN_USERNAME || this.state.users.some((user) => user.role === 'admin')) return;
    if (this.state.users.some((user) => user.username === config.ADMIN_USERNAME)) {
      throw new Error('ADMIN_USERNAME belongs to an existing user; choose a different bootstrap account');
    }
    const state = structuredClone(this.state);
    state.users.push({
      id: randomUUID(),
      username: config.ADMIN_USERNAME,
      role: 'admin',
      password: config.ADMIN_PASSWORD,
      createdAt: new Date().toISOString(),
    });
    this.persist(state);
    this.state = state;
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
      this.persist(state);
      state.audit = [];
      this.state = state;
      return result;
    });
    // 失败的操作不能阻塞后续写入；初始化失败仍然是致命错误
    this.queue = task.catch(() => {});
    return task;
  }

  /** 与上一次快照比较，把差异写入数据库（单个事务） */
  persist(state) {
    const next = {};
    this.db.transaction(() => {
      for (const spec of LIST_TABLES) {
        const entries = state[spec.field].map((item) => [item[spec.key], spec.encode(item)]);
        next[spec.field] = this.writeDiff(spec, entries);
      }
      for (const spec of MAP_TABLES) {
        const entries = Object.entries(state[spec.field]).map(([id, value]) => [id, spec.encode(id, value)]);
        next[spec.field] = this.writeDiff(spec, entries, (id, value) => {
          if (spec.field === 'roomAccess') this.writeAllowedUsers(id, value);
        });
      }
      for (const entry of state.audit) {
        this.statements.audit.run(entry.action, nullable(entry.actor), entry.at, JSON.stringify(entry));
      }
    })();
    this.snapshot = next;
  }

  writeDiff(spec, entries, afterUpsert) {
    const previous = this.snapshot[spec.field] || new Map();
    const current = new Map();
    const { upsert, remove } = this.statements[spec.table];
    for (const [id, values] of entries) {
      const serialized = key(values);
      current.set(id, serialized);
      if (previous.get(id) === serialized) continue;
      upsert.run(...values.slice(0, spec.columns.length));
      afterUpsert?.(id, values);
    }
    for (const id of previous.keys()) {
      if (current.has(id)) continue;
      remove.run(id);
      if (spec.field === 'roomAccess') this.statements.clearAllowed.run(id);
    }
    return current;
  }

  writeAllowedUsers(roomId, values) {
    this.statements.clearAllowed.run(roomId);
    JSON.parse(values.at(-1)).forEach((userId, position) => this.statements.addAllowed.run(roomId, userId, position));
  }
}

function key(values) {
  return JSON.stringify(values);
}

function ticketActive(ticket) {
  return Boolean(
    ticket &&
    (((ticket.kind === 'obs' || ticket.kind === 'overlay') && ticket.expiresAt === null) ||
      ticket.expiresAt > Date.now()),
  );
}

function prepareStatements(db) {
  const statements = {
    audit: db.prepare('INSERT INTO audit_log (action, actor, at, detail) VALUES (?, ?, ?, ?)'),
    clearAllowed: db.prepare('DELETE FROM room_access_users WHERE room_id = ?'),
    addAllowed: db.prepare('INSERT INTO room_access_users (room_id, user_id, position) VALUES (?, ?, ?)'),
  };
  for (const spec of [...LIST_TABLES, ...MAP_TABLES]) {
    const updates = spec.columns
      .filter((column) => column !== spec.key)
      .map((column) => `${column} = excluded.${column}`);
    statements[spec.table] = {
      // ON CONFLICT DO UPDATE 保留 rowid，读取时的顺序与写入顺序一致
      upsert: db.prepare(
        `INSERT INTO ${spec.table} (${spec.columns.join(', ')}) VALUES (${spec.columns.map(() => '?').join(', ')})
         ON CONFLICT (${spec.key}) DO UPDATE SET ${updates.join(', ')}`,
      ),
      remove: db.prepare(`DELETE FROM ${spec.table} WHERE ${spec.key} = ?`),
    };
  }
  return statements;
}

module.exports = { AuthStore, ticketActive };
