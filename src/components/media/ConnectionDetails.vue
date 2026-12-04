<script setup>
import { computed } from 'vue'

const props = defineProps({
  /** readConnectionStats() 的结果 */
  connection: { type: Object, required: true },
  /** 选择的媒体地址（eip） */
  endpoint: { type: String, default: '' },
  /** WHEP / WHIP 信令地址 */
  signalingUrl: { type: String, default: '' },
  active: { type: Boolean, default: false },
})

const route = computed(() => {
  if (!props.active) return '尚未连接'
  if (!props.connection.transport) return '等待连接确认'
  return [props.connection.addressFamily, props.connection.transport, props.connection.relay ? '中继' : '直连']
    .filter(Boolean)
    .join(' · ')
})

const signalingOrigin = computed(() => {
  try {
    return new URL(props.signalingUrl || '/', window.location.href).origin
  } catch {
    return '地址无效'
  }
})

const rows = computed(() => [
  { label: '连接方式', value: route.value },
  { label: '信令入口', value: signalingOrigin.value },
  { label: '选择的媒体地址', value: props.endpoint || '等待获取' },
  { label: '实际连接地址', value: props.active ? props.connection.remoteEndpoint || '浏览器尚未提供' : '—' },
])
</script>

<template>
  <dl class="grid gap-0 text-xs">
    <div
      v-for="row in rows"
      :key="row.label"
      class="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t-2 border-dashed border-line py-2 first:border-t-0"
    >
      <dt class="text-muted">{{ row.label }}</dt>
      <dd class="font-mono break-all text-ink">{{ row.value }}</dd>
    </div>
  </dl>
</template>
