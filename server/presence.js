'use strict';

const { randomUUID } = require('node:crypto');
const { WebSocket, WebSocketServer } = require('ws');
const { isRoomColor, roomKey, validateRoomSegment } = require('./lib/rooms');

const CHAT_TEXT_MAX_LENGTH = 50;
const CHAT_HISTORY_LIMIT = 100;
const VIEWER_NAME_MIN_LENGTH = 2;
const VIEWER_NAME_MAX_LENGTH = 18;
const SERVICE_RESTART = 1012;
const ACCESS_CHECK_INTERVAL = 5000;
const CHAT_IMAGE_URL = /^\/uploads\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/;
const MAX_IMAGE_DIMENSION = 8192;

/**
 * 观看页的在线名单与聊天：/ws/presence?app=&stream=&connectionId=&role=viewer|observer&userId=&name=&color=
 * observer 只接收消息（例如桌面弹幕客户端），不计入在线名单，也不能发言。
 */
function attachPresence(server, auth, monitor = null) {
  const rooms = new Map();
  const webSocketServer = new WebSocketServer({ server, path: '/ws/presence', maxPayload: 4096 });

  /** 观看权限变化后，断开已经没有权限的连接 */
  async function enforcePresence(id) {
    const checks = [];
    for (const [roomId, room] of rooms) {
      if (id && roomId !== id) continue;
      const [appName, stream] = roomId.split('/');
      for (const connection of room.connections.values()) {
        checks.push(
          auth
            .watchContext(connection.request, appName, stream)
            .catch(() => connection.socket.close(1008, 'room access revoked')),
        );
      }
    }
    await Promise.all(checks);
  }

  const stopListening = auth.onChange(enforcePresence);
  const accessTimer = setInterval(() => enforcePresence().catch(() => {}), ACCESS_CHECK_INTERVAL);
  accessTimer.unref();
  server.on('close', () => {
    clearInterval(accessTimer);
    stopListening();
  });

  webSocketServer.on('connection', async (socket, request) => {
    let identity;
    try {
      identity = parsePresenceIdentity(request.url);
      const [appName, stream] = identity.roomId.split('/');
      await auth.watchContext(request, appName, stream);
    } catch {
      socket.close(1008, 'invalid presence identity');
      return;
    }
    if (socket.readyState !== WebSocket.OPEN) return;

    const room = rooms.get(identity.roomId) || { connections: new Map(), messages: [] };
    rooms.set(identity.roomId, room);
    // 同一观众开多个标签页时只提示一次进出
    const alreadyPresent = identity.role === 'viewer' && hasViewer(room, identity.userId);
    room.connections.get(identity.connectionId)?.socket.close(4000, 'connection replaced');
    room.connections.set(identity.connectionId, { ...identity, socket, request });

    send(socket, { type: 'chat_history', roomId: identity.roomId, messages: room.messages });
    if (identity.role === 'viewer' && !alreadyPresent) {
      broadcast(room, chatPayload(identity.roomId, systemMessage(`${identity.name} 加入了房间`)));
    }

    socket.on('message', async (raw) => {
      try {
        const [appName, stream] = identity.roomId.split('/');
        try {
          await auth.watchContext(request, appName, stream);
        } catch {
          socket.close(1008, 'room access revoked');
          return;
        }
        const sender = room.connections.get(identity.connectionId);
        if (sender?.socket !== socket || sender.role === 'observer') return;

        const message = JSON.parse(raw.toString());
        if (message.type === 'playback_stats') {
          monitor?.report(sender, message);
          return;
        }
        if (message.type === 'profile') {
          updateProfile(room, sender, message);
          return;
        }

        const chatMessage = createChatMessage(message, sender);
        if (!chatMessage) return;
        room.messages.push(chatMessage);
        if (room.messages.length > CHAT_HISTORY_LIMIT) room.messages.shift();
        broadcast(room, chatPayload(identity.roomId, chatMessage));
      } catch {
        // 忽略格式错误的客户端消息，保持房间连接
      }
    });

    socket.on('close', () => {
      const departing = room.connections.get(identity.connectionId);
      if (departing?.socket !== socket) return;
      room.connections.delete(identity.connectionId);
      monitor?.remove(identity.connectionId);
      if (departing.role === 'viewer' && !hasViewer(room, departing.userId)) {
        broadcast(room, chatPayload(identity.roomId, systemMessage(`${departing.name} 离开了房间`)));
      }
      if (room.connections.size === 0) rooms.delete(identity.roomId);
      broadcastPresence(identity.roomId, room);
    });

    broadcastPresence(identity.roomId, room);
  });

  function updateProfile(room, sender, message) {
    const requestId = String(message.requestId || '').slice(0, 128);
    const reply = (ok, error) =>
      send(sender.socket, {
        type: 'profile_result',
        roomId: sender.roomId,
        requestId,
        ok,
        ...(error ? { error } : {}),
      });

    const name = normalizeName(message.name);
    const color = String(message.color || 'gold');
    if (name.length < VIEWER_NAME_MIN_LENGTH || !isRoomColor(color)) {
      reply(false, '用户名格式无效');
      return;
    }
    const nameInUse =
      name !== sender.name &&
      Array.from(room.connections.values()).some(
        (connection) => connection.role === 'viewer' && connection.userId !== sender.userId && connection.name === name,
      );
    if (nameInUse) {
      reply(false, '该用户名已被其他用户使用');
      return;
    }
    for (const connection of room.connections.values()) {
      if (connection.role === 'viewer' && connection.userId === sender.userId)
        Object.assign(connection, { name, color });
    }
    reply(true);
    broadcastPresence(sender.roomId, room);
  }

  function broadcastPresence(roomId, room) {
    const users = new Map();
    for (const connection of room.connections.values()) {
      if (connection.role === 'observer') continue;
      const user = users.get(connection.userId) || { id: connection.userId, connections: 0 };
      Object.assign(user, {
        name: connection.name,
        avatar: Array.from(connection.name)[0],
        color: connection.color,
        connections: user.connections + 1,
      });
      users.set(connection.userId, user);
    }
    broadcast(room, JSON.stringify({ type: 'presence', roomId, users: Array.from(users.values()) }));
  }

  /** 停止服务前正常关闭所有连接，客户端收到后立即开始重连 */
  function closeAll() {
    for (const socket of webSocketServer.clients) socket.close(SERVICE_RESTART, 'service restart');
  }

  return { closeAll };
}

