<script setup>
import { ref } from 'vue'
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter } from 'vue-router'
import { DropdownMenuLabel, DropdownMenuSeparator } from 'reka-ui'
import { ChevronDown, KeyRound, LogOut, ShieldCheck } from '@lucide/vue'
import { signOut, useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiMenu from '@/components/ui/UiMenu.vue'
import UiMenuItem from '@/components/ui/UiMenuItem.vue'
import ChangePasswordDialog from './ChangePasswordDialog.vue'

const route = useRoute()
const router = useRouter()
const { user, isAdmin } = useAuth()
const { toast } = useToast()
const passwordOpen = ref(false)
const signingOut = ref(false)

async function logout() {
  if (signingOut.value) return
  signingOut.value = true
  const next = route.fullPath
  try {
    // 先离开当前页面：正在直播或有内容没保存时页面会先问一下，选择留下就不退出。
    // 登录页没加载出来由路由处理（刚发新版时会换成新页面），这里照样要退出
    const failure = await router.replace({ path: '/login', query: { next } }).catch(() => null)
    if (isNavigationFailure(failure, NavigationFailureType.aborted)) return
    await signOut()
  } catch (reason) {
    toast.error(reason.message || '退出失败，请重试')
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <UiMenu>
    <template #trigger>
      <button
        type="button"
        class="flex min-h-[46px] max-w-[220px] items-center gap-2 rounded-full border-2 border-line bg-white py-0 pr-3.5 pl-1.5 text-sm font-medium hover:border-pink-300 data-[state=open]:border-pink-300"
        :aria-label="`${user?.username}，账号菜单`"
      >
        <UiAvatar :name="user?.username" :color="isAdmin ? 'lavender' : 'pink'" ears />
        <span class="truncate max-sm:hidden">{{ user?.username }}</span>
        <ChevronDown class="size-4 flex-none text-pink-400" aria-hidden="true" />
      </button>
    </template>

    <DropdownMenuLabel class="px-3.5 pt-2.5 pb-2">
      <span class="block truncate font-bold text-ink">{{ user?.username }}</span>
      <span class="mt-0.5 flex items-center gap-1 text-xs text-muted">
        <ShieldCheck v-if="isAdmin" class="size-3.5" aria-hidden="true" />
        {{ isAdmin ? '管理员' : '个人账号' }}
      </span>
    </DropdownMenuLabel>
    <DropdownMenuSeparator class="mx-3 my-1 border-t-2 border-dashed border-line" />
    <UiMenuItem :icon="KeyRound" @select="passwordOpen = true">修改密码</UiMenuItem>
    <UiMenuItem :icon="LogOut" danger :disabled="signingOut" @select="logout">
      {{ signingOut ? '正在退出…' : '退出登录' }}
    </UiMenuItem>
  </UiMenu>
  <ChangePasswordDialog v-model:open="passwordOpen" />
</template>
