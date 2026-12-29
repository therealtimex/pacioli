<script setup lang="ts">
/**
 * issue 109 (task vn11, Product/UX 14): the year's payroll tax return,
 * 05/QTT-TNCN, as get_pit_finalisation gives it (lib/pitYear.ts): what to
 * look at, the form, the four quarters against what was filed, the ledger,
 * and the employees of annex 05-1 (the first ten, then everyone on demand;
 * paper and CSV always have everyone). What was filed is typed here and
 * compared at once; it stays on the page. Paper is PitYearPaper.
 */
import { computed, nextTick, ref } from 'vue';
import { useRoute } from 'vue-router';
import { session, t, tn } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { isZero } from '../lib/till';
import { monthsShort, salariesText } from '../lib/pitReturn';
import {
  ANNEX_COLUMNS,
  ANNEX_TOTALS,
  filedTotal,
  nonResidents,
  quarterRows,
} from '../lib/pitYear';
import type { AnnexColumn, AnnexRow, PitYear } from '../lib/pitYear';
import { pitYearChecks, pitYearLine, pitYearWhy } from '../lib/pitYearWords';
import Card from './ui/Card.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import PitChecks from './PitChecks.vue';
import PitIndicatorTable from './PitIndicatorTable.vue';
import PitLedgerSection from './PitLedgerSection.vue';
import PitNotFilled from './PitNotFilled.vue';
import TaxDueLine from './TaxDueLine.vue';

const props = defineProps<{
  ret: PitYear;
  /** The months with payroll, and those that ended without. */
  used: string[];
  missing: string[];
  /** What was filed, as typed, by quarter ("2026-Q3"). */
  filed: Record<string, string>;
}>();
const emit = defineEmits<{
  (e: 'filed', quarter: string, value: string): void;
  /** To a quarter's own return: the pasted payroll is still there. */
  (e: 'open', quarter: string): void;
}>();

// The region and the rest of the address go with the quarter (PUX 15 S2-1).
const route = useRoute();
const money = (v: string | number) => amt(String(v), props.ret.currency);
const rows = computed(() => quarterRows(props.ret, props.filed));
const total = computed(() => filedTotal(rows.value));
const checks = computed(() =>
  pitYearChecks(props.ret, { missing: props.missing, rows: rows.value }, t)
);
const notOver = computed(() => props.ret.toDate >= today());
const away = computed(() => nonResidents(props.ret));

const FIRST = 10;
const all = ref(false);
const shown = computed(() =>
  all.value ? props.ret.annex.rows : props.ret.annex.rows.slice(0, FIRST)
);
async function showAll() {
  all.value = true;
  await nextTick();
  document.getElementById(`pit-year-row-${FIRST}`)?.focus();
}
const heading = (c: AnnexColumn) => t(`pitYear.col.${c}`);
const cell = (r: AnnexRow | Record<string, string | number>, c: string) => {
  const v = (r as Record<string, string | number>)[c];
  return typeof v === 'number' ? String(v) : money(v);
};
</script>

