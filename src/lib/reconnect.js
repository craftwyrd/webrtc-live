const BASE_DELAY = 1000
const MAX_DELAY = 10000

/** 自动重连的等待时间：1、2、4、8 秒，之后每 10 秒一次 */
export function reconnectDelay(attempt) {
  return Math.min(BASE_DELAY * 2 ** attempt, MAX_DELAY)
}
