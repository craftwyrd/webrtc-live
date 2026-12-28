<script setup>
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from 'vue'
import { Link2, Unlink } from '@lucide/vue'
import { isConfigured, settings } from '@/composables/useSettings'
import { normalizeServer } from '@/lib/server'
import { version } from '../../package.json'
import RangeField from './RangeField.vue'
import SidePanel from './SidePanel.vue'
import ToggleField from './ToggleField.vue'

defineProps({
  /** 全局快捷键及是否被占用，见 useWindowControls */
  shortcuts: { type: Object, required: true },
  inVoice: { type: Boolean, default: false },
})
/** 正在调外观时，下面的浮窗按哪种样子显示：normal · locked，空字符串表示没在调 */
const preview = defineModel('preview', { type: String, default: '' })
const emit = defineEmits(['close', 'import', 'connect', 'unbind', 'retry-shortcut'])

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

// —— 解除绑定要点两次 ——
const sidePanel = ref(null)
const confirmingUnbind = ref(false)
const unbindButton = ref(null)
const cancelButton = ref(null)
async function askUnbind(asking) {
  confirmingUnbind.value = asking
  await nextTick()
  ;(asking ? cancelButton : unbindButton).value?.focus()
}
function unbind() {
  emit('unbind')
  // 按钮随确认一起消失，焦点交回面板，否则 Esc 关不掉它
  sidePanel.value.focus()
}
// 确认到一半又导入了新链接，之前的确认不算数
watch(
  () => settings.token,
  () => (confirmingUnbind.value = false),
)

// —— 调外观时整个面板让开，只留正在调的那一项 ——
const ADJUST_KEYS = /^(Arrow|Page|Home|End|Enter| )/
// 可能拖到这一项外面才松手，也可能被触摸滑动、切走窗口打断，所以在整个窗口上等
const STOP_EVENTS = ['pointerup', 'pointercancel', 'blur']
const adjusting = ref('')
let returnTimer = null
function startAdjust(event) {
  const item = event.target.closest('[data-adjust]')
  if (!item || (event.type === 'keydown' && !ADJUST_KEYS.test(event.key))) return
  clearTimeout(returnTimer)
  adjusting.value = item.dataset.adjust
  preview.value = item.dataset.look
}
/** 停手后留一会儿看效果，再把面板放回来 */
function stopAdjust() {
  if (!adjusting.value) return
  clearTimeout(returnTimer)
  returnTimer = setTimeout(() => (adjusting.value = preview.value = ''), 1000)
}
onMounted(() => STOP_EVENTS.forEach((name) => addEventListener(name, stopAdjust)))
onBeforeUnmount(() => {
  STOP_EVENTS.forEach((name) => removeEventListener(name, stopAdjust))
  clearTimeout(returnTimer)
  preview.value = ''
})
const fadeClass = () => ['transition-opacity duration-150', adjusting.value && 'opacity-0']
const adjustClass = (name) => [
  '-mx-2.5 rounded-xl px-2.5 py-1.5 transition duration-150',
  adjusting.value === name ? 'bg-panel/92 ring-1 ring-line' : adjusting.value && 'opacity-0',
]

const percent = (value) => `${Math.round(value * 100)}%`
const px = (value) => `${value}px`
const seconds = (value) => (value ? `${value}秒` : '不淡出')
</script>

