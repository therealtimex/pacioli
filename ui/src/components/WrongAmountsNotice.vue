<script setup lang="ts">
/**
 * Receipts whose books have a bill's VAT or discount in the wrong place
 * (agent-tools/wrongAmounts.ts). Month end, 03/TNDN and a household's
 * settlement say it; the words are
 * the server's, in the three languages, and what they name are links. Those
 * that are corrected are a plain line: nothing is left to do.
 */
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import type { WrongAmountLine, WrongAmountList } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

defineProps<{ list: WrongAmountList }>();
const isDone = (l: WrongAmountLine) =>
  l.state === 'corrected' || l.state === 'correctsEarlier';
const named = (l: WrongAmountLine) => [
  ...l.receipts.map((name) => ({ schemaName: 'PurchaseReceipt', name })),
  ...l.documents.map((name) => ({ schemaName: 'PurchaseInvoice', name })),
  ...[...l.entries, ...l.possible].map(({ name }) => ({
    schemaName: 'JournalEntry',
    name,
  })),
];
</script>

<template>
  <div class="space-y-2" data-test="wrong-amounts">
    <Notice
      v-if="list.count"
      level="attention"
      :title="t('wrongAmounts.title', { count: String(list.count) })"
    >
      <ul class="mt-1 list-disc space-y-1 pl-5">
        <li
          v-for="(l, k) in list.lines.filter((x) => !isDone(x))"
          :key="k"
          :data-state="l.state"
        >
          <LinkedText
            :text="wordsIn(l.words, session.lang)"
            :documents="named(l)"
          />
        </li>
      </ul>
      <div
        v-if="list.steps.length"
        class="mt-3 space-y-2"
        data-test="wrong-amounts-advice"
      >
        <p v-for="(s, k) in list.steps" :key="k">
          {{ wordsIn(s, session.lang) }}
        </p>
      </div>
    </Notice>
    <Notice
      v-for="(l, k) in list.lines.filter(isDone)"
      :key="`done-${k}`"
      level="note"
      :data-state="l.state"
    >
      <LinkedText
        :text="wordsIn(l.words, session.lang)"
        :documents="named(l)"
      />
    </Notice>
  </div>
</template>
