// 小动效：在 (x, y) 处撒出星星 / 爱心
// 用普通脚本而非 ES module：双击用 file:// 打开时浏览器会拦截 module 跨文件导入
const SHAPES = {
  star: '<svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="M12 2l2.6 6.3L21 9.2l-5 4.4 1.5 6.6L12 16.9 6.5 20.2 8 13.6 3 9.2l6.4-.9z"/></svg>',
  heart: '<svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.2C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.2 1.8-2 3.3-3.2 5.4-3.2 3.6 0 5.7 3.8 4.2 7.3C19.5 16.4 12 21 12 21z"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="M12 2c.6 4.6 2.4 7.4 10 10-7.6 2.6-9.4 5.4-10 10-.6-4.6-2.4-7.4-10-10 7.6-2.6 9.4-5.4 10-10z"/></svg>',
}
const COLORS = ['#FF8FBA', '#C93372', '#B79CFF', '#FFC94D', '#FF9F7A']

function burst(x, y, { count = 14, kinds = ['star', 'heart', 'sparkle'], spread = 120, up = 0 } = {}) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span')
    const size = 10 + Math.random() * 14
    const angle = Math.random() * Math.PI * 2
    const dist = spread * (0.5 + Math.random() * 0.6)
    el.className = 'burst'
    el.innerHTML = SHAPES[kinds[i % kinds.length]]
    Object.assign(el.style, {
      left: `${x - size / 2}px`,
      top: `${y - size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      color: COLORS[i % COLORS.length],
    })
    el.style.setProperty('--dx', `${Math.cos(angle) * dist}px`)
    el.style.setProperty('--dy', `${Math.sin(angle) * dist - up}px`)
    el.style.setProperty('--rot', `${(Math.random() - 0.5) * 360}deg`)
    document.body.appendChild(el)
    el.addEventListener('animationend', () => el.remove())
  }
}

function burstFrom(element, options) {
  const r = element.getBoundingClientRect()
  burst(r.left + r.width / 2, r.top + r.height / 2, options)
}

// 背景里缓缓飘落的樱花瓣
const PETAL = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="M12 22c-4.5-2.5-8-6.3-8-11A6 6 0 0 1 12 5.5 6 6 0 0 1 20 11c0 4.7-3.5 8.5-8 11zM12 5.5 10.6 2h2.8z"/></svg>'
function petals(count = 12) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const tints = ['#FFC2DB', '#FFB5D2', '#FFD6E7', '#F6C9FF']
  for (let i = 0; i < count; i++) {
    const p = document.createElement('span')
    const size = 10 + Math.random() * 10
    p.className = 'petal'
    p.innerHTML = PETAL
    Object.assign(p.style, {
      left: `${Math.random() * 100}vw`,
      width: `${size}px`,
      height: `${size}px`,
      color: tints[i % tints.length],
      animationDuration: `${12 + Math.random() * 10}s`,
      animationDelay: `${-Math.random() * 20}s`,
    })
    p.style.setProperty('--sway', `${(Math.random() - 0.5) * 240}px`)
    p.style.setProperty('--spin', `${(Math.random() - 0.5) * 720}deg`)
    document.body.appendChild(p)
  }
}
document.addEventListener('DOMContentLoaded', () => petals())
