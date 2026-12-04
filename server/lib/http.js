'use strict';

const { timingSafeEqual } = require('node:crypto');

/**
 * 包装异步路由：错误交给 Express 错误处理中间件；
 * 错误信息匹配 clientErrors 时视为参数错误，直接返回 400。
 */
function handle(handler, clientErrors = null) {
  return async (request, response, next) => {
    try {
      await handler(request, response, next);
    } catch (error) {
      if (clientErrors && clientErrors.test(error.message)) {
        response.status(400).json({ error: error.message });
        return;
      }
      next(error);
    }
  };
}

/** 常量时间比较，避免令牌被逐字节猜测 */
function matchesToken(value, token) {
  const provided = Buffer.from(String(value || ''), 'utf8');
  const expected = Buffer.from(token, 'utf8');
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

module.exports = { handle, matchesToken };
