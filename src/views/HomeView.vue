<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RefreshCw, Search } from '@lucide/vue'
import { fetchDirectory } from '@/api/rooms'
import { useAppConfig } from '@/composables/useAppConfig'
import { useAuth } from '@/composables/useAuth'
import UiButton from '@/components/ui/UiButton.vue'
import UiEmpty from '@/components/ui/UiEmpty.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import UiSticker from '@/components/ui/UiSticker.vue'
import CatMascot from '@/features/home/CatMascot.vue'
import OfflineRoomItem from '@/features/home/OfflineRoomItem.vue'
import RoomCard from '@/features/home/RoomCard.vue'

const REFRESH_INTERVAL = 15000
// 连续约 1 分钟（到第 4 次自动刷新）都拿不到，才当作直播状态未知
const STATUS_GRACE = REFRESH_INTERVAL * 3.5
const FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'public', label: '公开' },
  { value: 'private', label: '我被邀请的' },
]

const config = useAppConfig()
const { user } = useAuth()
const rooms = ref([])
const statusAvailable = ref(false)
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const filter = ref('all')
const search = ref('')
let timer = null
/** 上次拿到直播状态的时间 */
let statusAt = 0

const greeting = computed(() => {
  const hour = new Date().getHours()
  const period =
    hour < 6 ? '夜深了' : hour < 11 ? '早上好呀' : hour < 14 ? '中午好呀' : hour < 18 ? '下午好呀' : '晚上好呀'
  return user.value ? `${period}，${user.value.username}` : `${period}，欢迎光临`
})

const matchingRooms = computed(() => {
  const query = search.value.trim().toLowerCase()
  return rooms.value.filter((room) => {
    if (filter.value !== 'all' && (room.visibility === 'private') !== (filter.value === 'private')) return false
    if (!query) return true
    return `${room.title} ${room.description} ${room.host.name} ${room.id}`.toLowerCase().includes(query)
  })
})
// 直播状态不可用时，所有房间都放在主列表里
const liveRooms = computed(() =>
  statusAvailable.value ? matchingRooms.value.filter((room) => room.live) : matchingRooms.value,
)
const offlineRooms = computed(() => (statusAvailable.value ? matchingRooms.value.filter((room) => !room.live) : []))
/** 手机上空间有限，有私密房间可筛时才显示筛选 */
const showFilter = computed(() => filter.value !== 'all' || rooms.value.some((room) => room.visibility === 'private'))
const liveCount = computed(() => {
  if (!loaded.value || !statusAvailable.value) return null
  return rooms.value.filter((room) => room.live).length
})

/** 偶尔拿不到时沿用上次的结果，房间不会一下子全变成“状态未知” */
function keepStatus() {
  return statusAvailable.value && Date.now() - statusAt < STATUS_GRACE
}

async function refresh() {
  if (loading.value) return
  loading.value = true
  try {
    const directory = await fetchDirectory()
    error.value = ''
    if (directory.liveStatusAvailable) statusAt = Date.now()
    else if (keepStatus()) return
    rooms.value = directory.rooms || []
    statusAvailable.value = Boolean(directory.liveStatusAvailable)
  } catch (reason) {
    error.value = reason.message
    statusAvailable.value = keepStatus()
  } finally {
    loaded.value = true
    loading.value = false
  }
}

onMounted(() => {
  refresh()
  timer = window.setInterval(refresh, REFRESH_INTERVAL)
})
onBeforeUnmount(() => window.clearInterval(timer))
</script>

