<script setup>
import { computed } from 'vue'

const props = defineProps({ connection: { type: Object, required: true }, endpoint: { type: String, default: '' }, signalingUrl: { type: String, default: '' }, active: Boolean, idleLabel: { type: String, default: '尚未连接' } })
const summary = computed(() => props.active && props.connection.transport
  ? [props.connection.addressFamily, props.connection.transport, props.connection.relay ? '中继' : '直连'].filter(Boolean).join(' · ')
  : props.active ? '等待连接确认' : props.idleLabel)
const signalingOrigin = computed(() => {
  try { return new URL(props.signalingUrl || '/', window.location.href).origin }
  catch { return '地址无效' }
})
</script>

<template>
  <details class="connection-details">
    <summary>连接线路 <span>{{ summary }}</span></summary>
    <dl><div><dt>信令入口</dt><dd>{{ signalingOrigin }}</dd></div><div><dt>选择的媒体地址</dt><dd>{{ endpoint || '等待获取' }}</dd></div><div><dt>实际连接地址</dt><dd>{{ active ? connection.remoteEndpoint || '浏览器尚未提供' : idleLabel }}</dd></div><div><dt>网络往返时间</dt><dd>{{ active ? connection.rtt : '—' }}</dd></div></dl>
    <p>实际连接以浏览器协商结果为准。切换媒体线路不会改变房间，也不会自动切换聊天或语音房。</p>
  </details>
</template>

<style scoped>
.connection-details { margin: 12px 16px; border: 1px solid #d9c8ce; border-radius: 9px; background: #ffffff; color: #644552; font-size: 12px; }
summary { cursor: pointer; padding: 12px 14px; }
summary span { float: right; color: #816774; }
dl { margin: 0 14px; }
dl > div { display: flex; flex-wrap: wrap; gap: 8px 18px; justify-content: space-between; border-top: 1px solid #eee4e8; padding: 9px 0; }
dt { color: #846d78; }
dd { margin: 0; overflow-wrap: anywhere; }
p { margin: 8px 14px 14px; font-size: 11px; line-height: 1.7; color: #846d78; }
</style>
