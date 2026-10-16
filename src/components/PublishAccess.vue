<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Check, CheckCheck, ChevronDown, Copy, Eye, EyeOff, KeyRound, PencilLine, Radio, RefreshCw, ShieldCheck, X } from '@lucide/vue'
import { authRequest, useAuth, loadAuth, grantLabels, formatTime } from '../composables/useAuth'
import '../account.css'
import RoomProfileEditor from './RoomProfileEditor.vue'
import RoomAccessEditor from './RoomAccessEditor.vue'
import { useAppConfig } from '../composables/useAppConfig'

const props = defineProps({ selectedRoomId: { type: String, default: '' }, currentTarget: { type: Object, default: null }, selectionLocked: Boolean })
const emit = defineEmits(['select', 'grants'])
const auth = useAuth()
const router = useRouter()
const requests = ref([])
const isAdmin = computed(() => auth.user?.role === 'admin')
const displayedRequests = computed(() => isAdmin.value ? (props.currentTarget ? [props.currentTarget] : []) : requests.value)
const applicationRoomId = computed(() => `live/${auth.user?.username || ''}`)
const loaded = ref(false)
const reapplyingId = ref('')
const hasOpenRequest = computed(() => requests.value.some((grant) => ['pending', 'approved'].includes(grant.effectiveStatus)))
const canApply = computed(() => !isAdmin.value && loaded.value && !hasOpenRequest.value && (!requests.value.length || Boolean(reapplyingId.value)))
const error = ref('')
const notice = ref('')
const busy = ref(false)
const draft = reactive({ reason: '' })
const credentials = ref(null)
const openPanel = ref(null)
const credentialLoading = ref(false)
const credentialError = ref('')
const credentialNotice = ref('')
const confirmRotation = ref(false)
const showToken = ref(false)
const copiedField = ref('')
const copyError = ref('')
const config = useAppConfig()
const credentialLine = ref('default')
watch(credentialLine, () => {
  credentials.value = null
  resetCopyState()
  showToken.value = false
  const grant = displayedRequests.value.find((item) => item.id === openPanel.value?.grantId)
  if (openPanel.value?.type === 'obs' && grant) issueCredentials(grant)
})
watch(() => props.currentTarget?.id, () => {
  closePanel()
  credentials.value = null
})
let timer
let refreshTask
let copyTimer
let credentialVersion = 0

function isOpen(type, grant) {
  return openPanel.value?.type === type && openPanel.value.grantId === grant.id
}

function resetCopyState() {
  window.clearTimeout(copyTimer)
  copiedField.value = ''
  copyError.value = ''
}

function closePanel() {
  openPanel.value = null
  showToken.value = false
  credentialVersion++
  credentialLoading.value = false
  credentialError.value = ''
  credentialNotice.value = ''
  confirmRotation.value = false
  resetCopyState()
}

function togglePanel(type, grant) {
  const closing = isOpen(type, grant)
  closePanel()
  if (closing) return
  openPanel.value = { type, grantId: grant.id }
  if (type === 'obs') issueCredentials(grant)
}

function refresh() {
  if (!refreshTask) refreshTask = refreshAccess().finally(() => { refreshTask = null })
  return refreshTask
}

async function refreshAccess() {
  try {
    await loadAuth(true)
    if (!auth.user) { emit('grants', []); await router.replace('/login?next=/publish'); return }
    requests.value = (await authRequest('/api/publish/requests')).requests
    loaded.value = true
    if (hasOpenRequest.value || !requests.value.some((item) => item.id === reapplyingId.value)) reapplyingId.value = ''
    if (openPanel.value && !displayedRequests.value.some((item) => item.id === openPanel.value.grantId && item.effectiveStatus === 'approved'
      && (openPanel.value.type !== 'edit' || item.mode === 'permanent'))) closePanel()
    emit('grants', requests.value)
    if (credentials.value && (!displayedRequests.value.some((item) => item.roomId === credentials.value.roomId && item.effectiveStatus === 'approved'
      && (isAdmin.value || item.revision === credentials.value.revision)) || (credentials.value.expiresAt && Date.parse(credentials.value.expiresAt) <= Date.now()))) {
      credentials.value = null
      resetCopyState()
      if (openPanel.value?.type === 'obs') issueCredentials(displayedRequests.value.find((item) => item.id === openPanel.value.grantId))
    }
    error.value = ''
  } catch (reason) {
    error.value = reason.message
    if (!auth.user) emit('grants', [])
  }
}

