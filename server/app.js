'use strict';

const http = require('node:http');
const path = require('node:path');
const compression = require('compression');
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
  app.locals.roomStore = roomStore;
  registerRoomRoutes(app, { auth, roomStore });
  registerVoiceRoutes(app, { auth, config, moderationStore: new VoiceModerationStore(db) });
  registerChatRoutes(app, { config });
  registerMediaRoutes(app, { auth, config });
  registerMonitorRoutes(app, { auth, monitor });
  registerRecordingRoutes(app, { auth, roomStore });

  // 前端单页应用。接口、媒体代理和录像在前面已经处理完，压缩只作用于页面和静态资源
  app.use(compression());
  // 文件名带哈希，可以长期缓存。缺失时要返回 404，不能退回首页：发新版后，旧页面靠它判断需要刷新
  app.use(
    '/assets',
    express.static(path.join(DIST_DIR, 'assets'), { dotfiles: 'deny', immutable: true, maxAge: '1y' }),
    notFound,
  );
  // 首页每次都向服务器确认，否则发新版后还会引用已经删掉的文件
  app.use(
    express.static(DIST_DIR, {
      dotfiles: 'deny',
      setHeaders: (response) => response.setHeader('Cache-Control', 'no-cache'),
    }),
  );
  app.use((request, response, next) => {
    if (request.method !== 'GET' || !request.accepts('html')) {
      next();
      return;
    }
    response.sendFile(path.join(DIST_DIR, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } });
  });

  app.use(notFound);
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
    // 代理会改写 request.url，要用原始地址；查询参数里有播放和推流凭证，不能记
    const [route] = request.originalUrl.split('?');
    if (route !== '/healthz') log(`${request.method} ${route} ${response.statusCode}`);
  });
  next();
}

function notFound(request, response) {
  response.status(404).json({ error: 'not found' });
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

  const presence = attachPresence(server, app.locals);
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
