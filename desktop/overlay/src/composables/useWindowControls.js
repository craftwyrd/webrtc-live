import { watch } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { register, unregister } from '@tauri-apps/plugin-global-shortcut'
import { settings } from './useSettings'

export const LOCK_SHORTCUT = 'CommandOrControl+Shift+F10'

/** 浮窗本身的行为：置顶、锁定（禁止拖动和缩放）、锁定时鼠标穿透、全局快捷键、托盘菜单 */
export function useWindowControls() {
  const appWindow = getCurrentWindow()

  async function applyLock() {
    await appWindow.setResizable(!settings.locked).catch(() => {})
    await appWindow.setIgnoreCursorEvents(settings.locked && settings.clickThrough).catch(() => {})
  }

  function toggleLock() {
    settings.locked = !settings.locked
  }

  function startDrag(event) {
    if (settings.locked || event.button !== 0) return
    if (event.target.closest('button, input, a, [data-no-drag]')) return
    appWindow.startDragging().catch(() => {})
  }

  function startResize() {
    if (!settings.locked) appWindow.startResizeDragging('SouthEast').catch(() => {})
  }

  function hide() {
    appWindow.hide().catch(() => {})
  }

  async function install() {
    watch(
      () => settings.alwaysOnTop,
      (value) => appWindow.setAlwaysOnTop(value).catch(() => {}),
      { immediate: true },
    )
    watch(() => [settings.locked, settings.clickThrough], applyLock, { immediate: true })
    await listen('tray-toggle-lock', toggleLock)
    // 开发时热重载会重复注册，先注销
    await unregister(LOCK_SHORTCUT).catch(() => {})
    await register(LOCK_SHORTCUT, (event) => {
      if (event.state === 'Pressed') toggleLock()
    }).catch(() => {})
  }

  return { install, toggleLock, startDrag, startResize, hide }
}