function hasViewer(room, userId) {
  return Array.from(room.connections.values()).some(
    (connection) => connection.role === 'viewer' && connection.userId === userId,
  );
}

function send(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function broadcast(room, payload) {
  for (const connection of room.connections.values()) {
    if (connection.socket.readyState === WebSocket.OPEN) connection.socket.send(payload);
  }
}

function chatPayload(roomId, message) {
  return JSON.stringify({ type: 'chat_message', roomId, message });
}

function systemMessage(text) {
  return { id: randomUUID(), type: 'system', text, sentAt: new Date().toISOString() };
}

function normalizeName(value) {
  return String(value || '')
    .trim()
    .slice(0, VIEWER_NAME_MAX_LENGTH);
}

function normalizeChatText(value) {
  return String(value || '')
    .trim()
    .slice(0, CHAT_TEXT_MAX_LENGTH);
}

function isImageDimension(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_IMAGE_DIMENSION;
}

function createChatMessage(message, sender) {
  const base = {
    id: randomUUID(),
    authorId: sender.userId,
    name: sender.name,
    color: sender.color,
    sentAt: new Date().toISOString(),
  };
  if (message.type === 'chat') {
    const text = normalizeChatText(message.text);
    return text ? { ...base, text } : null;
  }
  if (message.type === 'chat_image') {
    const imageUrl = String(message.imageUrl || '');
    const width = Number(message.width);
    const height = Number(message.height);
    const text = normalizeChatText(message.text);
    if (!CHAT_IMAGE_URL.test(imageUrl) || !isImageDimension(width) || !isImageDimension(height)) return null;
    return { ...base, contentType: 'image', imageUrl, width, height, ...(text ? { text } : {}) };
  }
  return null;
}

function parsePresenceIdentity(requestUrl) {
  const url = new URL(requestUrl, 'http://localhost');
  const app = validateRoomSegment(url.searchParams.get('app'), 'app');
  const stream = validateRoomSegment(url.searchParams.get('stream'), 'stream');
  const roomId = roomKey(app, stream);
  const connectionId = String(url.searchParams.get('connectionId') || '');
  const role = String(url.searchParams.get('role') || 'viewer');
  if (!['viewer', 'observer'].includes(role) || !connectionId || connectionId.length > 128) {
    throw new Error('invalid identity');
  }
  if (role === 'observer') return { roomId, connectionId, role };

  const userId = String(url.searchParams.get('userId') || '');
  const name = normalizeName(url.searchParams.get('name'));
  const color = String(url.searchParams.get('color') || 'gold');
  if (!userId || userId.length > 128 || name.length < VIEWER_NAME_MIN_LENGTH) throw new Error('invalid identity');
  if (!isRoomColor(color)) throw new Error('invalid color');
  return { roomId, userId, connectionId, name, color, role };
}

module.exports = { attachPresence };
