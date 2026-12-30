<script setup lang="ts">
/**
 * Issue 77: the till's cart, pulled out of pages/Till.vue unchanged so the
 * design gallery can draw the real one. A line per item, its quantity typed
 * here, and its rate and discount where the till allows them; a quantity
 * that can't be sold says why under its item. The page owns the lines (the
 * fields type straight into them) and says the other problems.
 */
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import { hasMark, isOwnRate, tillPrice, unitLabel } from '../../lib/till';
import type { CartIssue, CartLine } from '../../lib/till';
import TypedNumber from '../TypedNumber.vue';
import Button from '../ui/Button.vue';

const props = defineProps<{
  cart: CartLine[];
  /** What stops the lines from being priced. */
  issues: CartIssue[];
  /** The till's currency. */
  currency: string | null;
  canChangeRate: boolean;
  canEditDiscount: boolean;
}>();
const emit = defineEmits<{
  /** × on a line, by its place. */
  (e: 'remove', line: number): void;
}>();
const issueAt = (line: number, field: string) =>
  props.issues.find((x) => x.line === line && x.field === field);
</script>

<template>
  <div class="overflow-x-auto">
    <p
      v-if="!cart.length"
      class="text-text-muted text-sm"
      data-test="till-cart-empty"
    >
      {{ t('till.cart.empty') }}
    </p>
    <table
      v-else
      class="tbl tbl-cards-wide till-cart"
      role="table"
      data-test="till-cart"
    >
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('till.col.item') }}</th>
          <th role="columnheader" class="num">
            {{ t('till.col.quantity') }}
          </th>
          <th role="columnheader" class="num">
            {{ t('till.col.rate') }}
          </th>
          <th v-if="canEditDiscount" role="columnheader" class="num">
            {{ t('till.col.discount') }}
          </th>
          <th role="columnheader">
            <span class="sr-only">{{ t('till.col.actions') }}</span>
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="(l, i) in cart"
          :key="i"
          role="row"
          data-test="till-cart-line"
        >
          <td role="cell">
            <span class="font-medium">{{ l.item.itemName }}</span>
            <span
              v-if="l.item.available !== null"
              class="block text-xs text-text-muted tnum"
              >{{
                t('till.scan.available', {
                  quantity: String(l.item.available),
                  unit: unitLabel(l.item.unit),
                })
              }}</span
            >
            <span
              v-if="issueAt(i, 'quantity')"
              class="block text-xs text-status-danger-fg"
              role="alert"
              >{{ t(issueAt(i, 'quantity')!.key, issueAt(i, 'quantity')!.params ?? {}) }}</span
            >
          </td>
          <td class="num" role="cell" :data-label="t('till.col.quantity')">
            <input
              v-model="l.quantity"
              class="ui-input till-qty tnum text-right"
              data-size="sm"
              inputmode="decimal"
              :aria-label="t('till.cart.quantityOf', { item: l.item.itemName })"
              :aria-invalid="Boolean(issueAt(i, 'quantity'))"
              data-test="till-qty"
            />
          </td>
          <td class="num" role="cell" :data-label="t('till.col.rate')">
            <input
              v-if="canChangeRate"
              v-model="l.rate"
              class="ui-input till-qty tnum text-right"
              data-size="sm"
              inputmode="decimal"
              :aria-label="t('till.cart.rateOf', { item: l.item.itemName })"
              :aria-invalid="Boolean(issueAt(i, 'rate'))"
            />
            <span v-else class="tnum">{{ amt(l.rate, currency) }}</span>
            <TypedNumber
              v-if="canChangeRate && !isOwnRate(l) && hasMark(l.rate)"
              :text="l.rate"
              :how="tillPrice(currency)"
              is-large
              :currency="currency ?? ''"
            />
          </td>
          <td
            v-if="canEditDiscount"
            class="num"
            role="cell"
            :data-label="t('till.col.discount')"
          >
            <input
              v-model="l.discountPercent"
              class="ui-input till-pct tnum text-right"
              data-size="sm"
              inputmode="decimal"
              :aria-label="t('till.cart.discountOf', { item: l.item.itemName })"
              :aria-invalid="Boolean(issueAt(i, 'discountPercent'))"
            />
          </td>
          <td role="cell">
            <Button
              variant="ghost"
              size="sm"
              :aria-label="t('till.cart.remove', { item: l.item.itemName })"
              data-test="till-remove"
              @click="emit('remove', i)"
              >×</Button
            >
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style>
.till-qty {
  width: 6rem;
}
/* A line discount's percent field. */
.till-pct {
  width: 4.5rem;
}
</style>
