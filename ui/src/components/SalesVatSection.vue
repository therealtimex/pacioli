<script setup lang="ts">
/**
 * Issue 321, on PurchaseVat.vue: posted sales with VAT of a company that pays
 * it as a percentage of revenue (get_sales_vat_check). What to do is said
 * once, and only what a row here needs. Sales only the accountant can judge
 * have a group of their own: no step below is for them (Product/UX).
 */
import { computed } from 'vue';
import { addAmounts } from '../lib/fixedAssetWarnings';
import { amt, day, num } from '../lib/format';
import { t, tn } from '../lib/session';
import type { SalesVatRow, SalesVatView } from '../lib/views';
import SalesVatTable from './SalesVatTable.vue';

const props = defineProps<{ sales: SalesVatView }>();
const rows = computed(() => props.sales.rows);
/** Those the accountant has to say something of first have no other step. */
const ours = computed(() => rows.value.filter((r) => !r.ask));
const asked = computed(() => rows.value.filter((r) => r.ask));
const mixed = computed(() => !!asked.value.length && !!ours.value.length);
const sum = (of: SalesVatRow[]) => addAmounts(of.map((r) => r.amount));
const asks = computed(() =>
  (['askMethod', 'askTaxpayer'] as const).filter((a) =>
    rows.value.some((r) => r.ask === a)
  )
);
/** Goods delivered before the change keep their VAT: one for each change. */
const deliveredBefore = computed(() => [
  ...new Set(
    ours.value.flatMap((r) =>
      r.since && !r.issued
        ? [
            t(r.since.taxpayer ? 'salesVat.sinceTaxpayer' : 'salesVat.since', {
              day: day(r.since.day),
            }),
          ]
        : []
    )
  ),
]);
const again = computed(() =>
  ours.value.some((r) => !r.issued && !r.sales && !r.closed && !r.earlierYear)
);
const entry = computed(() =>
  ours.value.some((r) => !r.issued && !r.earlierYear)
);
const sessions = computed(() => rows.value.some((r) => r.sales));
</script>

<template>
  <section class="space-y-3" data-test="sales-vat">
    <h2 class="text-lg font-semibold">{{ t('salesVat.title') }}</h2>
    <p class="text-sm">
      {{ tn('salesVat.count', rows.length, { amount: amt(sales.total) }) }}
      <template v-if="!asked.length">{{ t('salesVat.why') }}</template>
    </p>
    <div v-if="asked.length" class="space-y-2" data-test="sales-vat-asked">
      <h3 class="text-sm font-semibold">{{ t('salesVat.askedTitle') }}</h3>
      <p
        v-for="a in asks"
        :key="a"
        class="text-sm"
        :data-test="`sales-vat-${a}`"
      >
        {{ t(`vatOnSale.${a}Many`) }}
      </p>
      <SalesVatTable id="sales-vat-asked" :rows="asked" :total="sum(asked)" />
    </div>
    <div v-if="mixed" class="space-y-2" data-test="sales-vat-others">
      <h3 class="text-sm font-semibold">{{ t('salesVat.others') }}</h3>
      <p class="text-sm">{{ t('salesVat.why') }}</p>
      <SalesVatTable id="sales-vat" :rows="ours" :total="sum(ours)" />
    </div>
    <div
      v-if="ours.length || sales.items.length"
      class="text-sm space-y-2"
      data-test="sales-vat-steps"
    >
      <h3 class="font-semibold">
        {{ t(mixed ? 'salesVat.othersSteps' : 'purchaseVat.steps') }}
      </h3>
      <p
        v-for="text in deliveredBefore"
        :key="text"
        data-test="sales-vat-since"
      >
        {{ text }}
      </p>
      <p v-if="ours.length">{{ t('salesVat.askFirst') }}</p>
      <p v-if="again">{{ t('salesVat.again') }}</p>
      <p v-if="entry">
        {{ t('salesVat.entry') }}
        <template v-if="sessions">{{ t('salesVat.entrySession') }}</template>
        {{ t('salesVat.ownVat') }}
      </p>
      <p v-if="ours.some((r) => r.issued)">{{ t('salesVat.issued') }}</p>
      <p v-if="ours.some((r) => r.earlierYear)">
        {{ t('salesVat.earlierYear') }}
      </p>
      <template v-if="sales.items.length">
        <p>{{ t('salesVat.items') }}</p>
        <ul class="list-disc pl-5" data-test="sales-vat-items">
          <li v-for="i in sales.items" :key="i.item" class="break-words">
            {{
              i.fullRate
                ? t('salesVat.item', {
                    item: i.item,
                    tax: i.tax,
                    rate: num(i.fullRate),
                  })
                : t('salesVat.itemNoPrice', { item: i.item, tax: i.tax })
            }}{{
              i.group ? `. ${t('salesVat.itemGroup', { group: i.group })}` : ''
            }}
          </li>
        </ul>
      </template>
    </div>
    <SalesVatTable
      v-if="!asked.length"
      id="sales-vat"
      :rows="ours"
      :total="sales.total"
    />
  </section>
</template>
