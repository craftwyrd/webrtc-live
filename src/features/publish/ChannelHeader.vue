<script setup>
import { computed, ref, watch } from 'vue'
import { Copy, KeyRound, MessagesSquare, PencilLine, ShieldCheck } from '@lucide/vue'
import { fetchRoom } from '@/api/rooms'
import { useAuth } from '@/composables/useAuth'
import { useToast } from '@/composables/useToast'
import { copyText } from '@/lib/clipboard'
import { formatDateTime } from '@/lib/format'
import { createDefaultRoom, watchUrl } from '@/lib/rooms'
import UiAvatar from '@/components/ui/UiAvatar.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import ObsDialog from './ObsDialog.vue'
import OverlayDialog from './OverlayDialog.vue'
import RoomAccessDialog from './RoomAccessDialog.vue'
import RoomProfileDialog from './RoomProfileDialog.vue'
import { usePublishSession } from './usePublishSession'

const session = usePublishSession()
const { user } = useAuth()
const { toast } = useToast()
const room = ref(null)
const dialog = ref('')
let version = 0

const grant = computed(() => session.currentGrant.value)
const grantLabel = computed(() => {
  if (session.isAdmin.value) return '管理员 · 可直接开播'
  if (grant.value?.mode === 'temporary') return `临时授权 · ${formatDateTime(grant.value.expiresAt)} 到期`
  return '已授权 · 长期'
})

watch(() => grant.value?.roomId, loadRoom, { immediate: true })

// 授权失效时关闭对话框
watch(grant, (value) => {
  if (!value) dialog.value = ''
})

async function loadRoom() {
  const current = ++version
  if (!grant.value) {
    room.value = null
    return
  }
  const { app, stream } = grant.value
  room.value = createDefaultRoom(app, stream)
  try {
    const loaded = await fetchRoom(app, stream)
    if (current === version && loaded) room.value = loaded
  } catch {
    // 读不到资料时显示默认值
  }
}

async function copyWatchLink() {
  try {
    await copyText(watchUrl(grant.value.app, grant.value.stream))
    toast.success('观看链接已复制')
  } catch (reason) {
    toast.error(reason.message)
  }
}

function dialogModel(name) {
  return computed({
    get: () => dialog.value === name,
    set: (open) => {
      dialog.value = open ? name : ''
    },
  })
}
const profileOpen = dialogModel('profile')
const accessOpen = dialogModel('access')
const obsOpen = dialogModel('obs')
const overlayOpen = dialogModel('overlay')
</script>

<template>
  <UiCard v-if="grant && room" stitch tape="pink" class="flex flex-wrap items-center gap-[18px] px-[26px] py-[22px]">
    <UiAvatar :name="room.host.name || user?.username" :color="room.host.color" :size="64" ears />
    <div class="min-w-0 flex-[1_1_260px]">
      <div class="flex flex-wrap items-center gap-2">
        <h1 class="sticker-text min-w-0 text-[28px] leading-tight">{{ room.title }}</h1>
        <UiBadge tone="mint">{{ grantLabel }}</UiBadge>
        <UiBadge :tone="room.visibility === 'private' ? 'lilac' : 'pink'">
          {{ room.visibility === 'private' ? '私密房间' : '公开房间' }}
        </UiBadge>
      </div>
      <div class="mt-1 flex flex-wrap items-center gap-x-1 text-[13px] text-muted">
        <p>
          房间地址 <code class="font-mono">{{ grant.roomId }}</code>
          <template v-if="room.visibility === 'private'"> · 受邀的朋友登录后能看</template>
        </p>
        <UiButton size="sm" variant="plain" class="!px-2.5 lg:!min-h-7" @click="copyWatchLink">
          <Copy class="size-3.5" aria-hidden="true" />复制观看链接
        </UiButton>
      </div>
    </div>
    <div class="flex flex-wrap gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:*:px-1 max-sm:*:text-[13px]">
      <UiButton v-if="grant.mode === 'permanent'" variant="ghost" @click="dialog = 'profile'">
        <PencilLine class="size-4" aria-hidden="true" />房间资料
      </UiButton>
      <UiButton variant="ghost" @click="dialog = 'access'">
        <ShieldCheck class="size-4" aria-hidden="true" />观看权限与邀请
      </UiButton>
      <UiButton variant="soft" @click="dialog = 'obs'">
        <KeyRound class="size-4" aria-hidden="true" />用 OBS 推流
      </UiButton>
      <UiButton variant="ghost" @click="dialog = 'overlay'">
        <MessagesSquare class="size-4" aria-hidden="true" />桌面弹幕助手
      </UiButton>
    </div>

    <RoomProfileDialog v-model:open="profileOpen" :target="grant" @saved="room = { ...room, ...$event }" />
    <RoomAccessDialog
      v-model:open="accessOpen"
      :target="grant"
      @saved="room = { ...room, visibility: $event.visibility }"
    />
    <ObsDialog v-model:open="obsOpen" :grant="grant" :is-admin="session.isAdmin.value" />
    <OverlayDialog v-model:open="overlayOpen" :grant="grant" />
  </UiCard>
</template>
