<script setup lang="ts">
/**
 * #21, lead's decision 5: the till receipt on screen, from the sale's
 * answer, `sale.receipt`: tools-dev's receipt model (print_till_receipt),
 * the same model its PDF is drawn from. The draft's own number (the one
 * that posts), the session, the lines and totals as the invoice holds
 * them, the payments (cash as tendered) and the change. No DRAFT mark, and
 * it never claims to be a tax or VAT invoice; in Vietnam the VAT invoice
 * follows separately (`vatInvoiceFollows`). Printing is ReceiptPrint.vue.
 *
 * Issue 120 SG6b-1: a GST-registered Singapore company's receipt (`sg`) adds the
 * UEN and the GST registration number under the company, marks each line
 * of a mixed sale (small and grey, kept whole), names the GST row by rate
 * (with its base on a mixed sale), has no tax row when the tax is zero (as
 * the paper), and says "Price Payable includes GST" under the total when
 * the model says so; the page computes none of it. The session number and
 * a line's amount never break (Product/UX S4, S2-1).
 *
 * Issue 120 (L43): a line's discount has its own row under the line, as on
 * paper (receipt.ts), labelled by the same rule: "Discount", or, when the
 * model says the discount includes its tax (after tax), "Discount incl.
 * tax" ("Discount incl. GST" on a GST-registered Singapore receipt).
 * A discount comes off a sale ("− 40.00"); on a refund it gives part of
 * the refund back, so it has no minus, as on paper, and the rows add up as
 * read (−400.00, 40.00, −36.00, total −396.00).
 */
import { computed } from 'vue';
import {
  isZero,
  methodLabel,
  sgMark,
  unitLabel,
  type Receipt,
} from '../../lib/till';
import { session, t } from '../../lib/session';
import { amt, num, when } from '../../lib/format';

const props = defineProps<{ receipt: Receipt }>();
const r = computed(() => props.receipt);
/** A line's discount row's words: the paper's (receipt.ts). */
const discountLabel = (l: Receipt['lines'][number]) =>
  !l.discountIncludesTax
    ? t('till.receipt.discount')
    : r.value.sg
    ? t('till.receipt.discountInclGst')
    : t('till.receipt.discountInclTax');
const cur = computed(() => r.value.currency);
/** A discount (a magnitude in the model): off a sale, given back on a refund. */
const off = (v: string) =>
  r.value.isReturn ? amt(v, cur.value) : `− ${amt(v, cur.value)}`;
const company = computed(
  () => r.value.company?.name || session.company?.name || ''
);
/**
 * The session's words in parts, its number one of them, so the number
 * alone is kept whole (`whitespace-nowrap`) inside the receipt's
 * wrap-anywhere; the words read as before.
 */
const sessionParts = computed(() => {
  const mark = '\u0001';
  const words = r.value.till
    ? t('till.receipt.session', { session: mark, till: r.value.till })
    : t('till.receipt.sessionOnly', { session: mark });
  return words
    .split(mark)
    .flatMap((text, i) =>
      i === 0
        ? [{ text, number: false }]
        : [
            { text: r.value.session, number: true },
            { text, number: false },
          ]
    )
    .filter((part) => part.text);
});
</script>

