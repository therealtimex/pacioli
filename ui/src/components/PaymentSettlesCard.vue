<script setup lang="ts">
/**
 * Task 70b (#70 S2-5): what a payment settles: each invoice its signed rows
 * name, linked, with what it owes now, this payment, and what it owes after
 * (the server's figures, read live: agent-tools/approvalOverview.ts
 * paymentSettles). An invoice not posted owes nothing yet: said so.
 *
 * Issue 317: a credit or debit note is refunded, so its figures are what is
 * still to pay or get back, and what refunded it before is listed.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { money } from '../lib/review';
import { day } from '../lib/format';
import { documentTypeName } from '../lib/docTypes';
import type { PaymentSettle } from '../lib/view';
import LinkedText from './LinkedText.vue';
import TiedBy from './TiedBy.vue';

const props = defineProps<{
  settles: PaymentSettle[];
  compact?: boolean;
  /**
   * Issue 245 round 2 (task dw2, Product/UX dw2-1 S2-1): the payment has a
   * write-off, so its amount on each invoice is what it settles, not the
   * money it moves: "Settled" (the Amounts box says the money).
   */
  writtenOff?: boolean;
  /** Issue 416: approved, but posting refuses more than is owed. */
  approved?: boolean;
}>();

/** The labels of a row: an invoice's, a credit note's or a debit note's. */
const label = (s: PaymentSettle, key: 'now' | 'after' | 'stillOwed') =>
  t(
    !s.isReturn
      ? `settles.${key}`
      : s.schemaName === 'SalesInvoice'
      ? `settles.payBack.${key}`
      : `settles.getBack.${key}`
  );
const thisLabel = (s: PaymentSettle) =>
  t(
    props.writtenOff
      ? 'settles.settled'
      : s.ties
      ? 'settles.thisTie'
      : s.isReturn
      ? 'settles.thisRefund'
      : 'settles.this'
  );
const refunds = computed(
  () => props.settles.length > 0 && props.settles.every((s) => s.isReturn)
);
</script>

<template>
  <section
    class="rounded-md border border-border p-3 space-y-2"
    data-test="payment-settles"
  >
    <h3 class="font-semibold">
      {{ t(refunds ? 'settles.titleRefund' : 'settles.title') }}
    </h3>
    <ul class="space-y-2">
      <li
        v-for="s in settles"
        :key="`${s.schemaName} ${s.name}`"
        class="settles-row"
        data-test="settles-row"
      >
        <p class="min-w-0 break-words">
          {{ documentTypeName(t, s.schemaName, { isReturn: s.isReturn }) }}
          <router-link
            class="link id whitespace-nowrap"
            :to="{
              name: 'document',
              params: { schemaName: s.schemaName, name: s.name },
            }"
            data-test="settles-invoice"
            >{{ s.name }}</router-link
          ><template v-if="s.party">{{ ' · ' }}{{ s.party }}</template>
        </p>
        <!-- v2 (Product/UX S3 4): once the payment posted, what is owed now
             already counts it: This payment, then Still owed. -->
        <dl v-if="s.paymentPosted" class="settles-figures posted tnum">
          <div>
            <dt class="text-text-muted">
              {{ thisLabel(s) }}
            </dt>
            <dd data-test="settles-this">
              {{ money(s.thisPayment, s.currency) }}
            </dd>
          </div>
          <div>
            <dt class="text-text-muted">{{ label(s, 'stillOwed') }}</dt>
            <dd class="font-semibold" data-test="settles-still">
              {{
                s.outstandingNow === null
                  ? '—'
                  : money(s.outstandingNow, s.currency)
              }}
            </dd>
          </div>
        </dl>
        <dl v-else class="settles-figures tnum">
          <div>
            <dt class="text-text-muted">{{ label(s, 'now') }}</dt>
            <dd data-test="settles-now">
              {{
                s.outstandingNow === null
                  ? t('settles.notOwed')
                  : money(s.outstandingNow, s.currency)
              }}
            </dd>
          </div>
          <div>
            <dt class="text-text-muted">
              {{ thisLabel(s) }}
            </dt>
            <dd data-test="settles-this">
              {{ money(s.thisPayment, s.currency) }}
            </dd>
          </div>
          <div>
            <dt class="text-text-muted">{{ label(s, 'after') }}</dt>
            <dd class="font-semibold" data-test="settles-after">
              {{
                s.outstandingAfter === null
                  ? '—'
                  : money(s.outstandingAfter, s.currency)
              }}
            </dd>
          </div>
        </dl>
        <p
          v-if="s.overpayment"
          class="text-sm text-status-warn-fg"
          data-test="settles-over"
        >
          {{
            t(s.isReturn ? 'settles.overRefund' : 'settles.over', {
              amount: money(s.overpayment, s.currency),
            })
          }}<template v-if="approved && !s.isReturn">{{
            `. ${t('settles.overRefused')}`
          }}</template>
        </p>
        <!-- Issue 317: what refunded the note already, each by its own
             number, with the entry that ties it on a line of its own. -->
        <ul
          v-if="s.refundedBefore?.length"
          class="mt-1 text-sm space-y-1"
          data-test="settles-before"
        >
          <li v-for="r in s.refundedBefore" :key="`${r.name} ${r.tiedBy}`">
            <LinkedText
              :text="
                t('settles.before', {
                  doc: r.name,
                  date: r.date ? day(r.date) : '',
                  amount: money(r.amount, s.currency),
                })
              "
              :documents="[{ schemaName: r.schemaName, name: r.name }]"
            />
            <TiedBy v-if="r.tiedBy" :name="r.tiedBy" />
          </li>
        </ul>
      </li>
    </ul>
  </section>
</template>

<style>
.settles-figures {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.25rem 1rem;
  margin-top: 0.25rem;
}
.settles-figures.posted {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.settles-figures dt {
  font-size: 0.75rem;
}
@media (max-width: 420px) {
  .settles-figures,
  .settles-figures.posted {
    grid-template-columns: minmax(0, 1fr);
  }
  .settles-figures > div {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
  }
}
</style>
