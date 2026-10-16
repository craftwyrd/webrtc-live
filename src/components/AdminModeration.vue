<script setup>
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowUpRight, CheckCheck, ClipboardCheck, Radio, RefreshCw } from '@lucide/vue'
import { authRequest, grantLabels, formatTime } from '../composables/useAuth'
import '../account.css'

defineProps({ view: { type: String, default: 'overview' } })
const emit = defineEmits(['summary'])
const requests = ref([])
const streams = ref([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const streamError = ref('')
const requestError = ref('')
const notice = ref('')
const filter = ref('pending')
const selected = ref('')
const kickTarget = ref('')
const review = reactive({ mode: 'temporary', hours: 24, note: '' })
const pendingCount = computed(() => requests.value.filter((item) => item.effectiveStatus === 'pending').length)
const visibleRequests = computed(() => requests.value.filter((item) => filter.value === 'all' || item.effectiveStatus === 'pending'))
let timer

async function refresh() {
  if (loading.value) return
  loading.value = true
  const [approvalResult, streamResult] = await Promise.allSettled([
    authRequest('/api/admin/requests'), authRequest('/api/admin/streams'),
  ])
  if (approvalResult.status === 'fulfilled') { requests.value = approvalResult.value.requests; requestError.value = '' }
  else { requestError.value = approvalResult.reason.message; requests.value = [] }
  if (streamResult.status === 'fulfilled') { streams.value = streamResult.value.streams; streamError.value = '' }
  else { streamError.value = streamResult.reason.message; streams.value = [] }
  emit('summary', { live: streamError.value ? null : streams.value.length, pending: requestError.value ? null : pendingCount.value, updatedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }) })
  loading.value = false
}

function edit(grant) {
  if (selected.value === grant.id) { selected.value = ''; return }
  selected.value = grant.id
  Object.assign(review, { mode: grant.mode || 'temporary', hours: 24, note: grant.note || '' })
  error.value = ''
  notice.value = ''
}

