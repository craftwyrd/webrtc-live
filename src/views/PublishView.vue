<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Camera, CircleStop, LocateFixed, MonitorUp, Radio, RefreshCw, Send, Settings2 } from '@lucide/vue'
import { useNatMap } from '../composables/useNatMap'
import { useWhipPublisher } from '../composables/useWhipPublisher'
import PublishAccess from '../components/PublishAccess.vue'
import { authRequest, useAuth } from '../composables/useAuth'
import { useAppConfig } from '../composables/useAppConfig'
import ConnectionDetails from '../components/ConnectionDetails.vue'

const preview = ref(null)
const actionError = ref('')
const eip = ref('')
const codec = ref('')
const auth = useAuth()
const isAdmin = computed(() => auth.user?.role === 'admin')
const sourceUrl = ref('/rtc/v1/whip/')
const publishLine = ref('default')
const starting = ref(false)
let disposed = false
const config = useAppConfig()
const settings = reactive({
  source: 'screen',
  app: 'live',
  stream: auth.user?.username || '',
  width: 1920,
  height: 1080,
  fps: 60,
  bitrate: 5000,
  systemAudio: true,
  microphone: false,
  cameraId: '',
  microphoneId: '',
})

const natmap = useNatMap()
const publisher = useWhipPublisher()
const grants = ref([])
const grantsLoaded = ref(false)
const controlsLocked = computed(() => starting.value || publisher.active.value)
const permitted = computed(() => isAdmin.value || grants.value.some((grant) => grant.app === settings.app && grant.stream === settings.stream && grant.effectiveStatus === 'approved'))
const validTarget = computed(() => [settings.app, settings.stream].every((value) => /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/.test(value)))
const currentTarget = computed(() => isAdmin.value && validTarget.value ? {
  id: `admin:${settings.app}/${settings.stream}`,
  app: settings.app,
  stream: settings.stream,
  roomId: `${settings.app}/${settings.stream}`,
  status: 'approved',
  effectiveStatus: 'approved',
  mode: 'permanent',
} : null)
const selectedRoomId = computed(() => {
  const url = parseSourceUrl()
  return url?.origin === window.location.origin && /^\/rtc\/v1\/whip\/?$/.test(url.pathname) ? `${settings.app}/${settings.stream}` : ''
})
const statusTone = computed(() => publisher.state.value === 'error' ? 'danger' : publisher.state.value === 'connected' ? 'success' : 'neutral')
const hasValidEip = computed(() => natmap.isValidEip(eip.value))
const startBlockedReason = computed(() => {
  if (!validTarget.value) return '应用名和流名称需为 1–64 位字母、数字、点、下划线或连字符，且不能以点开头。'
  if (!isAdmin.value && !grantsLoaded.value) return '正在读取直播间权限，请查看上方权限状态。'
  if (!permitted.value) {
    if (grants.value.some((grant) => grant.effectiveStatus === 'approved')) return '当前地址不是已授权的直播间，请在上方点击“恢复推流地址”。'
    if (grants.value.some((grant) => grant.effectiveStatus === 'pending')) return '直播间申请正在审核，通过后即可开播。'
    return grants.value.length ? '直播间授权已失效，请在上方重新申请。' : '请先申请直播间，管理员审批后即可开播。'
  }
  const url = parseSourceUrl()
  if (!url || url.origin !== window.location.origin || !/^\/rtc\/v1\/whip\/?$/.test(url.pathname)) return '请使用本站的 WHIP 推流地址，或在上方点击“恢复推流地址”。'
  if (!hasValidEip.value) return natmap.loading.value ? '正在获取媒体地址…' : '媒体地址无效，请刷新媒体端点或选择其他线路。'
  return ''
})
const canStart = computed(() => !controlsLocked.value && !startBlockedReason.value)

function selectGrant(grant) {
  if (publisher.active.value || starting.value) return
  settings.app = grant.app
  settings.stream = grant.stream
  updateSourceUrl()
}

