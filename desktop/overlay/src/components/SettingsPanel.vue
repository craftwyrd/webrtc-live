<script setup>
import { reactive, ref, useId, watch } from 'vue'
import { Link2, Unlink } from '@lucide/vue'
import { isConfigured, settings } from '@/composables/useSettings'
import { normalizeServer } from '@/lib/server'
import { version } from '../../package.json'
import RangeField from './RangeField.vue'
import SidePanel from './SidePanel.vue'
import ToggleField from './ToggleField.vue'

const emit = defineEmits(['close', 'import', 'connect', 'unbind'])

const ids = { link: useId(), server: useId(), app: useId(), stream: useId(), voiceName: useId() }
const link = ref('')
const manual = reactive({ serverUrl: '', app: '', stream: '' })
const manualError = ref('')
// 还没连接直播间时，从欢迎页点"手动填写"过来，直接展开
const manualOpen = !isConfigured.value

watch(
  () => [settings.serverUrl, settings.app, settings.stream],
  () => Object.assign(manual, { serverUrl: settings.serverUrl, app: settings.app, stream: settings.stream }),
  { immediate: true },
)

function submitLink() {
  emit('import', link.value)
  link.value = ''
}

function submitManual() {
  const serverUrl = normalizeServer(manual.serverUrl)
  if (!serverUrl) {
    manualError.value = '服务器地址无效，例如 https://live.example.com'
    return
  }
  if (!manual.app.trim() || !manual.stream.trim()) {
    manualError.value = '请填写应用名和流名称'
    return
  }
  manualError.value = ''
  emit('connect', { serverUrl, app: manual.app.trim(), stream: manual.stream.trim() })
}

const percent = (value) => `${Math.round(value * 100)}%`
const px = (value) => `${value}px`
const seconds = (value) => (value ? `${value}秒` : '不淡出')
</script>

<template>
  <SidePanel title="设置" subtitle="修改会自动保存" @close="emit('close')">
    <div class="grid gap-5 pb-2">
      <section class="grid gap-3">
        <p class="section-title">直播间</p>
        <div class="flex items-center gap-3 rounded-2xl bg-glass p-3 ring-1 ring-line">
          <span
            :class="[
              'grid size-9 flex-none place-items-center rounded-full',
              settings.token ? 'bg-mint/15 text-mint' : 'bg-white/8 text-muted',
            ]"
          >
            <component :is="settings.token ? Link2 : Unlink" class="size-4" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[13px] font-semibold">
              {{ settings.token ? '已绑定房主令牌' : '未绑定令牌' }}
            </p>
            <p class="text-[11px] leading-snug text-muted">
              {{ settings.token ? '可进入私密房间、在观众列表里禁麦' : '只能连接公开房间，不能禁麦' }}
            </p>
          </div>
          <button
            v-if="settings.token"
            type="button"
            class="pill-btn pill-ghost h-7 px-3 text-xs"
            @click="emit('unbind')"
          >
            解除
          </button>
        </div>

        <form class="grid gap-1.5" @submit.prevent="submitLink">
          <label :for="ids.link" class="label">导入链接（网页推流页 → 桌面弹幕助手）</label>
          <div class="flex gap-2">
            <input
              :id="ids.link"
              v-model="link"
              class="field font-mono text-xs"
              placeholder="craftwyrd-overlay://import?d=…"
              spellcheck="false"
              autocomplete="off"
            />
            <button type="submit" class="pill-btn pill-primary flex-none" :disabled="!link.trim()">导入</button>
          </div>
        </form>

        <details :open="manualOpen" class="group rounded-2xl ring-1 ring-line">
          <summary class="cursor-pointer list-none px-3 py-2 text-xs text-muted hover:text-ink">
            手动填写服务器和房间 <span class="text-faint group-open:hidden">▸</span
            ><span class="hidden text-faint group-open:inline">▾</span>
          </summary>
          <form class="grid gap-2.5 px-3 pb-3" @submit.prevent="submitManual">
            <div class="grid gap-1.5">
              <label :for="ids.server" class="label">服务器地址</label>
              <input
                :id="ids.server"
                v-model="manual.serverUrl"
                class="field"
                placeholder="https://live.example.com"
                spellcheck="false"
              />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div class="grid gap-1.5">
                <label :for="ids.app" class="label">应用名</label>
                <input :id="ids.app" v-model="manual.app" class="field" spellcheck="false" />
              </div>
              <div class="grid gap-1.5">
                <label :for="ids.stream" class="label">流名称</label>
                <input :id="ids.stream" v-model="manual.stream" class="field" spellcheck="false" />
              </div>
            </div>
            <p class="text-[11px] leading-snug text-faint">改了服务器或房间后，原来的令牌会自动解除。</p>
            <p v-if="manualError" class="text-xs text-danger" role="alert">{{ manualError }}</p>
            <button type="submit" class="pill-btn pill-ghost justify-self-end">保存并连接</button>
          </form>
        </details>
      </section>

      <section class="grid gap-3">
        <p class="section-title">外观</p>
        <RangeField v-model="settings.opacity" label="背景浓度" :max="0.95" :format="percent" />
        <RangeField v-model="settings.lockedOpacity" label="锁定后背景" :max="0.95" :format="percent" />
        <ToggleField
          v-model="settings.lockedBubbles"
          label="锁定后保留弹幕底色"
          hint="关掉后锁定时只剩带描边的文字，对游戏画面遮挡最少"
        />
        <RangeField v-model="settings.fontSize" label="弹幕字号" :min="12" :max="28" :step="1" :format="px" />
      </section>

      <section class="grid gap-3">
        <p class="section-title">弹幕</p>
        <RangeField v-model="settings.maxMessages" label="最多显示" :min="5" :max="200" :step="5" />
        <RangeField v-model="settings.fadeSeconds" label="自动淡出" :max="300" :step="10" :format="seconds" />
        <ToggleField v-model="settings.showTime" label="显示弹幕时间" />
        <ToggleField v-model="settings.showImages" label="显示图片弹幕" />
        <ToggleField v-model="settings.showSystem" label="显示进出房间提示" />
      </section>

      <section class="grid gap-3">
        <p class="section-title">语音</p>
        <div class="grid gap-1.5">
          <label :for="ids.voiceName" class="label">语音房里显示的名字</label>
          <input :id="ids.voiceName" v-model="settings.voiceName" class="field" maxlength="32" />
        </div>
      </section>

      <section class="grid gap-3">
        <p class="section-title">窗口</p>
        <ToggleField v-model="settings.alwaysOnTop" label="始终置顶" />
        <ToggleField
          v-model="settings.clickThrough"
          label="锁定后鼠标穿透"
          hint="锁定时点击会落到下面的游戏或窗口上，用 Ctrl+Shift+F10 或托盘菜单解锁"
        />
        <p class="text-[11px] leading-relaxed text-faint">
          Ctrl+Shift+F10 锁定/解锁浮窗，在游戏里也能用。关闭窗口会隐藏到托盘。
        </p>
      </section>

      <p class="text-center text-[11px] text-faint">CraftWyrd 弹幕助手 · v{{ version }}</p>
    </div>
  </SidePanel>
</template>
