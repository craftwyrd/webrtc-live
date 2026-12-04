-- 账号与登录
CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  username    TEXT NOT NULL UNIQUE,
  -- 按需求保存原文，管理员可在后台查看
  password    TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  disabled    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE sessions (
  hash        TEXT PRIMARY KEY,           -- 会话令牌的 SHA-256，原文只存在于 Cookie
  user_id     TEXT NOT NULL,
  csrf        TEXT NOT NULL,
  expires_at  INTEGER NOT NULL             -- 毫秒时间戳
);
CREATE INDEX sessions_user ON sessions (user_id);

-- 开播申请与授权
CREATE TABLE grants (
  id            TEXT PRIMARY KEY,
  room_id       TEXT NOT NULL,
  app           TEXT NOT NULL,
  stream        TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  reason        TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL,
  mode          TEXT,
  expires_at    TEXT,
  note          TEXT NOT NULL DEFAULT '',
  revision      TEXT NOT NULL,
  requested_at  TEXT NOT NULL,
  reviewed_at   TEXT,
  reviewed_by   TEXT
);
CREATE INDEX grants_room ON grants (room_id);
CREATE INDEX grants_user ON grants (user_id);

-- 推流 / 观看凭证（publish、obs、hook、play）
CREATE TABLE tickets (
  hash             TEXT PRIMARY KEY,
  kind             TEXT NOT NULL,
  token            TEXT,                    -- 仅 OBS 凭证保存原文，便于再次展示
  user_id          TEXT,
  room_id          TEXT NOT NULL,
  session_hash     TEXT,
  grant_id         TEXT,
  revision         TEXT,
  credential_hash  TEXT,
  expires_at       INTEGER                  -- NULL 表示长期有效
);
CREATE INDEX tickets_room ON tickets (room_id);

-- SRS 推流连接与账号的对应关系
CREATE TABLE publishers (
  client_id     TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  room_id       TEXT NOT NULL,
  session_hash  TEXT,
  grant_id      TEXT,
  revision      TEXT,
  revoked       INTEGER NOT NULL DEFAULT 0
);

-- 直播间观看权限
CREATE TABLE room_access (
  room_id     TEXT PRIMARY KEY,
  visibility  TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
  owner_id    TEXT,
  revision    TEXT
);

CREATE TABLE room_access_users (
  room_id   TEXT NOT NULL,
  user_id   TEXT NOT NULL,
  position  INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id)
);

-- 操作审计（只追加）
CREATE TABLE audit_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  action  TEXT NOT NULL,
  actor   TEXT,
  at      TEXT NOT NULL,
  detail  TEXT NOT NULL                     -- 完整记录（JSON）
);
CREATE INDEX audit_log_at ON audit_log (at);

-- 直播间资料
CREATE TABLE rooms (
  id           TEXT PRIMARY KEY,
  app          TEXT NOT NULL,
  stream       TEXT NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  category     TEXT NOT NULL,
  capacity     INTEGER NOT NULL,
  host_name    TEXT NOT NULL,
  host_color   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- 语音房禁麦
CREATE TABLE voice_mutes (
  room_id   TEXT NOT NULL,
  identity  TEXT NOT NULL,
  PRIMARY KEY (room_id, identity)
);

-- 杂项标记（如旧数据是否已导入）
CREATE TABLE meta (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
