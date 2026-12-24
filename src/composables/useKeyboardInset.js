import { onScopeDispose, ref } from 'vue'

/** 软键盘遮住页面底部的高度（px）。多数手机浏览器弹出键盘时不会缩小页面，需要自己把输入栏顶上去 */
export function useKeyboardInset() {
  const inset = ref(0)
  const viewport = window.visualViewport
  if (!viewport) return inset

  function update() {
    // 双指放大也会改变可视区域，不能当成键盘
    if (viewport.scale > 1.01) return
    inset.value = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
  }

  update()
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  onScopeDispose(() => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
  })
  return inset
}
