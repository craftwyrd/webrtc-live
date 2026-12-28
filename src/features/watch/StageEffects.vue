<script setup>
import { useWatchContext } from './context'
import { DANMU_LANES } from './useDanmu'

/** 盖在画面上的弹幕与比心动画，数据来自 usePlayerControls */
defineProps({
  danmu: { type: Array, required: true },
  hearts: { type: Array, required: true },
})

defineEmits(['danmuEnd', 'heartEnd'])

const { room } = useWatchContext()

function reportStart(element, item) {
  element.getAnimations()[0]?.ready.then(
    ({ startTime }) => item.started(startTime),
    () => {}, // 起步前就被清空了
  )
}
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden [container-type:inline-size]" aria-hidden="true">
    <!-- 弹幕 -->
    <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <span
        v-for="item in danmu"
        :key="item.key"
        :class="['danmu', item.message.authorId === room.viewerProfile.id && 'danmu-mine']"
        :style="{ top: `${4 + (item.lane * 80) / DANMU_LANES}%`, '--duration': `${item.duration}ms` }"
        @animationstart="reportStart($event.target, item)"
        @animationend="$emit('danmuEnd', item.key)"
      >
        {{ item.text }}
      </span>
    </div>

    <!-- 比心 -->
    <div class="pointer-events-none absolute inset-0" aria-hidden="true">
      <svg
        v-for="heart in hearts"
        :key="heart.id"
        class="float-heart"
        :style="{ '--dx': heart.dx }"
        viewBox="0 0 24 24"
        @animationend="$emit('heartEnd', heart.id)"
      >
        <path
          fill="#FF95BF"
          stroke="#fff"
          stroke-width="1.5"
          d="M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.7 3.8 4.2 7.3C19.5 16.4 12 21 12 21z"
        />
      </svg>
    </div>
  </div>
</template>

<style scoped>
.danmu {
  position: absolute;
  left: 100%;
  white-space: nowrap;
  color: #fff;
  font-size: clamp(14px, 2.4cqw, 22px);
  font-weight: 700;
  text-shadow:
    0 1px 3px rgb(80 20 50 / 0.9),
    0 0 8px rgb(80 20 50 / 0.5);
  animation: danmu-fly var(--duration) linear forwards;
  will-change: transform;
}

.danmu-mine {
  padding: 0 12px;
  border: 2px solid var(--color-pink-300);
  border-radius: 9999px;
  background: rgb(255 255 255 / 0.12);
}

@keyframes danmu-fly {
  to {
    transform: translateX(calc(-100cqw - 100%));
  }
}

/* 减少动态效果时不飞行，居中停留几秒后消失。全局样式会把动画时长压到接近 0，这里要盖过它 */
@media (prefers-reduced-motion: reduce) {
  .danmu {
    left: 50%;
    max-width: 92%;
    overflow: hidden;
    text-overflow: ellipsis;
    transform: translateX(-50%);
    animation: danmu-hold var(--duration) linear forwards !important;
  }
}

@keyframes danmu-hold {
  to {
    opacity: 1;
  }
}

.float-heart {
  position: absolute;
  right: 70px;
  bottom: 80px;
  width: 30px;
  animation: heart-rise 1.8s ease-out forwards;
  filter: drop-shadow(0 2px 3px rgb(0 0 0 / 0.2));
}

@keyframes heart-rise {
  0% {
    transform: translate(0, 0) scale(0.6);
    opacity: 0;
  }
  15% {
    opacity: 1;
  }
  100% {
    transform: translate(var(--dx), -260px) scale(1.25);
    opacity: 0;
  }
}
</style>
