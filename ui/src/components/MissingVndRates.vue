<script setup lang="ts">
import { computed } from 'vue';
import { t, tn } from '../lib/session';
/**
 * Books kept in another currency, documents without a VND rate: the VN
 * forms can't be read until the owner sets them (vatReturn.missingRates).
 * Task ga4 (G3 area 3 part 2, issue 150): something to do, so an attention
 * where the form would be (docs/design.md, Notices); same words and list.
 */
import { nameDocuments, ratesLink } from '../lib/vndRates';
import type { ReturnKind } from '../lib/vndRates';
import Notice from './ui/Notice.vue';
const props = defineProps<{
  documents: { referenceType?: string; referenceName: string; date?: string }[];
  count: number;
  owner: boolean;
  /** issue 111: the return and its period, for the VND rates page. */
  kind: ReturnKind;
  period: string;
  /** issue 109: one payment's return, for the way back. */
  payment?: string;
}>();
const shown = computed(() => props.documents.slice(0, 10));
const remaining = computed(() => Math.max(0, props.count - shown.value.length));
</script>

<template>
  <Notice level="attention" data-test="vat-return-refused">
    <p>{{ tn('vatReturn.missingRates.fact', count, { count }) }}</p>
    <p v-if="owner" class="mt-1" data-test="vat-return-rate-action">
      {{ t('vatReturn.missingRates.owner') }}
    </p>
    <p v-else class="mt-1" data-test="vat-return-rate-owner">
      {{ t('vatReturn.missingRates.others') }}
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
    <p v-if="owner" class="mt-2">
      <router-link
        :to="ratesLink(kind, period, documents, payment)"
        class="link font-semibold"
        data-test="vat-return-record-rates"
        @click="nameDocuments(kind, period, documents)"
        >{{ t('vatReturn.missingRates.open') }}</router-link
      >
    </p>
  </Notice>
</template>
