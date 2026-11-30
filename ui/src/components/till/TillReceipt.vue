<script setup lang="ts">
/**
 * #21, lead's decision 5: the till receipt, from the sale's answer (the
 * draft's own number, the one that posts; the session; the date; the lines
 * as signed). No DRAFT watermark, and it never claims to be a tax or VAT
 * invoice: it says it isn't, and in Vietnam that the VAT invoice follows
 * separately. Printed at 80 mm (only the receipt prints, while it is on
 * screen). tools-dev's receipt template, when it lands, may replace the
 * printing; the wording stays the same.
 */
import { computed } from 'vue';
import type { Receipt } from '../../lib/till';
import { isZero } from '../../lib/till';
import { session, t } from '../../lib/session';
import { amt, when } from '../../lib/format';

const props = defineProps<{ receipt: Receipt }>();
const r = computed(() => props.receipt);
const cur = computed(() => r.value.currency);
const company = computed(() => session.company?.name ?? '');
/** The server gives the country as a name or a code ("vn" in /api/health). */
const vietnam = computed(() => /^(vn|vietnam)$/i.test(r.value.country.trim()));
</script>

<template>
  <article
    class="till-receipt"
    data-test="till-receipt"
    :aria-label="t('till.receipt.title')"
  >
    <header class="text-center space-y-1">
      <p class="font-semibold">{{ company }}</p>
      <h2 class="text-lg font-semibold" data-test="till-receipt-title">
        {{ t(r.isReturn ? 'till.receipt.returnTitle' : 'till.receipt.title') }}
      </h2>
      <p class="text-sm" data-test="till-receipt-number">
        {{ t('till.receipt.number', { number: r.number }) }}
      </p>
      <p class="text-xs text-text-muted tnum">
        {{ when(r.at) }} ·
        {{ t('till.receipt.session', { session: r.session, till: r.till }) }}
      </p>
      <p class="text-xs">
        {{ t('till.receipt.customer', { customer: r.customer }) }}
      </p>
    </header>
    <table class="w-full text-sm my-2">
      <tbody>
        <template v-for="(l, i) in r.lines" :key="i">
          <tr>
            <td colspan="2" class="pt-1">{{ l.itemName }}</td>
          </tr>
          <tr>
            <td class="tnum text-text-muted">
              {{ l.quantity }} {{ l.unit }} × {{ amt(l.rate, cur) }}
              <template v-if="!isZero(l.discount)">
                − {{ amt(l.discount, cur) }}</template
              >
            </td>
            <td class="tnum text-right">{{ amt(l.amount, cur) }}</td>
          </tr>
        </template>
      </tbody>
    </table>
    <dl class="text-sm tnum space-y-0.5 border-t border-border pt-1">
      <div class="flex justify-between">
        <dt>{{ t('till.receipt.net') }}</dt>
        <dd>{{ amt(r.netTotal, cur) }}</dd>
      </div>
      <div v-if="!isZero(r.discountTotal)" class="flex justify-between">
        <dt>{{ t('till.receipt.discount') }}</dt>
        <dd>− {{ amt(r.discountTotal, cur) }}</dd>
      </div>
      <div class="flex justify-between">
        <dt>{{ t('till.receipt.tax') }}</dt>
        <dd>{{ amt(r.taxTotal, cur) }}</dd>
      </div>
      <div v-if="r.loyaltyRedeemed" class="flex justify-between">
        <dt>
          {{ t('till.receipt.loyalty', { points: r.loyaltyRedeemed.points }) }}
        </dt>
        <dd>− {{ amt(r.loyaltyRedeemed.amount, cur) }}</dd>
      </div>
      <div class="flex justify-between font-semibold text-base">
        <dt>{{ t('till.receipt.total') }}</dt>
        <dd data-test="till-receipt-total">{{ amt(r.grandTotal, cur) }}</dd>
      </div>
      <div v-for="p in r.payments" :key="p.method" class="flex justify-between">
        <dt>{{ p.method }}</dt>
        <dd>{{ amt(p.amount, cur) }}</dd>
      </div>
      <div v-if="!isZero(r.change)" class="flex justify-between">
        <dt>{{ t('till.receipt.change') }}</dt>
        <dd data-test="till-receipt-change">{{ amt(r.change, cur) }}</dd>
      </div>
    </dl>
    <footer class="text-xs text-center space-y-1 mt-2">
      <p data-test="till-receipt-not-invoice">
        {{ t('till.receipt.notInvoice') }}
      </p>
      <p v-if="vietnam" data-test="till-receipt-vat-follows">
        {{ t('till.receipt.vatFollows') }}
      </p>
      <p>{{ t('till.receipt.thanks') }}</p>
    </footer>
  </article>
</template>

<style>
.till-receipt {
  max-width: 80mm;
  margin: 0 auto;
  padding: 0.75rem;
  border: 1px dashed var(--color-border);
  background: var(--color-bg);
}
@media print {
  body.till-printing * {
    visibility: hidden;
  }
  body.till-printing .till-receipt,
  body.till-printing .till-receipt * {
    visibility: visible;
  }
  body.till-printing .till-receipt {
    position: absolute;
    left: 0;
    top: 0;
    width: 80mm;
    max-width: none;
    border: 0;
  }
}
</style>
