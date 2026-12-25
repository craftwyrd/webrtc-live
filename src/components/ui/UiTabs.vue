<script setup>
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'

const value = defineModel({ type: String, required: true })

defineProps({
  /** [{ value, label, count? }]；每个选项对应同名插槽 */
  options: { type: Array, required: true },
  label: { type: String, required: true },
  /** 标签栏所在行的额外样式 */
  listClass: { type: [String, Array, Object], default: '' },
  /** 标签平分整行宽度 */
  stretch: { type: Boolean, default: false },
  /** 标签较多时，手机上排成每行三个 */
  wrap: { type: Boolean, default: false },
})
</script>

<template>
  <TabsRoot v-model="value" class="flex min-h-0 flex-col">
    <div :class="['flex items-center gap-2', listClass]">
      <TabsList
        :aria-label="label"
        :class="[
          'inline-flex gap-1 rounded-full border-2 border-line bg-pink-50 p-1',
          stretch && 'flex-1',
          wrap && 'max-md:grid max-md:w-full max-md:grid-cols-3 max-md:rounded-[26px]',
        ]"
      >
        <TabsTrigger
          v-for="option in options"
          :key="option.value"
          :value="option.value"
          :class="[
            'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted transition-colors hover:text-pink-ink data-[state=active]:bg-white data-[state=active]:font-bold data-[state=active]:text-pink-ink data-[state=active]:shadow-[0_2px_6px_rgb(245_122_174/0.2)]',
            stretch && 'flex-1',
            wrap && 'max-md:px-1',
          ]"
        >
          {{ option.label }}
          <span
            v-if="option.count != null"
            class="rounded-full bg-pink-100 px-1.5 text-[11px] leading-[18px] font-bold text-pink-ink"
            >{{ option.count }}</span
          >
        </TabsTrigger>
      </TabsList>
      <slot name="actions" />
    </div>
    <TabsContent
      v-for="option in options"
      :key="option.value"
      :value="option.value"
      class="flex min-h-0 flex-1 flex-col focus-visible:outline-none"
    >
      <slot :name="option.value" />
    </TabsContent>
  </TabsRoot>
</template>