async function submit() {
  if (busy.value || !canApply.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await authRequest('/api/publish/requests', { method: 'POST', body: { reason: draft.reason } })
    draft.reason = ''
    // Let any earlier poll finish before fetching the newly submitted application.
    await refreshTask
    await refresh()
    notice.value = '申请已提交，管理员审批后即可开播。'
  } catch (reason) { error.value = reason.message }
  finally { busy.value = false }
}

function reapply(grant) {
  if (hasOpenRequest.value || busy.value) return
  reapplyingId.value = grant.id
  draft.reason = grant.reason || ''
}

async function issueCredentials(grant, rotate = false) {
  if (!grant) return
  const version = ++credentialVersion
  const line = credentialLine.value
  credentialLoading.value = true
  credentialError.value = ''
  credentialNotice.value = ''
  confirmRotation.value = false
  showToken.value = false
  resetCopyState()
  try {
    const url = new URL('/rtc/v1/whip/', window.location.origin)
    url.searchParams.set('app', grant.app)
    url.searchParams.set('stream', grant.stream)
    if (line === 'ipv6') {
      if (!config.srs.ipv6Eip) throw new Error('IPv6 线路尚未配置')
      url.searchParams.set('eip', config.srs.ipv6Eip)
    } else {
      const mapping = await fetch('/rtc/srs-natmap.json', { cache: 'no-store' })
      if (!mapping.ok) throw new Error('默认媒体线路暂不可用，请检查配置或选择 IPv6')
      url.searchParams.set('eip', (await mapping.json()).eip)
    }
    if (version !== credentialVersion) return
    const result = await authRequest('/api/publish/credentials', { method: 'POST', body: { app: grant.app, stream: grant.stream, purpose: 'obs', rotate } })
    if (version !== credentialVersion) return
    const endpoint = url.searchParams.get('eip')
    const address = url.toString().replace(`eip=${encodeURIComponent(endpoint)}`, `eip=${endpoint}`)
    credentials.value = { ...result, roomId: grant.roomId, revision: grant.revision, line, url: address }
    if (rotate) credentialNotice.value = '令牌已重置，旧令牌已失效。请更新 OBS 中的 Bearer 令牌。'
  } catch (reason) { if (version === credentialVersion) credentialError.value = reason.message }
  finally { if (version === credentialVersion) credentialLoading.value = false }
}

async function copyCredential(field) {
  const value = credentials.value?.[field]
  if (!value) return
  resetCopyState()
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    // Clipboard API is unavailable on HTTP LAN origins; retain a selection-based fallback.
    const previousFocus = document.activeElement
    const input = document.createElement('textarea')
    input.value = value
    input.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    document.body.append(input)
    input.select()
    let copied = false
    try { copied = document.execCommand('copy') } catch { /* Fall through to manual copying. */ }
    finally { input.remove(); previousFocus?.focus() }
    if (!copied) {
      copyError.value = '自动复制不可用，请选中内容后按 Ctrl+C；令牌可先点击眼睛图标显示。'
      return
    }
  }
  copiedField.value = field
  copyTimer = window.setTimeout(() => { copiedField.value = '' }, 2500)
}

onMounted(() => { refresh(); timer = window.setInterval(refresh, 10000) })
onUnmounted(() => { window.clearInterval(timer); closePanel() })
</script>

