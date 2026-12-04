'use strict';

const express = require('express');
const { handle, matchesToken } = require('../lib/http');
const { log } = require('../lib/log');
const { validateMapping } = require('../lib/natmap');

const MAPPING_ERRORS = /^(ip|port|protocol) /;

/**
 * 路由器通过 /internal/* 上报 NATMap 映射，前端通过 /rtc/*.json 读取。
 * 配置了固定媒体地址（SRS_STATIC_MAPPING）时，读取接口直接返回固定值。
 */
function registerNatMapRoutes(app, { config, srsStore, liveKitStore }) {
  app.use('/internal', (request, response, next) => {
    if (config.NATMAP_SYNC_TOKEN && !matchesToken(request.get('X-NATMap-Token'), config.NATMAP_SYNC_TOKEN)) {
      response.status(403).json({ error: 'invalid NATMap token' });
      return;
    }
    next();
  });

  const srs = { store: srsStore, serviceName: 'SRS', staticMapping: config.SRS_STATIC_MAPPING };
  register(app, '/internal/srs-natmap', '/rtc/srs-natmap.json', srs);
  register(app, '/internal/livekit-natmap', '/rtc/livekit-natmap.json', {
    store: liveKitStore,
    serviceName: 'LiveKit',
  });
  // 保留旧路由，兼容已有的路由器脚本和诊断链接
  register(app, '/internal/natmap', '/rtc/natmap.json', srs);
}

function register(app, updatePath, readPath, { store, serviceName, staticMapping = null }) {
  app.post(
    updatePath,
    express.json({ limit: '4kb' }),
    handle(async (request, response) => {
      const state = validateMapping(request.body || {});
      await store.write(state);
      log(`${serviceName} NATMap updated ${state.eip}/${state.protocol.toLowerCase()} -> ${store.stateFile}`);
      response.set('Cache-Control', 'no-store').json(state);
    }, MAPPING_ERRORS),
  );

  app.get(
    readPath,
    handle(async (request, response) => {
      const state = staticMapping || (await store.read());
      response.set('Cache-Control', 'no-store');
      if (!state) {
        response.status(503).json({ error: `${serviceName} NATMap mapping is not available` });
        return;
      }
      response.json(state);
    }),
  );
}

module.exports = { registerNatMapRoutes };
