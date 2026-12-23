<script setup lang="ts">
/**
 * Issue 287, part 2b: one list of PurchaseVat.vue: posted purchases, what
 * each was, and the VAT left to move. Rows; cards on a narrow screen.
 */
import { documentTypeName } from '../lib/docTypes';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import type { PurchaseVatRow } from '../lib/views';
import Card from './ui/Card.vue';

defineProps<{ rows: PurchaseVatRow[]; total: string; test: string }>();
const doc = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
</script>

<template>
  <Card as="div" class="overflow-x-auto box-hug">
    <table class="tbl tbl-cards tbl-cards-wide" role="table" :data-test="test">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('purchaseVat.document') }}</th>
          <th role="columnheader">{{ t('purchaseVat.date') }}</th>
          <th role="columnheader">{{ t('purchaseVat.supplier') }}</th>
          <th role="columnheader">{{ t('purchaseVat.what') }}</th>
          <th class="num" role="columnheader">{{ t('purchaseVat.vat') }}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="r in rows"
          :key="`${r.schemaName} ${r.name}`"
          role="row"
          data-test="purchase-vat-row"
        >
          <td role="cell">
            <router-link :to="doc(r.schemaName, r.name)" class="link">{{
              `${documentTypeName(t, r.schemaName)} ${r.name}`
            }}</router-link>
            <span v-for="n in r.notes" :key="n" class="block text-xs"
              >{{ t('purchaseVat.lessNote') }}{{ ' '
              }}<router-link
                :to="doc('PurchaseInvoice', n)"
                class="link id whitespace-nowrap"
                >{{ n }}</router-link
              ></span
            >
          </td>
          <td role="cell" :data-label="t('purchaseVat.date')">
            <span class="tnum whitespace-nowrap">{{ day(r.date) }}</span>
            <span
              v-if="r.closed"
              class="block text-xs text-text-muted"
              data-test="purchase-vat-closed"
              >{{ t('purchaseVat.closed') }}</span
            >
          </td>
          <td
            role="cell"
            class="wrap-anywhere"
            :data-label="t('purchaseVat.supplier')"
          >
            {{ r.party ?? '–' }}
          </td>
          <td role="cell" :data-label="t('purchaseVat.what')">
            {{ r.kinds.map((k) => t(`purchaseVat.kind.${k}`)).join(', ') }}
            <span
              v-if="r.tooMuch"
              class="block text-xs"
              data-test="purchase-vat-too-much"
              >{{ t('purchaseVat.tooMuch') }}</span
            >
          </td>
          <td role="cell" class="num" :data-label="t('purchaseVat.vat')">
            {{ amt(r.amount) }}
          </td>
        </tr>
      </tbody>
      <tfoot role="rowgroup">
        <tr role="row" class="font-semibold">
          <td role="cell" colspan="4">{{ t('purchaseVat.total') }}</td>
          <td role="cell" class="num" :data-label="t('purchaseVat.vat')">
            {{ amt(total) }}
          </td>
        </tr>
      </tfoot>
    </table>
  </Card>
</template>
