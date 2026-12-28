'use strict';

const { readJsonFile, writeJsonFile } = require('./lib/json-file');
const { DEFAULT_HOST_NAME, hostProfile, roomKey } = require('./lib/rooms');

/**
 * 路由器上报的最新 NATMap 映射。
 * 只是会被覆盖的临时状态（也方便在主机上直接查看），所以仍然保存为 JSON 文件。
 */
class NatMapStore {
  constructor(stateFile) {
    this.stateFile = stateFile;
  }

  read() {
    return readJsonFile(this.stateFile);
  }

  write(state) {
    return writeJsonFile(this.stateFile, state);
  }
}

/** 直播间资料 */
class RoomStore {
  constructor(db) {
    this.statements = {
      list: db.prepare('SELECT * FROM rooms ORDER BY updated_at DESC'),
      read: db.prepare('SELECT * FROM rooms WHERE id = ?'),
      write: db.prepare(
        `INSERT INTO rooms (id, app, stream, title, description, category, capacity, host_name, host_color, updated_at)
         VALUES (@id, @app, @stream, @title, @description, @category, @capacity, @hostName, @hostColor, @updatedAt)
         ON CONFLICT (id) DO UPDATE SET
           title = excluded.title, description = excluded.description, category = excluded.category,
           capacity = excluded.capacity, host_name = excluded.host_name, host_color = excluded.host_color,
           updated_at = excluded.updated_at`,
      ),
    };
  }

  async list() {
    return this.statements.list.all().map(toRoom);
  }

  async read(app, stream) {
    const row = this.statements.read.get(roomKey(app, stream));
    return row ? toRoom(row) : null;
  }

  /** 主播显示名，聊天用它防止观众冒充。同步读取：改名和紧接着的聊天要按先后顺序处理 */
  hostName(app, stream) {
    return this.statements.read.get(roomKey(app, stream))?.host_name || DEFAULT_HOST_NAME;
  }

  async write(room) {
    this.statements.write.run({
      id: room.id,
      app: room.app,
      stream: room.stream,
      title: room.title,
      description: room.description,
      category: room.category,
      capacity: room.capacity,
      hostName: room.host.name,
      hostColor: room.host.color,
      updatedAt: room.updatedAt,
    });
  }
}

function toRoom(row) {
  return {
    id: row.id,
    app: row.app,
    stream: row.stream,
    title: row.title,
    description: row.description,
    category: row.category,
    capacity: row.capacity,
    host: hostProfile(row.app, row.stream, row.host_name, row.host_color),
    updatedAt: row.updated_at,
    configured: true,
  };
}

/** 语音房被房管禁麦的观众 */
class VoiceModerationStore {
  constructor(db) {
    this.statements = {
      read: db.prepare('SELECT 1 FROM voice_mutes WHERE room_id = ? AND identity = ?'),
      mute: db.prepare('INSERT OR IGNORE INTO voice_mutes (room_id, identity) VALUES (?, ?)'),
      unmute: db.prepare('DELETE FROM voice_mutes WHERE room_id = ? AND identity = ?'),
    };
  }

  async isMuted(room, identity) {
    return Boolean(this.statements.read.get(room, identity));
  }

  async setMuted(room, identity, muted) {
    (muted ? this.statements.mute : this.statements.unmute).run(room, identity);
  }
}

module.exports = { NatMapStore, RoomStore, VoiceModerationStore };
