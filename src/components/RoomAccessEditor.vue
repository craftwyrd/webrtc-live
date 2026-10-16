<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Globe, LockKeyhole, Save, X } from '@lucide/vue'
import { authRequest } from '../composables/useAuth'

const props = defineProps({ grant: { type: Object, required: true } })
const emit = defineEmits(['close'])
const visibility = ref('public')
const usernames = ref('')
const loading = ref(false)
const loaded = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const errorElement = ref(null)
const allowedUsernames = computed(() => [...new Set(usernames.value.split(/[\s,，]+/).filter(Boolean))])
const fieldId = computed(() => `allowed-viewers-${props.grant.id}`)
let version = 0

function accessPath() {
  return `/api/publish/rooms/${encodeURIComponent(props.grant.app)}/${encodeURIComponent(props.grant.stream)}/access`
}

async function load() {
  const requestVersion = ++version
  loading.value = true
  loaded.value = false
  error.value = ''
  notice.value = ''
  try {
    const access = await authRequest(accessPath())
    if (requestVersion !== version) return
    visibility.value = access.visibility
    usernames.value = (access.allowedUsernames || []).join('\n')
    loaded.value = true
  } catch (reason) {
    if (requestVersion === version) error.value = reason.message
  } finally {
    if (requestVersion === version) loading.value = false
  }
}

async function save() {
  if (!loaded.value || loading.value || saving.value) return
  const requestVersion = version
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const access = await authRequest(accessPath(), {
      method: 'PUT',
      body: { visibility: visibility.value, allowedUsernames: visibility.value === 'private' ? allowedUsernames.value : [] },
    })
    if (requestVersion !== version) return
    visibility.value = access.visibility
    usernames.value = (access.allowedUsernames || []).join('\n')
    notice.value = visibility.value === 'private' ? '已设为私密房间，仅房主、管理员和指定账户可以观看。' : '已设为公开房间，所有观众均可观看。'
  } catch (reason) {
    if (requestVersion !== version) return
    error.value = reason.message
    await nextTick()
    errorElement.value?.focus()
  } finally {
    if (requestVersion === version) saving.value = false
  }
}

watch(() => props.grant.id, load, { immediate: true })
onUnmounted(() => { version++ })
</script>

<template>
  <form class="room-access-editor" @submit.prevent="save">
    <div class="channel-panel-intro"><span class="account-kicker">VIEWER ACCESS</span><h3>选择谁能观看</h3><p>公开分享，或只邀请指定账户进入。房主与管理员始终可以观看。</p><p class="room-access-target">{{ grant.roomId }}</p></div>
    <div class="room-editor-fields">
      <header class="room-editor-toolbar"><span>观看权限</span><button type="button" class="panel-close" :disabled="saving" aria-label="收起观看权限" @click="emit('close')"><X :size="16" aria-hidden="true" /></button></header>
      <p v-if="loading" class="credential-loading" role="status">正在读取观看权限…</p>
      <fieldset :disabled="!loaded || loading || saving">
        <legend class="copy-announcement">房间可见范围</legend>
        <div class="room-visibility-options">
          <label :class="{ selected: visibility === 'public' }"><input v-model="visibility" type="radio" :name="`visibility-${grant.id}`" value="public"><Globe :size="20" aria-hidden="true" /><span><strong>公开</strong><small>所有观众均可观看</small></span></label>
          <label :class="{ selected: visibility === 'private' }"><input v-model="visibility" type="radio" :name="`visibility-${grant.id}`" value="private"><LockKeyhole :size="20" aria-hidden="true" /><span><strong>私密</strong><small>仅指定账户可以观看</small></span></label>
        </div>
        <label v-if="visibility === 'private'" class="allowed-viewers" :for="fieldId">允许观看的账户<textarea :id="fieldId" v-model="usernames" name="allowed-usernames" rows="4" spellcheck="false" autocomplete="off" placeholder="输入已注册的用户名，每行一个" :aria-describedby="`${fieldId}-hint`" /><small :id="`${fieldId}-hint`">填写完整的已注册用户名，可用逗号、空格或换行分隔。无需添加房主和管理员；留空时仅房主和管理员可观看。</small></label>
      </fieldset>
      <p v-if="error" ref="errorElement" class="account-error" role="alert" tabindex="-1">{{ error }}</p>
      <p v-if="notice" class="account-notice" role="status">{{ notice }}</p>
      <button v-if="!loaded && !loading" type="button" @click="load">重新读取观看权限</button>
      <p class="room-access-impact">保存后，未获准的观众会断开连接；正在语音连麦的用户需重新加入。</p>
      <footer><span>{{ visibility === 'private' ? `已填写 ${allowedUsernames.length} 个受邀账户` : '公开房间可被所有观众访问' }}</span><button class="account-primary" type="submit" :disabled="!loaded || loading || saving"><Save :size="15" aria-hidden="true" />{{ saving ? '保存中…' : '保存观看权限' }}</button></footer>
    </div>
  </form>
</template>
