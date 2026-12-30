<script setup lang="ts">
/**
 * Issue 354: why a request no longer covers its document, when the server can
 * prove it (agent-tools/staleCause.ts): Pacioli was updated since, or an
 * account's exchange rate moved. Without this both read as an edit. A batch
 * lists its documents.
 */
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import {
  exemptionWords,
  markWords,
  staleCauseKey,
  type StaleCause,
  type StaleCustomer,
  type StaleDates,
  type StaleExemption,
  type StaleLeft,
  type StaleRest,
} from '../lib/view';

/** After the title it is a sentence of its own; in a list it follows a name. */
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (
  cause: StaleCause,
  dates?: StaleDates,
  exemption?: StaleExemption,
  customer?: StaleCustomer,
  left?: StaleLeft,
  rest?: StaleRest
) => {
  if (rest)
    return t(staleCauseKey(cause), {
      by: rest.by.join(', '),
      goods: rest.goods.map((g) => `${g.units} × ${g.item}`).join(', '),
      needs: rest.needs,
      same: rest.isSame ? t('staleCause.restSame') : '',
    });
  if (left) {
    const money = (amount: string) =>
      `${amt(amount, left.currency)} ${left.currency}`;
    return t(staleCauseKey(cause), {
      invoice: left.name,
      before: money(left.before ?? left.now),
      now: money(left.now),
      pays: money(left.pays),
      by: left.by.join(', '),
    });
  }
  if (customer)
    return t(staleCauseKey(cause), {
      customer: customer.customer,
      before: markWords(customer.before, t),
      now: markWords(customer.now, t),
      sale: markWords(customer.sale, t),
      askedAgain: customer.newerRequest ?? '',
    });
  const of = exemption
    ? {
        signed: exemptionWords(exemption.signed, t, true),
        now: exemptionWords(exemption.now, t, true),
      }
    : {
        signed: dates?.signed ? day(dates.signed) : '',
        now: dates?.now ? day(dates.now) : '',
      };
  const isNumber =
    cause === 'ASKED_BEFORE_NUMBERS' || cause === 'NUMBERS_NOT_COVERED';
  const why = t(staleCauseKey(cause), of);
  // Issue 258: the number and the date were both new.
  return isNumber && dates ? `${why} ${t('staleCause.andDate', of)}` : why;
};

defineProps<{
  cause?: StaleCause;
  dates?: StaleDates;
  /** Issue 407: whether the sale counts as tax-exempt. */
  exemption?: StaleExemption;
  /** Issue 407: the customer's own mark, when only that changed. */
  customer?: StaleCustomer;
  /** Issue 432: what is left of a foreign invoice, when that is less now. */
  left?: StaleLeft;
  /** Issue 425: what is still to come of a bill, when goods went back. */
  rest?: StaleRest;
  /** A batch: its documents, at most 20 named. */
  items?: {
    schemaName: string;
    name: string;
    cause: StaleCause;
    dates?: StaleDates;
    exemption?: StaleExemption;
    customer?: StaleCustomer;
    left?: StaleLeft;
    rest?: StaleRest;
  }[];
  /** Issue 407: the batch is approved, and its agent can go on with it. */
  approved?: boolean;
}>();
</script>

<template>
  <div data-test="stale-cause">
    <template v-if="cause">
      <p class="font-semibold">{{ t('staleCause.title') }}</p>
      <p :data-cause="cause">
        {{ sentence(words(cause, dates, exemption, customer, left, rest)) }}
        {{
          customer?.newerRequest
            ? ''
            : t(
                dates
                  ? 'staleCause.askAgainDate'
                  : exemption || customer
                  ? 'staleCause.askAgainExemption'
                  : 'staleCause.askAgain'
              )
        }}
      </p>
    </template>
    <template v-else-if="items?.length">
      <p class="font-semibold">
        {{ t('staleCause.titleBatch', { count: items.length }) }}
      </p>
      <ul class="list-disc pl-5">
        <li
          v-for="i in items.slice(0, 20)"
          :key="`${i.schemaName} ${i.name}`"
          class="break-words"
          :data-document="i.name"
          :data-cause="i.cause"
        >
          {{ documentTypeName(t, i.schemaName) }} {{ i.name }}:
          {{ words(i.cause, i.dates, i.exemption, i.customer, i.left, i.rest) }}
        </li>
      </ul>
      <p>
        {{
          t(
            items.some((i) => i.dates)
              ? approved
                ? 'staleCause.askAloneBatchDate'
                : 'staleCause.askAgainBatchDate'
              : items.some((i) => i.exemption || i.customer)
              ? approved
                ? 'staleCause.askAloneBatchExemption'
                : 'staleCause.askAgainBatchExemption'
              : approved
              ? 'staleCause.askAloneBatch'
              : 'staleCause.askAgainBatch'
          )
        }}
      </p>
    </template>
  </div>
</template>
