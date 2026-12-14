<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { day, num } from '../lib/format';
import { t } from '../lib/session';
import type { CitVndSource } from '../lib/citVnd';
import Button from './ui/Button.vue';
const props = defineProps<{ source: CitVndSource }>();
const open = ref(false),
  all = ref(false);
const converted = computed(() =>
  props.source.documents.filter((d) => d.basis !== 'asEntered')
);
const changed = computed(() =>
  converted.value.filter((d) => d.history.length > 1)
);
const firstChanged = computed(() => changed.value.slice(0, 3));
const rest = computed(() =>
  converted.value
    .filter((d) => !firstChanged.value.includes(d))
    .sort((a, b) => Number(b.history.length > 1) - Number(a.history.length > 1))
);
const shown = computed(() =>
  all.value ? rest.value : rest.value.slice(0, 10)
);
async function showAll() {
  all.value = true;
  await nextTick();
  document.getElementById('cit-rate-item-10')?.focus();
}
</script>
<template>
  <section class="space-y-2" data-test="cit-rate-sources">
    <h2 id="cit-rate-heading" tabindex="-1" class="text-lg font-semibold">
      {{ t('citVnd.sources') }}
    </h2>
    <p class="text-sm">
      {{
        t('citVnd.counts', {
          entered: source.asEntered,
          converted: source.converted,
        })
      }}
    </p>
    <ul class="space-y-2 text-sm cit-screen-only">
      <li v-for="d in firstChanged" :key="d.referenceName">
        <router-link
          class="link whitespace-nowrap"
          :to="{
            name: 'document',
            params: { schemaName: d.referenceType, name: d.referenceName },
          }"
          >{{ d.referenceName }}</router-link
        >
        · {{ t('citVnd.now') }} {{ num(d.rate) }} VND ·
        <span class="wrap-anywhere">{{ d.source }}</span>
        <span class="block"
          >{{ t('citVnd.before') }} {{ num(d.history[0].rate) }} VND ·
          <span class="wrap-anywhere">{{ d.history[0].source }}</span></span
        >
      </li>
    </ul>
    <div class="cit-screen-only">
      <Button
        variant="outline"
        size="sm"
        :aria-expanded="open"
        aria-controls="cit-rate-details"
        @click="open = !open"
        >{{ t('citVnd.rateDetails') }}</Button
      >
      <div v-if="open" id="cit-rate-details" class="mt-2 space-y-2">
        <ul class="space-y-2 text-sm">
          <li
            v-for="(d, i) in shown"
            :id="`cit-rate-item-${i}`"
            :key="d.referenceName"
            tabindex="-1"
          >
            <router-link
              class="link whitespace-nowrap"
              :to="{
                name: 'document',
                params: { schemaName: d.referenceType, name: d.referenceName },
              }"
              >{{ d.referenceName }}</router-link
            >
            · {{ day(d.date ?? '') }} · {{ num(d.rate) }} VND ·
            <span class="wrap-anywhere">{{
              d.source ?? t('citVnd.lineRate')
            }}</span>
            <span v-if="d.history.length > 1" class="block"
              >{{ t('citVnd.before') }} {{ num(d.history[0].rate) }} VND ·
              <span class="wrap-anywhere">{{ d.history[0].source }}</span></span
            >
          </li>
        </ul>
        <Button
          v-if="!all && rest.length > 10"
          size="sm"
          variant="outline"
          @click="showAll"
          >{{ t('citVnd.showAll', { count: rest.length }) }}</Button
        >
      </div>
    </div>
  </section>
</template>

<style scoped>
@media print {
  .cit-screen-only {
    display: none !important;
  }
}
</style>
