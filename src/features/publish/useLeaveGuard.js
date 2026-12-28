import { onBeforeUnmount, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useAuth } from '@/composables/useAuth'

const APP_LINK_GRACE = 500

/**
 * 直播中离开开播页会断播：站内跳转先弹窗确认，刷新和关闭标签页由浏览器确认
 * @param {import('vue').Ref<boolean>} onAir
 * @param {() => void} stop 结束直播
 */
export function useLeaveGuard(onAir, stop) {
  const { user } = useAuth()
  const leaveOpen = ref(false)
  /** 等待主播选择的那次跳转 */
  let settle = null
  let launchingApp = false

  function answer(leave) {
    settle?.(leave)
    settle = null
  }

  onBeforeRouteLeave(() => {
    // 登录已经失效时留下也播不下去，不用再问
    if (!onAir.value || !user.value) return true
    // 弹窗开着时又按了后退，当作关掉弹窗；两次后退都撤回，地址才能和页面对上
    if (leaveOpen.value) {
      leaveOpen.value = false
      return false
    }
    leaveOpen.value = true
    return new Promise((resolve) => {
      settle = resolve
    })
  })

  // 弹窗开着时又按前进回到了这里，刚才的后退已经作废。这里不能答 false，路由会再撤回一次，下次后退就不问了
  onBeforeRouteUpdate(() => {
    if (!leaveOpen.value) return
    answer(true)
    leaveOpen.value = false
  })

  // 没有确认就关掉弹窗，算作留下
  watch(leaveOpen, (open) => {
    if (!open) answer(false)
  })

  function confirmLeave() {
    // 先停播，之后的跳转和刷新就不会再问一遍
    stop()
    answer(true)
  }

  function holdUnload(event) {
    if (launchingApp) return
    event.preventDefault()
    // 旧版 Chromium 内核只认 returnValue
    event.returnValue = true
  }

  /** 点“打开弹幕助手”这类唤起本机程序的链接，也会触发 beforeunload，但页面并不会离开 */
  function allowAppLink(event) {
    const link = event.target.closest?.('a[href]')
    if (!link || /^https?:$/.test(link.protocol)) return
    launchingApp = true
    window.setTimeout(() => (launchingApp = false), APP_LINK_GRACE)
  }

  function setUnloadGuard(active) {
    const method = active ? 'addEventListener' : 'removeEventListener'
    window[method]('beforeunload', holdUnload)
    document[method]('click', allowAppLink, true)
  }

  watch(onAir, (active) => {
    setUnloadGuard(active)
    if (active) return
    // 弹窗开着时直播自己结束了，没什么可问的，接着离开
    answer(true)
    leaveOpen.value = false
  })
  onBeforeUnmount(() => setUnloadGuard(false))

  return { leaveOpen, confirmLeave }
}
