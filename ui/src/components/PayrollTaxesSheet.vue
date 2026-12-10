<script setup lang="ts">
/**
 * issue 103 round 4 (task 103p): a quarter's US payroll taxes, as the
 * views give them (see pages/PayrollTaxes.vue): the deposit schedule and
 * why, in words (the lookback amount, monthly or semiweekly, the $100,000
 * day); the deposits due with paid, late, short, unpaid or open in words;
 * Form 941 by line with line 16; its ties said plainly; and what's owed by
 * agency. Every part is a preview: "not filed" is said where an owner
 * would act on a figure (the balance due, the deposits). On paper (the
 * page's Print) the preview sentence heads it.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import {
  agencyKey,
  FORM_941_LINES,
  priorQuarterZero,
  quarterDues,
  scheduleInForce,
  TWO_COLUMNS,
  type DueRow,
  type PayrollTaxes,
  type Tie,
} from '../lib/payrollTaxes';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ taxes: PayrollTaxes }>();

const money = (v: string | number | null | undefined) =>
  v === null || v === undefined ? '' : amt(v, 'USD');
const f = computed(() => props.taxes.form941);
const s = computed(() => props.taxes.schedule);
const isZero = (v: string) => Number(v) === 0;

/** The schedule in force for the quarter shown (Product/UX v1 S2). */
const inForce = computed(() => scheduleInForce(props.taxes));
/** The quarter's own dues (the schedule is the year's). */
const dues = computed(() => quarterDues(props.taxes));
/** The $2,500 caveat: the quarter before had no taxes (Product/UX S3-2). */
const priorZero = computed(() => priorQuarterZero(props.taxes));

/** The year's schedule (lookback, stated, carried), in words. */
const yearWhy = computed(() => {
  const b = s.value.schedule;
  const lb = b.lookback;
  if (b.basis === 'lookback')
    return t(
      b.value === 'semiweekly'
        ? 'payrollTaxes.why.lookbackSemiweekly'
        : 'payrollTaxes.why.lookbackMonthly',
      {
        amount: money(lb.total),
        from: day(lb.from),
        to: day(lb.to),
      }
    );
  if (b.basis === 'stated')
    return t(
      b.value === 'semiweekly'
        ? 'payrollTaxes.why.statedSemiweekly'
        : 'payrollTaxes.why.statedMonthly',
      { from: day(lb.from) }
    );
  if (b.basis === 'next-day')
    return t('payrollTaxes.why.carried', { year: s.value.year - 1 });
  return t('payrollTaxes.why.unknown', { from: day(lb.from) });
});
/**
 * Why, first: the $100,000 day when it made the quarter semiweekly (in
 * part or all of it), else the year's schedule.
 */
const why = computed(() =>
  inForce.value.since
    ? t('payrollTaxes.why.switched', {
        day: day(inForce.value.hundredK),
        since: day(inForce.value.since),
        year: s.value.year,
        next: s.value.year + 1,
      })
    : yearWhy.value
);
/**
 * Then: the year's schedule before the switch, for a switched quarter; or
 * the $100,000 day later in the year (or one that switched nothing).
 */
const lowerFirst = (w: string) =>
  w ? w.charAt(0).toLocaleLowerCase(session.lang) + w.slice(1) : w;
const nextDay = computed(() => {
  if (inForce.value.since)
    // "Before that, monthly: …", not "Before that: Monthly: …" (Product/UX
    // 103p v2 S4-1).
    return t('payrollTaxes.why.before', { why: lowerFirst(yearWhy.value) });
  if (!s.value.nextDay.length) return '';
  const p = {
    days: s.value.nextDay.map((d) => day(d)).join(', '),
    since: day(s.value.becameSemiweekly),
    year: s.value.year,
    next: s.value.year + 1,
  };
  return s.value.becameSemiweekly
    ? t('payrollTaxes.why.nextDayLater', p)
    : t('payrollTaxes.why.nextDay', p);
});
const scheduleName = computed(() => {
  const v = inForce.value.value;
  if (v === 'switch')
    return t('payrollTaxes.schedule.switch', {
      until: day(inForce.value.hundredK),
      since: day(inForce.value.since),
    });
  return v
    ? t(`payrollTaxes.schedule.${v}`)
    : t('payrollTaxes.schedule.unknown');
});

