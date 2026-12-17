'use strict';

const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { log, logError } = require('./lib/log');
const { getMeta, setMeta } = require('./db');
const { normalizeTranscodeSettings, parseVariant, variantName } = require('./lib/variants');

const READY_TIMEOUT = 15000;
const READY_POLL_INTERVAL = 500;
const REAP_INTERVAL = 10000;
const STDERR_TAIL = 2000;
const RECENT_ERRORS = 10;
const SETTINGS_KEY = 'transcode_settings';
const FFMPEG_PROBE_TTL = 60000;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * 按需转码：观众选择某个画质时启动对应的 FFmpeg，
 * 从 SRS 拉原流（RTMP）、缩放后推回 SRS；连续一段时间没人看或原流下播时停止。
 * 每个档位一个进程，互不影响，单独启停。
 */
function createTranscoder(config, { liveStreams, db }) {
  // FFmpeg 拉流与推流都带这个令牌，SRS 回调据此放行；只在本进程内有效
  const internalToken = randomBytes(24).toString('base64url');
  let settings = loadSettings();
  let ffmpeg = { checkedAt: 0, available: null, version: '' };
  const jobs = new Map();
  const recentErrors = [];
  let reapTimer = null;

  function loadSettings() {
    try {
      return normalizeTranscodeSettings(JSON.parse(getMeta(db, SETTINGS_KEY) || 'null'));
    } catch {
      return normalizeTranscodeSettings(null);
    }
  }

  /** 管理员修改设置：关闭的档位只是不再接受新观众，正在转码的进程等没人看时自然回收 */
  function updateSettings(input) {
    const next = normalizeTranscodeSettings(input, true);
    setMeta(
      db,
      SETTINGS_KEY,
      JSON.stringify({
        enabled: next.enabled,
        preset: next.preset,
        tiers: next.tiers.map(({ height, fps, bitrate, enabled }) => ({ height, fps, bitrate, enabled })),
      }),
    );
    settings = next;
    if (next.enabled) probeFfmpeg(true);
    return next;
  }

  /** 当前对观众开放的档位 */
  function openTiers() {
    return settings.enabled ? settings.tiers.filter((tier) => tier.enabled) : [];
  }

  function tierOf(id) {
    return openTiers().find((tier) => tier.id === id) || null;
  }

  /** 检查 FFmpeg 是否可用，结果缓存一分钟 */
  function probeFfmpeg(force = false) {
    if (!force && Date.now() - ffmpeg.checkedAt < FFMPEG_PROBE_TTL) return;
    ffmpeg.checkedAt = Date.now();
    let output = '';
    let child;
    try {
      child = spawn(config.FFMPEG_PATH, ['-hide_banner', '-version'], { windowsHide: true });
    } catch {
      ffmpeg = { checkedAt: Date.now(), available: false, version: '' };
      return;
    }
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.on('error', () => {
      ffmpeg = { checkedAt: Date.now(), available: false, version: '' };
    });
    child.on('exit', (code) => {
      const version = output.match(/ffmpeg version (\S+)/)?.[1] || '';
      ffmpeg = { checkedAt: Date.now(), available: code === 0, version };
    });
  }

  /** 确保某个档位正在转码，并等到 SRS 上能拉到这路流 */
  async function ensure(appName, base, tierId) {
    const key = `${appName}/${variantName(base, tierId)}`;
    let job = jobs.get(key);
    // 已在转码的档位即使刚被关闭，也让观众继续看（例如断线重连）
    if (job && !job.stopping) {
      await job.ready;
      return;
    }
    if (!settings.enabled) throw httpError(404, '管理员未开放画质选择');
    const tier = tierOf(tierId);
    if (!tier) throw httpError(404, '这个画质档位未开放');
    if (!job || job.stopping) {
      const streams = await liveStreams();
      if (!streams.some((item) => item.app === appName && item.name === base))
        throw httpError(404, '直播还没开始，暂时不能切换画质');
      // 等待期间可能已有其他请求启动了同一档位
      job = jobs.get(key);
      if (!job || job.stopping) {
        if (jobs.size >= config.TRANSCODE_MAX_JOBS)
          throw httpError(503, `转码路数已满（最多 ${config.TRANSCODE_MAX_JOBS} 路），请先选择原画或其他画质`);
        job = start(appName, base, tier, key);
      }
    }
    await job.ready;
  }

  function start(appName, base, tier, key) {
    const output = variantName(base, tier.id);
    const args = ffmpegArguments({
      input: sourceUrl(appName, base),
      output: `${config.SRS_RTMP_ORIGIN}/${appName}/${output}?publish_token=${internalToken}`,
      tier,
      preset: settings.preset,
    });
    const child = spawn(config.FFMPEG_PATH, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    const job = {
      key,
      app: appName,
      base,
      stream: output,
      tier,
      child,
      startedAt: Date.now(),
      readyAt: null,
      idleSince: null,
      viewers: 0,
      stderr: '',
      cpu: null,
      cpuSample: null,
      stopping: false,
    };
    jobs.set(key, job);
    log(`transcode start ${key} (${tier.bitrate} kbps, ${settings.preset})`);

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      job.stderr = (job.stderr + chunk).slice(-STDERR_TAIL);
    });

    let settle;
    job.ready = new Promise((resolve, reject) => {
      settle = { resolve, reject };
    });
    // 没人 await 时也不要产生未处理的 rejection
    job.ready.catch(() => {});

    const exited = new Promise((resolve) => {
      child.on('error', (error) => resolve({ error }));
      child.on('exit', (code, signal) => resolve({ code, signal }));
    });
    exited.then(({ error, code, signal }) => {
      if (jobs.get(key) === job) jobs.delete(key);
      const reason = error
        ? `无法启动 FFmpeg（${error.code || error.message}），请检查 FFMPEG_PATH`
        : `FFmpeg 已退出（${signal || code}）`;
      if (!job.stopping) {
        let detail = lastLine(job.stderr);
        if (/Connection refused/i.test(detail))
          detail += `（连不上 ${config.SRS_RTMP_ORIGIN}，请检查 SRS 是否监听 RTMP 或 SRS_RTMP_ORIGIN）`;
        recentErrors.unshift({ key, at: new Date().toISOString(), message: detail ? `${reason}：${detail}` : reason });
        recentErrors.length = Math.min(recentErrors.length, RECENT_ERRORS);
        logError(`transcode ${key}: ${reason}${detail ? ` - ${detail}` : ''}`);
      } else {
        log(`transcode stop ${key}`);
      }
      settle.reject(httpError(502, `画质转码启动失败：${reason}`));
    });

    waitUntilLive(job).then(
      () => {
        job.readyAt = Date.now();
        job.idleSince = job.readyAt;
        settle.resolve();
      },
      (error) => {
        stop(job);
        settle.reject(error);
      },
    );
    return job;
  }

  async function waitUntilLive(job) {
    const deadline = Date.now() + READY_TIMEOUT;
    while (Date.now() < deadline) {
      if (jobs.get(job.key) !== job) throw httpError(502, '画质转码已停止');
      const streams = await liveStreams().catch(() => []);
      if (streams.some((item) => item.app === job.app && item.name === job.stream)) return;
      await new Promise((resolve) => setTimeout(resolve, READY_POLL_INTERVAL));
    }
    throw httpError(504, '画质转码启动超时，请稍后再试');
  }

  function stop(job) {
    if (job.stopping) return;
    job.stopping = true;
    job.child.kill('SIGTERM');
    // FFmpeg 卡在网络读写时可能不响应 SIGTERM
    setTimeout(() => job.child.exitCode === null && job.child.kill('SIGKILL'), 5000).unref();
  }

  /** 停掉没人看、或原流已下播的转码 */
  async function reap() {
    if (!jobs.size) return;
    let streams;
    try {
      streams = await liveStreams();
    } catch {
      return;
    }
    const now = Date.now();
    for (const job of jobs.values()) {
      if (!job.readyAt) continue;
      const baseLive = streams.some((item) => item.app === job.app && item.name === job.base);
      const variant = streams.find((item) => item.app === job.app && item.name === job.stream);
      job.viewers = Math.max(0, (variant?.clients || 1) - 1);
      if (job.viewers > 0) job.idleSince = null;
      else job.idleSince ??= now;
      if (!baseLive || (job.idleSince && now - job.idleSince >= config.TRANSCODE_IDLE_SECONDS * 1000)) stop(job);
    }
  }

  /** Linux 上读取每个 FFmpeg 进程的 CPU 占用（相对单核的百分比） */
  function sampleCpu() {
    const ticksPerSecond = 100;
    for (const job of jobs.values()) {
      try {
        const fields = fs
          .readFileSync(`/proc/${job.child.pid}/stat`, 'utf8')
          .replace(/^.*\) /, '')
          .split(' ');
        // 去掉 "pid (comm) " 之后，utime / stime 位于第 12、13 项
        const ticks = Number(fields[11]) + Number(fields[12]);
        const now = process.hrtime.bigint();
        if (job.cpuSample) {
          const seconds = Number(now - job.cpuSample.time) / 1e9;
          job.cpu = Math.round(((ticks - job.cpuSample.ticks) / ticksPerSecond / seconds) * 100);
        }
        job.cpuSample = { ticks, time: now };
      } catch {
        job.cpu = null;
      }
    }
  }

  function snapshot() {
    probeFfmpeg();
    return {
      enabled: settings.enabled,
      ffmpeg: { available: ffmpeg.available, version: ffmpeg.version },
      maxJobs: config.TRANSCODE_MAX_JOBS,
      preset: settings.preset,
      cores: os.cpus().length,
      jobs: [...jobs.values()].map((job) => ({
        key: job.key,
        roomId: `${job.app}/${job.base}`,
        tier: job.tier.id,
        bitrate: job.tier.bitrate,
        state: job.readyAt ? 'running' : 'starting',
        viewers: job.viewers,
        cpu: job.cpu,
        startedAt: new Date(job.startedAt).toISOString(),
        idleSeconds: job.idleSince ? Math.round((Date.now() - job.idleSince) / 1000) : 0,
      })),
      recentErrors: [...recentErrors],
    };
  }

  /** 服务端内部拉原流的 RTMP 地址（录制也用它，SRS 回调按内部令牌放行） */
  function sourceUrl(appName, stream) {
    return `${config.SRS_RTMP_ORIGIN}/${appName}/${stream}?play_token=${internalToken}`;
  }

  function isInternalToken(token) {
    return typeof token === 'string' && token === internalToken;
  }

  reapTimer = setInterval(() => {
    reap().catch(() => {});
  }, REAP_INTERVAL);
  reapTimer.unref();
  probeFfmpeg();

  function close() {
    if (reapTimer) clearInterval(reapTimer);
    for (const job of jobs.values()) stop(job);
  }

  return {
    settings: () => settings,
    updateSettings,
    openTiers,
    probeFfmpeg,
    ensure,
    reap,
    sampleCpu,
    snapshot,
    isInternalToken,
    sourceUrl,
    parseVariant,
    close,
  };
}

