-- 开播记录：每次推流一条，按 SRS 推流连接（client_id）区分
CREATE TABLE broadcasts (
  id              TEXT PRIMARY KEY,
  room_id         TEXT NOT NULL,
  app             TEXT NOT NULL,
  stream          TEXT NOT NULL,
  client_id       TEXT NOT NULL,
  user_id         TEXT,
  username        TEXT,                     -- 开播时的账号快照，账号删除后仍能看到是谁
  started_at      TEXT NOT NULL,
  last_seen_at    TEXT NOT NULL,            -- 服务重启时用它补全下播时间
  ended_at        TEXT,
  -- off：未录制 · recording：录制中 · ready：可回放 · failed：录制失败 · deleted：录像已清理
  recording       TEXT NOT NULL DEFAULT 'off',
  record_error    TEXT,
  record_bytes    INTEGER NOT NULL DEFAULT 0,
  record_seconds  REAL NOT NULL DEFAULT 0
);
CREATE INDEX broadcasts_started ON broadcasts (started_at);
CREATE INDEX broadcasts_room ON broadcasts (room_id, started_at);
CREATE INDEX broadcasts_open ON broadcasts (ended_at);

-- 按房间开关录制
CREATE TABLE room_recording (
  room_id  TEXT PRIMARY KEY,
  enabled  INTEGER NOT NULL
);