async function decide(id, decision) {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await authRequest(`/api/admin/requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: { ...review, decision } })
    selected.value = ''
    notice.value = decision === 'approved' ? '授权已生效。' : '审批结果已保存，已有推流已断开。'
  } catch (reason) { error.value = reason.message }
  finally { busy.value = false; await refresh() }
}

async function kick(stream) {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await authRequest('/api/admin/streams/kick', { method: 'POST', body: { app: stream.app, stream: stream.stream } })
    notice.value = `${stream.roomId} 已下播并暂停授权，重新审批后才能开播。`
    kickTarget.value = ''
  } catch (reason) { error.value = reason.message }
  finally { busy.value = false; await refresh() }
}

onMounted(() => { refresh(); timer = window.setInterval(refresh, 10000) })
onUnmounted(() => window.clearInterval(timer))
</script>

<template>
  <div class="admin-moderation">
    <p v-if="error" class="account-error" role="alert">{{ error }}</p><p v-if="notice" class="account-notice" role="status">{{ notice }}</p>
  <section v-show="view === 'overview'" class="moderation-panel" aria-label="正在直播">
    <header class="moderation-heading"><div><h2><Radio :size="18" aria-hidden="true" />在线直播间 <small>{{ streamError ? '—' : streams.length }}</small></h2><p>查看推流状态，进入直播间或管理连接。</p></div><button type="button" :disabled="loading" @click="refresh"><RefreshCw :size="14" :class="{ spinning: loading }" aria-hidden="true" />{{ loading ? '刷新中…' : '刷新状态' }}</button></header>
    <p v-if="streamError" class="account-error" role="alert">{{ streamError }}；当前状态未知。</p>
    <div v-else-if="!streams.length" class="admin-empty-state" role="status"><span><Radio :size="26" aria-hidden="true" /></span><strong>{{ loading ? '正在读取直播状态' : '此刻暂无直播' }}</strong><p>主播开始推流后，连接状态会自动出现在这里。</p><RouterLink to="/publish">前往开播<ArrowUpRight :size="14" aria-hidden="true" /></RouterLink></div>
    <div v-if="streams.length" class="admin-stream-columns" aria-hidden="true"><span>直播间 / 授权</span><span>主播</span><span>观众</span><span>发送码率</span><span>操作</span></div>
    <article v-for="stream in streams" :key="stream.id" class="admin-stream-row">
      <div class="admin-stream-room"><div class="admin-stream-title"><strong>{{ stream.roomId }}</strong><span class="stream-visibility" :data-private="stream.visibility === 'private'">{{ stream.visibility === 'private' ? '私密' : '公开' }}</span></div><small>{{ stream.grant?.mode === 'temporary' ? `${formatTime(stream.grant.expiresAt)} 到期` : stream.grant ? '长期授权' : '请检查 SRS 鉴权配置' }}</small></div>
      <span class="admin-stream-owner" data-label="主播">{{ stream.grant?.username || '未授权来源' }}</span>
      <span class="admin-stream-stat" data-label="观众">{{ stream.clients }}<small> 人</small></span>
      <span class="admin-stream-stat" data-label="发送码率">{{ stream.kbps }}<small> kb/s</small></span>
      <div class="admin-stream-actions"><RouterLink :to="{ path: '/watch', query: { app: stream.app, stream: stream.stream } }">观看<ArrowUpRight :size="13" aria-hidden="true" /></RouterLink><button type="button" class="admin-danger-quiet" :disabled="busy" :aria-expanded="kickTarget === stream.id" @click="kickTarget = kickTarget === stream.id ? '' : stream.id">强制下播</button></div>
      <div v-if="kickTarget === stream.id" class="admin-inline-confirm"><p>将断开此直播，并暂停该房间的推流授权。</p><div class="grant-actions"><button class="account-danger" type="button" :disabled="busy" @click="kick(stream)">确认下播并暂停权限</button><button type="button" :disabled="busy" @click="kickTarget = ''">取消</button></div></div>
    </article>
    <footer v-if="streams.length" class="admin-panel-footer"><span>共 {{ streams.length }} 个在线直播间</span><span>连接状态每 10 秒自动同步</span></footer>
  </section>
  <section v-show="view === 'requests'" class="moderation-panel" aria-label="推流申请审批">
    <header class="moderation-heading"><div><h2><ClipboardCheck :size="18" aria-hidden="true" />申请记录 <small>{{ pendingCount }} 待审</small></h2><p>临时授权到期自动下播；长期授权持续有效。</p></div><button type="button" :disabled="loading" @click="refresh"><RefreshCw :size="14" aria-hidden="true" />刷新申请</button></header>
    <div class="admin-filter-bar"><div class="admin-segments" role="group" aria-label="申请状态"><button type="button" :aria-pressed="filter === 'pending'" @click="filter = 'pending'">待审批 <span>{{ pendingCount }}</span></button><button type="button" :aria-pressed="filter === 'all'" @click="filter = 'all'">全部申请</button></div><span>{{ visibleRequests.length }} 条记录</span></div>
    <p v-if="requestError" class="account-error" role="alert">{{ requestError }}</p>
    <div v-else-if="!visibleRequests.length" class="admin-empty-state" role="status"><span><CheckCheck :size="26" aria-hidden="true" /></span><strong>{{ loading ? '正在读取申请' : filter === 'pending' ? '待办已清空' : '暂无申请记录' }}</strong><p>{{ filter === 'pending' ? '新的开播申请会出现在这里。' : '用户提交申请后，可在这里查看和处理。' }}</p></div>
    <div v-for="grant in visibleRequests" :key="grant.id" class="admin-request-item">
      <article class="grant-row"><div><div class="admin-request-title"><strong>{{ grant.username }}</strong><code>{{ grant.roomId }}</code></div><p>{{ grant.reason || '未填写申请说明' }}</p><small>申请于 {{ formatTime(grant.requestedAt) }}<template v-if="grant.status === 'approved'"> · {{ grant.mode === 'temporary' ? `到期 ${formatTime(grant.expiresAt)}` : '长期授权' }}</template></small><p v-if="grant.note">审批备注：{{ grant.note }}</p></div><span class="grant-badge" :data-status="grant.effectiveStatus">{{ grantLabels[grant.effectiveStatus] }}</span><button type="button" :disabled="busy" :aria-expanded="selected === grant.id" @click="edit(grant)">{{ selected === grant.id ? '收起' : grant.effectiveStatus === 'pending' ? '处理申请' : '调整授权' }}</button></article>
      <form v-if="selected === grant.id" class="moderation-review" @submit.prevent="decide(grant.id, 'approved')">
        <label>授权方式<select v-model="review.mode"><option value="temporary">临时授权</option><option value="permanent">长期授权</option></select></label>
        <label v-if="review.mode === 'temporary'">有效时长（小时）<input v-model.number="review.hours" type="number" min="1" max="720" step="1" required></label>
        <label class="review-note">审批备注<input v-model.trim="review.note" maxlength="500" placeholder="可填写拒绝原因或直播要求"></label>
        <div class="grant-actions"><button class="account-primary" type="submit" :disabled="busy">批准开播</button><button type="button" :disabled="busy" @click="decide(grant.id, 'rejected')">拒绝申请</button><button v-if="grant.effectiveStatus === 'approved'" type="button" :disabled="busy" @click="decide(grant.id, 'suspended')">撤销授权并下播</button><button type="button" :disabled="busy" @click="selected = ''">取消</button></div>
      </form>
    </div>
  </section>
  </div>
</template>
