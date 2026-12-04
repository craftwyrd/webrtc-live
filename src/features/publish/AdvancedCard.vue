<script setup>
import { RefreshCw } from '@lucide/vue'
import { useNatMap } from '@/composables/useNatMap'
import { CODEC_OPTIONS } from '@/lib/whepUrl'
import UiButton from '@/components/ui/UiButton.vue'
import UiDisclosure from '@/components/ui/UiDisclosure.vue'
import UiField from '@/components/ui/UiField.vue'
import ConnectionDetails from '@/components/media/ConnectionDetails.vue'
import { usePublishSession } from './usePublishSession'

const session = usePublishSession()
const natmap = useNatMap()
</script>

<template>
  <UiDisclosure title="高级设置" summary="线路 · 编码 · 媒体地址">
    <div class="grid gap-3.5">
      <div v-if="session.isAdmin.value" class="grid grid-cols-2 gap-2.5">
        <UiField v-slot="{ id }" label="应用名">
          <input :id="id" v-model.trim="session.settings.app" class="field-input" :disabled="session.locked.value" />
        </UiField>
        <UiField v-slot="{ id }" label="流名称">
          <input :id="id" v-model.trim="session.settings.stream" class="field-input" :disabled="session.locked.value" />
        </UiField>
        <p class="col-span-full text-xs text-muted">管理员可以直接推到任意目标，不用申请。</p>
      </div>

      <UiField v-slot="{ id }" label="推流线路">
        <select
          :id="id"
          :value="session.line.value"
          class="field-input"
          :disabled="session.locked.value"
          @change="session.changeLine($event.target.value)"
        >
          <option value="default">默认线路（固定地址 / NATMap）</option>
          <option v-if="session.config.srs.ipv6Eip" value="ipv6">IPv6 直连</option>
          <option value="custom">自定义媒体地址</option>
        </select>
      </UiField>

      <UiField v-slot="{ id }" label="媒体 eip">
        <div class="flex gap-2">
          <input
            :id="id"
            v-model.trim="session.eip.value"
            class="field-input"
            placeholder="media.example.com:8003"
            autocomplete="off"
            spellcheck="false"
            :disabled="session.locked.value"
            @input="session.line.value = 'custom'"
          />
          <UiButton
            icon
            variant="ghost"
            aria-label="填入当前媒体端点"
            :disabled="session.locked.value || natmap.loading.value"
            @click="session.refreshEndpoint()"
          >
            <RefreshCw :class="['size-4', natmap.loading.value && 'animate-spin']" aria-hidden="true" />
          </UiButton>
        </div>
      </UiField>

      <UiField v-slot="{ id }" label="视频编码">
        <select :id="id" v-model="session.codec.value" class="field-input" :disabled="session.locked.value">
          <option v-for="option in CODEC_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </option>
        </select>
      </UiField>

      <div class="rounded-2xl bg-pink-50 px-3.5 py-2.5">
        <p class="text-xs text-muted">推流地址</p>
        <code class="mt-1 block font-mono text-xs break-all text-ink">{{ session.sourceUrl.value }}</code>
      </div>

      <ConnectionDetails
        :connection="session.publisher.connection"
        :endpoint="session.eip.value"
        :signaling-url="session.sourceUrl.value"
        :active="session.publisher.active.value"
      />
    </div>
  </UiDisclosure>
</template>