<template>
  <div class="mx-auto max-w-[1200px] px-4 pb-14 sm:px-7">
    <!-- 欢迎区 -->
    <section
      class="lace relative mt-7 flex items-center justify-between gap-7 max-md:flex-wrap max-sm:mt-3 max-sm:flex-nowrap max-sm:gap-2 max-sm:rounded-t-3xl max-sm:px-5 max-sm:pt-4 max-sm:pb-4 max-sm:-outline-offset-[7px] rounded-t-[36px] bg-[linear-gradient(135deg,#ffe9f2_0%,#fff4f8_50%,#f5eeff_100%)] px-7 pt-11 pb-13 outline-2 -outline-offset-[12px] outline-stitch outline-dashed [--lace-color:#ffe9f2] sm:px-12"
    >
      <UiSticker kind="bow" :size="58" class="max-sm:hidden top-[22px] left-[52%] animate-float [--r:-16deg]" />
      <UiSticker kind="sparkle" color="#FFD66B" class="max-sm:hidden top-[34px] right-9 animate-twinkle" />
      <UiSticker
        kind="sparkle"
        color="#C9B3FF"
        :size="16"
        class="max-sm:hidden bottom-10 left-[46%] animate-twinkle [animation-delay:0.7s]"
      />
      <UiSticker
        kind="heart"
        color="#FF95BF"
        :size="14"
        class="max-sm:hidden top-7 left-7 animate-twinkle [animation-delay:1.2s]"
      />

      <div class="relative max-w-[580px] min-w-0">
        <span
          class="inline-flex items-center gap-1.5 rounded-full border-2 border-pink-200 bg-white px-3 py-1 text-xs font-bold text-pink-ink"
        >
          {{ greeting }} <span class="kao" aria-hidden="true">(｡•ᴗ•｡)♡</span>
        </span>
        <h1 class="sticker-text mt-[18px] text-[clamp(34px,4.6vw,52px)] leading-[1.3] max-sm:mt-2.5 max-sm:text-[22px]">
          今晚想和谁<br />一起看直播呢？
        </h1>
        <p class="mt-3.5 text-[15px] leading-[1.9] text-muted max-sm:hidden">
          挑一间亮着小灯的房间坐下来吧～<br />公开房间不用登录，私密房间凭邀请入座。
        </p>
      </div>
      <CatMascot :live-count="liveCount" />
    </section>

    <!-- 工具栏 -->
    <div
      class="mt-11 mb-[22px] flex flex-wrap items-center justify-between gap-3.5 max-sm:mt-8 max-sm:mb-3.5 max-sm:gap-2.5"
    >
      <h2 class="sticker-text flex items-center gap-2 text-[26px] max-sm:text-[22px]">
        <svg class="size-[26px] text-pink-400" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M12 2c.6 4.6 2.4 7.4 10 10-7.6 2.6-9.4 5.4-10 10-.6-4.6-2.4-7.4-10-10 7.6-2.6 9.4-5.4 10-10z"
          />
        </svg>
        {{ statusAvailable ? '正在直播' : '直播间' }}
        <span v-if="liveCount" class="rounded-full t-pink px-2.5 font-sans text-sm leading-6 font-bold sm:hidden">{{
          liveCount
        }}</span>
      </h2>
      <div class="flex flex-wrap items-center gap-2.5 max-sm:w-full">
        <UiSegmented
          v-model="filter"
          :options="FILTERS"
          label="筛选直播间"
          :class="['max-sm:order-last', !showFilter && 'max-sm:hidden']"
        />
        <label
          class="flex min-h-[46px] items-center gap-2 rounded-full border-2 border-line bg-white px-4 text-pink-400 max-sm:min-w-0 max-sm:flex-[1_1_60%] focus-within:border-pink-300 focus-within:shadow-[0_0_0_4px_var(--color-pink-50)]"
        >
          <Search class="size-4" aria-hidden="true" />
          <input
            v-model="search"
            type="search"
            aria-label="搜索直播间或主播"
            placeholder="找房间，或找主播～"
            class="w-[200px] bg-transparent text-sm text-ink outline-none max-sm:w-full pointer-coarse:text-base"
          />
        </label>
        <UiButton icon variant="ghost" aria-label="刷新直播间列表" :disabled="loading" @click="refresh">
          <RefreshCw :class="['size-4', loading && 'animate-spin']" aria-hidden="true" />
        </UiButton>
      </div>
    </div>

    <p v-if="error" class="mb-5 flex items-center gap-3 rounded-2xl t-danger px-4 py-3 text-sm" role="alert">
      <span>
        {{ error }}
        <span v-if="rooms.length" class="block text-xs">
          {{ statusAvailable ? '先显示上次刷新的结果' : '直播状态暂时未知，房间仍然可以进入哦' }}
        </span>
      </span>
      <UiButton size="sm" variant="ghost" class="ml-auto flex-none" @click="refresh">重试</UiButton>
    </p>
    <p v-else-if="loaded && !statusAvailable" class="mb-5 rounded-2xl t-butter px-4 py-3 text-sm" role="status">
      暂时拿不到直播状态，房间仍然可以进入哦。
    </p>

    <!-- 正在直播 -->
    <section
      aria-label="正在直播"
      :class="[
        'grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-x-6 gap-y-[30px] max-sm:gap-3',
        liveRooms.length > 1 && 'max-sm:grid-cols-2',
      ]"
    >
      <RoomCard
        v-for="(room, index) in liveRooms"
        :key="room.id"
        :room="room"
        :status-available="statusAvailable"
        :tape="index % 2 ? 'lilac' : 'pink'"
      />
      <div
        v-if="!liveRooms.length"
        class="col-span-full rounded-[28px] border-2 border-dashed border-pink-300 bg-white/70"
      >
        <UiEmpty v-if="!loaded" title="正在找直播间…" kao="(っ˘ω˘ς )" />
        <UiEmpty
          v-else-if="!statusAvailable && !rooms.length"
          title="暂时读不到直播间"
          description="每 15 秒会自动重试，也可以手动刷新"
          kao="(｡•́︿•̀｡)"
        />
        <UiEmpty
          v-else-if="search || filter !== 'all'"
          title="这里空空的呢"
          description="换个关键词或筛选条件试试吧"
          kao="(｡•́︿•̀｡)"
        />
        <UiEmpty
          v-else
          title="现在还没有人在直播"
          :description="
            offlineRooms.length
              ? '下面的常驻小房间开播后会出现在这里'
              : '长期授权的主播有固定房间，临时直播开播后也会出现在这里'
          "
          kao="(˘ω˘)zzZ"
        />
      </div>
    </section>

    <!-- 常驻小房间 -->
    <section v-if="offlineRooms.length" class="mt-13 max-sm:mt-8">
      <div class="flex flex-wrap items-baseline justify-between gap-4">
        <h2 class="sticker-text text-2xl max-sm:text-[22px]">常驻小房间</h2>
        <span class="text-[13px] text-muted max-sm:hidden">
          主播在休息中 · 开播后会出现在上面 <span class="kao" aria-hidden="true">(˘ω˘)zzZ</span>
        </span>
      </div>
      <div class="mt-[18px] grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 max-sm:mt-3 max-sm:gap-2.5">
        <OfflineRoomItem v-for="room in offlineRooms" :key="room.id" :room="room" />
      </div>
    </section>

    <!-- 开播引导 -->
    <section
      class="relative mt-14 flex flex-wrap items-center justify-between gap-5 rounded-[32px] max-sm:mt-9 max-sm:gap-3.5 max-sm:px-5 max-sm:py-5 border-2 border-white bg-[linear-gradient(120deg,#ffe0ee,#f1e8ff)] px-7 py-8 shadow-soft outline-2 -outline-offset-[10px] outline-stitch outline-dashed sm:px-10"
    >
      <UiSticker kind="bow" color="#C9B3FF" :size="50" class="-top-[22px] right-[28%] animate-float [--r:10deg]" />
      <div>
        <h2 class="sticker-text text-[26px] max-sm:text-xl">也想拥有自己的小房间吗？</h2>
        <p class="mt-2 text-sm text-muted">
          登录后申请直播间，管理员批准就能开播啦。浏览器直接推流，也支持 OBS。
          <span class="kao" aria-hidden="true">٩(ˊᗜˋ*)و</span>
        </p>
      </div>
      <UiButton variant="candy" to="/publish">{{ user ? '去我的直播间' : '申请直播间' }}</UiButton>
    </section>

    <footer class="mt-8 flex flex-wrap justify-between gap-4 text-xs text-muted">
      <span>{{ config.siteName }} ♡</span>
      <span>列表每 15 秒自动刷新</span>
    </footer>
  </div>
</template>
