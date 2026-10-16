<script setup>
import { reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowUpRight, X } from '@lucide/vue'
import { createDefaultRoom, fetchRoom, saveRoom, roomColors } from '../composables/useRoomDirectory'

const props = defineProps({ grant: { type: Object, required: true } })
const emit = defineEmits(['close'])
const draft = reactive(createDefaultRoom())
const busy = ref(false)
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const notice = ref('')
let loadVersion = 0

async function loadProfile() {
  const version = ++loadVersion
  loading.value = true
  loaded.value = false
  error.value = ''
  notice.value = ''
  try {
    const room = await fetchRoom(props.grant.app, props.grant.stream)
    if (version === loadVersion) {
      Object.assign(draft, room, { host: { ...room.host } })
      loaded.value = true
    }
  } catch (reason) { if (version === loadVersion) error.value = reason.message }
  finally { if (version === loadVersion) loading.value = false }
}

watch(() => props.grant.id, loadProfile, { immediate: true })

async function submit() {
  if (!loaded.value || loading.value || busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await saveRoom(props.grant.app, props.grant.stream, { title: draft.title, description: draft.description,
      host: { name: draft.host.name, color: draft.host.color } })
    notice.value = '房间资料已保存，直播大厅和观看页会显示新资料。'
  } catch (reason) { error.value = reason.message }
  finally { busy.value = false }
}
</script>

<template>
  <form class="room-profile-editor" @submit.prevent="submit">
    <div class="channel-panel-intro"><span class="account-kicker">ROOM PROFILE</span><h3>让观众认识你</h3><p>为直播间起个名字，介绍你准备分享的内容。</p><RouterLink class="room-preview-link" :to="{ path: '/watch', query: { app: grant.app, stream: grant.stream } }">预览直播间 <ArrowUpRight :size="14" aria-hidden="true" /></RouterLink></div>
    <div class="room-editor-fields">
      <header class="room-editor-toolbar"><span>房间资料</span><button type="button" class="panel-close" :disabled="busy" aria-label="收起房间编辑" title="收起" @click="emit('close')"><X :size="16" aria-hidden="true" /></button></header>
      <p v-if="loading" role="status">正在读取房间资料…</p>
      <fieldset :disabled="!loaded || loading || busy">
        <label>直播间名称<input v-model.trim="draft.title" name="owner-room-title" required maxlength="80" placeholder="为你的直播间起个名字"></label>
        <label>主播显示名<input v-model.trim="draft.host.name" name="owner-host-name" required maxlength="32"></label>
        <label class="room-profile-description">直播间简介<textarea v-model.trim="draft.description" name="owner-room-description" maxlength="240" rows="3" placeholder="介绍你的直播内容和开播时间"></textarea></label>
        <label>房间配色<select v-model="draft.host.color" name="owner-room-color"><option v-for="color in roomColors" :key="color.id" :value="color.id">{{ color.label }}</option></select></label>
      </fieldset>
      <p v-if="error" class="account-error" role="alert">{{ error }}</p><p v-if="notice" class="account-notice" role="status">{{ notice }}</p>
      <button v-if="!loaded && !loading" type="button" @click="loadProfile">重新读取房间资料</button>
      <footer><span>修改资料不影响推流地址</span><button class="account-primary" type="submit" :disabled="!loaded || busy || loading">{{ busy ? '保存中…' : '保存房间资料' }}</button></footer>
    </div>
  </form>
</template>
