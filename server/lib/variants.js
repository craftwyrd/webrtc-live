'use strict';

// 转码画质档位：原画直接转发，其余档位由服务端 FFmpeg 按需转码，
// 转码结果以 `<原流名>-q<档位>` 的流名推回 SRS（例如 alice-q720p30）。
// 用户名只含小写字母、数字和下划线，不会与这个后缀冲突。

const VARIANT_PATTERN = /^(.+)-q((?:1080|720|480)p(?:30|60))$/;
const TIER_PATTERN = /^(1080|720|480)p(30|60)$/;

/** 固定的 6 个档位与默认码率（kbps）：低档位同时降分辨率与帧率，比只降码率更清晰 */
const TIERS = Object.freeze(
  [
    ['1080p60', 8000],
    ['1080p30', 5000],
    ['720p60', 4500],
    ['720p30', 3000],
    ['480p60', 2000],
    ['480p30', 1200],
  ].map(([id, bitrate]) => {
    const [, height, fps] = id.match(TIER_PATTERN);
    return Object.freeze({ id, height: Number(height), fps: Number(fps), bitrate });
  }),
);
const MIN_BITRATE = 200;
const MAX_BITRATE = 50000;

/**
 * 管理员保存的画质设置：{ enabled, tiers: [{ id, enabled, bitrate }] }。
 * strict 为 true 时校验失败抛错（用于接口输入），否则回退默认值（用于读取已保存的数据）。
 */
function normalizeTranscodeSettings(input, strict = false) {
  const invalid = (message) => {
    if (strict) throw Object.assign(new Error(message), { status: 400 });
  };
  const source = input && typeof input === 'object' ? input : {};
  if (strict && typeof source.enabled !== 'boolean') invalid('请指定是否开放画质选择');
  const saved = new Map(Array.isArray(source.tiers) ? source.tiers.map((tier) => [tier?.id, tier]) : []);
  if (strict && (!Array.isArray(source.tiers) || [...saved.keys()].some((id) => !TIER_PATTERN.test(id || ''))))
    invalid('画质档位无效');
  return {
    enabled: source.enabled === true,
    tiers: TIERS.map((tier) => {
      const entry = saved.get(tier.id);
      let bitrate = tier.bitrate;
      if (entry?.bitrate !== undefined) {
        if (Number.isInteger(entry.bitrate) && entry.bitrate >= MIN_BITRATE && entry.bitrate <= MAX_BITRATE)
          bitrate = entry.bitrate;
        else invalid(`${tier.id} 的码率需为 ${MIN_BITRATE}–${MAX_BITRATE} kbps 的整数`);
      }
      return { ...tier, bitrate, enabled: entry ? entry.enabled !== false : true };
    }),
  };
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
function audienceOf(streams, appName, base) {
  let viewers = 0;
  for (const item of streams) {
    if (item.app !== appName) continue;
    if (item.name === base) {
      const pullers = streams.filter(
        (other) => other.app === appName && parseVariant(other.name)?.base === base,
      ).length;
      viewers += Math.max(0, (item.clients || 1) - 1 - pullers);
    } else if (parseVariant(item.name)?.base === base) {
      viewers += Math.max(0, (item.clients || 1) - 1);
    }
  }
  return viewers;
}

module.exports = { TIERS, normalizeTranscodeSettings, parseVariant, variantName, audienceOf };
