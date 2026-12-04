'use strict';

const { readJsonFile, writeJsonFile } = require('./lib/json-file');
const { roomKey } = require('./lib/rooms');

/** 路由器上报的最新 NATMap 映射 */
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

/** 直播间资料：写入串行执行，避免并发保存互相覆盖 */
class RoomStore {
  constructor(stateFile) {
    this.stateFile = stateFile;
    this.queue = Promise.resolve();
  }

  async readAll() {
    const state = await readJsonFile(this.stateFile);
    return state && typeof state.rooms === 'object' ? state : { version: 1, rooms: {} };
  }

  async list() {
    const state = await this.readAll();
    return Object.values(state.rooms)
      .map((room) => ({ ...room, configured: true }))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async read(app, stream) {
    const state = await this.readAll();
    const room = state.rooms[roomKey(app, stream)];
    return room ? { ...room, configured: true } : null;
  }

  write(room) {
    const task = this.queue.then(async () => {
      const state = await this.readAll();
      state.rooms[room.id] = room;
      await writeJsonFile(this.stateFile, state, { pretty: true });
    });
    this.queue = task.catch(() => {});
    return task;
  }
}

/** 语音房被房管禁麦的观众 */
class VoiceModerationStore {
  constructor(stateFile) {
    this.stateFile = stateFile;
    this.queue = Promise.resolve();
  }

  async readAll() {
    const state = await readJsonFile(this.stateFile);
    return state && typeof state.muted === 'object' ? state : { version: 1, muted: {} };
  }

  async isMuted(room, identity) {
    const state = await this.readAll();
    return state.muted[room]?.[identity] === true;
  }

  setMuted(room, identity, muted) {
    const task = this.queue.then(async () => {
      const state = await this.readAll();
      if (muted) {
        state.muted[room] ||= {};
        state.muted[room][identity] = true;
      } else if (state.muted[room]) {
        delete state.muted[room][identity];
        if (Object.keys(state.muted[room]).length === 0) delete state.muted[room];
      }
      await writeJsonFile(this.stateFile, state, { pretty: true });
    });
    this.queue = task.catch(() => {});
    return task;
  }
}

module.exports = { NatMapStore, RoomStore, VoiceModerationStore };
