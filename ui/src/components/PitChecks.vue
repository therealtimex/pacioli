<script setup lang="ts">
/**
 * issue 109 (task vn11, Product/UX 14): what to look at before a payroll tax
 * return is filed, at its top. Each line leads to the part it is about,
 * which has the detail; with nothing, one quiet line says so.
 */
import { t } from '../lib/session';
import type { PitCheck } from '../lib/pitReturn';

defineProps<{ items: PitCheck[] }>();
function go(id: string) {
  const el = document.getElementById(id);
  el?.scrollIntoView?.({ block: 'start' });
  el?.focus({ preventScroll: true });
}
</script>

<template>
  <section
    v-if="items.length"
    class="space-y-1"
    data-test="pit-return-issues"
    aria-labelledby="pit-checks"
  >
    <h2 id="pit-checks" class="text-lg font-semibold">
      {{ t('vatReturn.issuesTitle') }}
    </h2>
    <ul class="list-disc space-y-1 pl-5 text-sm">
      <li v-for="i in items" :key="i.code" :data-code="i.code">
        {{ i.text }}{{ ' ' }}
        <a
          :href="`#${i.to}`"
          class="link pit-no-print"
          data-test="pit-check-go"
          @click.prevent="go(i.to)"
          >{{ i.go }}</a
        >
        <span
          v-if="i.entries?.length"
          class="mt-1 flex flex-wrap gap-x-3 gap-y-1"
        >
          <router-link
            v-for="e in i.entries"
            :key="e"
            :to="{
              name: 'document',
              params: { schemaName: 'JournalEntry', name: e },
            }"
            class="link wrap-anywhere"
            >{{ e }}</router-link
          >
        </span>
      </li>
    </ul>
  </section>
  <p v-else class="text-sm text-text-muted" data-test="pit-return-no-issues">
    {{ t('pitReturn.nothingToCheck') }}
  </p>
</template>

<style>
@media print {
  .pit-no-print {
    display: none;
  }
}
</style>
