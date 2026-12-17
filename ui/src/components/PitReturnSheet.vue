<script setup lang="ts">
/**
 * issue 109 part 2 (ui r143): one PIT return 05/KK-TNCN as the view gives it
 * (see pages/PitReturn.vue): the quarter, the form's indicators [15]–[44]
 * in its order with their printed Vietnamese labels (en/pl words under
 * them), people as counts and amounts in đồng, [29]–[31] marked secondary,
 * what the books don't tell, the people by their codes, the tie to 3335
 * month by month with each entry named, and what to look at. On paper (the
 * page's Print) the preview sentence heads it.
 */
import { computed } from 'vue';
import { session, t, tn } from '../lib/session';
import { amt, day, today, num } from '../lib/format';
import { accountCode, bracketIds } from '../lib/vatReturn';
import type { PitIndicator, PitReturn, TaxLedgerRow } from '../lib/pitReturn';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';
import TaxDueLine from './TaxDueLine.vue';

const props = defineProps<{ ret: PitReturn }>();
const ledgerCurrency = computed(
  () => props.ret.ledger.currency ?? props.ret.currency
);

/** A count of people as a number; an amount in the return's currency. */
const shown = (i: PitIndicator) =>
  typeof i.value === 'number'
    ? tn('pitReturn.people', i.value)
    : amt(i.value, props.ret.currency);
/** The printed label's words in the session's language (vi: none). */
function translated(i: PitIndicator) {
  if (session.lang === 'vi') return '';
  const key = `pitReturn.line.${i.id}`;
  const w = t(key);
  return w === key ? '' : w;
}
const secondary = computed(() =>
  props.ret.indicators
    .filter((i) => i.basis === 'secondary')
    .map((i) => `[${i.id}]`)
);
/** A not-filled entry in the session's words (the server's, if new). */
function whyWords(n: { ids: string[]; why: string }) {
  const key = `pitReturn.notFilled.${n.ids[0] ?? ''}`;
  const w = t(key);
  return w === key ? n.why : w;
}
const notOver = computed(() => props.ret.toDate >= today());
const monthsOf = (ms: string[]) => ms.join(', ');
/** An issue in the session's words (the server's, if new). */
function issueWords(i: PitReturn['issues'][number]) {
  const key = `pitReturn.issue.${i.code}`;
  const w = t(key);
  return w === key ? i.message : w;
}
const lists = computed(() =>
  (
    [
      ['latePostings', 'pitReturn.ledger.late'],
      ['otherQuarter', 'pitReturn.ledger.otherQuarter'],
      ['differences', 'pitReturn.ledger.differences'],
      ['paymentsLeftOut', 'pitReturn.ledger.payments'],
    ] as const
  )
    .map(([k, title]) => ({ k, title, rows: props.ret.ledger[k] }))
    .filter((x) => x.rows.length)
);
/** An entry's line: its payroll month, and the posting date when later. */
function rowWords(k: string, d: TaxLedgerRow) {
  const amount = amt(d.amount, ledgerCurrency.value);
  if (k === 'paymentsLeftOut')
    return t('pitReturn.ledger.paid', { date: day(d.date), amount });
  if (k === 'differences')
    return t('pitReturn.ledger.difference', { date: day(d.date), amount });
  return t('pitReturn.ledger.withheld', {
    month: d.month ?? '',
    date: day(d.date),
    amount,
  });
}
</script>