<template>
  <SidePanel ref="sidePanel" title="设置" subtitle="修改会自动保存" :peek="Boolean(adjusting)" @close="emit('close')">
    <div class="grid gap-5 pb-2">
      <section :class="['grid gap-3', fadeClass()]">
        <p class="section-title">直播间</p>
        <div class="rounded-2xl bg-glass p-3 ring-1 ring-line">
          <div class="flex items-center gap-3">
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
              v-if="settings.token && !confirmingUnbind"
              ref="unbindButton"
              type="button"
              class="pill-btn pill-ghost h-7 flex-none px-3 text-xs"
              @click="askUnbind(true)"
            >
              解除
            </button>
          </div>
          <div
            v-if="confirmingUnbind"
            class="mt-3 border-t border-line pt-2.5 animate-fade"
            role="alertdialog"
            aria-label="确认解除绑定"
            @keydown.esc.stop="askUnbind(false)"
          >
            <p class="text-xs leading-relaxed text-soft">
              解除后进不了私密房间，也不能禁麦{{
                inVoice ? '，语音会断开' : ''
              }}。想恢复要回网页推流页重新生成导入链接。
            </p>
            <div class="mt-2 flex justify-end gap-2">
              <button
                ref="cancelButton"
                type="button"
                class="pill-btn pill-ghost h-8 px-3.5 text-xs"
                @click="askUnbind(false)"
              >
                取消
              </button>
              <button type="button" class="pill-btn pill-danger h-8 px-3.5 text-xs" @click="unbind">解除绑定</button>
            </div>
          </div>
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

      <section class="grid" @pointerdown="startAdjust" @keydown="startAdjust" @keyup="stopAdjust">
        <p :class="['section-title mb-1.5', fadeClass()]">外观</p>
        <div data-adjust="opacity" data-look="normal" :class="adjustClass('opacity')">
          <RangeField v-model="settings.opacity" label="背景浓度" :max="0.95" :format="percent" />
        </div>
        <div data-adjust="lockedOpacity" data-look="locked" :class="adjustClass('lockedOpacity')">
          <RangeField v-model="settings.lockedOpacity" label="锁定后背景" :max="0.95" :format="percent" />
        </div>
        <div data-adjust="lockedBubbles" data-look="locked" :class="adjustClass('lockedBubbles')">
          <ToggleField
            v-model="settings.lockedBubbles"
            label="锁定后保留弹幕底色"
            hint="关掉后锁定时只剩带描边的文字，对游戏画面遮挡最少"
          />
        </div>
        <div data-adjust="fontSize" data-look="normal" :class="adjustClass('fontSize')">
          <RangeField v-model="settings.fontSize" label="弹幕字号" :min="12" :max="28" :step="1" :format="px" />
        </div>
      </section>

      <section :class="['grid gap-3', fadeClass()]">
        <p class="section-title">弹幕</p>
        <RangeField v-model="settings.maxMessages" label="最多显示" :min="5" :max="200" :step="5" />
        <RangeField v-model="settings.fadeSeconds" label="自动淡出" :max="300" :step="10" :format="seconds" />
        <ToggleField v-model="settings.showTime" label="显示弹幕时间" />
        <ToggleField v-model="settings.showImages" label="显示图片弹幕" />
        <ToggleField v-model="settings.showSystem" label="显示进出房间提示" />
      </section>

      <section :class="['grid gap-3', fadeClass()]">
        <p class="section-title">语音</p>
        <div class="grid gap-1.5">
          <label :for="ids.voiceName" class="label">语音房里显示的名字</label>
          <input :id="ids.voiceName" v-model="settings.voiceName" class="field" maxlength="32" />
        </div>
      </section>

      <section :class="['grid gap-3', fadeClass()]">
        <p class="section-title">快捷键</p>
        <div v-for="(shortcut, id) in shortcuts" :key="id" class="grid gap-1">
          <div class="flex items-center gap-2">
            <span class="min-w-0 flex-1 text-[13px]">{{ shortcut.label }}</span>
            <kbd
              :class="[
                'flex-none rounded-md px-1.5 py-0.5 font-mono text-[11px] ring-1',
                shortcut.taken
                  ? 'bg-danger/10 text-danger line-through ring-danger/40'
                  : 'bg-black/25 text-soft ring-line',
              ]"
              >{{ shortcut.keys }}</kbd
            >
          </div>
          <div v-if="shortcut.taken" class="flex items-center gap-2">
            <p class="min-w-0 flex-1 text-[11px] leading-snug text-danger">
              被其他软件占用，按了没反应。关掉那个软件后点重试
            </p>
            <button
              type="button"
              class="pill-btn pill-ghost h-7 flex-none px-3 text-xs"
              :aria-label="`重试 ${shortcut.keys}`"
              @click="emit('retry-shortcut', id)"
            >
              重试
            </button>
          </div>
        </div>
        <p class="text-[11px] leading-relaxed text-faint">
          玩游戏时也能用，不管浮窗有没有锁定。开关麦克风要先进入语音房。
        </p>
      </section>

      <section :class="['grid gap-3', fadeClass()]">
        <p class="section-title">窗口</p>
        <ToggleField v-model="settings.alwaysOnTop" label="始终置顶" />
        <ToggleField
          v-model="settings.clickThrough"
          label="锁定后鼠标穿透"
          :hint="`锁定时点击会落到下面的游戏或窗口上，用${shortcuts.lock.taken ? '' : ` ${shortcuts.lock.keys} 或`}托盘菜单解锁`"
        />
        <p
          v-if="shortcuts.lock.taken && settings.clickThrough"
          class="rounded-xl bg-danger/10 px-3 py-2 text-[11px] leading-snug text-danger ring-1 ring-danger/30"
          role="alert"
        >
          {{ shortcuts.lock.keys }} 被其他软件占用，锁定后浮窗点不到，只能右键托盘图标，选「锁定 / 解锁浮窗」来解锁
        </p>
        <p class="text-[11px] leading-relaxed text-faint">关闭窗口会隐藏到托盘，从托盘菜单退出。</p>
      </section>

      <p :class="['text-center text-[11px] text-faint', fadeClass()]">CraftWyrd 弹幕助手 · v{{ version }}</p>
    </div>
  </SidePanel>
</template>
