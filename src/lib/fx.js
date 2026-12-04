// 装饰性小动效：撒星星 / 爱心。系统开启"减少动态效果"时不播放

const SHAPES = {
  star: 'M12 2l2.6 6.3L21 9.2l-5 4.4 1.5 6.6L12 16.9 6.5 20.2 8 13.6 3 9.2l6.4-.9z',
  heart:
    'M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.7 3.8 4.2 7.3C19.5 16.4 12 21 12 21z',
  sparkle: 'M12 2c.6 4.6 2.4 7.4 10 10-7.6 2.6-9.4 5.4-10 10-.6-4.6-2.4-7.4-10-10 7.6-2.6 9.4-5.4 10-10z',
}
const COLORS = ['#FF8FBA', '#C93372', '#B79CFF', '#FFC94D', '#FF9F7A']

export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function shape(kind) {
  return `<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path fill="currentColor" d="${SHAPES[kind]}"/></svg>`
}

/**
 * 在视口坐标 (x, y) 处撒出小图形
 * @param {{ count?: number, kinds?: string[], spread?: number, up?: number }} [options]
 */
export function burst(x, y, { count = 14, kinds = ['star', 'heart', 'sparkle'], spread = 120, up = 0 } = {}) {
  if (prefersReducedMotion()) return
  for (let index = 0; index < count; index++) {
    const element = document.createElement('span')
    const size = 10 + Math.random() * 14
    const angle = Math.random() * Math.PI * 2
    const distance = spread * (0.5 + Math.random() * 0.6)
    element.className = 'fx-burst'
    element.innerHTML = shape(kinds[index % kinds.length])
    Object.assign(element.style, {
      left: `${x - size / 2}px`,
      top: `${y - size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      color: COLORS[index % COLORS.length],
    })
    element.style.setProperty('--dx', `${Math.cos(angle) * distance}px`)
    element.style.setProperty('--dy', `${Math.sin(angle) * distance - up}px`)
    element.style.setProperty('--rot', `${(Math.random() - 0.5) * 360}deg`)
    element.addEventListener('animationend', () => element.remove())
    document.body.appendChild(element)
  }
}

/** 从元素中心撒出 */
export function burstFrom(element, options) {
  if (!element) return
  const rect = element.getBoundingClientRect()
  burst(rect.left + rect.width / 2, rect.top + rect.height / 2, options)
}
