'use strict';

const fs = require('node:fs');
const { AuthStore } = require('../auth-store');
const { RoomStore, VoiceModerationStore } = require('../stores');
const { getMeta, setMeta } = require('./index');

const IMPORTED_KEY = 'legacy_json_imported_at';

/**
 * 首次使用 SQLite 时，导入旧版本保存的 JSON 文件（auth.json、rooms.json、voice-moderation.json）。
 * 只执行一次；原文件保持不动，需要回退旧版本时仍可使用。
 */
function importLegacyJson(db, config, log = () => {}) {
  if (getMeta(db, IMPORTED_KEY)) return;
  const imported = [];

  db.transaction(() => {
    const auth = readLegacy(config.AUTH_STATE_FILE);
    if (auth && !db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
      validateAuthState(auth, config.AUTH_STATE_FILE);
      const store = new AuthStore(db, {});
      store.persist({
        users: auth.users,
        sessions: auth.sessions,
        grants: auth.grants,
        tickets: auth.tickets,
        audit: auth.audit,
        roomAccess: auth.roomAccess,
        publishers: auth.publishers,
      });
      imported.push(`${config.AUTH_STATE_FILE}（${auth.users.length} 个账号）`);
    }

    const rooms = readLegacy(config.ROOMS_STATE_FILE);
    if (rooms?.rooms && typeof rooms.rooms === 'object') {
      const store = new RoomStore(db);
      for (const room of Object.values(rooms.rooms)) store.write(room);
      imported.push(`${config.ROOMS_STATE_FILE}（${Object.keys(rooms.rooms).length} 个直播间）`);
    }

    const voice = readLegacy(config.VOICE_MODERATION_STATE_FILE);
    if (voice?.muted && typeof voice.muted === 'object') {
      const store = new VoiceModerationStore(db);
      for (const [room, identities] of Object.entries(voice.muted)) {
        for (const [identity, muted] of Object.entries(identities || {})) {
          if (muted === true) store.setMuted(room, identity, true);
        }
      }
      imported.push(config.VOICE_MODERATION_STATE_FILE);
    }

    setMeta(db, IMPORTED_KEY, new Date().toISOString());
  })();

  if (imported.length) log(`Imported legacy JSON data into SQLite: ${imported.join(', ')}`);
}

function readLegacy(file) {
  if (!file) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Cannot import legacy data from ${file}: ${error.message}`, { cause: error });
  }
}

function validateAuthState(state, file) {
  const valid =
    state.version === 1 &&
    ['users', 'grants', 'sessions', 'tickets', 'audit'].every((field) => Array.isArray(state[field])) &&
    state.roomAccess &&
    state.publishers;
  if (!valid) throw new Error(`Invalid legacy auth state file: ${file}`);
}

module.exports = { importLegacyJson };