function status(d: DueRow) {
  return t(`payrollTaxes.status.${d.status}`, {
    days: d.daysLate ?? 0,
    paid: money(d.paid),
    paidOn: day(d.paidOn),
  });
}
const tone = (d: DueRow) =>
  d.status === 'paid'
    ? 'success'
    : d.status === 'open' || d.status === 'none'
    ? 'outline'
    : 'warning';

/** Line 16's box in words. */
const box = computed(() =>
  f.value.line16.box
    ? t(`payrollTaxes.box.${f.value.line16.box}`)
    : t('payrollTaxes.box.unknown')
);
/** Schedule B's days when semiweekly; else the three months. */
const line16Rows = computed(() =>
  f.value.line16.box === 'semiweekly'
    ? f.value.line16.days.map((d) => ({ label: day(d.date), amount: d.liability }))
    : f.value.line16.months.map((m) => ({ label: m.month, amount: m.liability }))
);

/** A tie, said plainly. */
function tieWords(x: Tie) {
  const p = {
    expected: money(x.expected),
    actual: money(x.actual),
    difference: money(x.difference),
  };
  const key = `payrollTaxes.tie.${x.tie}.${x.ok ? 'ok' : 'off'}`;
  const w = t(key, p);
  return w === key ? x.note : w;
}

const lineValue = (l: string, col?: 1 | 2) =>
  col ? f.value.lines[`${l}_${col}`] : f.value.lines[l];
const balanceDue = computed(() => String(f.value.lines['14'] ?? '0'));
const overpaid = computed(() => String(f.value.lines['15a'] ?? '0'));

function agencyName(a: PayrollTaxes['liabilities']['agencies'][number]) {
  const k = agencyKey(a);
  return k.key ? t(k.key, { code: k.code }) : k.code;
}
const agencies = computed(() => props.taxes.liabilities.agencies);
</script>