<template>
  <!-- ui r140 (task 77 S3): a long unbroken name (the company, the
       customer, an item) wraps inside the word, so 390 and 560 don't scroll
       sideways; overflow-wrap is inherited by every line. -->
  <article
    class="till-receipt wrap-anywhere"
    data-test="till-receipt"
    :data-number="r.number"
    :aria-label="t('till.receipt.title')"
  >
    <header class="text-center space-y-1">
      <p class="font-semibold">{{ company }}</p>
      <template v-if="r.sg">
        <p v-if="r.sg.uen" class="text-xs" data-test="till-receipt-uen">
          {{ t('till.receipt.uen', { uen: r.sg.uen }) }}
        </p>
        <p class="text-xs" data-test="till-receipt-gst-reg-no">
          {{
            t('till.receipt.gstRegNo', {
              number: r.sg.gstRegistrationNumber,
            })
          }}
        </p>
      </template>
      <h2 class="text-lg font-semibold" data-test="till-receipt-title">
        {{ t(r.isReturn ? 'till.receipt.returnTitle' : 'till.receipt.title') }}
      </h2>
      <p class="text-sm" data-test="till-receipt-number">
        {{ t('till.receipt.number', { number: r.number }) }}
      </p>
      <p class="text-xs text-text-muted tnum">
        {{ when(r.at) }} ·
        <span
          v-for="(part, i) in sessionParts"
          :key="i"
          :class="{ 'whitespace-nowrap': part.number }"
          :data-test="part.number ? 'till-receipt-session' : undefined"
          >{{ part.text }}</span
        >
      </p>
      <p class="text-xs">
        {{ t('till.receipt.customer', { customer: r.customer }) }}
      </p>
    </header>
    <table class="w-full text-sm my-2">
      <tbody>
        <template v-for="(l, i) in r.lines" :key="i">
          <tr>
            <td colspan="2" class="pt-1">
              {{ l.itemName }}
              <span
                v-if="l.batch"
                class="block break-words text-text-muted"
                data-test="till-receipt-batch"
                >{{ t('till.return.batch', { batch: l.batch }) }}</span
              >
            </td>
          </tr>
          <!-- Issue 120 sweep-3a (Product/UX S4): both cells top-aligned, so
               the amount stays on the "qty × price" line when the mark
               wraps under it, as on paper. -->
          <tr>
            <td class="tnum text-text-muted align-top">
              {{ l.quantity }} {{ unitLabel(l.unit) }} × {{ amt(l.rate, cur) }}
              <span
                v-if="r.sg?.mixed && r.sg.lines[i]"
                class="text-xs whitespace-nowrap"
                data-test="till-receipt-mark"
                >· {{ sgMark(r.sg.lines[i]) }}</span
              >
            </td>
            <td
              class="tnum text-right whitespace-nowrap align-top"
              data-test="till-receipt-line-amount"
            >
              {{ amt(l.amount, cur) }}
            </td>
          </tr>
          <!-- Issue 120 (L43): the line's discount on its own row, its
               words in the left cell (muted, indented), its amount in the
               amount column, kept whole. Indented 8 px, not 16: at 200%
               zoom the longest words, pl's "Rabat z podatkiem", then wrap
               between words, not inside one (Product/UX S4). -->
          <tr v-if="!isZero(l.discount)" data-test="till-receipt-line-discount">
            <td class="text-text-muted pl-2 align-top">
              {{ discountLabel(l) }}
            </td>
            <td class="tnum text-right whitespace-nowrap align-top">
              {{ off(l.discount) }}
            </td>
          </tr>
        </template>
      </tbody>
    </table>
    <dl class="text-sm tnum space-y-0.5 border-t border-border pt-1">
      <div class="flex justify-between">
        <dt>{{ t('till.receipt.net') }}</dt>
        <dd>{{ amt(r.netTotal, cur) }}</dd>
      </div>
      <div
        v-if="!isZero(r.discountTotal)"
        class="flex justify-between"
        data-test="till-receipt-discount"
      >
        <dt>{{ t('till.receipt.discount') }}</dt>
        <!-- Issue 120 (L43, Product/UX S4): kept whole, as a line's amount
             is, so at 200% zoom a long figure keeps its minus with it. -->
        <dd class="whitespace-nowrap">{{ off(r.discountTotal) }}</dd>
      </div>
      <div v-if="r.coupon" class="flex justify-between">
        <dt data-test="till-receipt-coupon">
          {{ t('till.receipt.coupon', { code: r.coupon.code }) }}
        </dt>
        <dd></dd>
      </div>
      <template v-if="r.sg && r.sg.gst.length">
        <div
          v-for="(g, i) in r.sg.gst"
          :key="i"
          class="flex justify-between"
          data-test="till-receipt-gst"
        >
          <dt>
            {{
              g.base === null
                ? t('till.receipt.gstAlone', { rate: num(g.rate) })
                : t('till.receipt.gstWithBase', {
                    rate: num(g.rate),
                    base: amt(g.base, cur),
                  })
            }}
          </dt>
          <dd>{{ amt(g.amount, cur) }}</dd>
        </div>
      </template>
      <div
        v-else-if="!r.sg || !isZero(r.taxTotal)"
        class="flex justify-between"
      >
        <dt>{{ t('till.receipt.tax') }}</dt>
        <dd>{{ amt(r.taxTotal, cur) }}</dd>
      </div>
      <div v-if="r.loyaltyRedeemed" class="flex justify-between">
        <dt>
          <!-- Product/UX S4-2 (issue 201): as the paper says it, with what
               the points are worth with tax where that isn't the amount. -->
          {{
            t(
              r.loyaltyRedeemed.worth
                ? 'till.receipt.loyaltyWorth'
                : 'till.receipt.loyalty',
              {
                points: num(r.loyaltyRedeemed.points),
                worth: amt(r.loyaltyRedeemed.worth ?? '0', cur),
              }
            )
          }}
        </dt>
        <!-- Issue 201 (Product/UX S2): kept whole, as every amount here. -->
        <dd class="whitespace-nowrap" data-test="till-receipt-loyalty-amount">
          − {{ amt(r.loyaltyRedeemed.amount, cur) }}
        </dd>
      </div>
      <!-- Issue 201: the points a return gives back. -->
      <div
        v-if="r.loyaltyReturned"
        class="flex justify-between"
        data-test="till-receipt-points-back"
      >
        <dt>
          {{
            t(
              r.loyaltyReturned.worth
                ? 'till.receipt.loyaltyBackWorth'
                : 'till.receipt.loyaltyBack',
              {
                points: num(r.loyaltyReturned.points),
                worth: amt(r.loyaltyReturned.worth ?? '0', cur),
              }
            )
          }}
        </dt>
        <dd
          class="whitespace-nowrap"
          data-test="till-receipt-points-back-amount"
        >
          {{ amt(r.loyaltyReturned.amount, cur) }}
        </dd>
      </div>
      <div class="flex justify-between font-semibold text-base">
        <dt>{{ t('till.receipt.total') }}</dt>
        <dd data-test="till-receipt-total">{{ amt(r.grandTotal, cur) }}</dd>
      </div>
      <div
        v-if="r.sg?.priceIncludesGst"
        class="flex justify-between"
        data-test="till-receipt-price-includes-gst"
      >
        <dt>{{ t('till.receipt.priceIncludesGst') }}</dt>
        <dd></dd>
      </div>
      <div
        v-for="(p, i) in r.payments"
        :key="i"
        class="flex justify-between"
        data-test="till-receipt-payment"
      >
        <dt>{{ methodLabel(p.method) }}</dt>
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
      <p v-if="r.vatInvoiceFollows" data-test="till-receipt-vat-follows">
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
</style>
