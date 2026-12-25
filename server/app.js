'use strict';

const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { readConfig } = require('./config');
const { installAuth } = require('./auth');
const { openDatabase } = require('./db');
const { importLegacyJson } = require('./db/legacy-import');
const { log, logError } = require('./lib/log');
const { validateMapping } = require('./lib/natmap');
const { createMonitor } = require('./monitor');
const { validateRoom } = require('./lib/rooms');
const { attachPresence } = require('./presence');
const { registerChatRoutes, describeUploadError } = require('./routes/chat');
const { registerMediaRoutes } = require('./routes/media');
const { registerMonitorRoutes } = require('./routes/monitor');
const { registerNatMapRoutes } = require('./routes/natmap');
const { registerRecordingRoutes } = require('./routes/recordings');
const { registerRoomRoutes } = require('./routes/rooms');
const { registerVoiceRoutes } = require('./routes/voice');
const { NatMapStore, RoomStore, VoiceModerationStore } = require('./stores');

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const EXPIRY_CHECK_INTERVAL = 5000;

const envResult = require('dotenv').config({ path: path.join(ROOT_DIR, '.env') });
if (envResult.error && envResult.error.code !== 'ENOENT') throw envResult.error;

function createApp(config = readConfig()) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY || false);
  app.enable('strict routing');
  app.use(securityHeaders);

  app.get('/healthz', (request, response) => {
    response.json({ status: 'ok' });
  });

  app.get('/api/config', (request, response) => {
    response.set('Cache-Control', 'no-store').json({
      siteName: config.SITE_NAME,
      overlayDownloadUrl: config.OVERLAY_DOWNLOAD_URL,
      srs: { directEip: config.SRS_STATIC_MAPPING?.eip || '', ipv6Eip: config.SRS_IPV6_EIP },
      transcode: publicTranscode(app.locals.auth.transcoder),
    });
  });

  const db = openDatabase(config.DATABASE_FILE);
  importLegacyJson(db, config, log);
  app.locals.db = db;

  // 账号、推流授权与观看权限（/api/auth、/api/publish、/api/admin 等）
  const auth = installAuth(app, config, db);
  app.locals.auth = auth;
  const monitor = createMonitor({ transcoder: auth.transcoder });
  app.locals.monitor = monitor;
  app.use((request, response, next) => {
    auth.ready.then(() => next(), next);
  });

  registerNatMapRoutes(app, {
    config,
    srsStore: new NatMapStore(config.SRS_NATMAP_STATE_FILE),
    liveKitStore: new NatMapStore(config.LIVEKIT_NATMAP_STATE_FILE),
  });
  const roomStore = new RoomStore(db);
  registerRoomRoutes(app, { auth, roomStore });
  registerVoiceRoutes(app, { auth, config, moderationStore: new VoiceModerationStore(db) });
  registerChatRoutes(app, { config });
  registerMediaRoutes(app, { auth, config });
  registerMonitorRoutes(app, { auth, monitor });
  registerRecordingRoutes(app, { auth, roomStore });

  // 前端单页应用
  app.use(express.static(DIST_DIR, { dotfiles: 'deny', fallthrough: true, immutable: true, maxAge: '1h' }));
  app.use((request, response, next) => {
    if (request.method !== 'GET' || !request.accepts('html')) {
      next();
      return;
    }
    response.sendFile(path.join(DIST_DIR, 'index.html'));
  });

  app.use((request, response) => {
    response.status(404).json({ error: 'not found' });
  });
  app.use(errorHandler);

  return app;
}

/** 观众可选的画质档位（管理后台开放的部分） */
function publicTranscode(transcoder) {
  const tiers = transcoder.openTiers().map(({ id, height, fps, bitrate }) => ({ id, height, fps, bitrate }));
  return { enabled: tiers.length > 0, tiers };
}

function securityHeaders(request, response, next) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'same-origin');
  response.on('finish', () => {
    if (request.path !== '/healthz') log(`${request.method} ${request.path} ${response.statusCode}`);
  });
  next();
}

// Express 依据参数个数（4 个）识别错误处理中间件，next 不能省略
function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error.status >= 400 && error.status < 600) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  if (error.type === 'entity.parse.failed') {
    response.status(400).json({ error: 'invalid JSON body' });
    return;
  }
  const uploadError = describeUploadError(error);
  if (uploadError) {
    response.status(uploadError.status).json({ error: uploadError.message });
    return;
  }
  logError(error);
  response.status(500).json({ error: 'internal server error' });
}

function createServer(config) {
  const app = createApp(config);
  const server = http.createServer(app);
  server.ready = app.locals.auth.ready;

  // 临时授权到期后自动断流
  const expiryTimer = setInterval(() => {
    app.locals.auth.enforceExpiry().catch((error) => logError('Publish authorization enforcement:', error.message));
  }, EXPIRY_CHECK_INTERVAL);
  expiryTimer.unref();
  server.on('close', () => {
    clearInterval(expiryTimer);
    app.locals.auth.transcoder.close();
    app.locals.auth.recorder.close();
    app.locals.monitor.close();
    app.locals.db.close();
  });

  const presence = attachPresence(server, app.locals.auth, app.locals.monitor);
  /** 停止接收新连接并断开 WebSocket；否则 close() 会一直等到被 Docker 强制结束 */
  server.shutdown = (done) => {
    server.close(done);
    presence.closeAll();
  };
  return server;
}

if (require.main === module) {
  const config = readConfig();
  const server = createServer(config);
  server.ready
    .then(() =>
      server.listen(config.PORT, config.HOST, () => {
        const mode = config.SRS_STATIC_MAPPING ? 'static' : 'NATMap';
        log(`webrtc-live listening on http://${config.HOST}:${config.PORT}; media mode: ${mode}`);
      }),
    )
    .catch((error) => {
      logError(error.message);
      process.exit(1);
    });

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.shutdown(() => process.exit(0)));
  }
}

module.exports = { createApp, createServer, validateMapping, validateRoom };