<template>
  <div class="payroll-taxes-sheet space-y-6" data-test="payroll-taxes-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="payroll-taxes-heading">
        {{ t('payrollTaxes.heading', { quarter: f.quarter, year: f.year }) }}
      </p>
      <p class="text-sm text-text-muted">
        {{ t('payrollTaxes.what', { from: day(f.from), to: day(f.to) }) }}
      </p>
      <p class="tax-print-only text-sm">{{ t('payrollTaxes.preview') }}</p>
    </header>

    <section class="space-y-2" data-test="payroll-taxes-schedule">
      <h2 class="text-lg font-semibold">
        {{ t('payrollTaxes.scheduleTitle') }}
      </h2>
      <p class="flex flex-wrap items-center gap-2">
        <Badge
          :variant="inForce.value ? 'outline' : 'warning'"
          data-test="payroll-taxes-schedule-value"
          >{{ scheduleName }}</Badge
        >
      </p>
      <p class="text-sm" data-test="payroll-taxes-why">{{ why }}</p>
      <p v-if="nextDay" class="text-sm" data-test="payroll-taxes-next-day">
        {{ nextDay }}
      </p>
    </section>

    <section class="space-y-2" data-test="payroll-taxes-dues">
      <h2 class="text-lg font-semibold">{{ t('payrollTaxes.duesTitle') }}</h2>
      <p class="text-sm text-text-muted">
        {{ t('payrollTaxes.duesNotFiled') }}
      </p>
      <p v-if="!dues.length" class="text-sm" data-test="payroll-taxes-no-dues">
        {{
          s.schedule.value
            ? t('payrollTaxes.noDues')
            : t('payrollTaxes.noDuesUnknown')
        }}
      </p>
      <Card
        v-else
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', { title: t('payrollTaxes.duesTitle') })
        "
      >
        <table class="tbl tbl-statement" data-test="payroll-taxes-dues-table">
          <thead>
            <tr>
              <th scope="col">{{ t('payrollTaxes.col.wagesPaid') }}</th>
              <th scope="col">{{ t('payrollTaxes.col.due') }}</th>
              <th scope="col" class="num">
                {{ t('payrollTaxes.col.amount') }}
              </th>
              <th scope="col">{{ t('payrollTaxes.col.state') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="d in dues"
              :key="`${d.kind}/${d.from}/${d.due}`"
              :data-status="d.status"
              data-test="payroll-taxes-due"
            >
              <th scope="row" class="th-row">
                <span class="whitespace-nowrap">{{ day(d.from) }}</span>
                <template v-if="d.to !== d.from"
                  >{{ ' ' }}–{{ ' '
                  }}<span class="whitespace-nowrap">{{
                    day(d.to)
                  }}</span></template
                >
                <span class="block text-xs text-text-muted">{{
                  t(`payrollTaxes.kind.${d.kind}`)
                }}</span>
              </th>
              <td class="whitespace-nowrap">{{ day(d.due) }}</td>
              <td class="num">{{ money(d.amount) }}</td>
              <td>
                <Badge :variant="tone(d)" data-test="payroll-taxes-status">{{
                  status(d)
                }}</Badge>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <p v-if="priorZero" class="text-sm" data-test="payroll-taxes-prior-zero">
        {{
          t('payrollTaxes.priorZero', {
            prior: t('payrollTaxes.heading', priorZero),
          })
        }}
      </p>
      <p class="text-sm text-text-muted">{{ t('payrollTaxes.noPenalty') }}</p>
    </section>

    <section class="space-y-2" data-test="payroll-taxes-941">
      <h2 class="text-lg font-semibold">
        {{ t('payrollTaxes.formTitle', { quarter: f.quarter, year: f.year }) }}
      </h2>
      <Card
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', {
            title: t('payrollTaxes.formTitle', {
              quarter: f.quarter,
              year: f.year,
            }),
          })
        "
      >
        <table class="tbl tbl-statement" data-test="payroll-taxes-941-table">
          <thead>
            <tr>
              <th scope="col">{{ t('payrollTaxes.col.line') }}</th>
              <th scope="col" class="num">{{ t('payrollTaxes.col.wages') }}</th>
              <th scope="col" class="num">{{ t('payrollTaxes.col.tax') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="[l, key] in FORM_941_LINES"
              :key="l"
              :data-line="l"
              data-test="payroll-taxes-line"
            >
              <th scope="row" class="th-row">
                <span class="font-semibold">{{ l }}</span>
                {{ t(key) }}
              </th>
              <template v-if="TWO_COLUMNS.has(l)">
                <td class="num">{{ money(lineValue(l, 1)) }}</td>
                <td class="num">{{ money(lineValue(l, 2)) }}</td>
              </template>
              <template v-else-if="l === '1'">
                <td class="num">{{ lineValue(l) }}</td>
                <td></td>
              </template>
              <template v-else>
                <td></td>
                <td class="num">{{ money(lineValue(l)) }}</td>
              </template>
            </tr>
          </tbody>
        </table>
      </Card>
      <p class="text-sm font-semibold" data-test="payroll-taxes-balance">
        {{
          !isZero(balanceDue)
            ? t('payrollTaxes.balanceDue', { amount: money(balanceDue) })
            : !isZero(overpaid)
            ? t('payrollTaxes.overpaid', { amount: money(overpaid) })
            : t('payrollTaxes.balanceNone')
        }}
      </p>
      <div class="space-y-1" data-test="payroll-taxes-line16">
        <h3 class="font-semibold">{{ t('payrollTaxes.line16Title') }}</h3>
        <p class="text-sm" data-test="payroll-taxes-box">{{ box }}</p>
        <ul
          v-if="f.line16.box !== 'under-2500'"
          class="list-disc space-y-1 pl-5 text-sm"
        >
          <li v-for="r in line16Rows" :key="r.label">
            {{ r.label }}: {{ money(r.amount) }}
          </li>
        </ul>
      </div>
    </section>

    <section class="space-y-2" data-test="payroll-taxes-ties">
      <h2 class="text-lg font-semibold">{{ t('payrollTaxes.tiesTitle') }}</h2>
      <ul class="space-y-2 text-sm">
        <li
          v-for="x in f.ties"
          :key="x.tie"
          class="flex flex-wrap items-start gap-2"
          :data-tie="x.tie"
        >
          <Badge
            :variant="x.ok ? 'success' : 'warning'"
            size="compact"
            data-test="payroll-taxes-tie-badge"
            >{{
              x.ok ? t('payrollTaxes.tieOk') : t('payrollTaxes.tieOff')
            }}</Badge
          >
          <span class="min-w-0 flex-1">{{ tieWords(x) }}</span>
        </li>
      </ul>
      <p class="text-sm text-text-muted">{{ t('payrollTaxes.notInBooks') }}</p>
    </section>

    <section class="space-y-2" data-test="payroll-taxes-agencies">
      <h2 class="text-lg font-semibold">
        {{ t('payrollTaxes.agenciesTitle') }}
      </h2>
      <p v-if="!agencies.length" class="text-sm">
        {{ t('payrollTaxes.noAgencies') }}
      </p>
      <Card
        v-else
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', { title: t('payrollTaxes.agenciesTitle') })
        "
      >
        <table class="tbl tbl-statement" data-test="payroll-taxes-agency-table">
          <thead>
            <tr>
              <th scope="col">{{ t('payrollTaxes.col.agency') }}</th>
              <th scope="col" class="num">
                {{ t('payrollTaxes.col.opening') }}
              </th>
              <th scope="col" class="num">
                {{ t('payrollTaxes.col.accrued') }}
              </th>
              <th scope="col" class="num">{{ t('payrollTaxes.col.paid') }}</th>
              <th scope="col" class="num">{{ t('payrollTaxes.col.owed') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="a in agencies"
              :key="`${a.agency}/${a.form}`"
              data-test="payroll-taxes-agency"
            >
              <th scope="row" class="th-row">
                {{ agencyName(a) }}
                <span
                  v-if="a.deposits.length"
                  class="block text-xs text-text-muted"
                  >{{
                    t('payrollTaxes.deposits', {
                      list: a.deposits
                        .map((d) => `${day(d.date)} ${money(d.amount)}`)
                        .join('; '),
                    })
                  }}</span
                >
              </th>
              <td class="num">{{ money(a.opening) }}</td>
              <td class="num">{{ money(a.accrued) }}</td>
              <td class="num">{{ money(a.paid) }}</td>
              <td class="num font-semibold">{{ money(a.closing) }}</td>
            </tr>
          </tbody>
        </table>
      </Card>
      <p class="text-sm text-text-muted">{{ t('payrollTaxes.paidWhat') }}</p>
    </section>
  </div>
</template>

<style>
.payroll-taxes-sheet .tax-print-only {
  display: none;
}
/* Print: the browser's, the sheet alone, headed by the preview sentence
   (as the VAT return's). */
@media print {
  body.payroll-taxes-printing * {
    visibility: hidden;
  }
  body.payroll-taxes-printing .payroll-taxes-sheet,
  body.payroll-taxes-printing .payroll-taxes-sheet * {
    visibility: visible;
  }
  body.payroll-taxes-printing .payroll-taxes-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.payroll-taxes-printing .payroll-taxes-sheet .tax-print-only {
    display: block;
  }
  body.payroll-taxes-printing .payroll-taxes-sheet tr {
    break-inside: avoid;
  }
}
</style>
