<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { recordingPlaylistUrl } from '@/api/admin'
import { formatDateTime } from '@/lib/format'
import UiDialog from '@/components/ui/UiDialog.vue'

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  /** 开播记录：{ id, roomId, user, startedAt, live } */
  broadcast: { type: Object, default: null },
})

const video = ref(null)
const error = ref('')
let hls = null

watch(open, async (isOpen) => {
  if (isOpen) {
    await nextTick()
    await load()
  } else {
    destroy()
  }
})

onBeforeUnmount(destroy)

async function load() {
  destroy()
  error.value = ''
  const element = video.value
  if (!element || !props.broadcast) return
  const url = recordingPlaylistUrl(props.broadcast.id)
  // 优先用 hls.js（按需加载）：新版 Chrome 也自带 HLS，但会把录制中的列表当纯直播，
  // 没有进度条、拖不动；只有不支持 MSE 的浏览器（iPhone Safari）才用原生播放
  const { default: Hls } = await import('hls.js')
  // 加载期间对话框被关掉了
  if (!open.value || video.value !== element) return
  if (!Hls.isSupported()) {
    if (element.canPlayType('application/vnd.apple.mpegurl')) element.src = url
    else error.value = '当前浏览器不支持 HLS 回放，请换用新版 Chrome、Edge 或 Safari'
    return
  }
  // 录制中的录像从头播放，而不是跳到最新位置
  hls = new Hls({ startPosition: 0 })
  hls.on(Hls.Events.ERROR, (event, data) => {
    if (!data.fatal) return
    error.value = data.response?.code === 404 ? '录像不存在或已被清理' : `回放出错（${data.details}），可以关闭后重试`
    destroy()
  })
  hls.loadSource(url)
  hls.attachMedia(element)
}

function destroy() {
  hls?.destroy()
  hls = null
  if (video.value) {
    video.value.removeAttribute('src')
    video.value.load()
  }
}
</script>

<template>
  <UiDialog
    v-model:open="open"
    :title="broadcast ? `回放 · ${broadcast.roomId}` : '回放'"
    :description="
      broadcast
        ? `${broadcast.user?.username || '未知主播'} · ${formatDateTime(broadcast.startedAt, '')} 开播${broadcast.live ? ' · 直播中，录像还在增加' : ''}`
        : ''
    "
    size="lg"
  >
    <div class="overflow-hidden rounded-3xl bg-[#2e1e2a]">
      <video ref="video" class="aspect-video w-full" controls playsinline />
    </div>
    <p v-if="error" class="mt-3 rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
  </UiDialog>
</template>
