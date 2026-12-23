<script setup lang="ts">
/**
 * Issue 301: suppliers' bills with a part in their own year's costs that
 * belongs to the year their goods left in (agent-tools/lateBills.ts). Month
 * end, 03/TNDN and the bill's own page say it; the words are the server's, in
 * the three languages, and what they name are links.
 */
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import type { LateBill } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

defineProps<{
  bills: LateBill[];
  /** How many there are, when the list is cut. */
  count?: number;
  /** On the bill's own page its number is no link, and there is no title. */
  own?: boolean;
}>();
const named = (b: LateBill, own?: boolean) => [
  ...(own ? [] : [{ schemaName: 'PurchaseInvoice', name: b.document }]),
  ...b.entries.map((name) => ({ schemaName: 'JournalEntry', name })),
];
</script>

<template>
  <Notice
    level="attention"
    :title="
      own
        ? undefined
        : t('lateBills.title', { count: String(count ?? bills.length) })
    "
    data-test="late-bills"
  >
    <ul :class="own ? '' : 'list-disc space-y-1 pl-5'">
      <li v-for="b in bills" :key="b.document" :data-state="b.state">
        <LinkedText
          :text="wordsIn(b.words, session.lang)"
          :documents="named(b, own)"
        />
      </li>
    </ul>
  </Notice>
</template>
