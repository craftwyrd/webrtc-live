<script setup>
defineProps({
  /** [{ label, value }] */
  items: { type: Array, required: true },
})
</script>

<template>
  <dl class="grid grid-cols-[repeat(auto-fit,minmax(78px,1fr))] gap-2">
    <div v-for="item in items" :key="item.label" class="rounded-2xl bg-pink-50 px-3 py-2">
      <dt class="text-xs text-muted">{{ item.label }}</dt>
      <dd class="mt-0.5 truncate text-[15px] font-bold text-ink tabular-nums">{{ item.value }}</dd>
    </div>
  </dl>
</template>
