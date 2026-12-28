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
        'mx-auto flex min-h-[70px] items-center gap-x-5 px-4 py-2 max-md:min-h-[60px] max-md:gap-x-2 sm:px-7',
        wide ? 'max-w-[1920px]' : 'max-w-[1200px]',
      ]"
    >
      <slot name="start">
        <!-- 手机上只占一行：登录后有导航，不再显示站标；未登录时只有一个页面，不显示导航 -->
        <BrandMark :class="user && 'max-md:hidden'" />
        <nav :class="['flex gap-1.5 text-sm max-md:-ml-2 max-md:gap-0', !user && 'max-md:hidden']" aria-label="主导航">
          <template v-for="link in links" :key="link.to">
            <RouterLink
              v-if="link.show"
              :to="link.to"
              class="rounded-full px-[18px] py-2 font-medium whitespace-nowrap max-md:px-2.5 max-md:text-[13px] text-muted hover:bg-pink-50 hover:text-pink-ink"
              exact-active-class="!bg-pink-100 !font-bold !text-pink-ink"
            >
              {{ link.label }}
            </RouterLink>
          </template>
        </nav>
      </slot>

      <!-- 用户名很长时收窄账号按钮，不把顶栏撑出屏幕 -->
      <div :class="['ml-auto flex items-center gap-2.5', account && user && 'min-w-0 [&>button]:min-w-0']">
        <slot name="actions">
          <!-- 管理员的导航多一项，窄屏放不下这个按钮；导航里的“我的直播间”去的是同一页 -->
          <UiButton
            v-if="user && !onPublishPage"
            to="/publish"
            variant="candy"
            :class="isAdmin ? 'max-lg:hidden' : 'max-sm:hidden'"
          >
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
