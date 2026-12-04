'use strict';

const express = require('express');
const { handle } = require('../lib/http');
const { defaultRoom, roomKey, validateRoom, validateRoomSegment } = require('../lib/rooms');

/** 直播间资料与直播大厅 */
function registerRoomRoutes(app, { auth, roomStore }) {
  app.get(
    '/api/rooms',
    handle(async (request, response) => {
      const rooms = await auth.filterRooms(request, await roomStore.list());
      response.set('Cache-Control', 'no-store').json({ rooms });
    }),
  );

  app.get(
    '/api/directory',
    handle(async (request, response) => {
      const [directory, saved] = await Promise.all([auth.publicDirectory(request), roomStore.list()]);
      const profiles = new Map(saved.map((room) => [room.id, room]));
      const rooms = directory.rooms
        .map((entry) => ({
          ...(profiles.get(roomKey(entry.app, entry.stream)) || defaultRoom(entry.app, entry.stream)),
          ...entry,
        }))
        .sort(
          (left, right) =>
            Number(right.live === true) - Number(left.live === true) ||
            (right.viewers || 0) - (left.viewers || 0) ||
            left.title.localeCompare(right.title, 'zh-CN'),
        );
      response.set('Cache-Control', 'no-store').json({ ...directory, rooms });
    }),
  );

  app.get(
    '/api/rooms/:app/:stream',
    handle(async (request, response) => {
      const appName = validateRoomSegment(request.params.app, 'app');
      const streamName = validateRoomSegment(request.params.stream, 'stream');
      const access = await auth.watchContext(request, appName, streamName);
      const room = (await roomStore.read(appName, streamName)) || defaultRoom(appName, streamName);
      response.set('Cache-Control', 'no-store').json({ ...room, visibility: access.visibility });
    }, /^(app|stream) /),
  );

  app.put(
    '/api/rooms/:app/:stream',
    auth.requireRoomEditor,
    express.json({ limit: '8kb' }),
    handle(async (request, response) => {
      const room = validateRoom(request.body || {}, request.params.app, request.params.stream);
      await auth.writeRoom(request, () => roomStore.write(room));
      response.set('Cache-Control', 'no-store').json(room);
    }, /^(app|stream|title|description|host) /),
  );
}

module.exports = { registerRoomRoutes };
