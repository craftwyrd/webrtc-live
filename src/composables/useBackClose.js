import { nextTick, onScopeDispose, toValue, watch } from 'vue'
import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import { useMediaQuery } from './useMediaQuery'

/*
 * 手机上按返回键时先关掉最上面一层（面板、弹窗、横屏、图片预览），而不是离开页面。
 * 每打开一层就压入一条地址相同的历史记录，用按钮关掉时再退回来。所有层共用下面这份记录，
 * 由 sync() 统一让历史记录跟上，连续开关、关掉一层马上打开另一层都不会堆积
 */

/** 打开着的层，后打开的在后面 */
const layers = []
/** 正在等 history.go() 生效。它是异步的，生效前再改历史记录会改错位置 */
let moving = null
let finishMoving = null
let timer = null
/** 正在打开另一个页面。这时退历史记录会把这次跳转取消，等它有了结果再对 */
let navigating = false
/** 正在显示的页面是第几条记录，用路由的编号，页面上的各层和它相同。对不上说明页面没打开或正在退回来，不能动历史记录 */
let page = null

/** 当前这条历史记录是页面上面的第几层，0 是页面自己 */
function currentDepth() {
  const layer = window.history.state?.layer
  // router.replace 会把标记一起带到新地址，地址对不上的不算
  return layer?.url === window.location.href ? layer.depth : 0
}

function sync() {
  window.clearTimeout(timer)
  timer = null
  if (moving || navigating || window.history.state?.position !== page) return
  const depth = currentDepth()
  for (let next = depth + 1; next <= layers.length; next++) {
    window.history.pushState({ ...window.history.state, layer: { depth: next, url: window.location.href } }, '')
  }
  if (depth > layers.length) {
    moving = new Promise((resolve) => (finishMoving = resolve))
    window.history.go(layers.length - depth)
  }
}

/** 关掉一层再打开另一层时，等两步都做完再对一次 */
function scheduleSync() {
  timer ??= window.setTimeout(sync)
}

function handlePopState() {
  if (moving) {
    moving = null
    finishMoving()
  } else {
    for (const layer of layers.splice(currentDepth()).reverse()) layer.close()
  }
  // 刷新过的页面、按了前进键，都可能停在已经关掉的那一层上，要退回来
  sync()
}

/** 创建路由后马上调用：查登录的那段时间也算在跳转，要排在其他守卫前面；后退时又要等路由先处理，监听排在它后面 */
export function watchNavigation(router) {
  function finish() {
    navigating = false
    scheduleSync()
  }
  router.beforeEach(() => {
    navigating = true
  })
  router.afterEach((_to, _from, failure) => {
    if (!failure) page = window.history.state.position
    // 被另一次跳转取代的不算完，要等后面那一次
    if (!isNavigationFailure(failure, NavigationFailureType.cancelled)) finish()
  })
  router.onError(finish)
  window.addEventListener('popstate', handlePopState)
}

/**
 * @param {import('vue').MaybeRefOrGetter<boolean>} isOpen 这一层是否打开
 * @param {() => void} close 按返回键时调用。这时历史记录已经退掉了，必须真的关掉（正在保存也一样），
 *   留着不关的话，下一次返回就会离开页面
 * @param {{ desktop?: boolean }} [options] desktop：电脑上也生效，默认只管触屏设备
 */
export function useBackClose(isOpen, close, { desktop = false } = {}) {
  const touch = useMediaQuery('(pointer: coarse)')
  const layer = { close }

  function remove() {
    const index = layers.indexOf(layer)
    if (index >= 0) layers.splice(index, 1)
    scheduleSync()
  }

  watch(
    () => (desktop || touch.value) && toValue(isOpen),
    (open) => {
      if (!open) return remove()
      layers.push(layer)
      scheduleSync()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(remove)
}

/** 关掉弹层后要接着跳转时先等它，否则退历史记录时会把这次跳转也退掉 */
export async function backCloseSettled() {
  await nextTick()
  sync()
  while (moving) await moving
}
