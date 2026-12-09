<script setup lang="ts">
/**
 * issue 114 (task 114p): a Vietnamese sales invoice's e-invoice, on the
 * invoice's own page: its state in words (once issued, its series and
 * number; not issued, why), and a link to the e-invoice's page.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import {
  einvoiceTone,
  reasonKey,
  stateKey,
  type EInvoiceEntry,
} from '../lib/einvoices';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ entry: EInvoiceEntry }>();
const e = computed(() => props.entry);
const stateWords = computed(() => {
  const k = stateKey(e.value.state);
  return k ? t(k) : e.value.state;
});
const reasonWords = computed(() => {
  if (!e.value.reason) return '';
  const k = reasonKey(e.value.reason);
  return k ? t(k) : e.value.reasonText ?? e.value.reason;
});
const number = computed(() =>
  e.value.issue
    ? [e.value.issue.series, e.value.issue.number].filter(Boolean).join(' ')
    : ''
);
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-2" data-test="doc-einvoice">
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="font-semibold text-lg">{{ t('einv.card.title') }}</h2>
      <Badge :variant="einvoiceTone(e.state)" data-test="doc-einvoice-state">{{
        stateWords
      }}</Badge>
      <span v-if="number" class="break-all" data-test="doc-einvoice-number">{{
        number
      }}</span>
    </div>
    <p v-if="reasonWords" data-test="doc-einvoice-reason">{{ reasonWords }}</p>
    <router-link
      :to="{ name: 'einvoice', params: { invoice: e.invoice } }"
      class="link font-medium inline-block"
      data-test="doc-einvoice-link"
      >{{ t('einv.card.open') }}</router-link
    >
  </Card>
</template>
