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
  entryStateKey,
  reasonKey,
  type EInvoiceEntry,
} from '../lib/einvoices';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ entry: EInvoiceEntry }>();
const e = computed(() => props.entry);
const stateWords = computed(() => {
  const k = entryStateKey(e.value);
  return k ? t(k) : e.value.state;
});
const reasonWords = computed(() => {
  if (!e.value.reason) return '';
  const k = reasonKey(e.value.reason);
  return k ? t(k) : e.value.reasonText ?? e.value.reason;
});
/** v2 (Product/UX S4 7): refused or not known says so in a line. */
const line = computed(() =>
  e.value.state === 'refused'
    ? 'einv.card.refused'
    : e.value.state === 'unknown'
    ? 'einv.card.unknown'
    : null
);
/** Not issued: "See why" (there's no e-invoice to open). */
const linkKey = computed(() =>
  e.value.state === 'not-issued' ? 'einv.card.why' : 'einv.card.open'
);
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
    <p v-if="line" data-test="doc-einvoice-line">{{ t(line) }}</p>
    <router-link
      :to="{ name: 'einvoice', params: { invoice: e.invoice } }"
      class="link font-medium inline-block"
      data-test="doc-einvoice-link"
      >{{ t(linkKey) }}</router-link
    >
  </Card>
</template>
