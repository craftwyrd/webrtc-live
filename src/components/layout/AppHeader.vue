<script setup>
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { LogIn, Video } from '@lucide/vue'
import { useAuth } from '@/composables/useAuth'
import UiButton from '@/components/ui/UiButton.vue'
import AccountMenu from './AccountMenu.vue'
import BrandMark from './BrandMark.vue'

defineProps({
  /** 观看页使用更宽的内容区 */
  wide: { type: Boolean, default: false },
  /** 显示账号菜单 */
  account: { type: Boolean, default: true },
})

const route = useRoute()
const { user, isAdmin } = useAuth()

const links = computed(() => [
  { to: '/', label: '直播大厅', show: true },
  { to: '/publish', label: '我的直播间', show: Boolean(user.value) },
  { to: '/admin', label: '管理后台', show: isAdmin.value },
])
const onPublishPage = computed(() => route.path === '/publish')
const onLoginPage = computed(() => route.path === '/login')
</script>

<template>
  <header class="sticky top-0 z-30 border-b-2 border-dashed border-line bg-white/80 backdrop-blur-md">
    <div
      :class="[
        'mx-auto flex min-h-[70px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2 sm:px-7',
        wide ? 'max-w-[1400px]' : 'max-w-[1200px]',
      ]"
    >
      <slot name="start">
        <BrandMark />
        <nav class="flex gap-1.5 text-sm max-md:order-last max-md:w-full" aria-label="主导航">
          <template v-for="link in links" :key="link.to">
            <RouterLink
              v-if="link.show"
              :to="link.to"
              class="rounded-full px-[18px] py-2 font-medium text-muted hover:bg-pink-50 hover:text-pink-ink"
              exact-active-class="!bg-pink-100 !font-bold !text-pink-ink"
            >
              {{ link.label }}
            </RouterLink>
          </template>
        </nav>
      </slot>

      <div class="ml-auto flex items-center gap-2.5">
        <slot name="actions">
          <UiButton v-if="user && !onPublishPage" to="/publish" variant="candy" class="max-sm:hidden">
            <Video class="size-4" aria-hidden="true" />我要开播
          </UiButton>
          <UiButton
            v-if="!user && !onLoginPage"
            :to="{ path: '/login', query: { next: route.fullPath } }"
            variant="ghost"
          >
            <LogIn class="size-4" aria-hidden="true" />登录
          </UiButton>
        </slot>
        <AccountMenu v-if="account && user" />
      </div>
    </div>
  </header>
</template>
