<script setup lang="ts">
/** issue 109: the lines of a payroll tax return the books don't tell, why. */
import { bracketIds } from '../lib/vatReturn';

defineProps<{
  title: string;
  items: { ids: string[]; why: string }[];
  words: (n: { ids: string[]; why: string }) => string;
}>();
</script>

<template>
  <section v-if="items.length" class="space-y-1">
    <h3 class="font-semibold">{{ title }}</h3>
    <ul class="list-disc space-y-1 pl-5 text-sm">
      <li v-for="n in items" :key="n.ids.join()" :data-ids="n.ids.join(' ')">
        <span class="font-semibold">{{ bracketIds(n.ids) }}</span>
        {{ words(n) }}
      </li>
    </ul>
  </section>
</template>
