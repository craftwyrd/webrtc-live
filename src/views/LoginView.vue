<script setup>
import { ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { signIn } from '../composables/useAuth'
import '../account.css'

const route = useRoute()
const router = useRouter()
const mode = ref('login')
const username = ref('')
const password = ref('')
const busy = ref(false)
const error = ref('')

async function submit() {
  busy.value = true
  error.value = ''
  try {
    await signIn(mode.value, username.value, password.value)
    password.value = ''
    const next = route.query.next
    const safeNext = typeof next === 'string' && /^(?:\/|\/(?:publish|admin|watch|rtc\/whep)\/?)(?:[?#]|$)/.test(next)
    await router.replace(safeNext ? next : '/publish')
  } catch (reason) { error.value = reason.message }
  finally { busy.value = false }
}
</script>

<template>
  <section class="account-page">
    <div class="account-intro"><span class="account-kicker">LIVE, TOGETHER</span><h1>把你的精彩<br>带到直播间。</h1><p>公开房间无需登录，私密房间凭账号邀请入座。<br>想要开播？登录后申请房间，审核通过即可分享。</p><RouterLink to="/">← 先去看看直播</RouterLink></div>
    <form class="account-card" @submit.prevent="submit">
      <div class="account-tabs"><button type="button" :aria-pressed="mode === 'login'" @click="mode = 'login'; error = ''">登录账号</button><button type="button" :aria-pressed="mode === 'register'" @click="mode = 'register'; error = ''">注册账号</button></div>
      <h2>{{ mode === 'login' ? '欢迎回来' : '从一个账号开始' }}</h2>
      <p>{{ mode === 'login' ? '请使用主播邀请的账号登录，或登录管理自己的直播间。' : '注册后可接受主播邀请；申请开播需经管理员批准。' }}</p>
      <p v-if="route.query.passwordChanged === '1'" class="password-changed-notice" role="status">密码已更新，请使用新密码重新登录。<span v-if="route.query.cleanupPending === '1'">旧登录已失效，直播连接暂未全部断开，请联系管理员检查。</span></p>
      <label>账号<input v-model.trim="username" name="username" autocomplete="username" pattern="[A-Za-z0-9_]{3,32}" minlength="3" maxlength="32" placeholder="3–32 位字母、数字或下划线" required></label>
      <label>密码<input v-model="password" name="password" type="password" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'" minlength="8" maxlength="128" placeholder="至少 8 个字符" required></label>
      <p v-if="error" class="account-error" role="alert">{{ error }}</p>
      <button class="account-primary" type="submit" :disabled="busy">{{ busy ? '请稍候…' : mode === 'login' ? '登录' : '注册并登录' }}</button>
    </form>
  </section>
</template>

<style scoped>
.account-card .password-changed-notice { padding: 12px 14px; border: 1px solid #c9dfd0; border-radius: 9px; background: #edf5ef; color: #24633f; font-size: 13px; line-height: 1.7; }
.password-changed-notice span { display: block; margin-top: 6px; color: #8b4a23; }
</style>
