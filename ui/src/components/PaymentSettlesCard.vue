<script setup lang="ts">
/**
 * Task 70b (#70 S2-5): what a payment settles: each invoice its signed rows
 * name, linked, with what it owes now, this payment, and what it owes after
 * (the server's figures, read live: agent-tools/approvalOverview.ts
 * paymentSettles). An invoice not posted owes nothing yet: said so.
 */
import { t } from '../lib/session';
import { money } from '../lib/review';
import { documentTypeName } from '../lib/docTypes';
import type { PaymentSettle } from '../lib/view';

defineProps<{
  settles: PaymentSettle[];
  compact?: boolean;
  /**
   * Issue 245 round 2 (task dw2, Product/UX dw2-1 S2-1): the payment has a
   * write-off, so its amount on each invoice is what it settles, not the
   * money it moves: "Settled" (the Amounts box says the money).
   */
  writtenOff?: boolean;
}>();
</script>

<template>
  <section
    class="rounded-md border border-border p-3 space-y-2"
    data-test="payment-settles"
  >
    <h3 class="font-semibold">{{ t('settles.title') }}</h3>
    <ul class="space-y-2">
      <li
        v-for="s in settles"
        :key="`${s.schemaName} ${s.name}`"
        class="settles-row"
        data-test="settles-row"
      >
        <p class="min-w-0 break-words">
          {{ documentTypeName(t, s.schemaName) }}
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
              {{ t(writtenOff ? 'settles.settled' : 'settles.this') }}
            </dt>
            <dd data-test="settles-this">
              {{ money(s.thisPayment, s.currency) }}
            </dd>
          </div>
          <div>
            <dt class="text-text-muted">{{ t('settles.stillOwed') }}</dt>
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
            <dt class="text-text-muted">{{ t('settles.now') }}</dt>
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
              {{ t(writtenOff ? 'settles.settled' : 'settles.this') }}
            </dt>
            <dd data-test="settles-this">
              {{ money(s.thisPayment, s.currency) }}
            </dd>
          </div>
          <div>
            <dt class="text-text-muted">{{ t('settles.after') }}</dt>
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
          {{ t('settles.over', { amount: money(s.overpayment, s.currency) }) }}
        </p>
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
