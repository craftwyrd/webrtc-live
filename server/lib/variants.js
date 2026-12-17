'use strict';

// 转码画质档位：原画直接转发，其余档位由服务端 FFmpeg 按需转码，
// 转码结果以 `<原流名>-q<档位>` 的流名推回 SRS（例如 alice-q1080p60b5000）。
// 用户名只含小写字母、数字和下划线，不会与这个后缀冲突。

// 档位 id 由分辨率、帧率和码率组成（如 1080p60b6000），同一分辨率可以有多个码率档位
const VARIANT_PATTERN = /^(.+)-q(\d{3,4}p\d{2}b\d{3,5})$/;
// 兼容第一版只按分辨率和帧率区分的档位 id（如 720p30）
const LEGACY_TIER_PATTERN = /^(1080|720|480)p(30|60)$/;

const HEIGHTS = Object.freeze([2160, 1440, 1080, 900, 720, 540, 480, 360]);
const FRAME_RATES = Object.freeze([24, 25, 30, 50, 60]);
const X264_PRESETS = Object.freeze(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow']);
const DEFAULT_PRESET = 'medium';
const MIN_BITRATE = 200;
const MAX_BITRATE = 50000;
const MAX_TIERS = 8;

/** 带宽才是瓶颈时，优先保留分辨率、降低码率，比降分辨率清晰得多 */
const DEFAULT_TIERS = Object.freeze(
  [
    [1080, 60, 8000],
    [1080, 60, 5000],
    [1080, 30, 3000],
    [720, 30, 1500],
  ].map(([height, fps, bitrate]) => makeTier(height, fps, bitrate, true)),
);

function tierId(height, fps, bitrate) {
  return `${height}p${fps}b${bitrate}`;
}

function makeTier(height, fps, bitrate, enabled) {
  return Object.freeze({ id: tierId(height, fps, bitrate), height, fps, bitrate, enabled });
}

/** 校验单个档位；无效时返回错误提示 */
function readTier(entry) {
  if (!entry || typeof entry !== 'object') return { error: '画质档位无效' };
  const { bitrate } = entry;
  let { height, fps } = entry;
  const legacy = typeof entry.id === 'string' ? entry.id.match(LEGACY_TIER_PATTERN) : null;
  if (legacy && height === undefined && fps === undefined) {
    height = Number(legacy[1]);
    fps = Number(legacy[2]);
  }
  if (!HEIGHTS.includes(height)) return { error: `分辨率需为 ${HEIGHTS.join(' / ')}P 之一` };
  if (!FRAME_RATES.includes(fps)) return { error: `帧率需为 ${FRAME_RATES.join(' / ')} 之一` };
  if (!Number.isInteger(bitrate) || bitrate < MIN_BITRATE || bitrate > MAX_BITRATE)
    return { error: `码率需为 ${MIN_BITRATE}–${MAX_BITRATE} kbps 的整数` };
  return { tier: makeTier(height, fps, bitrate, entry.enabled !== false) };
}

/**
 * 管理员保存的画质设置：{ enabled, preset, tiers: [{ height, fps, bitrate, enabled }] }。
 * strict 为 true 时校验失败抛错（用于接口输入），否则跳过无效项（用于读取已保存的数据）。
 * 档位按分辨率、帧率、码率从高到低排列，与观众菜单的顺序一致。
 */
function normalizeTranscodeSettings(input, strict = false) {
  const invalid = (message) => {
    if (strict) throw Object.assign(new Error(message), { status: 400 });
  };
  const source = input && typeof input === 'object' ? input : {};
  if (strict && typeof source.enabled !== 'boolean') invalid('请指定是否开放画质选择');

  let preset = DEFAULT_PRESET;
  if (X264_PRESETS.includes(source.preset)) preset = source.preset;
  else if (source.preset !== undefined) invalid('编码预设无效');

  let tiers = DEFAULT_TIERS;
  if (Array.isArray(source.tiers)) {
    if (source.tiers.length > MAX_TIERS) invalid(`最多设置 ${MAX_TIERS} 个档位`);
    const byId = new Map();
    for (const entry of source.tiers.slice(0, MAX_TIERS)) {
      const { tier, error } = readTier(entry);
      if (error) invalid(error);
      else if (byId.has(tier.id)) invalid(`有重复的档位：${tier.height}P${tier.fps} ${tier.bitrate} kbps`);
      else byId.set(tier.id, tier);
    }
    tiers = [...byId.values()];
  } else if (strict) {
    invalid('画质档位无效');
  }
  tiers = [...tiers].sort((a, b) => b.height - a.height || b.fps - a.fps || b.bitrate - a.bitrate);
  return { enabled: source.enabled === true, preset, tiers: tiers.map((tier) => ({ ...tier })) };
}

/** 是否为转码流名；是则返回 { base, tier } */
function parseVariant(stream) {
  const match = typeof stream === 'string' ? stream.match(VARIANT_PATTERN) : null;
  return match ? { base: match[1], tier: match[2] } : null;
}

function variantName(base, tier) {
  return `${base}-q${tier}`;
}

/**
 * 观众人数：原流的观看连接要扣掉主播自己和每路转码的拉流，
 * 再加上各转码流的观众。
 */
/** internal：服务端录制等内部拉原流的连接数，不算观众 */
function audienceOf(streams, appName, base, internal = 0) {
  let viewers = 0;
  for (const item of streams) {
    if (item.app !== appName) continue;
    if (item.name === base) {
      const pullers = streams.filter(
        (other) => other.app === appName && parseVariant(other.name)?.base === base,
      ).length;
      viewers += Math.max(0, (item.clients || 1) - 1 - pullers - internal);
    } else if (parseVariant(item.name)?.base === base) {
      viewers += Math.max(0, (item.clients || 1) - 1);
    }
  }
  return viewers;
}

module.exports = {
  HEIGHTS,
  FRAME_RATES,
  X264_PRESETS,
  DEFAULT_TIERS,
  normalizeTranscodeSettings,
  parseVariant,
  variantName,
  audienceOf,
};
