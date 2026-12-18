<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 7): payments to a foreign
 * contractor in a month of the contractor tax return, two lines each: the
 * day, the entry and the amount; then when its own return is due, and the
 * way there.
 *
 * - "Was due" once the day has passed, in ordinary text: Pacioli doesn't
 *   know whether it was filed.
 * - A payment without figures yet says so before the click (S3-2).
 * - Declared by month: no second line, the month's date is the one.
 * - `plain`: a contractor left out; "Decide it" is the one link there (S3-6).
 * - vn11 (Product/UX ask 16, S3-2, C): a payment the owner linked a tax
 *   entry to says where its tax is, beside its link, with the day it was
 *   posted when that is another month's; one whose link no longer holds
 *   says so there too, before the click.
 */
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import {
  openedPayment,
  payKey,
  payLinkId,
  type FctPayment,
  type FctStaleLink,
  type FctWithholding,
} from '../lib/fctReturn';
import { entryParts, paymentLinks } from '../lib/fctTaxLink';

const props = defineProps<{
  payments: FctPayment[];
  /** The return's month, YYYY-MM. */
  period: string;
  currency: string;
  today: string;
  byMonth: boolean;
  plain?: boolean;
  /** The contractor's withholding rows: those linked to a payment. */
  withholdings?: FctWithholding[];
  /** Links that no longer hold. */
  stale?: FctStaleLink[];
}>();
const links = (p: FctPayment) =>
  paymentLinks(p, props.withholdings ?? [], props.stale ?? []);
/** "Tax in JV-1006, …": the entry's name is a link (S4-3). */
const linkedParts = (w: FctWithholding) =>
  entryParts(
    (entry) =>
      w.postedIn
        ? t('fctReturn.link.lineMoved', { entry, date: day(w.date) })
        : t('fctReturn.link.line', { entry }),
    w.name
  );
const dueWords = (p: FctPayment) =>
  t(p.dueOn < props.today ? 'fctReturn.wasDue' : 'fctReturn.due', {
    date: day(p.dueOn),
  });
</script>

<template>
  <ul class="space-y-2">
    <li v-for="p in payments" :key="payKey(p)" data-test="fct-return-payment">
      <div class="flex justify-between gap-x-4">
        <span class="min-w-0">
          <span class="whitespace-nowrap">{{ day(p.date) }}</span
          >{{ ' ' }}
          <span v-if="plain" class="wrap-anywhere">{{ p.name }}</span>
          <router-link
            v-else
            :to="{
              name: 'document',
              params: { schemaName: p.schemaName, name: p.name },
            }"
            class="link wrap-anywhere"
            >{{ p.name }}</router-link
          >
        </span>
        {{ ' ' }}
        <span class="tnum whitespace-nowrap">{{ amt(p.paid, currency) }}</span>
      </div>
      <div
        v-if="!byMonth"
        class="flex flex-wrap gap-x-3 text-sm"
        data-test="fct-return-payment-due"
      >
        <span class="whitespace-nowrap">{{ dueWords(p) }}</span>
        <template v-if="!plain">
          {{ ' ' }}
          <router-link
            :id="payLinkId(p)"
            :to="{
              path: '/contractor-return',
              query: { period, payment: payKey(p) },
            }"
            class="link"
            :aria-label="t('fctReturn.ownReturnFor', { name: p.name })"
            @click="openedPayment(p)"
            >{{ t('fctReturn.ownReturn') }}</router-link
          >
          {{ ' ' }}
          <span v-if="p.figures === false" data-test="fct-return-no-figures">{{
            t('fctReturn.noFiguresYet')
          }}</span>
          <template v-for="w in links(p).linked" :key="w.name"
            >{{ ' '
            }}<span data-test="fct-return-payment-linked"
              >{{ linkedParts(w).before }}{{ ' '
              }}<router-link
                :to="{
                  name: 'document',
                  params: { schemaName: w.schemaName, name: w.name },
                }"
                class="link whitespace-nowrap"
                >{{ linkedParts(w).link }}</router-link
              ><template v-if="linkedParts(w).after"
                >{{ ' ' }}{{ linkedParts(w).after }}</template
              ></span
            ></template
          >
          <template
            v-for="l in links(p).lost"
            :key="`lost-${l.withholding.name}`"
            >{{ ' '
            }}<span
              class="text-status-warn-fg"
              data-test="fct-return-payment-lost"
              >{{
                t('fctReturn.link.lineLost', { entry: l.withholding.name })
              }}</span
            ></template
          >
        </template>
      </div>
    </li>
  </ul>
</template>
