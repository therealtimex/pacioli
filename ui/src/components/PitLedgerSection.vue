<script setup lang="ts">
/**
 * issue 109: a payroll tax return against the ledger (3335), month by month,
 * with each entry named. Taken from PitReturnSheet (task vn11), for the
 * quarter's return and the year's.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { amt, day, num } from '../lib/format';
import { accountCode } from '../lib/vatReturn';
import type { PitReturn, TaxLedgerRow } from '../lib/pitReturn';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  ledger: Omit<PitReturn['ledger'], 'declared42' | 'otherQuarter'>;
  /** The tax on the form, and the number of its line. */
  declared: string;
  declaredLine: string;
  /** Entries posted in the period for another one's payroll. */
  other: TaxLedgerRow[];
  otherTitle: string;
  /** The return's currency; the ledger's own when it has one. */
  currency: string;
}>();
const ledgerCurrency = computed(() => props.ledger.currency ?? props.currency);
const lists = computed(() =>
  [
    {
      k: 'latePostings',
      title: t('pitReturn.ledger.late'),
      rows: props.ledger.latePostings,
    },
    { k: 'otherPeriod', title: props.otherTitle, rows: props.other },
    {
      k: 'differences',
      title: t('pitReturn.ledger.differences'),
      rows: props.ledger.differences,
    },
    {
      k: 'paymentsLeftOut',
      title: t('pitReturn.ledger.payments'),
      rows: props.ledger.paymentsLeftOut,
    },
  ].filter((x) => x.rows.length)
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
  <section class="space-y-2" data-test="pit-return-ledger">
    <h2 id="pit-ledger" tabindex="-1" class="text-lg font-semibold">
      {{
        t('pitReturn.ledgerTitle', {
          account: accountCode(ledger.account),
        })
      }}
    </h2>
    <p
      v-if="ledger.currency"
      class="text-sm"
      data-test="pit-return-ledger-currency"
    >
      {{ t('pitReturn.ledgerCurrency', { currency: ledgerCurrency }) }}
    </p>
    <p class="flex flex-wrap items-center gap-2 text-sm">
      <Badge
        :variant="ledger.ties ? 'success' : 'warning'"
        data-test="pit-return-ties"
        >{{ ledger.ties ? t('vatReturn.ties') : t('vatReturn.differs') }}</Badge
      >
      <span>{{
        t(
          ledger.currency
            ? 'pitReturn.foreignLedgerTotals'
            : 'pitReturn.ledgerTotals',
          {
            line: declaredLine,
            ledger: amt(ledger.withheld, ledgerCurrency),
            declared: amt(declared, ledgerCurrency),
          }
        )
      }}</span>
    </p>
    <Card
      as="div"
      class="pit-stack-card overflow-x-auto"
      tabindex="0"
      role="region"
      :aria-label="
        t('statement.frame', {
          title: t('pitReturn.ledgerTitle', {
            account: accountCode(ledger.account),
          }),
        })
      "
    >
      <table
        class="tbl tbl-statement pit-stack"
        role="table"
        data-test="pit-return-months"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">
              {{ t('pitReturn.col.month') }}
            </th>
            <th scope="col" role="columnheader" class="num">
              {{ t('pitReturn.col.fromRuns') }}
            </th>
            <th scope="col" role="columnheader" class="num">
              {{ accountCode(ledger.account) }}
            </th>
            <th scope="col" role="columnheader" class="num">
              {{ t('vatReturn.col.difference') }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="m in ledger.months"
            :key="m.month"
            role="row"
            :data-month="m.month"
            :data-ties="m.ties ? 'true' : 'false'"
          >
            <th scope="row" role="rowheader" class="th-row">{{ m.month }}</th>
            <td role="cell" class="num">
              <span class="pit-stack-label">{{
                t('pitReturn.col.fromRuns')
              }}</span
              >{{ ' ' }}<span>{{ amt(m.fromRuns, ledgerCurrency) }}</span>
            </td>
            <td role="cell" class="num">
              <span class="pit-stack-label">{{
                accountCode(ledger.account)
              }}</span
              >{{ ' ' }}<span>{{ amt(m.ledger, ledgerCurrency) }}</span>
            </td>
            <td role="cell" class="num" :class="{ 'font-semibold': !m.ties }">
              <span class="pit-stack-label">{{
                t('vatReturn.col.difference')
              }}</span
              >{{ ' ' }}<span>{{ amt(m.difference, ledgerCurrency) }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
    <ul
      v-if="ledger.rateSources?.length"
      class="list-disc pl-5 space-y-1 text-sm"
      data-test="pit-return-rate-sources"
    >
      <li
        v-for="d in ledger.rateSources"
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
      <h3 class="font-semibold">{{ l.title }}</h3>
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
</template>

<style>
/* One table: rows and columns from 768 px, a card for each row below (the
   ledger's months here, and the year's quarters and people). The roles keep
   it a table; below 768 px each value's own label is read instead of the
   headings, and from 768 px the labels are display: none. */
.pit-stack-label {
  display: none;
}
.pit-stack th,
.pit-stack td {
  vertical-align: top;
}
.pit-stack-card {
  overflow-x: auto;
}
/* From 768 px a frame is as wide as its table, never wider than the page
   (U1 S3-4, styles.css; Product/UX 15 S3-2). */
@media screen and (min-width: 768px) {
  .pit-stack-card {
    width: fit-content;
    max-width: 100%;
  }
}
@media screen and (max-width: 767px) {
  .pit-stack,
  .pit-stack tbody,
  .pit-stack tfoot,
  .pit-stack tr,
  .pit-stack tbody th,
  .pit-stack tfoot th {
    display: block;
    width: 100%;
  }
  /* The labels in each card say what the headings would. */
  .pit-stack thead {
    display: none;
  }
  .pit-stack tr {
    padding: 0.5rem 0;
  }
  .pit-stack tbody th,
  .pit-stack tbody td,
  .pit-stack tfoot th,
  .pit-stack tfoot td {
    border: 0;
    padding: 0.125rem 0.75rem;
  }
  .pit-stack tbody td,
  .pit-stack tfoot td {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    text-align: right;
  }
  .pit-stack tbody tr + tr,
  .pit-stack tfoot tr {
    border-top: 1px solid var(--color-border);
  }
  .pit-stack .pit-stack-label {
    display: inline;
    text-align: left;
    font-weight: 400;
  }
  .pit-stack td.pit-stack-empty {
    display: none;
  }
  /* A field and its hint: under its label, the whole width. */
  .pit-stack td.pit-stack-field {
    display: block;
    text-align: left;
  }
  .pit-stack td.pit-stack-field .pit-stack-label {
    display: block;
  }
  .pit-stack .pit-filed {
    width: 100%;
  }
}
</style>
