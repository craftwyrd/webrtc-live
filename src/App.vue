<script setup>
import { onMounted } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import { TooltipProvider } from 'reka-ui'
import { loadAuth } from '@/composables/useAuth'
import { startError } from '@/router'
import AppHeader from '@/components/layout/AppHeader.vue'
import PetalRain from '@/components/layout/PetalRain.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import UiToastHost from '@/components/ui/UiToastHost.vue'

const route = useRoute()

function reload() {
  window.location.reload()
}

onMounted(() => {
  loadAuth().catch(() => {})
})
</script>

<template>
  <TooltipProvider :delay-duration="300">
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:shadow-float"
    >
      跳到主要内容
    </a>
    <PetalRain />
    <AppHeader v-if="route.meta.header !== false" />
    <main id="main-content" class="relative z-[1]">
      <UiEmpty
        v-if="startError && !route.matched.length"
        class="pt-24"
        title="页面没能打开"
        :description="startError"
        kao="(｡•́︿•̀｡)"
        role="alert"
      >
        <UiButton variant="candy" @click="reload">重新加载</UiButton>
      </UiEmpty>
      <RouterView v-else />
    </main>
    <UiToastHost />
  </TooltipProvider>
</template>
