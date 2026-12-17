'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { log, logError } = require('./lib/log');
const { getMeta, setMeta } = require('./db');
const { parseVariant } = require('./lib/variants');

const PLAYLIST = 'index.m3u8';
const SEGMENT_PATTERN = /^seg\d{5,}\.ts$/;
const SETTINGS_KEY = 'recording_settings';
const RETENTION_DAYS = { min: 1, max: 365, fallback: 7 };
const CLEANUP_INTERVAL = 60 * 60 * 1000;
// 服务停机期间的直播：最后一次看到的时间离现在太久，就用它作为下播时间
const STALE_MS = 30000;
// FFmpeg 启动后很快退出算一次失败，连续失败这么多次就放弃这场录制
const QUICK_EXIT_MS = 10000;
const MAX_QUICK_FAILURES = 5;
const STDERR_TAIL = 2000;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * 开播记录与录像：
 * - 每次同步 SRS 直播列表时，按推流连接记录开播、下播时间；
 * - 开启了录制的房间，用 FFmpeg 从 SRS 拉 RTMP 原流、不重新编码，切成 HLS 片段保存；
 * - 超过保留天数的录像定时清理，开播记录本身保留。
 */
function createRecorder(config, { db, publisherOf, sourceUrl }) {
  const statements = {
    open: db.prepare('SELECT * FROM broadcasts WHERE ended_at IS NULL'),
    get: db.prepare('SELECT * FROM broadcasts WHERE id = ?'),
    insert: db.prepare(
      `INSERT INTO broadcasts (id, room_id, app, stream, client_id, user_id, username, started_at, last_seen_at)
       VALUES (@id, @roomId, @app, @stream, @clientId, @userId, @username, @startedAt, @startedAt)`,
    ),
    touch: db.prepare('UPDATE broadcasts SET last_seen_at = ? WHERE id = ?'),
    end: db.prepare('UPDATE broadcasts SET ended_at = ? WHERE id = ?'),
    status: db.prepare('UPDATE broadcasts SET recording = ?, record_error = ? WHERE id = ?'),
    stats: db.prepare('UPDATE broadcasts SET record_bytes = ?, record_seconds = ? WHERE id = ?'),
    expired: db.prepare(
      "SELECT id FROM broadcasts WHERE ended_at IS NOT NULL AND ended_at < ? AND recording IN ('ready', 'failed')",
    ),
    used: db.prepare("SELECT COALESCE(SUM(record_bytes), 0) AS bytes FROM broadcasts WHERE recording != 'deleted'"),
    roomEnabled: db.prepare('SELECT enabled FROM room_recording WHERE room_id = ?'),
    rooms: db.prepare('SELECT room_id AS roomId, enabled FROM room_recording'),
    setRoom: db.prepare(
      `INSERT INTO room_recording (room_id, enabled) VALUES (?, ?)
       ON CONFLICT (room_id) DO UPDATE SET enabled = excluded.enabled`,
    ),
  };
  const jobs = new Map();
  const quickFailures = new Map();
  let settings = loadSettings();
  let syncing = null;
  let closed = false;

  function loadSettings() {
    try {
      return normalizeSettings(JSON.parse(getMeta(db, SETTINGS_KEY) || 'null'));
    } catch {
      return normalizeSettings(null);
    }
  }

  function updateSettings(input) {
    const days = Number(input?.retentionDays);
    if (!Number.isInteger(days) || days < RETENTION_DAYS.min || days > RETENTION_DAYS.max)
      throw httpError(400, `录像保留天数须为 ${RETENTION_DAYS.min}–${RETENTION_DAYS.max} 的整数`);
    settings = { retentionDays: days };
    setMeta(db, SETTINGS_KEY, JSON.stringify(settings));
    cleanup();
    return settings;
  }

  function roomEnabled(roomId) {
    return Boolean(statements.roomEnabled.get(roomId)?.enabled);
  }

  /** 开关某个房间的录制；正在直播的房间在下次同步时开始或停止录制 */
  function setRoomEnabled(roomId, enabled) {
    statements.setRoom.run(roomId, enabled ? 1 : 0);
  }

  function enabledRooms() {
    return statements.rooms
      .all()
      .filter((row) => row.enabled)
      .map((row) => row.roomId);
  }

  function directory(id) {
    return path.join(config.RECORDING_DIR, id);
  }

  /** 用当前的 SRS 直播列表更新开播记录，并启停录制 */
  function sync(streams) {
    if (closed) return Promise.resolve();
    // 上一次还没处理完时合并到同一次
    syncing ??= run(streams).finally(() => {
      syncing = null;
    });
    return syncing;
  }

  async function run(streams) {
    const now = new Date();
    const live = new Map();
    for (const stream of streams) {
      if (parseVariant(stream.name) || !stream.publish?.cid) continue;
      live.set(String(stream.publish.cid), stream);
    }
    for (const row of statements.open.all()) {
      const stream = live.get(row.client_id);
      if (stream && stream.app === row.app && stream.name === row.stream) {
        live.delete(row.client_id);
        statements.touch.run(now.toISOString(), row.id);
        reconcile(row);
      } else {
        finish(row, now);
      }
    }
    for (const [clientId, stream] of live) {
      const publisher = await publisherOf(stream).catch(() => null);
      if (closed) return;
      const row = {
        id: randomUUID(),
        roomId: `${stream.app}/${stream.name}`,
        app: stream.app,
        stream: stream.name,
        clientId,
        userId: publisher?.id || null,
        username: publisher?.username || null,
        startedAt: now.toISOString(),
      };
      statements.insert.run(row);
      log(`broadcast start ${row.roomId} by ${row.username || 'unknown'}`);
      reconcile(statements.get.get(row.id));
    }
  }

  /** 直播中：按房间开关启停录制，并刷新录像大小和时长 */
  function reconcile(row) {
    const job = jobs.get(row.id);
    const wanted = roomEnabled(row.room_id);
    if (wanted && !job && ['off', 'recording', 'ready'].includes(row.recording)) {
      if (jobs.size >= config.RECORDING_MAX_JOBS) {
        // 有空位时下次同步会自动开始
        statements.status.run(row.recording, `同时录制路数已满（最多 ${config.RECORDING_MAX_JOBS} 路）`, row.id);
        return;
      }
      start(row);
    } else if (!wanted && job) {
      stop(job);
    } else if (job) {
      refreshStats(row.id);
    }
  }

  function finish(row, now) {
    const lastSeen = Date.parse(row.last_seen_at);
    const endedAt = now - lastSeen > STALE_MS ? row.last_seen_at : now.toISOString();
    statements.end.run(endedAt, row.id);
    quickFailures.delete(row.id);
    log(`broadcast end ${row.room_id}`);
    const job = jobs.get(row.id);
    // 推流断开时 FFmpeg 通常已经读到结尾自行退出；还在运行就让它收尾，退出后再整理
    if (job) stop(job);
    else finalize(row.id);
  }

  function start(row) {
    const dir = directory(row.id);
    fs.mkdirSync(dir, { recursive: true });
    const playlist = path.join(dir, PLAYLIST);
    const append = fs.existsSync(playlist);
    // 中途重启录制时接着原来的列表写；去掉上次收尾写入的结束标记
    if (append) {
      const text = fs.readFileSync(playlist, 'utf8');
      fs.writeFileSync(playlist, text.replace(/^#EXT-X-ENDLIST\s*$/m, ''));
    }
    const args = recordArguments({ input: sourceUrl(row.app, row.stream), dir, append });
    const child = spawn(config.FFMPEG_PATH, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    const job = {
      id: row.id,
      app: row.app,
      stream: row.stream,
      child,
      startedAt: Date.now(),
      stderr: '',
      stopping: false,
    };
    jobs.set(row.id, job);
    statements.status.run('recording', null, row.id);
    log(`record start ${row.room_id} (${row.id})`);

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      job.stderr = (job.stderr + chunk).slice(-STDERR_TAIL);
    });
    let spawnError = null;
    child.on('error', (error) => {
      spawnError = error;
    });
    child.on('close', (code, signal) => {
      if (jobs.get(row.id) === job) jobs.delete(row.id);
      if (closed) return;
      const current = statements.get.get(row.id);
      if (!current) return;
      if (spawnError) {
        const message = `无法启动 FFmpeg（${spawnError.code || spawnError.message}），请检查 FFMPEG_PATH`;
        logError(`record ${row.room_id}: ${message}`);
        statements.status.run('failed', message, row.id);
        finalize(row.id, true);
        return;
      }
      if (current.ended_at || job.stopping) {
        finalize(row.id);
        return;
      }
      // 直播还在但 FFmpeg 退出了（网络抖动等）：保留状态，下次同步时接着录
      const detail = lastLine(job.stderr);
      const quick = Date.now() - job.startedAt < QUICK_EXIT_MS;
      const failures = quick ? (quickFailures.get(row.id) || 0) + 1 : 0;
      quickFailures.set(row.id, failures);
      logError(`record ${row.room_id}: FFmpeg 已退出（${signal || code}）${detail ? ` - ${detail}` : ''}`);
      if (failures >= MAX_QUICK_FAILURES) {
        statements.status.run('failed', detail || `FFmpeg 已退出（${signal || code}）`, row.id);
        finalize(row.id, true);
      } else {
        refreshStats(row.id);
      }
    });
  }

  function stop(job) {
    if (job.stopping) return;
    job.stopping = true;
    // SIGTERM 让 FFmpeg 正常收尾，写完最后一个片段
    job.child.kill('SIGTERM');
    setTimeout(() => job.child.exitCode === null && job.child.kill('SIGKILL'), 5000).unref();
  }

  /** 录制结束后：补上结束标记、统计大小和时长，更新状态 */
  function finalize(id, keepStatus = false) {
    const row = statements.get.get(id);
    if (!row) return;
    const stats = refreshStats(id);
    if (stats.segments) {
      const playlist = path.join(directory(id), PLAYLIST);
      try {
        const text = fs.readFileSync(playlist, 'utf8');
        if (!/#EXT-X-ENDLIST/.test(text)) fs.appendFileSync(playlist, '#EXT-X-ENDLIST\n');
      } catch {
        // 列表文件丢失时只保留统计
      }
    }
    if (keepStatus || row.recording !== 'recording' || jobs.has(id)) return;
    // 直播还在、只是关掉了录制：已录的部分可以先回放
    if (stats.segments) statements.status.run('ready', null, id);
    else statements.status.run('failed', lastError(id) || '没有录到画面，请检查 SRS 的 RTMP 输出', id);
  }

  function lastError(id) {
    return statements.get.get(id)?.record_error || '';
  }

  function refreshStats(id) {
    const dir = directory(id);
    let bytes = 0;
    let segments = 0;
    let seconds = 0;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!SEGMENT_PATTERN.test(name)) continue;
        bytes += fs.statSync(path.join(dir, name)).size;
        segments += 1;
      }
      const text = fs.readFileSync(path.join(dir, PLAYLIST), 'utf8');
      for (const match of text.matchAll(/^#EXTINF:([\d.]+)/gm)) seconds += Number(match[1]);
    } catch {
      // 目录或列表还没生成
    }
    statements.stats.run(bytes, Math.round(seconds * 10) / 10, id);
    return { bytes, segments, seconds };
  }

  function removeFiles(id) {
    fs.rmSync(directory(id), { recursive: true, force: true });
    statements.stats.run(0, 0, id);
    statements.status.run('deleted', null, id);
  }

  /** 管理员手动删除一条录像；正在录制的需要先关闭录制或等直播结束 */
  function deleteRecording(id) {
    const row = statements.get.get(id);
    if (!row) throw httpError(404, '找不到这条开播记录');
    if (jobs.has(id)) throw httpError(409, '这场直播还在录制，请先关闭房间录制或等直播结束');
    if (row.recording === 'deleted' || row.recording === 'off') throw httpError(404, '这场直播没有录像');
    removeFiles(id);
  }

  /** 清理超过保留天数的录像 */
  function cleanup() {
    if (closed) return;
    const cutoff = new Date(Date.now() - settings.retentionDays * 24 * 60 * 60 * 1000).toISOString();
    for (const { id } of statements.expired.all(cutoff)) {
      try {
        removeFiles(id);
        log(`record expired ${id}`);
      } catch (error) {
        logError(`record cleanup ${id}: ${error.message}`);
      }
    }
  }

  /** 回放文件的磁盘路径；只认列表和片段文件名，防止路径穿越 */
  function mediaFile(id, name) {
    const row = statements.get.get(id);
    if (!row || !['recording', 'ready'].includes(row.recording)) throw httpError(404, '录像不存在或已清理');
    if (name !== PLAYLIST && !SEGMENT_PATTERN.test(name)) throw httpError(404, '录像文件不存在');
    const file = path.join(directory(id), name);
    if (!fs.existsSync(file)) throw httpError(404, '录像文件不存在');
    return file;
  }

  function storage() {
    let free = null;
    try {
      fs.mkdirSync(config.RECORDING_DIR, { recursive: true });
      const stats = fs.statfsSync(config.RECORDING_DIR);
      free = stats.bavail * stats.bsize;
    } catch {
      // 不支持 statfs 的平台不显示剩余空间
    }
    return { usedBytes: statements.used.get().bytes, freeBytes: free };
  }

  /** 开播记录，按开播时间倒序；before 为上一页最后一条的开播时间 */
  function list({ roomId = '', before = '', limit = 50 } = {}) {
    const where = [];
    const params = [];
    if (roomId) {
      where.push('room_id = ?');
      params.push(roomId);
    }
    if (before) {
      where.push('started_at < ?');
      params.push(before);
    }
    const rows = db
      .prepare(
        `SELECT * FROM broadcasts ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY started_at DESC LIMIT ?`,
      )
      .all(...params, limit + 1);
    const page = rows.slice(0, limit);
    return {
      broadcasts: page.map(describe),
      nextBefore: rows.length > limit ? page.at(-1).started_at : null,
    };
  }

  /** 房间正在进行的那场直播；观看页时移回看用 */
  function current(roomId) {
    const row = db
      .prepare('SELECT * FROM broadcasts WHERE room_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1')
      .get(roomId);
    return row ? describe(row) : null;
  }

  function describe(row) {
    return {
      id: row.id,
      roomId: row.room_id,
      app: row.app,
      stream: row.stream,
      user: row.username ? { id: row.user_id, username: row.username } : null,
      startedAt: row.started_at,
      endedAt: row.ended_at,
      live: !row.ended_at,
      recording: row.recording,
      recordError: row.record_error,
      bytes: row.record_bytes,
      seconds: row.record_seconds,
    };
  }

  /** 录制进程占用的 SRS 拉流连接数，统计观众人数时要扣掉 */
  function pullers(appName, stream) {
    let count = 0;
    for (const job of jobs.values()) if (job.app === appName && job.stream === stream && !job.stopping) count += 1;
    return count;
  }

  const cleanupTimer = setInterval(cleanup, CLEANUP_INTERVAL);
  cleanupTimer.unref();
  setImmediate(cleanup);

  function close() {
    closed = true;
    clearInterval(cleanupTimer);
    for (const job of jobs.values()) stop(job);
  }

  return {
    sync,
    list,
    current,
    settings: () => settings,
    updateSettings,
    roomEnabled,
    setRoomEnabled,
    enabledRooms,
    deleteRecording,
    cleanup,
    mediaFile,
    storage,
    pullers,
    close,
  };
}

function normalizeSettings(input) {
  const days = Number(input?.retentionDays);
  return {
    retentionDays:
      Number.isInteger(days) && days >= RETENTION_DAYS.min && days <= RETENTION_DAYS.max
        ? days
        : RETENTION_DAYS.fallback,
  };
}

function recordArguments({ input, dir, append }) {
  // 片段带上绝对时间（program_date_time），以后可以把回放进度对应到直播时间
  const flags = ['program_date_time', 'independent_segments'];
  if (append) flags.push('append_list', 'discont_start');
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    // 网络读写 15 秒没有数据就退出，避免卡住
    '-rw_timeout',
    '15000000',
    '-i',
    input,
    '-map',
    '0:v:0?',
    '-map',
    '0:a:0?',
    // 直接复制原流，不重新编码，几乎不占 CPU
    '-c',
    'copy',
    '-f',
    'hls',
    '-hls_time',
    '6',
    '-hls_list_size',
    '0',
    '-hls_playlist_type',
    'event',
    '-hls_flags',
    flags.join('+'),
    '-hls_segment_filename',
    path.join(dir, 'seg%05d.ts'),
    path.join(dir, PLAYLIST),
  ];
}

function lastLine(text) {
  return text.trim().split(/\r?\n/).pop()?.slice(0, 300) || '';
}

module.exports = { createRecorder, recordArguments, RETENTION_DAYS };