function ffmpegArguments({ input, output, tier, preset }) {
  // lanczos 缩放比默认的 bicubic 更锐利，文字和细线更清楚
  const filters = [`scale=-2:'min(${tier.height},ih)':flags=lanczos`];
  // 60 帧档位不强制补帧：原流只有 30 帧时保持 30 帧（WebRTC 来源的帧率探测不可靠，不用 source_fps）
  if (tier.fps < 60) filters.push(`fps=${tier.fps}`);
  const gop = tier.fps * 2;
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    // 减少输入缓冲，降低转码延迟
    '-fflags',
    'nobuffer',
    '-flags',
    'low_delay',
    '-probesize',
    '500000',
    '-analyzeduration',
    '1000000',
    '-i',
    input,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    filters.join(','),
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-tune',
    'zerolatency',
    '-profile:v',
    'main',
    '-pix_fmt',
    'yuv420p',
    // WebRTC 播放不支持 B 帧；关键帧间隔 2 秒，起播和切档更快
    '-bf',
    '0',
    '-g',
    String(gop),
    '-keyint_min',
    String(tier.fps),
    '-sc_threshold',
    '0',
    '-b:v',
    `${tier.bitrate}k`,
    '-maxrate',
    `${tier.bitrate}k`,
    '-bufsize',
    `${tier.bitrate}k`,
    '-c:a',
    'copy',
    '-f',
    'flv',
    output,
  ];
}

function lastLine(text) {
  return text.trim().split(/\r?\n/).pop()?.slice(0, 300) || '';
}

module.exports = { createTranscoder, ffmpegArguments };
