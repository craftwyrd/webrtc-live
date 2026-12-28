<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Eye, EyeOff, Heart } from '@lucide/vue'
import { useAppConfig } from '@/composables/useAppConfig'
import { signIn } from '@/composables/useAuth'
import { burstFrom } from '@/lib/fx'
import { PASSWORD_HINT, passwordError } from '@/lib/password'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiField from '@/components/ui/UiField.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import UiSticker from '@/components/ui/UiSticker.vue'

// 只允许跳回站内页面，避免登录后被带去其他网站
const SAFE_NEXT = /^(?:\/|\/(?:publish|admin|watch|rtc\/whep)\/?)(?:[?#]|$)/
const USERNAME_PATTERN = '[A-Za-z0-9_]{3,32}'
const MODES = [
  { value: 'login', label: '登录' },
  { value: 'register', label: '注册' },
]

const route = useRoute()
const router = useRouter()
const config = useAppConfig()
const mode = ref('login')
const username = ref('')
const password = ref('')
const showPassword = ref(false)
const busy = ref(false)
const error = ref('')
const submitButton = ref(null)

const isLogin = computed(() => mode.value === 'login')
const passwordChanged = computed(() => route.query.passwordChanged === '1')
const cleanupPending = computed(() => route.query.cleanupPending === '1')

/** 退回上一页，等它打开或打不开才算完；router.back() 自己不等 */
function goBack() {
  return new Promise((resolve) => {
    const stops = [router.afterEach(finish), router.onError(finish)]
    function finish() {
      stops.forEach((stop) => stop())
      resolve()
    }
    router.back()
  })
}

async function submit() {
  if (busy.value) return
  error.value = ''
  // 登录不校验格式：早期账号可能用过中文密码，仍要能登录
  if (!isLogin.value) {
    error.value = passwordError(password.value)
    if (error.value) return
  }
  busy.value = true
  const { path, query } = route
  const target = typeof query.next === 'string' && SAFE_NEXT.test(query.next) ? query.next : '/publish'
  try {
    await signIn(mode.value, username.value, password.value)
    // 等结果时已经返回别的页面了，就留在那里
    if (route.path !== path) return
    password.value = ''
    burstFrom(submitButton.value?.$el, { count: 16 })
    // 就是从那个页面过来的，退回去即可；再换成它会多出一条相同的记录，之后要按两次返回才能离开
    if (window.history.state?.back === target) await goBack()
    else await router.replace(target)
  } catch (reason) {
    error.value = reason.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="mx-auto grid max-w-[1040px] items-center gap-7 px-4 pt-9 pb-12 sm:px-7 md:grid-cols-[1fr_420px] md:py-20">
    <section class="relative">
      <UiSticker kind="bow" :size="56" class="-top-8 left-[40%] animate-float [--r:-12deg]" />
      <UiSticker kind="sparkle" color="#FFD66B" class="top-2 right-10 animate-twinkle" />
      <p class="kao text-lg" aria-hidden="true">(｡•ᴗ•｡)♡</p>
      <h1 class="sticker-text mt-3 text-[clamp(32px,4.4vw,48px)] leading-[1.3]">欢迎来到<br />{{ config.siteName }}</h1>
      <p class="mt-4 text-[15px] leading-[1.9] text-muted max-md:hidden">
        公开房间不用登录也能看，私密房间凭账号邀请入座。<br />
        想自己开播？登录后申请直播间，管理员批准就可以啦。
      </p>
      <UiButton variant="plain" to="/" class="mt-5 !px-3 max-md:mt-2 max-md:-ml-3">
        <ArrowLeft class="size-4" aria-hidden="true" />先去逛逛直播大厅
      </UiButton>
    </section>

    <UiCard stitch tape="pink" class="px-7 pt-9 pb-8 sm:px-9">
      <div class="flex justify-center">
        <UiSegmented v-model="mode" :options="MODES" label="登录或注册" @update:model-value="error = ''" />
      </div>
      <h2 class="mt-6 text-center font-display text-[26px] text-pink-ink">
        {{ isLogin ? '欢迎回来' : '先注册一个账号吧' }}
      </h2>
      <p class="mt-1.5 text-center text-sm leading-relaxed text-muted">
        {{ isLogin ? '用主播邀请的账号登录，或者管理自己的直播间' : '注册后就能接受主播邀请；申请开播需要管理员批准' }}
      </p>

      <p v-if="passwordChanged" class="mt-5 rounded-2xl t-mint px-4 py-3 text-sm leading-relaxed" role="status">
        密码已更新，请用新密码重新登录。
        <span v-if="cleanupPending" class="mt-1 block text-peach-ink">
          旧登录已失效，但还有直播连接没有完全断开，请联系管理员检查。
        </span>
      </p>

      <form class="mt-6 grid gap-4" @submit.prevent="submit">
        <UiField v-slot="{ id, describedby }" label="账号" hint="3–32 位字母、数字或下划线">
          <input
            :id="id"
            v-model.trim="username"
            name="username"
            class="field-input"
            autocomplete="username"
            :pattern="USERNAME_PATTERN"
            minlength="3"
            maxlength="32"
            required
            :aria-describedby="describedby"
          />
        </UiField>
        <UiField v-slot="{ id, describedby }" label="密码" :hint="isLogin ? '' : PASSWORD_HINT">
          <div class="relative">
            <input
              :id="id"
              v-model="password"
              name="password"
              :type="showPassword ? 'text' : 'password'"
              class="field-input pr-12"
              :autocomplete="isLogin ? 'current-password' : 'new-password'"
              minlength="8"
              maxlength="128"
              required
              :aria-describedby="describedby"
            />
            <button
              type="button"
              class="absolute inset-y-0 right-1 grid w-10 place-items-center rounded-full text-faint hover:text-pink-ink"
              :aria-label="showPassword ? '隐藏密码' : '显示密码'"
              :aria-pressed="showPassword"
              @click="showPassword = !showPassword"
            >
              <EyeOff v-if="showPassword" class="size-[18px]" aria-hidden="true" />
              <Eye v-else class="size-[18px]" aria-hidden="true" />
            </button>
          </div>
        </UiField>
        <p v-if="error" class="rounded-2xl t-danger px-4 py-2.5 text-sm" role="alert">{{ error }}</p>
        <UiButton ref="submitButton" type="submit" variant="candy" size="lg" class="mt-1 w-full" :loading="busy">
          <Heart v-if="!busy" class="size-[18px]" fill="currentColor" aria-hidden="true" />
          {{ busy ? '请稍候…' : isLogin ? '登录' : '注册并登录' }}
        </UiButton>
      </form>
    </UiCard>
  </div>
</template>