<template>
  <section class="access-panel channel-access" aria-label="我的推流权限">
    <header class="access-heading"><div><span class="account-kicker">{{ isAdmin ? 'CURRENT CHANNEL' : 'MY CHANNEL' }}</span><h2>{{ isAdmin ? '当前推流目标' : '我的直播间' }}</h2></div><span class="channel-section-note">{{ isAdmin ? '下方修改目标后，凭据与观看权限同步切换' : '管理房间资料与开播方式' }}</span></header>
    <p v-if="error" class="account-error" role="alert">{{ error }}</p><p v-if="notice" class="account-notice" role="status">{{ notice }}</p>
    <div v-if="displayedRequests.length" class="channel-list">
      <article v-for="grant in displayedRequests" :key="grant.id" class="channel-card">
        <div class="channel-overview">
          <div class="channel-symbol" aria-hidden="true"><Radio :size="22" stroke-width="1.6" aria-hidden="true" /></div>
          <div class="channel-identity">
            <div class="channel-name"><h3>{{ grant.roomId }}</h3><span class="grant-badge" :data-status="grant.effectiveStatus">{{ isAdmin ? '管理员 · 可直接开播' : grantLabels[grant.effectiveStatus] }}</span></div>
            <p v-if="grant.status === 'approved'">{{ isAdmin ? '当前目标的房间资料、观看权限与 OBS 凭据' : grant.mode === 'temporary' ? `临时授权 · ${formatTime(grant.expiresAt)} 到期` : '长期授权' }}<span v-if="grant.effectiveStatus === 'approved' && selectedRoomId === grant.roomId" class="channel-selected"><Check :size="13" aria-hidden="true" /> 浏览器推流已选用</span></p>
            <p v-else>{{ grant.note || grant.reason }}</p>
          </div>
          <div v-if="grant.effectiveStatus === 'approved'" class="channel-actions">
            <button v-if="selectedRoomId !== grant.roomId" type="button" :disabled="selectionLocked" @click="emit('select', grant)">恢复推流地址</button>
            <button v-if="grant.mode === 'permanent'" type="button" :class="{ 'is-open': isOpen('edit', grant) }" :aria-expanded="isOpen('edit', grant)" :aria-controls="`room-editor-${grant.id}`" @click="togglePanel('edit', grant)"><PencilLine :size="15" aria-hidden="true" /> 编辑房间 <ChevronDown class="panel-chevron" :size="14" aria-hidden="true" /></button>
            <button type="button" :class="{ 'is-open': isOpen('access', grant) }" :aria-expanded="isOpen('access', grant)" :aria-controls="`room-access-${grant.id}`" @click="togglePanel('access', grant)"><ShieldCheck :size="15" aria-hidden="true" /> 观看权限 <ChevronDown class="panel-chevron" :size="14" aria-hidden="true" /></button>
            <button type="button" :class="{ 'is-open': isOpen('obs', grant) }" :aria-expanded="isOpen('obs', grant)" :aria-controls="`obs-credentials-${grant.id}`" @click="togglePanel('obs', grant)"><KeyRound :size="15" aria-hidden="true" /> OBS 凭证 <ChevronDown class="panel-chevron" :size="14" aria-hidden="true" /></button>
          </div>
          <button v-else-if="!hasOpenRequest" type="button" :disabled="busy" @click="reapply(grant)">重新申请</button>
        </div>
        <KeepAlive><RoomProfileEditor v-if="isOpen('edit', grant)" :id="`room-editor-${grant.id}`" :key="grant.id" :grant="grant" @close="closePanel" /></KeepAlive>
        <RoomAccessEditor v-if="isOpen('access', grant)" :id="`room-access-${grant.id}`" :key="grant.id" :grant="grant" @close="closePanel" />
        <section v-if="isOpen('obs', grant)" :id="`obs-credentials-${grant.id}`" class="obs-credentials" aria-label="OBS 推流凭证" :aria-busy="credentialLoading">
          <div class="channel-panel-intro"><span class="account-kicker">OBS STUDIO</span><h3>在 OBS 中开播</h3><p>在「设置 → 直播」中选择 WHIP，将服务器地址和令牌分别填入。</p><p v-if="credentials?.roomId === grant.roomId" class="credential-expiry">{{ credentials.expiresAt ? `有效至 ${formatTime(credentials.expiresAt)}` : '长期有效 · 手动重置前保持不变' }}</p><p>{{ isAdmin ? '每个推流目标使用独立的固定令牌。' : grant.mode === 'permanent' ? '令牌有效期为 30 天，到期后重新获取。' : '令牌有效至本次临时授权结束。' }}重新进入页面、切换线路或退出网页登录都不会更换令牌。</p></div>
          <div class="credential-fields">
            <div class="credential-toolbar"><span>服务：WHIP</span><button type="button" class="panel-close" aria-label="收起 OBS 凭证" title="收起" @click="closePanel"><X :size="16" aria-hidden="true" /></button></div>
            <label v-if="config.srs.ipv6Eip" class="credential-line">OBS 媒体线路<select v-model="credentialLine" name="obs-media-line"><option value="default">默认线路（固定地址 / NATMap）</option><option value="ipv6">IPv6 直连</option></select></label>
            <p v-if="credentialLoading" class="credential-loading" role="status">正在获取推流凭证…</p>
            <div v-else-if="credentialError" class="account-error" role="alert">{{ credentialError }} <button type="button" @click="issueCredentials(grant)">重试</button></div>
            <template v-else-if="credentials?.roomId === grant.roomId">
              <div class="credential-field"><label :for="`obs-server-${grant.id}`">服务器地址</label><div class="credential-input-row"><textarea :id="`obs-server-${grant.id}`" name="obs-server" readonly rows="2" autocomplete="off" spellcheck="false" :value="credentials.url" @focus="$event.target.select()" /><button type="button" class="credential-copy" @click="copyCredential('url')"><CheckCheck v-if="copiedField === 'url'" :size="15" aria-hidden="true" /><Copy v-else :size="15" aria-hidden="true" />{{ copiedField === 'url' ? '已复制地址' : '复制地址' }}</button></div></div>
              <div class="credential-field"><label :for="`obs-token-${grant.id}`">Bearer 令牌</label><div class="credential-input-row"><div class="credential-token-input"><input :id="`obs-token-${grant.id}`" name="obs-token" readonly :type="showToken ? 'text' : 'password'" autocomplete="off" spellcheck="false" :value="credentials.token" @focus="$event.target.select()"><button type="button" class="token-visibility" :aria-label="showToken ? '隐藏令牌' : '显示令牌'" :title="showToken ? '隐藏令牌' : '显示令牌'" :aria-pressed="showToken" @click="showToken = !showToken"><EyeOff v-if="showToken" :size="16" aria-hidden="true" /><Eye v-else :size="16" aria-hidden="true" /></button></div><button type="button" class="credential-copy" @click="copyCredential('token')"><CheckCheck v-if="copiedField === 'token'" :size="15" aria-hidden="true" /><Copy v-else :size="15" aria-hidden="true" />{{ copiedField === 'token' ? '已复制令牌' : '复制令牌' }}</button></div></div>
              <p class="credential-hint">复制按钮会复制完整令牌，无需手动显示；请勿分享给他人。</p>
              <div class="credential-lifecycle">
                <button v-if="!confirmRotation" type="button" :disabled="credentialLoading" @click="confirmRotation = true"><RefreshCw :size="14" aria-hidden="true" />重置令牌</button>
                <div v-else class="credential-rotate-confirm"><p>重置后，旧令牌将无法再次开播，需要更新 OBS 配置。当前直播不会中断。</p><div class="grant-actions"><button type="button" class="account-primary" :disabled="credentialLoading" @click="issueCredentials(grant, true)">确认重置</button><button type="button" :disabled="credentialLoading" @click="confirmRotation = false">取消</button></div></div>
                <p v-if="credentialNotice" class="account-notice" role="status">{{ credentialNotice }}</p>
              </div>
            </template>
            <p v-if="copyError" class="account-error" role="alert">{{ copyError }}</p>
            <span class="copy-announcement" role="status">{{ copiedField ? (copiedField === 'url' ? '服务器地址已复制' : 'Bearer 令牌已复制') : '' }}</span>
          </div>
        </section>
      </article>
    </div>
    <p v-else class="access-empty">{{ isAdmin ? '请在下方填写有效的应用名和流名称，查看对应房间的管理选项。' : loaded ? '还没有直播间，填写下面的信息开始申请。' : '正在读取直播间权限…' }}</p>
    <form v-if="canApply" class="access-application" @submit.prevent="submit">
      <div class="application-room"><span>你的专属房间</span><strong>{{ applicationRoomId }}</strong><small>房间地址与你的登录账户绑定</small></div>
      <label class="application-reason">申请说明<input v-model.trim="draft.reason" required maxlength="500" placeholder="准备直播什么内容？" name="application-reason"></label>
      <button class="account-primary" type="submit" :disabled="busy">提交申请</button>
    </form>
  </section>
</template>
