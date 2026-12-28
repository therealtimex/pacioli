<script setup lang="ts">
/**
 * Issue 358: Month end, in every country: receipts whose goods went back to
 * the supplier, all of it billed and credited, that still have an amount on
 * goods received, not yet invoiced (models/inventory/openAfterReturns.ts). A
 * line for each receipt, then what to do, once; the entries are the
 * accountant's, and folded. It stops nothing.
 *
 * Issue 355: `after` bills, the same for receipts whose bills left VAT there
 * (models/inventory/openAfterBills.ts).
 *
 * Issue 415: a goods return at the wrong price is put right without an entry, so
 * that comes first: with an entry as well it would count twice.
 */
import { amt } from '../lib/format';
import type { OpenAfterReturns } from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = withDefaults(
  defineProps<{
    list: OpenAfterReturns;
    currency: string;
    after?: 'returns' | 'bills';
  }>(),
  { after: 'returns' }
);
type Row = OpenAfterReturns['receipts'][number];
const isLess = (x: Row) => x.amount.startsWith('-');
const say = (key: string, x: Row) =>
  t(`close.openAfterReturns.${key}`, {
    receipt: x.receipt,
    party: x.party,
    items: x.items.join(', '),
    amount: amt(x.amount.replace(/^-/, ''), props.currency),
    account: props.list.account,
    cost: props.list.cost,
  });
const link = (x: Row) => [{ schemaName: 'PurchaseReceipt', name: x.receipt }];
</script>

<template>
  <Notice
    level="attention"
    :title="
      t(
        after === 'bills'
          ? 'close.openAfterBills.title'
          : 'close.openAfterReturns.title',
        { count: String(list.count) }
      )
    "
    :data-test="`open-after-${after}`"
  >
    <p class="mt-1">
      {{
        t(
          after === 'bills'
            ? 'close.openAfterBills.why'
            : 'close.openAfterReturns.why'
        )
      }}
    </p>
    <ul class="mt-2 list-disc space-y-1 pl-5">
      <li v-for="x in list.receipts" :key="x.receipt">
        <LinkedText
          :text="say(isLess(x) ? 'less' : 'more', x)"
          :documents="link(x)"
        />
      </li>
    </ul>
    <p
      v-if="after === 'returns'"
      class="mt-3"
      data-test="open-after-returns-redo"
    >
      {{ t('close.openAfterReturns.redo') }}
    </p>
    <p class="mt-3" data-test="open-after-returns-step">
      {{
        t(
          after === 'bills'
            ? 'close.openAfterReturns.ask'
            : 'close.raisedByReturn.ask'
        )
      }}
    </p>
    <details class="mt-2" data-test="open-after-returns-details">
      <summary class="link cursor-pointer">
        {{ t('close.openAfterReturns.details') }}
      </summary>
      <ul class="mt-2 list-disc space-y-1 pl-5">
        <li v-for="x in list.receipts" :key="x.receipt">
          {{ say(isLess(x) ? 'creditCost' : 'debitCost', x) }}
        </li>
      </ul>
      <p class="mt-2">{{ t('close.openAfterReturns.rule') }}</p>
      <p class="mt-2">
        {{
          t('close.openAfterReturns.stock', {
            cost: list.cost,
            account: list.account,
          })
        }}
      </p>
    </details>
  </Notice>
</template>
