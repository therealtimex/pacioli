<script setup lang="ts">
/**
 * Issues 289 and 291: what changed in this period's return since earlier
 * versions: why, with the invoices, each line before and now, and what to do
 * (finance-architect's words). On the page only: the printed form and the CSV
 * carry the new figures alone.
 */
import { computed, ref } from 'vue';
import { session, t } from '../lib/session';
import { amt } from '../lib/format';
import { plain } from '../lib/ownerWords';
import {
  changedLinesFirst,
  vatPeriodWords,
  type VatReturnChangeCause,
  type VatReturnChanges,
} from '../lib/vatReturn';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ changes: VatReturnChanges; currency: string }>();

const period = computed(() =>
  vatPeriodWords(props.changes.period, session.lang, (n, year) =>
    t('vatReturn.changes.quarter', { n, year })
  )
);
/** Product/UX, issue 289: a long list opens on the key lines. */
const first = computed(() => changedLinesFirst(props.changes));
const long = computed(() => first.value.length < props.changes.lines.length);
const all = ref(false);
const lines = computed(() => (all.value ? props.changes.lines : first.value));
/** More invoices than these are in a fold. */
const DOCUMENTS_SHOWN = 10;
const money = (v?: string) => amt(v ?? '0', props.currency);
/** What to do if the period is filed; none when [40] and [43] are the same. */
const whatNow = computed(() => {
  const { effect, amount, carried } = props.changes;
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
  ['inputVat', 'reverseCharge', 'contractorVat'].includes(c.why)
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
          t('vatReturn.changes.what', {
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
      <table class="tbl tbl-statement" data-test="vat-return-changes-lines">
        <thead>
          <tr>
            <th scope="col">{{ t('vatReturn.col.indicator') }}</th>
            <th scope="col" class="num">
              {{ t('vatReturn.changes.before') }}
            </th>
            <th scope="col" class="num">{{ t('vatReturn.changes.now') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in lines" :key="l.id" :data-line="l.id">
            <th scope="row" class="vat-return-id">[{{ l.id }}]</th>
            <td class="num">{{ money(l.before) }}</td>
            <td class="num">{{ money(l.now) }}</td>
          </tr>
        </tbody>
      </table>
      <p
        v-if="long"
        class="flex flex-wrap items-center gap-2"
        data-test="vat-return-changes-count"
      >
        <span v-if="!all">{{
          t('vatReturn.changes.some', {
            shown: String(first.length),
            count: String(changes.lines.length),
          })
        }}</span>
        <Button
          variant="outline"
          size="sm"
          :aria-expanded="all"
          data-test="vat-return-changes-all"
          @click="all = !all"
          >{{
            all
              ? t('vatReturn.changes.showFewer')
              : t('vatReturn.changes.showAll', {
                  count: String(changes.lines.length),
                })
          }}</Button
        >
      </p>
      <p>{{ t('vatReturn.changes.filedOrNot') }}</p>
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
