<script setup>
defineProps({
  /** 正在直播的房间数；null 表示状态未知 */
  liveCount: { type: Number, default: null },
})
</script>

<template>
  <div class="relative w-[220px] flex-none max-sm:w-[92px] animate-float [animation-duration:5s]">
    <svg viewBox="0 0 220 190" class="w-full" aria-hidden="true">
      <path d="M48 70 L58 18 L96 50 Z" fill="#FFE6F0" stroke="#FFB5D2" stroke-width="4" stroke-linejoin="round" />
      <path d="M172 70 L162 18 L124 50 Z" fill="#FFE6F0" stroke="#FFB5D2" stroke-width="4" stroke-linejoin="round" />
      <path d="M60 52 L64 32 L80 46 Z" fill="#FFB5D2" />
      <path d="M160 52 L156 32 L140 46 Z" fill="#FFB5D2" />
      <ellipse cx="110" cy="100" rx="76" ry="64" fill="#fff" stroke="#FFB5D2" stroke-width="4" />
      <path d="M150 42c6-8 20-10 22 0s-12 12-22 0z" fill="#FF95BF" />
      <path d="M150 42c-4-10 6-20 14-14s-6 14-14 14z" fill="#FF95BF" />
      <circle cx="152" cy="42" r="5" fill="#F57AAE" />
      <ellipse cx="82" cy="98" rx="7" ry="9" fill="#6B3A55" />
      <ellipse cx="138" cy="98" rx="7" ry="9" fill="#6B3A55" />
      <circle cx="85" cy="94" r="2.6" fill="#fff" />
      <circle cx="141" cy="94" r="2.6" fill="#fff" />
      <ellipse cx="68" cy="118" rx="12" ry="7" fill="#FFC2DB" opacity=".8" />
      <ellipse cx="152" cy="118" rx="12" ry="7" fill="#FFC2DB" opacity=".8" />
      <path d="M100 114 q5 6 10 0 q5 6 10 0" fill="none" stroke="#6B3A55" stroke-width="3" stroke-linecap="round" />
    </svg>
    <div
      class="absolute max-sm:hidden -bottom-1.5 left-1/2 -translate-x-1/2 -rotate-[4deg] rounded-[18px] border-2 border-pink-200 bg-white px-[18px] py-2.5 text-center whitespace-nowrap shadow-soft"
      role="status"
    >
      <template v-if="liveCount === null">
        <span class="text-[13px] font-bold text-muted">直播状态获取中…</span>
      </template>
      <template v-else-if="liveCount > 0">
        <strong class="font-display text-[30px] leading-none text-pink-ink">{{ liveCount }}</strong>
        <span class="ml-1 text-[13px] font-bold text-muted">间正在直播哦</span>
      </template>
      <span v-else class="text-[13px] font-bold text-muted">大家都在休息呢 (˘ω˘)zzZ</span>
    </div>
  </div>
</template>
