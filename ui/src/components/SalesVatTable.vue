<script setup lang="ts">
/**
 * Issue 321: the sales side of PurchaseVat.vue: posted sales with VAT of a
 * company that pays it on revenue, and the VAT left. A till session is one
 * row. Rows; cards on a narrow screen.
 */
import { computed, ref } from 'vue';
import { documentTypeName } from '../lib/docTypes';
import { focusAfter } from '../lib/focusHeading';
import { amt, day } from '../lib/format';
import { t, tn } from '../lib/session';
import type { SalesVatRow } from '../lib/views';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

/** The page's Pager is the purchases'; here the rest opens in place. */
const SHOWN = 25;
/** `id`: this table's rows, of the two there can be on the page. */
const props = defineProps<{ id: string; rows: SalesVatRow[]; total: string }>();
const all = ref(false);
const shown = computed(() =>
  all.value ? props.rows : props.rows.slice(0, SHOWN)
);
/** To the first row that wasn't on screen. */
async function showAll() {
  all.value = true;
  await focusAfter(`#${props.id}-row-${SHOWN}`);
}
const doc = (name: string) => ({
  name: 'document',
  params: { schemaName: 'SalesInvoice', name },
});
</script>

<template>
  <Card as="div" class="overflow-x-auto box-hug">
    <table
      class="tbl tbl-cards tbl-cards-wide"
      role="table"
      data-test="sales-vat-rows"
    >
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('purchaseVat.document') }}</th>
          <th role="columnheader">{{ t('purchaseVat.date') }}</th>
          <th role="columnheader">{{ t('salesVat.customer') }}</th>
          <th class="num" role="columnheader">{{ t('purchaseVat.vat') }}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="(r, i) in shown"
          :id="`${id}-row-${i}`"
          tabindex="-1"
          :key="`${r.schemaName} ${r.name}`"
          role="row"
          data-test="sales-vat-row"
        >
          <td role="cell">
            <router-link
              v-if="r.sales"
              :to="{ name: 'till-session', params: { name: r.name } }"
              class="link"
              >{{ t('salesVat.session', { name: r.name }) }}</router-link
            >
            <router-link v-else :to="doc(r.name)" class="link">{{
              `${documentTypeName(t, r.schemaName)} ${r.name}`
            }}</router-link>
            <span
              v-if="r.sales"
              class="block text-xs"
              data-test="sales-vat-session"
              >{{ tn('salesVat.sales', r.sales.count) }}{{ ' '
              }}<router-link
                :to="doc(r.sales.link)"
                class="link id whitespace-nowrap"
                >{{ r.sales.link }}</router-link
              ></span
            >
            <span
              v-if="r.ask"
              class="block text-xs"
              data-test="sales-vat-ask"
              >{{ t('salesVat.askRow') }}</span
            >
            <span
              v-if="r.issued"
              class="block text-xs"
              data-test="sales-vat-issued"
              >{{ t('salesVat.hasInvoice', { number: r.issued }) }}</span
            >
            <span v-for="n in r.notes" :key="n" class="block text-xs"
              >{{ t('salesVat.lessNote') }}{{ ' '
              }}<router-link :to="doc(n)" class="link id whitespace-nowrap">{{
                n
              }}</router-link></span
            >
          </td>
          <td role="cell" :data-label="t('purchaseVat.date')">
            <span class="tnum whitespace-nowrap">{{ day(r.date) }}</span>
            <span
              v-if="r.closed"
              class="block text-xs text-text-muted"
              data-test="sales-vat-closed"
              >{{ t('purchaseVat.closed') }}</span
            >
            <span
              v-if="r.earlierYear"
              class="block text-xs text-text-muted"
              data-test="sales-vat-earlier-year"
              >{{ t('salesVat.yearEnded') }}</span
            >
          </td>
          <td
            role="cell"
            class="wrap-anywhere"
            :data-label="t('salesVat.customer')"
          >
            {{ r.party ?? '–' }}
          </td>
          <td role="cell" class="num" :data-label="t('purchaseVat.vat')">
            {{ amt(r.amount) }}
          </td>
        </tr>
      </tbody>
      <tfoot role="rowgroup">
        <tr role="row" class="font-semibold">
          <td role="cell" colspan="3">{{ t('purchaseVat.total') }}</td>
          <td role="cell" class="num" :data-label="t('purchaseVat.vat')">
            {{ amt(total) }}
          </td>
        </tr>
      </tfoot>
    </table>
  </Card>
  <Button
    v-if="shown.length < rows.length"
    variant="outline"
    size="sm"
    data-test="sales-vat-all"
    @click="showAll"
    >{{ t('close.rates.showAll', { count: String(rows.length) }) }}</Button
  >
</template>
