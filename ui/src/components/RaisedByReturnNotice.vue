<script setup lang="ts">
/**
 * Issue 369: Month end, in every country: goods returns to a supplier that an
 * earlier version of Pacioli posted the wrong way round, so the stock account
 * has less than the stock (models/inventory/raisedByReturn.ts). A line for
 * each receipt, then what to do, once; those with an entry already apart, not
 * to be cancelled. The entry is the accountant's, and folded. It stops nothing.
 */
import { computed } from 'vue';
import { amt } from '../lib/format';
import type { RaisedByReturn } from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ list: RaisedByReturn; currency: string }>();
type Row = RaisedByReturn['receipts'][number];
const row = (x: Row) =>
  t('close.raisedByReturn.row', {
    returns: x.returns.join(', '),
    receipt: x.receipt,
    party: x.party,
    items: x.items.join(', '),
    amount: amt(x.amount, props.currency),
  });
const links = (x: Row) =>
  [...x.returns, x.receipt].map((name) => ({
    schemaName: 'PurchaseReceipt',
    name,
  }));
const entry = (x: Row) =>
  t('close.raisedByReturn.entry', {
    receipt: x.receipt,
    lines: x.entry
      .map((e) =>
        t(`close.raisedByReturn.${e.side}`, {
          account: e.account,
          amount: amt(e.amount, props.currency),
        })
      )
      .join('; '),
  });
/** Cancelling is no way out where an entry is in already: those come apart. */
const groups = computed(() => {
  const { receipts } = props.list;
  return {
    open: receipts.filter((x) => !x.hasEntry),
    entered: receipts.filter((x) => x.hasEntry),
  };
});
</script>

<template>
  <Notice
    level="attention"
    :title="t('close.raisedByReturn.title', { count: String(list.count) })"
    data-test="raised-by-return"
  >
    <p class="mt-1">{{ t('close.raisedByReturn.why') }}</p>
    <div v-if="groups.open.length" data-test="raised-by-return-redo">
      <ul class="mt-2 list-disc space-y-1 pl-5">
        <li v-for="x in groups.open" :key="x.receipt">
          <LinkedText :text="row(x)" :documents="links(x)" />
        </li>
      </ul>
      <p class="mt-3">{{ t('close.raisedByReturn.redo') }}</p>
      <p class="mt-3">{{ t('close.raisedByReturn.ask') }}</p>
    </div>
    <div v-if="groups.entered.length" data-test="raised-by-return-entered">
      <p class="mt-3">{{ t('close.raisedByReturn.entered') }}</p>
      <ul class="mt-2 list-disc space-y-1 pl-5">
        <li v-for="x in groups.entered" :key="x.receipt">
          <LinkedText :text="row(x)" :documents="links(x)" />
        </li>
      </ul>
    </div>
    <details class="mt-2">
      <summary class="link cursor-pointer">
        {{ t('close.openAfterReturns.details') }}
      </summary>
      <ul class="mt-2 list-disc space-y-1 pl-5">
        <li v-for="x in list.receipts" :key="x.receipt">{{ entry(x) }}</li>
      </ul>
      <p class="mt-2">{{ t('close.raisedByReturn.rule') }}</p>
    </details>
  </Notice>
</template>
