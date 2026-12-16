'use strict';

const express = require('express');
const { AccessToken, RoomServiceClient } = require('livekit-server-sdk');
const { handle, matchesToken } = require('../lib/http');
const { roomKey, validateRoomSegment } = require('../lib/rooms');
const { validateVoiceIdentity, validateVoiceName } = require('../lib/voice');

const TRACK_TYPE_AUDIO = 0;

/** LiveKit 语音房：签发入房令牌、房管禁麦，以及权限变更时清理语音房 */
function registerVoiceRoutes(app, { auth, config, moderationStore }) {
  const { LIVEKIT_PUBLIC_URL, LIVEKIT_API_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, VOICE_MODERATOR_TOKEN } = config;
  const roomService =
    LIVEKIT_API_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET
      ? new RoomServiceClient(LIVEKIT_API_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
      : null;

  // 观看权限变化后解散对应的语音房，让观众用新权限重新加入
  if (roomService) {
    auth.onChange(async (id) => {
      const rooms = await roomService.listRooms();
      await Promise.all(
        rooms
          .filter((room) => !id || room.name === id || room.name.startsWith(`${id}:access:`))
          .map((room) => roomService.deleteRoom(room.name)),
      );
    });
  }

  app.post(
    '/api/voice/token',
    express.json({ limit: '8kb' }),
    handle(async (request, response) => {
      const appName = validateRoomSegment(request.body?.app, 'app');
      const streamName = validateRoomSegment(request.body?.stream, 'stream');
      const access = await auth.watchContext(request, appName, streamName);
      if (!LIVEKIT_PUBLIC_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
        response.status(503).json({ error: 'LiveKit voice service is not configured' });
        return;
      }
      const identity = validateVoiceIdentity(request.body?.identity);
      const name = validateVoiceName(request.body?.name);
      const roomName = access.voiceRoomName;
      const microphoneBlocked = await moderationStore.isMuted(roomKey(appName, streamName), identity);
      const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { identity, name, ttl: '30s' });
      token.addGrant({ roomJoin: true, room: roomName, canPublish: !microphoneBlocked, canSubscribe: true });
      response.set('Cache-Control', 'no-store').json({ url: LIVEKIT_PUBLIC_URL, roomName, token: await token.toJwt() });
    }, /^(app|stream|identity|name) /),
  );

  app.post(
    '/api/voice/moderation/microphone',
    express.json({ limit: '8kb' }),
    handle(async (request, response) => {
      if (!roomService) {
        response.status(503).json({ error: 'LiveKit moderation service is not configured' });
        return;
      }
      const appName = validateRoomSegment(request.body?.app, 'app');
      const streamName = validateRoomSegment(request.body?.stream, 'stream');
      // 房主的桌面助手令牌；全站共用的 VOICE_MODERATOR_TOKEN 仅为兼容旧版桌面端保留
      const legacy =
        Boolean(VOICE_MODERATOR_TOKEN) && matchesToken(request.get('X-Voice-Moderator-Token'), VOICE_MODERATOR_TOKEN);
      if (!legacy && !(await auth.overlayModerator(request, appName, streamName))) {
        response.status(403).json({ error: 'invalid moderator token' });
        return;
      }
      const identity = validateVoiceIdentity(request.body?.identity);
      const muted = request.body?.muted;
      if (typeof muted !== 'boolean') throw new Error('muted must be boolean');

      const roomName = await auth.voiceRoomName(appName, streamName);
      const participants = await roomService.listParticipants(roomName);
      const participant = participants.find((entry) => entry.identity === identity);
      if (participant) {
        await roomService.updateParticipant(roomName, identity, {
          permission: { ...participant.permission, canPublish: !muted },
        });
        if (muted) {
          await Promise.all(
            participant.tracks
              .filter((track) => track.type === TRACK_TYPE_AUDIO)
              .map((track) => roomService.mutePublishedTrack(roomName, identity, track.sid, true)),
          );
        }
      }
      await moderationStore.setMuted(roomKey(appName, streamName), identity, muted);
      response.set('Cache-Control', 'no-store').json({ identity, muted, active: Boolean(participant) });
    }, /^(app|stream|identity|muted) /),
  );
}

module.exports = { registerVoiceRoutes };