<template>
  <div class="pit-return-sheet space-y-4" data-test="pit-return-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="pit-return-form">
        <span lang="vi">{{ ret.form }} · {{ ret.periodLabel }}</span>
      </p>
      <p class="text-sm text-text-muted">
        {{
          t('pitReturn.period', {
            from: day(ret.fromDate),
            to: day(ret.toDate),
            currency: ret.currency,
          })
        }}
      </p>
      <TaxDueLine v-if="ret.deadline" :deadline="ret.deadline" :today="today()" />
      <p v-if="notOver" class="text-sm" data-test="pit-return-not-over">
        {{ t('vatReturn.notOver', { date: ret.toDate }) }}
      </p>
      <p class="tax-print-only text-sm">{{ t('vatReturn.preview') }}</p>
    </header>

    <Card
      as="div"
      class="overflow-x-auto"
      tabindex="0"
      role="region"
      :aria-label="t('statement.frame', { title: t('pitReturn.title') })"
    >
      <table class="tbl tbl-statement" data-test="pit-return-lines">
        <thead>
          <tr>
            <th scope="col">{{ t('vatReturn.col.indicator') }}</th>
            <th scope="col">{{ t('vatReturn.col.label') }}</th>
            <th scope="col" class="num">{{ t('vatReturn.col.value') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="i in ret.indicators"
            :key="i.id"
            :data-indicator="i.id"
            :data-secondary="i.basis === 'secondary' ? 'true' : undefined"
          >
            <th scope="row" class="tax-id whitespace-nowrap font-semibold">
              [{{ i.id }}]
            </th>
            <td>
              <span lang="vi">{{ i.label }}</span>
              <span
                v-if="translated(i)"
                class="block text-sm text-text-muted"
                >{{ translated(i) }}</span
              >
              <span
                v-if="i.formula"
                class="block text-xs text-text-muted"
                data-test="formula"
                >{{ i.formula }}</span
              >
              <Badge
                v-if="i.basis === 'secondary'"
                variant="warning"
                size="compact"
                class="mt-1"
                data-test="secondary"
                >{{ t('vatReturn.secondary') }}</Badge
              >
            </td>
            <td class="num whitespace-nowrap" data-test="value">
              {{ shown(i) }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>

    <p v-if="secondary.length" class="text-sm" data-test="pit-return-secondary">
      {{ t('pitReturn.secondaryWhy', { lines: secondary.join(', ') }) }}
    </p>

    <section
      v-if="ret.notFilled.length"
      class="space-y-1"
      data-test="pit-return-not-filled"
    >
      <h2 class="text-lg font-semibold">
        {{ t('vatReturn.notFilledTitle') }}
      </h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li
          v-for="n in ret.notFilled"
          :key="n.ids.join()"
          :data-ids="n.ids.join(' ')"
        >
          <span class="font-semibold">{{ bracketIds(n.ids) }}</span>
          {{ whyWords(n) }}
        </li>
      </ul>
    </section>

    <section class="space-y-2" data-test="pit-return-people">
      <h2 class="text-lg font-semibold">{{ t('pitReturn.peopleTitle') }}</h2>
      <p class="text-sm text-text-muted">{{ t('pitReturn.peopleWhat') }}</p>
      <Card
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', { title: t('pitReturn.peopleTitle') })
        "
      >
        <table class="tbl tbl-statement">
          <thead>
            <tr>
              <th scope="col">{{ t('pitReturn.col.code') }}</th>
              <th scope="col">{{ t('pitReturn.col.months') }}</th>
              <th scope="col" class="num">
                {{ t('pitReturn.col.taxable') }}
              </th>
              <th scope="col" class="num">
                {{ t('pitReturn.col.assessable') }}
              </th>
              <th scope="col" class="num">{{ t('pitReturn.col.tax') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in ret.people" :key="p.code" :data-code="p.code">
              <th scope="row" class="th-row">
                <span class="wrap-anywhere">{{ p.code }}</span>
                <span
                  v-if="!p.resident"
                  class="block text-xs text-text-muted"
                  data-test="non-resident"
                  >{{ t('pitReturn.nonResident') }}</span
                >
              </th>
              <td>{{ monthsOf(p.months) }}</td>
              <td class="num">{{ amt(p.taxableIncome, ret.currency) }}</td>
              <td class="num">{{ amt(p.assessableIncome, ret.currency) }}</td>
              <td class="num">{{ amt(p.taxWithheld, ret.currency) }}</td>
            </tr>
          </tbody>
        </table>
      </Card>
    </section>

    <section class="space-y-2" data-test="pit-return-ledger">
      <h2 class="text-lg font-semibold">
        {{
          t('pitReturn.ledgerTitle', {
            account: accountCode(ret.ledger.account),
          })
        }}
      </h2>
      <p
        v-if="ret.ledger.currency"
        class="text-sm"
        data-test="pit-return-ledger-currency"
      >
        {{ t('pitReturn.ledgerCurrency', { currency: ledgerCurrency }) }}
      </p>
      <p class="flex flex-wrap items-center gap-2 text-sm">
        <Badge
          :variant="ret.ledger.ties ? 'success' : 'warning'"
          data-test="pit-return-ties"
          >{{
            ret.ledger.ties ? t('vatReturn.ties') : t('vatReturn.differs')
          }}</Badge
        >
        <span>{{
          t(
            ret.ledger.currency
              ? 'pitReturn.foreignLedgerTotals'
              : 'pitReturn.ledgerTotals',
            {
              ledger: amt(ret.ledger.withheld, ledgerCurrency),
              declared: amt(ret.ledger.declared42, ledgerCurrency),
            }
          )
        }}</span>
      </p>
      <Card
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', {
            title: t('pitReturn.ledgerTitle', {
              account: accountCode(ret.ledger.account),
            }),
          })
        "
      >
        <table class="tbl tbl-statement" data-test="pit-return-months">
          <thead>
            <tr>
              <th scope="col">{{ t('pitReturn.col.month') }}</th>
              <th scope="col" class="num">
                {{ t('pitReturn.col.fromRuns') }}
              </th>
              <th scope="col" class="num">
                {{ accountCode(ret.ledger.account) }}
              </th>
              <th scope="col" class="num">
                {{ t('vatReturn.col.difference') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="m in ret.ledger.months"
              :key="m.month"
              :data-month="m.month"
              :data-ties="m.ties ? 'true' : 'false'"
            >
              <th scope="row" class="th-row">{{ m.month }}</th>
              <td class="num">{{ amt(m.fromRuns, ledgerCurrency) }}</td>
              <td class="num">{{ amt(m.ledger, ledgerCurrency) }}</td>
              <td class="num" :class="{ 'font-semibold': !m.ties }">
                {{ amt(m.difference, ledgerCurrency) }}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <ul
        v-if="ret.ledger.rateSources?.length"
        class="list-disc pl-5 space-y-1 text-sm"
        data-test="pit-return-rate-sources"
      >
        <li
          v-for="d in ret.ledger.rateSources"
          :key="d.referenceName"
          class="wrap-anywhere"
        >
          <router-link
            :to="{
              name: 'document',
              params: { schemaName: 'JournalEntry', name: d.referenceName },
            }"
            class="link"
            >{{ d.referenceName }}</router-link
          >
          {{
            t('pitReturn.entryRate', {
              rate: num(d.rate),
              currency: ledgerCurrency,
              source: d.source ?? t('pitReturn.lineRate'),
            })
          }}
          <span v-if="d.history.length > 1">{{
            t('pitReturn.rateChanged', {
              rate: num(d.history[0].rate),
              source: d.history[0].source,
            })
          }}</span>
        </li>
      </ul>
      <div
        v-for="l in lists"
        :key="l.k"
        class="space-y-1"
        :data-test="`pit-return-${l.k}`"
      >
        <h3 class="font-semibold">{{ t(l.title) }}</h3>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li v-for="d in l.rows" :key="`${d.schemaName}/${d.name}`">
            <router-link
              :to="{
                name: 'document',
                params: { schemaName: d.schemaName, name: d.name },
              }"
              class="link wrap-anywhere"
              data-test="pit-return-entry"
              >{{ d.name }}</router-link
            >{{ ' ' }}– {{ rowWords(l.k, d) }}
          </li>
        </ul>
      </div>
    </section>

    <section
      v-if="ret.issues.length"
      class="space-y-1"
      data-test="pit-return-issues"
    >
      <h2 class="text-lg font-semibold">{{ t('vatReturn.issuesTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="i in ret.issues" :key="i.code" :data-code="i.code">
          {{ issueWords(i) }}
          <span
            v-if="i.entries?.length"
            class="mt-1 flex flex-wrap gap-x-3 gap-y-1"
          >
            <router-link
              v-for="e in i.entries"
              :key="e"
              :to="{
                name: 'document',
                params: { schemaName: 'JournalEntry', name: e },
              }"
              class="link wrap-anywhere"
              >{{ e }}</router-link
            >
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style>
/* The form's numbers as printed, not the table's capitals. */
.pit-return-sheet th.tax-id {
  text-transform: none;
}
.pit-return-sheet .tax-print-only {
  display: none;
}
/* Print: the browser's, the return alone, headed by the preview sentence
   (as the VAT return's). */
@media print {
  body.pit-return-printing * {
    visibility: hidden;
  }
  body.pit-return-printing .pit-return-sheet,
  body.pit-return-printing .pit-return-sheet * {
    visibility: visible;
  }
  body.pit-return-printing .pit-return-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.pit-return-printing .pit-return-sheet .tax-print-only {
    display: block;
  }
  body.pit-return-printing .pit-return-sheet tr {
    break-inside: avoid;
  }
}
</style>
