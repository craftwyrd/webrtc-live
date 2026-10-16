<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ChevronDown, KeyRound, LogOut, ShieldCheck, UserRound } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { signOut, useAuth } from '../composables/useAuth'
import ChangePasswordDialog from './ChangePasswordDialog.vue'

const auth = useAuth()
const route = useRoute()
const router = useRouter()
const menuId = useId()
const root = ref(null)
const trigger = ref(null)
const menu = ref(null)
const open = ref(false)
const editingPassword = ref(false)
const signingOut = ref(false)
const error = ref('')
const roleLabel = computed(() => auth.user?.role === 'admin' ? '管理员' : '个人账户')

function closeMenu(restoreFocus = false) {
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}

async function openMenu(last = false) {
  open.value = true
  error.value = ''
  await nextTick()
  const items = menu.value?.querySelectorAll('[role="menuitem"]')
  items?.[last ? items.length - 1 : 0]?.focus()
}

function menuKeydown(event) {
  const items = [...menu.value.querySelectorAll('[role="menuitem"]')]
  const index = items.indexOf(document.activeElement)
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault()
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[target]?.focus()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    closeMenu(true)
  } else if (event.key === 'Tab') closeMenu(true)
}

function outsidePointer(event) {
  if (!root.value?.contains(event.target)) closeMenu()
}

function focusOut(event) {
  if (!root.value?.contains(event.relatedTarget)) closeMenu()
}

function editPassword() {
  closeMenu()
  editingPassword.value = true
}

async function closePassword() {
  editingPassword.value = false
  await nextTick()
  trigger.value?.focus()
}

async function logout() {
  if (signingOut.value) return
  signingOut.value = true
  error.value = ''
  const next = route.fullPath
  try {
    await signOut()
    await router.replace({ path: '/login', query: { next } })
  } catch (reason) {
    error.value = reason.message || '退出失败，请重试'
  } finally { signingOut.value = false }
}

watch(() => route.fullPath, () => { closeMenu(); editingPassword.value = false })
onMounted(() => document.addEventListener('pointerdown', outsidePointer))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outsidePointer))
</script>

<template>
  <div ref="root" class="user-menu" @focusout="focusOut">
    <button ref="trigger" type="button" class="user-menu-trigger" :aria-label="`${auth.user?.username}，账户菜单`" aria-haspopup="menu" :aria-expanded="open" :aria-controls="menuId" @click="open ? closeMenu() : openMenu()" @keydown.down.prevent="openMenu()" @keydown.up.prevent="openMenu(true)" @keydown.esc="closeMenu()">
      <span class="user-menu-avatar"><UserRound :size="17" aria-hidden="true" /></span>
      <span class="user-menu-name" :title="auth.user?.username">{{ auth.user?.username }}</span>
      <ChevronDown :size="15" class="user-menu-chevron" aria-hidden="true" />
    </button>
    <Transition name="user-menu-pop">
      <div v-if="open" class="user-menu-popover">
        <div class="user-menu-identity"><span>{{ auth.user?.username }}</span><small><ShieldCheck v-if="auth.user?.role === 'admin'" :size="13" aria-hidden="true" />{{ roleLabel }}</small></div>
        <div :id="menuId" ref="menu" role="menu" aria-label="账户操作" @keydown="menuKeydown">
          <button type="button" role="menuitem" tabindex="-1" class="user-menu-item" @click="editPassword"><KeyRound :size="18" aria-hidden="true" /><span>修改密码</span></button>
          <div class="user-menu-divider" role="separator" />
          <button type="button" role="menuitem" tabindex="-1" class="user-menu-item user-menu-logout" :aria-disabled="signingOut" @click="logout"><LogOut :size="18" aria-hidden="true" /><span>{{ signingOut ? '正在退出…' : '退出登录' }}</span></button>
        </div>
        <p v-if="error" class="user-menu-error" role="alert">{{ error }}</p>
      </div>
    </Transition>
    <ChangePasswordDialog v-if="editingPassword" @close="closePassword" />
  </div>
</template>

<style scoped>
.user-menu { --menu-ink: #21372e; --menu-muted: #65766d; --menu-line: #e0e8e2; --menu-accent: #176d53; position: relative; flex-shrink: 0; }
.user-menu .user-menu-trigger { display: flex; align-items: center; gap: 10px; min-height: 44px; max-width: min(232px, 100%); padding: 5px 10px 5px 5px; border: 1px solid transparent; border-radius: 9px; color: #edf6f0; background: transparent; font: inherit; font-size: 13px; cursor: pointer; transition: background 150ms, border-color 150ms; }
.user-menu .user-menu-trigger:hover, .user-menu-trigger[aria-expanded="true"] { border-color: #4e6557; background: #2b4035; }
.user-menu-avatar { display: grid; place-items: center; flex-shrink: 0; width: 32px; height: 32px; border: 1px solid #4e6557; border-radius: 50%; background: #304c3e; color: #c1dfce; }
.user-menu-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.user-menu-chevron { flex-shrink: 0; color: #b4cbbd; transition: transform 160ms ease; }
[aria-expanded="true"] .user-menu-chevron { transform: rotate(180deg); }
.user-menu-popover { position: absolute; z-index: 50; top: calc(100% + 10px); right: 0; width: 248px; max-width: calc(100vw - 32px); padding: 7px; border: 1px solid var(--menu-line); border-radius: 14px; background: #fcfdfb; color: var(--menu-ink); box-shadow: 0 16px 48px #132b2529, 0 3px 10px #132b2510; transform-origin: top right; }
.user-menu-identity { display: grid; gap: 6px; margin: 0 5px 5px; padding: 12px 8px 16px; border-bottom: 1px solid var(--menu-line); }
.user-menu-identity > span { overflow-wrap: anywhere; font-size: 14px; font-weight: 600; }
.user-menu-identity small { display: flex; align-items: center; gap: 5px; color: var(--menu-muted); font-size: 12px; }
.user-menu .user-menu-item { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 46px; padding: 11px 13px; border: 0; border-radius: 8px; background: transparent; color: var(--menu-ink); font: inherit; font-size: 14px; text-align: left; cursor: pointer; transition: background 130ms; }
.user-menu-item > svg { color: var(--menu-accent); }
.user-menu .user-menu-item:hover, .user-menu .user-menu-item:focus-visible { background: #eaf3ed; color: var(--menu-accent); }
.user-menu .user-menu-item:focus-visible { outline: 2px solid var(--menu-accent); outline-offset: -2px; }
.user-menu-divider { height: 1px; margin: 5px 12px; background: var(--menu-line); }
.user-menu .user-menu-logout, .user-menu-logout > svg { color: #9d4738; }
.user-menu .user-menu-logout:hover, .user-menu .user-menu-logout:focus-visible { background: #faeee9; color: #853b30; }
.user-menu-error { margin: 6px 12px; color: #9d4738; font-size: 12px; line-height: 1.6; }
.user-menu button { touch-action: manipulation; }
.user-menu-pop-enter-active, .user-menu-pop-leave-active { transition: opacity 150ms, transform 150ms; }
.user-menu-pop-enter-from, .user-menu-pop-leave-to { opacity: 0; transform: translateY(-5px) scale(.98); }
@media (max-width: 680px) { .user-menu .user-menu-trigger { gap: 7px; max-width: min(172px, 100%); } }
@media (prefers-reduced-motion: reduce) { .user-menu *, .user-menu-pop-enter-active, .user-menu-pop-leave-active { transition: none; } }
</style>
