import { readonly, ref, shallowRef } from 'vue'

const DEFAULT_DURATION = 2600
const toasts = ref([])
const container = shallowRef(null)
let nextId = 1

/**
 * @param {string} message
 * @param {{ tone?: 'info' | 'success' | 'error', duration?: number }} [options]
 */
function show(message, options = {}) {
  const id = nextId++
  toasts.value = [...toasts.value.slice(-2), { id, message, tone: options.tone || 'info' }]
  window.setTimeout(() => dismiss(id), options.duration ?? DEFAULT_DURATION)
  return id
}

function dismiss(id) {
  toasts.value = toasts.value.filter((toast) => toast.id !== id)
}

const toast = Object.assign(show, {
  success: (message, options) => show(message, { ...options, tone: 'success' }),
  error: (message, options) => show(message, { ...options, tone: 'error', duration: options?.duration ?? 4200 }),
})

/**
 * 把提示条放进指定的元素，例如旋转过的画面；传 null 还原。没有指定时会自动跟随全屏元素
 * @param {HTMLElement | null} element
 */
export function setToastContainer(element) {
  container.value = element
}

export function useToast() {
  return { toasts: readonly(toasts), container, toast, dismiss }
}
