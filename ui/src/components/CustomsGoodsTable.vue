<script setup lang="ts">
/**
 * Issue 403 (Vietnam): the goods of a customs declaration, on its approval and
 * on its own page. A dash is an amount that isn't on the paper, which isn't 0.
 */
import { t } from '../lib/session';
import { amt } from '../lib/format';

defineProps<{
  goods: {
    goods: string;
    customsValue: string;
    duty?: string | null;
    otherTaxes?: string | null;
    vat: string;
    bill?: string | null;
  }[];
}>();
const money = (v?: string | null) => (v ? amt(v, 'VND') : '—');
</script>

<template>
  <div class="overflow-x-auto">
    <table
      class="tbl tbl-cards tbl-cards-wide"
      role="table"
      data-test="customs-goods"
    >
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('customsApproval.col.goods') }}</th>
          <th role="columnheader" class="num">
            {{ t('customsApproval.col.value') }}
          </th>
          <th role="columnheader" class="num">
            {{ t('customsApproval.col.duty') }}
          </th>
          <th role="columnheader" class="num">
            {{ t('customsApproval.col.otherTaxes') }}
          </th>
          <th role="columnheader" class="num">
            {{ t('customsApproval.col.vat') }}
          </th>
          <th role="columnheader">{{ t('customsApproval.col.bill') }}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="(g, i) in goods"
          :key="i"
          role="row"
          data-test="customs-goods-row"
        >
          <td role="cell" class="wrap-anywhere font-medium">
            {{ g.goods }}
          </td>
          <td
            role="cell"
            class="num"
            :data-label="t('customsApproval.col.value')"
          >
            {{ money(g.customsValue) }}
          </td>
          <td
            role="cell"
            class="num"
            :data-label="t('customsApproval.col.duty')"
          >
            {{ money(g.duty) }}
          </td>
          <td
            role="cell"
            class="num"
            :data-label="t('customsApproval.col.otherTaxes')"
          >
            {{ money(g.otherTaxes) }}
          </td>
          <td
            role="cell"
            class="num"
            :data-label="t('customsApproval.col.vat')"
          >
            {{ money(g.vat) }}
          </td>
          <td role="cell" :data-label="t('customsApproval.col.bill')">
            <router-link
              v-if="g.bill"
              class="link"
              :to="{
                name: 'document',
                params: { schemaName: 'PurchaseInvoice', name: g.bill },
              }"
              >{{ g.bill }}</router-link
            >
            <span v-else class="text-text-muted">{{
              t('customsApproval.noBill')
            }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
