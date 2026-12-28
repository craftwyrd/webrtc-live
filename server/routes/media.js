'use strict';

const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { logError } = require('../lib/log');

/** 只放行 SRS 播放器静态资源，拒绝直接拉流文件和编码后的路径穿越 */
const BLOCKED_PLAYER_PATH = /%(?:2e|2f|5c)|\.\.|\\|\.(?:flv|m3u8|ts|m4s|aac|mp4)(?:[/?]|$)/i;

function createSrsProxy(target, targetBasePath, apiToken = '') {
  return createProxyMiddleware({
    target,
    changeOrigin: false,
    proxyTimeout: 15000,
    timeout: 15000,
    pathRewrite: (requestPath) => `${targetBasePath}${requestPath}`,
    on: {
      proxyReq(proxyRequest) {
        // 只有 RTC 代理会带上管理凭证，且请求已经过 protectRtc 校验
        if (apiToken) proxyRequest.setHeader('Authorization', `Bearer ${apiToken}`);
      },
      error(error, request, response) {
        logError(`Proxy error for ${request.method} ${request.path}:`, error.message);
        // 自己处理错误时代理不会再回应，不回的话页面要干等到超时
        if (response.headersSent) response.destroy();
        else response.status(502).json({ error: '直播服务器暂时连不上，请稍后再试' });
      },
    },
  });
}

/** SRS 信令代理（WHIP/WHEP）、播放器资源，以及聊天图片 */
function registerMediaRoutes(app, { auth, config }) {
  app.use('/rtc/v1', auth.protectRtc, createSrsProxy(config.SRS_API_ORIGIN, '/rtc/v1', config.SRS_API_TOKEN));

  // 管理功能走服务端的专用接口，SRS 管理 API 整体不对外
  app.use('/srs/api', (request, response) => response.status(403).json({ error: 'SRS 管理接口不对外开放' }));

  app.use(
    '/players',
    (request, response, next) => {
      if (BLOCKED_PLAYER_PATH.test(request.url)) {
        response.status(403).json({ error: '请通过本站观看接口播放直播' });
        return;
      }
      next();
    },
    createSrsProxy(config.SRS_HTTP_ORIGIN, '/players'),
  );

  app.use(
    '/uploads',
    express.static(config.UPLOAD_DIR, {
      dotfiles: 'deny',
      fallthrough: true,
      immutable: true,
      maxAge: '7d',
      setHeaders(response) {
        // 桌面弹幕助手的页面来源是 tauri.localhost，限制为同源时它显示不了聊天图片
        response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        response.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
      },
    }),
  );
}

module.exports = { registerMediaRoutes };
