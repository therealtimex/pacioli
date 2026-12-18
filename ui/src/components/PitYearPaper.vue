<script setup lang="ts">
/**
 * issue 109 (task vn11, Product/UX 14): the year's payroll tax return on
 * paper: what to look at, 05/QTT-TNCN, then everyone in annex 05-1 on
 * landscape pages with the headings repeated, then the four quarters and
 * the ledger. pages/PitReturn.vue puts it in body for printing, so nothing
 * else of the page takes room (as FctReturnForm).
 */
import { computed } from 'vue';
import { session, t, tn } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { accountCode, bracketIds } from '../lib/vatReturn';
import { isZero } from '../lib/till';
import { taxDueWords } from '../lib/taxDue';
import { monthsShort } from '../lib/pitReturn';
import {
  ANNEX_COLUMNS,
  ANNEX_LABELS,
  ANNEX_TOTALS,
  filedTotal,
  nonResidents,
  quarterRows,
} from '../lib/pitYear';
import type { PitYear } from '../lib/pitYear';
import { pitYearChecks, pitYearLine, pitYearWhy } from '../lib/pitYearWords';

const props = defineProps<{
  ret: PitYear;
  used: string[];
  missing: string[];
  filed: Record<string, string>;
  companyName: string;
}>();
const money = (v: string | number) => amt(String(v), props.ret.currency);
const ledgerMoney = (v: string) =>
  amt(v, props.ret.ledger.currency ?? props.ret.currency);
const plain = (v: string | number) =>
  typeof v === 'number' ? String(v) : money(v);
/** The reader's words under a printed label; none in Vietnamese. */
const own = (w: string) => (session.lang === 'vi' ? '' : w);
const rows = computed(() => quarterRows(props.ret, props.filed));
const total = computed(() => filedTotal(rows.value));
const checks = computed(() =>
  pitYearChecks(props.ret, { missing: props.missing, rows: rows.value }, t)
);
const away = computed(() => nonResidents(props.ret));
</script>

