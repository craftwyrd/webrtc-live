'use strict';

const ROOM_COLORS = Object.freeze(['pink', 'gold', 'mint', 'lavender', 'peach', 'sky']);
const DEFAULT_HOST_NAME = '主播';

function roomKey(app, stream) {
  return `${app}/${stream}`;
}

function isRoomColor(color) {
  return ROOM_COLORS.includes(color);
}

function hostProfile(app, stream, name, color) {
  return { id: `host:${roomKey(app, stream)}`, name, avatar: Array.from(name)[0], color };
}

/** 尚未保存资料的直播间展示的默认内容 */
function defaultRoom(app, stream) {
  return {
    id: roomKey(app, stream),
    app,
    stream,
    title: `${stream} 的直播间`,
    description: '欢迎来到直播间',
    category: '游戏',
    capacity: 8,
    host: hostProfile(app, stream, DEFAULT_HOST_NAME, 'pink'),
    updatedAt: null,
    configured: false,
  };
}

function validateRoomSegment(value, name) {
  const normalized = String(value || '').trim();
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(normalized)) {
    throw new Error(`${name} must use 1-64 letters, numbers, dots, underscores, or hyphens`);
  }
  return normalized;
}

function validateRoom(payload, routeApp, routeStream) {
  const app = validateRoomSegment(routeApp, 'app');
  const stream = validateRoomSegment(routeStream, 'stream');
  const title = String(payload.title || '').trim();
  const description = String(payload.description || '').trim();
  const hostName = String(payload.host?.name || '').trim();
  const hostColor = String(payload.host?.color || 'pink');

  if (title.length < 1 || title.length > 80) throw new Error('title must use 1-80 characters');
  if (description.length > 240) throw new Error('description must use at most 240 characters');
  if (hostName.length < 1 || hostName.length > 32) throw new Error('host name must use 1-32 characters');
  if (!isRoomColor(hostColor)) throw new Error('host color is invalid');

  return {
    id: roomKey(app, stream),
    app,
    stream,
    title,
    description,
    category: '游戏',
    capacity: 8,
    host: hostProfile(app, stream, hostName, hostColor),
    updatedAt: new Date().toISOString(),
    configured: true,
  };
}

module.exports = {
  ROOM_COLORS,
  DEFAULT_HOST_NAME,
  roomKey,
  isRoomColor,
  hostProfile,
  defaultRoom,
  validateRoomSegment,
  validateRoom,
};
