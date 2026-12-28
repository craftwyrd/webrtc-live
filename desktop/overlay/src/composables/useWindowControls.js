import { reactive, watch } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { register, unregister } from '@tauri-apps/plugin-global-shortcut'
import { settings } from './useSettings'

/** 浮窗本身的行为：置顶、锁定（禁止拖动和缩放）、锁定时鼠标穿透、全局快捷键、托盘菜单 */
export function useWindowControls({ onMicrophone }) {
  const appWindow = getCurrentWindow()
  /** 全局快捷键；taken 表示被其他软件占用，按了没有反应 */
  const shortcuts = reactive({
    lock: { label: '锁定 / 解锁浮窗', keys: 'Ctrl+Shift+F10', taken: false },
    microphone: { label: '开关麦克风', keys: 'Ctrl+Shift+F9', taken: false },
  })
  const actions = { lock: toggleLock, microphone: onMicrophone }

  /** 返回是否可用；两个快捷键分开注册，一个被占用不影响另一个 */
  async function registerShortcut(id) {
    const shortcut = shortcuts[id]
    // 开发时热重载会重复注册，先注销
    await unregister(shortcut.keys).catch(() => {})
    try {
      await register(shortcut.keys, (event) => {
        if (event.state === 'Pressed') actions[id]()
      })
      shortcut.taken = false
    } catch {
      shortcut.taken = true
    }
    return !shortcut.taken
  }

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

  /** 藏到托盘时为 false */
  function isVisible() {
    return appWindow.isVisible().catch(() => true)
  }

  async function install() {
    watch(
      () => settings.alwaysOnTop,
      (value) => appWindow.setAlwaysOnTop(value).catch(() => {}),
      { immediate: true },
    )
    watch(() => [settings.locked, settings.clickThrough], applyLock, { immediate: true })
    await listen('tray-toggle-lock', toggleLock)
    await Promise.all(Object.keys(shortcuts).map(registerShortcut))
  }

  return { shortcuts, install, registerShortcut, toggleLock, startDrag, startResize, hide, isVisible }
}