function updateGrants(value) {
  const hadApprovedRoom = grants.value.some((grant) => grant.effectiveStatus === 'approved')
  grants.value = value
  grantsLoaded.value = true
  if (publisher.active.value && !permitted.value) {
    publisher.stop()
    actionError.value = '推流授权已失效或被管理员暂停'
  }
  if (!isAdmin.value && !hadApprovedRoom && !permitted.value) {
    const approved = value.find((grant) => grant.effectiveStatus === 'approved')
    if (approved) selectGrant(approved)
  }
}

onMounted(async () => {
  publisher.attachPreview(preview.value)
  await Promise.allSettled([useCurrentMapping(), publisher.enumerateDevices()])
})

onBeforeUnmount(() => { disposed = true })

function selectSource(source) {
  settings.source = source
  updateSourceUrl()
}

watch([() => settings.app, () => settings.stream, eip, codec], updateSourceUrl, { immediate: true })

async function start() {
  if (starting.value || publisher.active.value || disposed) return
  starting.value = true
  actionError.value = ''
  try {
    if (!permitted.value || !validTarget.value) throw new Error(startBlockedReason.value || '当前直播间尚未获得推流权限')
    if (publishLine.value === 'default') await applyCurrentMapping()
    else if (publishLine.value === 'ipv6') eip.value = config.srs.ipv6Eip
    if (disposed) return
    if (!natmap.isValidEip(eip.value)) throw new Error('需要有效的媒体 eip 才能开始推流')
    updateSourceUrl()
    const url = parseSourceUrl()
    if (!url) throw new Error('推流地址格式无效')
    if (url.origin !== window.location.origin || !/^\/rtc\/v1\/whip\/?$/.test(url.pathname)) throw new Error('请使用本站的 WHIP 推流地址')
    if (!url.searchParams.get('app') || !url.searchParams.get('stream')) {
      throw new Error('推流地址需要包含 app 和 stream 参数')
    }
    if (!natmap.isValidEip(url.searchParams.get('eip'))) {
      throw new Error('推流地址必须包含有效的媒体 eip')
    }
    const publishSettings = { ...settings }
    const publishUrl = sourceUrl.value
    const credentials = await authRequest('/api/publish/credentials', { method: 'POST', body: { app: publishSettings.app, stream: publishSettings.stream } })
    if (disposed) return
    await publisher.start(publishUrl, { ...publishSettings, authorizationToken: credentials.token })
  } catch (error) {
    actionError.value = error?.message || String(error)
  } finally {
    starting.value = false
  }
}

async function useCurrentMapping() {
  actionError.value = ''
  try {
    await applyCurrentMapping()
    publishLine.value = 'default'
  } catch (error) {
    actionError.value = error?.message || String(error)
  }
}

async function changePublishLine() {
  actionError.value = ''
  if (publishLine.value === 'ipv6') eip.value = config.srs.ipv6Eip
  else if (publishLine.value === 'default') await useCurrentMapping()
  updateSourceUrl()
}

async function applyCurrentMapping() {
  const mapping = await natmap.refresh()
  eip.value = mapping.eip
  return mapping
}

function parseSourceUrl() {
  try {
    return new URL(sourceUrl.value, window.location.href)
  } catch {
    return null
  }
}

function updateSourceUrl() {
  const url = new URL('/rtc/v1/whip/', window.location.origin)
  setQueryParameter(url, 'app', settings.app)
  setQueryParameter(url, 'stream', settings.stream)
  setQueryParameter(url, 'eip', eip.value)
  setQueryParameter(url, 'codec', codec.value)
  sourceUrl.value = formatSourceUrl(url)
}

function formatSourceUrl(url) {
  let output = `${url.pathname}${url.search}${url.hash}`
  const endpoint = url.searchParams.get('eip')
  if (endpoint) output = output.replace(`eip=${encodeURIComponent(endpoint)}`, `eip=${endpoint}`)
  return output
}

function setQueryParameter(url, name, value) {
  if (value) url.searchParams.set(name, value)
  else url.searchParams.delete(name)
}

async function requestDevices() {
  actionError.value = ''
  try {
    await publisher.requestDeviceLabels()
  } catch (error) {
    actionError.value = error?.message || String(error)
  }
}
</script>

