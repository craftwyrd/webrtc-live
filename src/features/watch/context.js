import { inject, provide } from 'vue'

const WATCH_CONTEXT = Symbol('watch-context')

/**
 * 观看页各组件共享的状态：
 *   room      useWatchRoom()
 *   player    useWhepPlayer()
 *   playback  usePlayback()
 *   voice     useLiveKitVoice()
 */
export function provideWatchContext(context) {
  provide(WATCH_CONTEXT, context)
}

export function useWatchContext() {
  const context = inject(WATCH_CONTEXT)
  if (!context) throw new Error('useWatchContext() 只能在观看页内使用')
  return context
}
