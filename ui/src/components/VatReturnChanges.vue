<script setup lang="ts">
/**
 * Issues 289 and 291: what changed in this period's return since earlier
 * versions: why, with the invoices, each line before and now, and what to do
 * (finance-architect's words). On the page only: the printed form and the CSV
 * carry the new figures alone.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt } from '../lib/format';
import { plain } from '../lib/ownerWords';
import {
  recordedParts,
  vatPeriodWords,
  type VatReturnChangeCause,
  type VatReturnChanges,
} from '../lib/vatReturn';
import Notice from './ui/Notice.vue';
import VatReturnChangedLines from './VatReturnChangedLines.vue';

const props = defineProps<{ changes: VatReturnChanges; currency: string }>();

const period = computed(() =>
  vatPeriodWords(props.changes.period, session.lang, (n, year) =>
    t('vatReturn.changes.quarter', { n, year })
  )
);
/** More invoices than these are in a fold. */
const DOCUMENTS_SHOWN = 10;
const money = (v?: string) => amt(v ?? '0', props.currency);
/** What to do if the period is filed; none when [40] and [43] are the same. */
const whatNow = computed(() => {
  const { effect, amount, carried, recorded } = props.changes;
  // With figures that no version showed: no amount can be said.
  if (recorded?.as === 'other') return t('vatReturn.changes.compare');
  if (!effect) return '';
  return t(`vatReturn.changes.${effect}`, {
    period: period.value,
    amount: money(amount),
    before: money(carried?.before),
    now: money(carried?.now),
  });
});
const causeWords = (c: VatReturnChangeCause) =>
  t(plain(`vatReturn.changes.why.${c.why}`), {
    net: money(c.net),
    vat: money(c.vat),
  });
const typeOf = (c: VatReturnChangeCause) =>
  ['inputVat', 'reverseCharge', 'notPaid', 'contractorVat'].includes(c.why)
    ? 'PurchaseInvoice'
    : 'SalesInvoice';
</script>

<template>
  <Notice
    level="attention"
    :title="t('vatReturn.changes.title', { period })"
    id="vat-return-changes"
    tabindex="-1"
    class="vat-return-no-print"
    data-test="vat-return-changes"
  >
    <div class="space-y-3 text-sm">
      <p>
        {{
          changes.recorded
            ? t(
                'vatReturn.changes.recorded',
                recordedParts(changes.recorded, money)
              )
            : t('vatReturn.changes.what', {
                period,
                version: changes.version,
              })
        }}
      </p>
      <ul class="list-disc space-y-1 pl-5" data-test="vat-return-changes-why">
        <li v-for="c in changes.causes" :key="c.why" :data-why="c.why">
          {{ causeWords(c) }}
          <component
            :is="c.documents.length > DOCUMENTS_SHOWN ? 'details' : 'div'"
            class="mt-1"
          >
            <summary
              v-if="c.documents.length > DOCUMENTS_SHOWN"
              class="link cursor-pointer"
            >
              {{
                t('vatReturn.changes.allDocuments', {
                  count: String(c.documents.length),
                })
              }}
            </summary>
            <span class="flex flex-wrap gap-x-3 gap-y-1">
              <router-link
                v-for="d in c.documents"
                :key="d"
                :to="{
                  name: 'document',
                  params: { schemaName: typeOf(c), name: d },
                }"
                class="link wrap-anywhere"
                >{{ d }}</router-link
              >
            </span>
          </component>
        </li>
      </ul>
      <template v-if="!changes.recorded">
        <VatReturnChangedLines :lines="changes.lines" :currency="currency" />
        <p>{{ t('vatReturn.changes.filedOrNot') }}</p>
      </template>
      <p
        v-if="changes.carriedForwardChanged"
        data-test="vat-return-changes-earlier"
      >
        {{ t('vatReturn.changes.earlier', { period }) }}
      </p>
      <p v-if="whatNow" data-test="vat-return-changes-now">{{ whatNow }}</p>
      <p v-if="changes.otherChanges" data-test="vat-return-changes-more">
        {{ t('vatReturn.changes.more') }}
      </p>
      <p v-if="changes.paidMonthToo" data-test="vat-return-changes-paid">
        {{ t('vatReturn.changes.paidMonth') }}
      </p>
    </div>
  </Notice>
</template>
