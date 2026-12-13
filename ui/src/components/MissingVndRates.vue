<script setup lang="ts">
import { computed } from 'vue';
import { t, tn } from '../lib/session';
import Alert from './ui/Alert.vue';
const props = defineProps<{
  documents: { referenceType?: string; referenceName: string }[];
  count: number;
  owner: boolean;
}>();
const shown = computed(() => props.documents.slice(0, 10));
const remaining = computed(() => Math.max(0, props.count - shown.value.length));
</script>

<template>
  <Alert tone="info" data-test="vat-return-refused">
    <p>{{ tn('vatReturn.missingRates.fact', count, { count }) }}</p>
    <p v-if="owner" class="mt-1" data-test="vat-return-rate-action">
      {{ t('vatReturn.missingRates.owner') }}
    </p>
    <ul
      class="mt-2 flex flex-wrap gap-x-3 gap-y-1"
      data-test="vat-return-missing-documents"
    >
      <li
        v-for="d in shown"
        :key="`${d.referenceType}/${d.referenceName}`"
        class="min-w-0 max-w-full"
      >
        <router-link
          v-if="d.referenceType"
          :to="{
            name: 'document',
            params: { schemaName: d.referenceType, name: d.referenceName },
          }"
          class="link inline-block max-w-full truncate align-bottom"
          :title="d.referenceName"
          >{{ d.referenceName }}</router-link
        >
        <span
          v-else
          class="inline-block max-w-full truncate align-bottom"
          :title="d.referenceName"
          >{{ d.referenceName }}</span
        >
      </li>
    </ul>
    <p v-if="remaining" class="mt-1" data-test="vat-return-more-missing">
      {{ tn('vatReturn.missingRates.more', remaining, { count: remaining }) }}
    </p>
  </Alert>
</template>
