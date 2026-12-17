'use strict';

const express = require('express');
const { handle } = require('../lib/http');
const { log } = require('../lib/log');
const { validateRoomSegment } = require('../lib/rooms');

const ID_PATTERN = /^[0-9a-f-]{36}$/;
const MAX_PAGE = 100;

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

/** 管理员：开播记录、录制设置与录像回放 */
function registerRecordingRoutes(app, { auth, roomStore }) {
  const { recorder } = auth;
  const json = express.json({ limit: '4kb' });

  app.get(
    '/api/admin/broadcasts',
    auth.requireAdmin,
    handle(async (request, response) => {
      const { room = '', before = '' } = request.query;
      const limit = Number(request.query.limit || 50);
      if (typeof room !== 'string' || room.length > 129) throw badRequest('房间参数无效');
      if (typeof before !== 'string' || (before && Number.isNaN(Date.parse(before)))) throw badRequest('分页参数无效');
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE) throw badRequest(`每页最多 ${MAX_PAGE} 条`);
      response.set('Cache-Control', 'no-store').json(recorder.list({ roomId: room, before, limit }));
    }),
  );

  app.delete(
    '/api/admin/broadcasts/:id/recording',
    auth.requireAdmin,
    handle(async (request, response) => {
      if (!ID_PATTERN.test(request.params.id)) throw badRequest('记录编号无效');
      recorder.deleteRecording(request.params.id);
      log(`recording ${request.params.id} deleted by ${request.account.username}`);
      response.json({ ok: true });
    }),
  );

  // 回放：HLS 列表与片段，只给管理员；文件名由 recorder 校验
  app.get(
    '/api/admin/broadcasts/:id/media/:file',
    auth.requireAdmin,
    handle(async (request, response) => {
      if (!ID_PATTERN.test(request.params.id)) throw badRequest('记录编号无效');
      const file = recorder.mediaFile(request.params.id, request.params.file);
      const playlist = file.endsWith('.m3u8');
      response.set({
        'Content-Type': playlist ? 'application/vnd.apple.mpegurl' : 'video/mp2t',
        // 录制中的列表会不断变长；片段写完就不会再变
        'Cache-Control': playlist ? 'no-store' : 'private, max-age=86400',
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      response.sendFile(file, { dotfiles: 'deny', lastModified: !playlist, etag: !playlist });
    }),
  );

  // 观看页时移：房间当前这场直播的录像进度，前端据此决定能否拖动进度条
  app.get(
    '/api/admin/rooms/:app/:stream/timeshift',
    auth.requireAdmin,
    handle(async (request, response) => {
      const appName = validateRoomSegment(request.params.app, 'app');
      const stream = validateRoomSegment(request.params.stream, 'stream');
      response.set('Cache-Control', 'no-store').json({ broadcast: recorder.current(`${appName}/${stream}`) });
    }, /must use/),
  );

  // 录制设置：保留天数、存储占用，以及每个房间的开关
  app.get(
    '/api/admin/recording',
    auth.requireAdmin,
    handle(async (request, response) => {
      response.set('Cache-Control', 'no-store').json(await recordingSettings());
    }),
  );

  app.put(
    '/api/admin/recording',
    auth.requireAdmin,
    json,
    handle(async (request, response) => {
      const settings = recorder.updateSettings(request.body);
      log(`recording retention set to ${settings.retentionDays} days by ${request.account.username}`);
      response.json(await recordingSettings());
    }),
  );

  app.put(
    '/api/admin/recording/rooms/:app/:stream',
    auth.requireAdmin,
    json,
    handle(async (request, response) => {
      const appName = validateRoomSegment(request.params.app, 'app');
      const stream = validateRoomSegment(request.params.stream, 'stream');
      if (typeof request.body?.enabled !== 'boolean') throw badRequest('enabled 须为布尔值');
      recorder.setRoomEnabled(`${appName}/${stream}`, request.body.enabled);
      log(`recording ${request.body.enabled ? 'on' : 'off'} for ${appName}/${stream} by ${request.account.username}`);
      response.json({ roomId: `${appName}/${stream}`, enabled: request.body.enabled });
    }, /must use/),
  );

  async function recordingSettings() {
    const [granted, profiles] = await Promise.all([auth.grantedRooms(), roomStore.list()]);
    const enabled = new Set(recorder.enabledRooms());
    const rooms = new Map();
    // 已授权推流的房间、配置过资料的房间，以及开着录制的房间都列出来
    for (const room of granted) rooms.set(room.id, { ...room, title: null });
    for (const profile of profiles) {
      const entry = rooms.get(profile.id) || { id: profile.id, app: profile.app, stream: profile.stream, owner: null };
      rooms.set(profile.id, { ...entry, title: profile.title });
    }
    for (const id of enabled) {
      if (rooms.has(id)) continue;
      const [appName, stream] = id.split('/');
      rooms.set(id, { id, app: appName, stream, owner: null, title: null });
    }
    return {
      ...recorder.settings(),
      storage: recorder.storage(),
      rooms: [...rooms.values()]
        .map((room) => ({ ...room, enabled: enabled.has(room.id) }))
        .sort((left, right) => Number(right.enabled) - Number(left.enabled) || left.id.localeCompare(right.id)),
    };
  }
}

module.exports = { registerRecordingRoutes };
