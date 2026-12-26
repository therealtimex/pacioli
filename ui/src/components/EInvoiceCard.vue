<script setup lang="ts">
/**
 * issue 114 (task 114p): a Vietnamese sales invoice's e-invoice, on the
 * invoice's own page: its state in words (once issued, its series and
 * number; not issued, why), and a link to the e-invoice's page.
 *
 * ui r146 (Product/UX 114p v2 S3-3): refused or not known, then cancelled
 * in the books (`invoiceCancelled`), says there's nothing to do, not "open
 * it to see why". A credit note's reason is in its own words.
 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { isOwnerSignIn, t } from '../lib/session';
import {
  einvoiceTone,
  entryStateKey,
  noSymbolLinkParts,
  reasonWords as reasonWordsOf,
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
const reasonWords = computed(() => reasonWordsOf(e.value, t));
/** ui r158b (Product/UX words-r158b S4-2): the owner's "in Settings" links to the card. */
const linkParts = computed(() =>
  e.value.reason === 'no-symbol' && isOwnerSignIn()
    ? noSymbolLinkParts(e.value, t)
    : null
);
/**
 * v2 (Product/UX S4 7): refused or not known says so in a line; cancelled
 * in the books after it, that there's nothing to do (r146, S3-3).
 */
const line = computed(() => {
  const gone = e.value.invoiceCancelled === true;
  if (e.value.otherInvoice) return 'einv.card.otherInvoice';
  if (e.value.state === 'refused')
    return gone ? 'einv.card.refusedCancelled' : 'einv.card.refused';
  if (e.value.state === 'unknown')
    return gone ? 'einv.card.unknownCancelled' : 'einv.card.unknown';
  // Issue 376: from a copy that was made the books.
  if (e.value.state === 'held' && !gone) return 'einv.card.held';
  return null;
});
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
    <p v-if="linkParts" data-test="doc-einvoice-reason">
      {{ linkParts.before }}
      <RouterLink
        to="/settings?focus=einvoice"
        class="link"
        data-test="doc-einvoice-settings"
        >{{ linkParts.link }}</RouterLink
      >
      {{ linkParts.after }}
    </p>
    <p v-else-if="reasonWords" data-test="doc-einvoice-reason">
      {{ reasonWords }}
    </p>
    <p v-if="line" data-test="doc-einvoice-line">{{ t(line) }}</p>
    <router-link
      :to="{ name: 'einvoice', params: { invoice: e.invoice } }"
      class="link font-medium inline-block"
      data-test="doc-einvoice-link"
      >{{ t(linkKey) }}</router-link
    >
  </Card>
</template>
