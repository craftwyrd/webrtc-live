import { readonly, ref } from 'vue'

const DEFAULT_DURATION = 2600
const toasts = ref([])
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

export function useToast() {
  return { toasts: readonly(toasts), toast, dismiss }
}
