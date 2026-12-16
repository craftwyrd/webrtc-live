'use strict';

const express = require('express');
const { handle } = require('../lib/http');
const { log } = require('../lib/log');
const { FRAME_RATES, HEIGHTS, X264_PRESETS } = require('../lib/variants');

// 管理页面的可选项，与服务端校验保持一致
const OPTIONS = { heights: HEIGHTS, frameRates: FRAME_RATES, presets: X264_PRESETS };

/** 管理员负载监控：系统、SRS 网络、转码进程与观众播放指标 */
function registerMonitorRoutes(app, { auth, monitor }) {
  app.get(
    '/api/admin/monitor',
    auth.requireAdmin,
    handle(async (request, response) => {
      response.set('Cache-Control', 'no-store').json({
        system: monitor.system(),
        network: await srsNetwork(auth).catch(() => null),
        transcode: auth.transcoder.snapshot(),
        viewers: monitor.viewers(),
        checkedAt: new Date().toISOString(),
      });
    }),
  );

  // 画质档位设置：保存后立即生效，已在转码的档位等没人看时自然停止
  app.get(
    '/api/admin/transcode',
    auth.requireAdmin,
    handle(async (request, response) => {
      response.set('Cache-Control', 'no-store').json({ ...auth.transcoder.settings(), options: OPTIONS });
    }),
  );
  app.put(
    '/api/admin/transcode',
    auth.requireAdmin,
    express.json({ limit: '4kb' }),
    handle(async (request, response) => {
      const settings = auth.transcoder.updateSettings(request.body);
      const open = settings.enabled ? settings.tiers.filter((tier) => tier.enabled).map((tier) => tier.id) : [];
      log(`transcode settings updated by ${request.account.username}: ${open.join(',') || 'off'} (${settings.preset})`);
      response.json({ ...settings, options: OPTIONS });
    }),
  );
}

/**
 * 按 SRS 连接统计上下行：WebRTC 播放连接的发送量就是家里上行的主要占用；
 * 转码进程走本机 RTMP，不计入。
 */
async function srsNetwork(auth) {
  const clients = [];
  for (let start = 0; ; start += 100) {
    const body = await auth.srsRequest(`/api/v1/clients/?start=${start}&count=100`);
    if (!Array.isArray(body.clients)) break;
    clients.push(...body.clients);
    if (body.clients.length < 100) break;
  }
  let uplink = 0;
  let downlink = 0;
  let players = 0;
  for (const client of clients) {
    const rtc = /rtc/i.test(client.type || '');
    if (!rtc) continue;
    uplink += client.kbps?.send_30s || 0;
    downlink += client.kbps?.recv_30s || 0;
    if (!client.publish) players += 1;
  }
  return { uplinkKbps: uplink, downlinkKbps: downlink, rtcPlayers: players };
}

module.exports = { registerMonitorRoutes };