<template>
  <div class="pit-year-sheet space-y-6" data-test="pit-year-sheet">
    <PitChecks :items="checks" />

    <div class="space-y-4">
      <header class="space-y-1">
        <h2
          id="pit-year-form"
          tabindex="-1"
          class="text-lg font-semibold"
          data-test="pit-year-form"
        >
          <span lang="vi">{{ ret.form }} · {{ ret.periodLabel }}</span>
        </h2>
        <p class="text-sm text-text-muted">
          {{
            t('pitYear.period', {
              from: day(ret.fromDate),
              to: day(ret.toDate),
              currency: ret.currency,
            })
          }}
        </p>
        <p class="text-sm" data-test="pit-year-months">
          {{ t('pitReturn.monthsUsed', { months: monthsShort(used) }) }}
          <strong v-if="missing.length" data-test="pit-year-missing">{{
            t('pitYear.monthsMissing', { months: monthsShort(missing) })
          }}</strong>
        </p>
        <p v-if="ret.salaries?.length" class="text-sm" data-test="pit-salaries">
          {{ salariesText(ret.salaries, t, day) }}
        </p>
        <TaxDueLine
          v-if="ret.deadline"
          :deadline="ret.deadline"
          :today="today()"
        />
        <p v-if="notOver" class="text-sm" data-test="pit-return-not-over">
          {{ t('vatReturn.notOver', { date: ret.toDate }) }}
        </p>
      </header>
      <PitIndicatorTable
        :indicators="ret.indicators"
        :currency="ret.currency"
        :title="ret.form"
        :words="(i) => pitYearLine(i.id, session.lang, t)"
      />
      <PitNotFilled
        :title="t('vatReturn.notFilledTitle')"
        :items="ret.notFilled"
        :words="(n) => pitYearWhy(n, t)"
        data-test="pit-return-not-filled"
      />
    </div>

    <section class="space-y-2" data-test="pit-year-quarters">
      <h2 id="pit-quarters" tabindex="-1" class="text-lg font-semibold">
        {{ t('pitYear.quartersTitle') }}
      </h2>
      <p id="pit-filed-help" class="text-sm text-text-muted">
        {{ t('pitYear.quartersWhat') }}
      </p>
      <Card
        as="div"
        class="pit-stack-card overflow-x-auto"
        role="region"
        tabindex="0"
        :aria-label="
          t('statement.frame', { title: t('pitYear.quartersTitle') })
        "
      >
        <table class="tbl tbl-statement pit-stack" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {{ t('vatReturn.quarter') }}
              </th>
              <th scope="col" role="columnheader" class="num">
                {{ t('pitReturn.col.fromRuns') }}
              </th>
              <th scope="col" role="columnheader" class="num">
                {{ t('pitYear.filed') }}
              </th>
              <th scope="col" role="columnheader" class="num">
                {{ t('vatReturn.col.difference') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="q in rows"
              :key="q.quarter"
              role="row"
              :data-quarter="q.quarter"
              :data-state="q.filed.state"
            >
              <th scope="row" role="rowheader" class="th-row">
                <router-link
                  v-if="q.ownForm"
                  :to="{
                    path: '/pit-return',
                    query: { ...route.query, period: q.quarter },
                  }"
                  class="link"
                  data-test="pit-year-open-quarter"
                  @click="emit('open', q.quarter)"
                  >{{ q.quarter }}</router-link
                >
                <template v-else>{{ q.quarter }}</template>
              </th>
              <td role="cell" class="num">
                <span class="pit-stack-label">{{
                  t('pitReturn.col.fromRuns')
                }}</span
                >{{ ' ' }}<span>{{ money(q.fromRuns) }}</span>
              </td>
              <td role="cell" class="num pit-stack-field">
                <span class="pit-stack-label">{{ t('pitYear.filed') }}</span
                >{{ ' '
                }}<span class="pit-filed inline-block w-44 text-left">
                  <Input
                    :id="`pit-filed-${q.quarter}`"
                    :model-value="filed[q.quarter] ?? ''"
                    size="sm"
                    inputmode="numeric"
                    autocomplete="off"
                    class="text-right"
                    :aria-label="t('pitYear.filedFor', { quarter: q.quarter })"
                    :aria-describedby="`pit-filed-hint-${q.quarter}`"
                    :aria-invalid="q.filed.state === 'wrong'"
                    :data-test="`pit-filed-${q.quarter}`"
                    @update:model-value="
                      (v: string) => emit('filed', q.quarter, v)
                    "
                  />
                  <FieldError
                    v-if="q.filed.state === 'wrong'"
                    :id="`pit-filed-hint-${q.quarter}`"
                    :field="`filed-${q.quarter}`"
                    class="whitespace-normal"
                    >{{ t('pitYear.filedWrong') }}</FieldError
                  >
                  <span
                    v-else
                    :id="`pit-filed-hint-${q.quarter}`"
                    class="mt-1 block whitespace-normal text-xs text-text-muted"
                    >{{
                      t(q.ownForm ? 'pitYear.from42' : 'pitYear.fromOld')
                    }}</span
                  >
                </span>
              </td>
              <td
                role="cell"
                class="num"
                :class="{
                  'font-semibold': q.filed.state === 'given' && !q.filed.ties,
                }"
                data-test="pit-filed-difference"
              >
                <span class="pit-stack-label">{{
                  t('vatReturn.col.difference')
                }}</span
                >{{ ' '
                }}<span>{{
                  q.filed.state === 'given' ? money(q.filed.difference) : '–'
                }}</span>
              </td>
            </tr>
          </tbody>
          <tfoot role="rowgroup">
            <tr role="row" class="font-semibold" data-test="pit-year-total">
              <th scope="row" role="rowheader" class="th-row">
                {{ t('pitYear.total') }}
              </th>
              <td role="cell" class="num">
                <span class="pit-stack-label">{{
                  t('pitReturn.col.fromRuns')
                }}</span
                >{{ ' ' }}<span>{{ money(ret.quartersTotal) }}</span>
              </td>
              <td role="cell" class="num">
                <span class="pit-stack-label">{{ t('pitYear.filed') }}</span
                >{{ ' ' }}<span>{{ total ? money(total.filed) : '–' }}</span>
              </td>
              <td role="cell" class="num">
                <span class="pit-stack-label">{{
                  t('vatReturn.col.difference')
                }}</span
                >{{ ' '
                }}<span>{{ total ? money(total.difference) : '–' }}</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </Card>
    </section>

    <PitLedgerSection
      :ledger="ret.ledger"
      :declared="ret.ledger.declared33"
      declared-line="33"
      :other="ret.ledger.otherYear"
      :other-title="t('pitYear.ledgerOther')"
      :currency="ret.currency"
    />

    <section class="space-y-2" data-test="pit-year-annex">
      <h2 id="pit-annex" tabindex="-1" class="text-lg font-semibold">
        {{ t('pitYear.annexTitle') }}
      </h2>
      <p class="text-sm text-text-muted">{{ t('pitYear.annexWhat') }}</p>
      <p v-if="away.count" class="text-sm" data-test="pit-year-non-residents">
        {{
          isZero(away.tax)
            ? tn('pitYear.nonResidentsNoTax', away.count)
            : tn('pitYear.nonResidents', away.count, { tax: money(away.tax) })
        }}
      </p>
      <Card
        v-if="ret.annex.rows.length"
        as="div"
        class="pit-stack-card overflow-x-auto"
        role="region"
        tabindex="0"
        :aria-label="t('statement.frame', { title: t('pitYear.annexTitle') })"
      >
        <table
          class="tbl tbl-statement pit-stack"
          role="table"
          data-test="pit-year-people"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {{ t('pitReturn.col.code') }}
              </th>
              <th scope="col" role="columnheader">
                {{ t('pitReturn.col.months') }}
              </th>
              <th
                v-for="c in ANNEX_COLUMNS"
                :key="c"
                scope="col"
                role="columnheader"
                class="num th-wrap"
              >
                {{ heading(c) }} [{{ c }}]
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="(r, n) in shown"
              :key="r.code"
              role="row"
              :data-code="r.code"
            >
              <th
                :id="`pit-year-row-${n}`"
                scope="row"
                role="rowheader"
                tabindex="-1"
                class="th-row"
              >
                <span class="wrap-anywhere">{{ r.code }}</span>
              </th>
              <td role="cell">
                <span class="pit-stack-label">{{
                  t('pitReturn.col.months')
                }}</span
                >{{ ' '
                }}<span class="whitespace-nowrap">{{
                  monthsShort(r.months)
                }}</span>
              </td>
              <td v-for="c in ANNEX_COLUMNS" :key="c" role="cell" class="num">
                <span class="pit-stack-label">{{ heading(c) }} [{{ c }}]</span
                >{{ ' ' }}<span>{{ cell(r, c) }}</span>
              </td>
            </tr>
          </tbody>
          <tfoot role="rowgroup">
            <tr role="row" class="font-semibold" data-test="pit-year-sums">
              <th scope="row" role="rowheader" class="th-row">
                {{ tn('pitYear.totalPeople', ret.annex.rows.length) }}
              </th>
              <td role="cell" class="pit-stack-empty"></td>
              <td v-for="c in ANNEX_COLUMNS" :key="c" role="cell" class="num">
                <span class="pit-stack-label"
                  >{{ heading(c) }} [{{ ANNEX_TOTALS[c] }}]</span
                >{{ ' '
                }}<span>{{ cell(ret.annex.totals, ANNEX_TOTALS[c]) }}</span>
              </td>
            </tr>
          </tfoot>
        </table>
      </Card>
      <Button
        v-if="shown.length < ret.annex.rows.length"
        variant="outline"
        size="sm"
        data-test="pit-year-show-all"
        @click="showAll"
        >{{ t('pitYear.showAll', { count: ret.annex.rows.length }) }}</Button
      >
      <PitNotFilled
        :title="t('pitYear.annexNotFilledTitle')"
        :items="ret.annex.notFilled"
        :words="(n) => pitYearWhy(n, t, 'annex')"
        data-test="pit-year-annex-not-filled"
      />
    </section>
  </div>
</template>