<template>
  <div class="pit-paper" data-test="pit-year-paper">
    <p class="pit-paper-notice">{{ t('vatReturn.preview') }}</p>
    <p>{{ companyName }}</p>
    <p class="pit-paper-title" lang="vi">
      {{ ret.form }} · {{ ret.periodLabel }}
    </p>
    <p>
      {{
        t('pitYear.period', {
          from: day(ret.fromDate),
          to: day(ret.toDate),
          currency: ret.currency,
        })
      }}
      {{ t('pitReturn.monthsUsed', { months: monthsShort(used) }) }}
      <strong v-if="missing.length">{{
        t('pitYear.monthsMissing', { months: monthsShort(missing) })
      }}</strong>
    </p>
    <p v-if="ret.deadline">
      {{ taxDueWords(ret.deadline, today(), t, day) }}
    </p>
    <template v-if="checks.length">
      <p class="pit-paper-head">{{ t('vatReturn.issuesTitle') }}</p>
      <ul>
        <li v-for="c in checks" :key="c.code">
          {{ c.text }}{{ c.entries?.length ? ` ${c.entries.join(', ')}` : '' }}
        </li>
      </ul>
    </template>
    <table>
      <tbody>
        <tr v-for="i in ret.indicators" :key="i.id">
          <td class="pit-paper-id">[{{ i.id }}]</td>
          <td>
            <span lang="vi">{{ i.label }}</span
            >{{ ' ' }}<small>{{ pitYearLine(i.id, session.lang, t) }}</small>
          </td>
          <td class="n">
            {{
              typeof i.value === 'number'
                ? tn('pitReturn.people', i.value)
                : money(i.value)
            }}
          </td>
        </tr>
      </tbody>
    </table>
    <p class="pit-paper-head">{{ t('vatReturn.notFilledTitle') }}</p>
    <ul>
      <li v-for="n in ret.notFilled" :key="n.ids.join()">
        {{ bracketIds(n.ids) }} {{ pitYearWhy(n, t) }}
      </li>
    </ul>

    <section v-if="ret.annex.rows.length" class="pit-paper-annex">
      <p class="pit-paper-title" lang="vi">
        {{ ret.annex.form }} · {{ ret.periodLabel }}
      </p>
      <p v-if="away.count">
        {{
          isZero(away.tax)
            ? tn('pitYear.nonResidentsNoTax', away.count)
            : tn('pitYear.nonResidents', away.count, { tax: money(away.tax) })
        }}
      </p>
      <table>
        <thead>
          <tr>
            <th>[06]</th>
            <th>{{ t('pitReturn.col.code') }}</th>
            <th>{{ t('pitReturn.col.months') }}</th>
            <th v-for="c in ANNEX_COLUMNS" :key="c">
              <span lang="vi">{{ ANNEX_LABELS[c] }}</span
              >{{ ' ' }}<small>{{ own(t(`pitYear.col.${c}`)) }}</small> [{{
                c
              }}]
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in ret.annex.rows" :key="r.code" data-test="paper-row">
            <td>{{ r['06'] }}</td>
            <td class="pit-paper-code">{{ r.code }}</td>
            <td class="pit-paper-months">{{ monthsShort(r.months) }}</td>
            <td v-for="c in ANNEX_COLUMNS" :key="c" class="n">
              {{ plain(r[c]) }}
            </td>
          </tr>
          <tr class="pit-paper-total">
            <td></td>
            <td lang="vi">Tổng</td>
            <td></td>
            <td v-for="c in ANNEX_COLUMNS" :key="c" class="n">
              {{ plain(ret.annex.totals[ANNEX_TOTALS[c]]) }}
              <small>[{{ ANNEX_TOTALS[c] }}]</small>
            </td>
          </tr>
        </tbody>
      </table>
      <ul>
        <li v-for="n in ret.annex.notFilled" :key="n.ids.join()">
          {{ bracketIds(n.ids) }} {{ pitYearWhy(n, t, 'annex') }}
        </li>
      </ul>
    </section>

    <section class="pit-paper-ties">
      <p class="pit-paper-head">{{ t('pitYear.quartersTitle') }}</p>
      <table>
        <thead>
          <tr>
            <th>{{ t('vatReturn.quarter') }}</th>
            <th>{{ t('pitReturn.col.fromRuns') }}</th>
            <th>{{ t('pitYear.filed') }}</th>
            <th>{{ t('vatReturn.col.difference') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="q in rows" :key="q.quarter">
            <td>{{ q.quarter }}</td>
            <td class="n">{{ money(q.fromRuns) }}</td>
            <td class="n">
              {{ q.filed.state === 'given' ? money(q.filed.filed) : '–' }}
            </td>
            <td class="n">
              {{ q.filed.state === 'given' ? money(q.filed.difference) : '–' }}
            </td>
          </tr>
          <tr class="pit-paper-total">
            <td>{{ t('pitYear.total') }}</td>
            <td class="n">{{ money(ret.quartersTotal) }}</td>
            <td class="n">{{ total ? money(total.filed) : '–' }}</td>
            <td class="n">{{ total ? money(total.difference) : '–' }}</td>
          </tr>
        </tbody>
      </table>
      <p class="pit-paper-head">
        {{
          t('pitReturn.ledgerTitle', {
            account: accountCode(ret.ledger.account),
          })
        }}
      </p>
      <table>
        <thead>
          <tr>
            <th>{{ t('pitReturn.col.month') }}</th>
            <th>{{ t('pitReturn.col.fromRuns') }}</th>
            <th>{{ accountCode(ret.ledger.account) }}</th>
            <th>{{ t('vatReturn.col.difference') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in ret.ledger.months" :key="m.month">
            <td>{{ m.month }}</td>
            <td class="n">{{ ledgerMoney(m.fromRuns) }}</td>
            <td class="n">{{ ledgerMoney(m.ledger) }}</td>
            <td class="n">{{ ledgerMoney(m.difference) }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

<style>
/* Paper: dark on white whatever the theme. */
.pit-paper {
  color-scheme: light;
  color: CanvasText;
  background: Canvas;
  font-size: 9pt;
  line-height: 1.35;
}
.pit-paper p,
.pit-paper ul {
  margin: 0.25rem 0;
}
.pit-paper ul {
  list-style: disc;
  padding-left: 1.25rem;
}
.pit-paper-notice,
.pit-paper-head,
.pit-paper-total td {
  font-weight: 600;
}
.pit-paper-title {
  font-size: 13pt;
  font-weight: 600;
}
.pit-paper table {
  width: 100%;
  border-collapse: collapse;
  margin: 0.5rem 0;
  font-size: 8pt;
}
.pit-paper th,
.pit-paper td {
  border: 1px solid CanvasText;
  padding: 2px 4px;
  vertical-align: top;
}
.pit-paper th {
  text-align: center;
  font-weight: 600;
}
.pit-paper small {
  display: block;
  font-size: 7pt;
  font-weight: 400;
}
.pit-paper small:empty {
  display: none;
}
.pit-paper td.n {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.pit-paper .pit-paper-id {
  white-space: nowrap;
}
/* The accountant copies names and tax codes from these: a code or a
   months cell never breaks (Product/UX 15 S2-2); the headings wrap. */
.pit-paper .pit-paper-code,
.pit-paper .pit-paper-months {
  white-space: nowrap;
}
.pit-paper thead {
  display: table-header-group;
}
.pit-paper tr {
  break-inside: avoid;
}
@media screen {
  .pit-year-paper {
    display: none;
  }
}
/* Named pages: the annex alone is landscape, and no other page prints so. */
@page pit-year {
  size: A4 portrait;
  margin: 12mm;
}
@page pit-annex {
  size: A4 landscape;
  margin: 12mm;
}
@media print {
  .pit-year-paper {
    page: pit-year;
  }
  .pit-paper-annex {
    page: pit-annex;
    break-before: page;
    break-after: page;
  }
  body.pit-year-printing > :not(.pit-year-paper) {
    display: none !important;
  }
  body:not(.pit-year-printing) > .pit-year-paper {
    display: none;
  }
}
</style>