<template>
  <section class="workspace publish-workspace">
    <header class="page-heading">
      <div>
        <p class="eyebrow">WHIP PUBLISHER</p>
        <h1>直播推流</h1>
      </div>
      <div class="mapping-status" :class="{ unavailable: natmap.error.value }">
        <span class="signal-dot" />
        <div>
          <span>已选媒体地址</span>
          <strong>{{ eip || '等待获取' }}</strong>
        </div>
        <button class="icon-button" type="button" title="刷新媒体端点" :disabled="controlsLocked || natmap.loading.value" @click="useCurrentMapping">
          <RefreshCw :size="16" :class="{ spinning: natmap.loading.value }" />
        </button>
      </div>
    </header>

    <PublishAccess :selected-room-id="selectedRoomId" :current-target="currentTarget" :selection-locked="controlsLocked" @select="selectGrant" @grants="updateGrants" />

    <div class="publish-grid">
      <div class="stage-panel">
        <div class="stage-toolbar">
          <div class="status-line" :data-tone="statusTone">
            <span class="status-led" />
            {{ publisher.message.value }}
          </div>
          <span class="stream-label">{{ settings.app }}/{{ settings.stream }}</span>
        </div>

        <div class="video-stage preview-stage">
          <video ref="preview" muted playsinline autoplay />
          <div v-if="!publisher.active.value" class="video-empty">
            <MonitorUp v-if="settings.source === 'screen'" :size="36" stroke-width="1.4" />
            <Camera v-else :size="36" stroke-width="1.4" />
            <span>本地预览</span>
          </div>
          <span v-if="publisher.active.value" class="live-badge"><span /> LIVE</span>
        </div>

        <div class="stats-strip" aria-label="推流统计">
          <div><span>发送码率</span><strong>{{ publisher.stats.bitrate }} kb/s</strong></div>
          <div><span>画面</span><strong>{{ publisher.stats.resolution }}</strong></div>
          <div><span>帧率</span><strong>{{ publisher.stats.fps }} fps</strong></div>
          <div><span>已发送</span><strong>{{ publisher.stats.packetsSent }}</strong></div>
          <div><span>RTT</span><strong>{{ publisher.stats.rtt }}</strong></div>
        </div>
        <ConnectionDetails :connection="publisher.connection" :endpoint="eip" :signaling-url="sourceUrl" :active="publisher.active.value" idle-label="开播后显示实际连接" />
      </div>

      <aside class="control-panel publish-controls">
        <div class="panel-title">
          <div>
            <p class="eyebrow">CONTROL</p>
            <h2>推流设置</h2>
          </div>
          <Settings2 :size="18" />
        </div>

        <div class="segmented-control" aria-label="采集源">
          <button type="button" :class="{ active: settings.source === 'screen' }" :disabled="controlsLocked" @click="selectSource('screen')">
            <MonitorUp :size="17" /> 屏幕
          </button>
          <button type="button" :class="{ active: settings.source === 'camera' }" :disabled="controlsLocked" @click="selectSource('camera')">
            <Camera :size="17" /> 摄像头
          </button>
        </div>

        <label class="field source-url-field">
          <span>推流地址</span>
          <textarea :value="sourceUrl" name="publish-source-url" rows="3" readonly spellcheck="false" @focus="$event.target.select()" />
        </label>

        <label class="field"><span>推流媒体线路</span><select v-model="publishLine" :disabled="controlsLocked" @change="changePublishLine"><option value="default">默认线路（固定地址 / NATMap）</option><option v-if="config.srs.ipv6Eip" value="ipv6">IPv6 直连</option><option value="custom">自定义媒体地址</option></select></label>

        <div v-if="isAdmin" class="field-row">
          <label class="field"><span>应用名</span><input v-model.trim="settings.app" name="publish-app" :disabled="controlsLocked" /></label>
          <label class="field"><span>流名称</span><input v-model.trim="settings.stream" name="publish-stream" :disabled="controlsLocked" /></label>
        </div>
        <p v-if="isAdmin" class="publish-readiness">管理员可直接选择推流目标，无需申请。</p>

        <label class="field eip-field">
          <span>媒体 eip</span>
          <div class="input-with-action">
            <input v-model.trim="eip" name="publish-eip" placeholder="media.example.com:8003" :disabled="controlsLocked" autocomplete="off" required @input="publishLine = 'custom'" />
            <button type="button" title="填入当前媒体端点" :disabled="controlsLocked || natmap.loading.value" @click="useCurrentMapping">
              <LocateFixed :size="16" />
            </button>
          </div>
        </label>

        <label class="field">
          <span>视频编码</span>
          <select v-model="codec" name="publish-codec" :disabled="controlsLocked">
            <option value="">自动协商</option>
            <option value="h264">H.264</option>
            <option value="hevc">HEVC / H.265</option>
          </select>
        </label>

        <div class="endpoint-preview">
          <span>最终请求地址</span>
          <code>{{ sourceUrl }}</code>
        </div>

        <label v-if="settings.source === 'camera'" class="field">
          <span>摄像头</span>
          <select v-model="settings.cameraId" name="camera-device" :disabled="controlsLocked">
            <option value="">系统默认</option>
            <option v-for="device in publisher.devices.cameras" :key="device.id" :value="device.id">{{ device.label }}</option>
          </select>
        </label>

        <div class="field-row field-row-3">
          <label class="field"><span>宽度</span><input v-model.number="settings.width" name="video-width" type="number" min="320" max="3840" step="1" :disabled="controlsLocked" /></label>
          <label class="field"><span>高度</span><input v-model.number="settings.height" name="video-height" type="number" min="240" max="2160" step="1" :disabled="controlsLocked" /></label>
          <label class="field"><span>帧率</span><input v-model.number="settings.fps" name="video-fps" type="number" min="1" max="120" step="1" :disabled="controlsLocked" /></label>
        </div>

        <label class="field bitrate-field">
          <span>视频码率 <strong>{{ settings.bitrate }} kb/s</strong></span>
          <input v-model.number="settings.bitrate" name="video-bitrate" type="range" min="500" max="20000" step="500" :disabled="controlsLocked" />
        </label>

        <div class="toggle-group">
          <label v-if="settings.source === 'screen'" class="toggle-row">
            <span><strong>系统音频</strong><small>共享内容中的声音</small></span>
            <input v-model="settings.systemAudio" name="system-audio" type="checkbox" :disabled="controlsLocked" />
          </label>
          <label class="toggle-row">
            <span><strong>麦克风</strong><small>语音输入</small></span>
            <input v-model="settings.microphone" name="microphone-enabled" type="checkbox" :disabled="controlsLocked" />
          </label>
        </div>

        <label v-if="settings.microphone" class="field">
          <span>麦克风设备</span>
          <select v-model="settings.microphoneId" name="microphone-device" :disabled="controlsLocked">
            <option value="">系统默认</option>
            <option v-for="device in publisher.devices.microphones" :key="device.id" :value="device.id">{{ device.label }}</option>
          </select>
        </label>

        <button v-if="!publisher.devices.cameras.some((device) => device.label && !device.label.startsWith('摄像头'))" class="text-button" type="button" @click="requestDevices">
          <Radio :size="15" /> 读取媒体设备
        </button>

        <p v-if="actionError || natmap.error.value" class="inline-error">{{ actionError || natmap.error.value }}</p>
        <p v-if="!publisher.active.value" id="publish-readiness" class="publish-readiness" role="status">{{ starting ? '正在准备推流…' : startBlockedReason || `已就绪：${settings.app}/${settings.stream}，点击开始推流后建立连接。` }}</p>

        <div class="control-actions">
          <button v-if="!publisher.active.value" class="primary-button publish-button" type="button" :disabled="!canStart" aria-describedby="publish-readiness" @click="start">
            <Send :size="18" />
            {{ starting ? '正在准备推流…' : '开始推流' }}
          </button>
          <button v-else class="secondary-button danger-button" type="button" @click="publisher.stop">
            <CircleStop :size="18" />
            停止推流
          </button>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.publish-readiness { margin: 0; color: #816774; font-size: 12px; line-height: 1.7; }
</style>
