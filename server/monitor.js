'use strict';

const os = require('node:os');

const SAMPLE_INTERVAL = 2000;
const REPORT_TTL = 20000;
const TEXT_LIMIT = 40;

/**
 * 负载监控：系统 CPU / 内存、转码进程占用，以及观众端上报的播放指标。
 * 数据只保存在内存里，观众断开或超过 20 秒没有上报就移除。
 */
function createMonitor({ transcoder }) {
  const reports = new Map();
  let cpu = { percent: null, previous: readCpuTimes() };

  const timer = setInterval(() => {
    const current = readCpuTimes();
    const idle = current.idle - cpu.previous.idle;
    const total = current.total - cpu.previous.total;
    cpu = { percent: total > 0 ? Math.round((1 - idle / total) * 1000) / 10 : null, previous: current };
    transcoder.sampleCpu();
  }, SAMPLE_INTERVAL);
  timer.unref();

  /** presence 连接上报的播放指标；字段逐项校验，不信任客户端 */
  function report(connection, payload) {
    const number = (value, max) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.min(parsed, max) : null;
    };
    const text = (value) => (typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : '');
    reports.set(connection.connectionId, {
      connectionId: connection.connectionId,
      roomId: connection.roomId,
      name: connection.name,
      userId: connection.userId,
      quality: text(payload.quality) || 'source',
      state: text(payload.state),
      bitrate: number(payload.bitrate, 1e6),
      fps: number(payload.fps, 240),
      width: number(payload.width, 10000),
      height: number(payload.height, 10000),
      lossRate: number(payload.lossRate, 100),
      jitter: number(payload.jitter, 1e5),
      rtt: number(payload.rtt, 1e5),
      jitterBuffer: number(payload.jitterBuffer, 1e5),
      freezeCount: number(payload.freezeCount, 1e6),
      freezeSeconds: number(payload.freezeSeconds, 1e7),
      framesDropped: number(payload.framesDropped, 1e9),
      codec: text(payload.codec),
      decoder: text(payload.decoder),
      transport: text(payload.transport),
      relay: payload.relay === true,
      watchSeconds: number(payload.watchSeconds, 1e7),
      updatedAt: Date.now(),
    });
  }

  function remove(connectionId) {
    reports.delete(connectionId);
  }

  function viewers() {
    const now = Date.now();
    const list = [];
    for (const [id, item] of reports) {
      if (now - item.updatedAt > REPORT_TTL) reports.delete(id);
      else list.push({ ...item, updatedAt: new Date(item.updatedAt).toISOString() });
    }
    return list.sort((a, b) => a.roomId.localeCompare(b.roomId) || a.name.localeCompare(b.name));
  }

  function system() {
    return {
      cpu: cpu.percent,
      cores: os.cpus().length,
      load: os.platform() === 'win32' ? null : os.loadavg().map((value) => Math.round(value * 100) / 100),
      memory: { total: os.totalmem(), free: os.freemem() },
      uptime: Math.round(os.uptime()),
    };
  }

  function close() {
    clearInterval(timer);
  }

  return { report, remove, viewers, system, close };
}

function readCpuTimes() {
  let idle = 0;
  let total = 0;
  for (const core of os.cpus()) {
    for (const [kind, value] of Object.entries(core.times)) {
      total += value;
      if (kind === 'idle') idle += value;
    }
  }
  return { idle, total };
}

module.exports = { createMonitor };
