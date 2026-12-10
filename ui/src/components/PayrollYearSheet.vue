<script setup lang="ts">
/**
 * ui r150 (issue 103, from core r104): the year on Payroll taxes, as the
 * form-940 and w2-totals views give it (see lib/payrollYear.ts):
 * - Form 940 by line in the IRS's words, with Schedule A's states, the
 *   runs not given a state, Part 5 by quarter when line 12 is over $500,
 *   and the balance due or overpayment;
 * - the FUTA deposits by quarter (due, paid, late; carried under $500);
 * - the ties in plain words (FUTA Payable short by exactly the credit
 *   reduction says what to do);
 * - the W-3's totals, tied to the four Forms 941.
 * A nonprofit (501(c)(3)) has no Form 940 (the page says why, once); its
 * W-3 still shows. Nothing per person. Printed as the quarter's sheet
 * (the same class), headed by the preview sentence.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import type { Tie } from '../lib/payrollTaxes';
import {
  creditReductionShort,
  FORM_940_LINES,
  FORM_940_NOT_MONEY,
  FORM_940_PART5,
  W3_BOXES,
  w3TieBox,
  type Form940Quarter,
  type PayrollYear,
} from '../lib/payrollYear';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{
  year: PayrollYear;
  /** The page already says why a 501(c)(3) has no Form 940. */
  nonprofit?: boolean;
}>();

const money = (v: string | number | null | undefined) =>
  v === null || v === undefined ? '' : amt(v, 'USD');
const f = computed(() => props.year.form940);
const w = computed(() => props.year.w2Totals);
const lines = computed(() => f.value.lines ?? {});

/** A Form 940 line's value in words where it isn't money. */
function lineText(l: string): string {
  const v = lines.value[l];
  if (l === '4' || l === '5')
    return v === null || v === undefined ? t('payrollTaxes.f940.notInBooks') : money(v);
  if (l === '2')
    return v === 'credit-reduction' ? t('payrollTaxes.f940.line2Yes') : '';
  if (l === '1b') return v ? t('payrollTaxes.f940.line1bYes') : '';
  if (FORM_940_NOT_MONEY.has(l)) return v ?? '';
  return money(v);
}
const isZero = (v: string | null | undefined) => !v || Number(v) === 0;
const balance = computed(() => {
  const due = lines.value['14'];
  const over = lines.value['15'];
  if (!isZero(due)) return t('payrollTaxes.f940.balanceDue', { amount: money(due) });
  if (!isZero(over))
    return t('payrollTaxes.f940.overpaid', { amount: money(over) });
  return t('payrollTaxes.balanceNone');
});

/** "2026-Q4" → "Q4". */
const quarterName = (q: string) =>
  t('payrollTaxes.quarterName', { quarter: q.slice(-1) });
function status(q: Form940Quarter) {
  return t(`payrollTaxes.status.${q.status}`, {
    days: q.daysLate ?? 0,
    paid: money(q.paid),
    paidOn: day(q.paidOn),
  });
}
const tone = (q: Form940Quarter) =>
  q.status === 'paid'
    ? 'success'
    : q.status === 'open' || q.status === 'none' || q.status === 'carried'
    ? 'outline'
    : 'warning';

/** The credit reduction the books didn't accrue (the likeliest tie off). */
const short = computed(() => creditReductionShort(f.value));

/** A Form 940 tie, said plainly; the server's note where no words. */
function tie940(x: Tie) {
  const p = {
    expected: money(x.expected),
    actual: money(x.actual),
    difference: money(x.difference),
    amount: money(short.value),
    runs: f.value.unallocated
      .map((u) => `${u.run} (${u.states.join(', ') || '—'})`)
      .join('; '),
  };
  const key =
    x.tie === 'futa_account' && !x.ok && short.value
      ? 'payrollTaxes.f940.tie.futa_account.short'
      : `payrollTaxes.f940.tie.${x.tie}.${x.ok ? 'ok' : 'off'}`;
  const words = t(key, p);
  return words === key ? x.note : words;
}
/** A W-3 tie, said plainly. */
function tieW3(x: Tie) {
  const box = w3TieBox(x.tie);
  const p = {
    box: box ?? '2',
    expected: money(x.expected),
    actual: money(x.actual),
    difference: money(x.difference),
  };
  const key = box
    ? `payrollTaxes.w3.tie.${x.ok ? 'ok' : 'off'}`
    : `payrollTaxes.w3.tie.${x.tie}.${x.ok ? 'ok' : 'off'}`;
  const words = t(key, p);
  return words === key ? x.note : words;
}
</script>

<template>
  <div
    class="payroll-taxes-sheet payroll-year-sheet space-y-6"
    data-test="payroll-year-sheet"
  >
    <header class="space-y-1">
      <p class="font-semibold" data-test="payroll-year-heading">
        {{ t('payrollTaxes.yearHeading', { year: f.year }) }}
      </p>
      <p class="text-sm text-text-muted">
        {{ t('payrollTaxes.what', { from: day(f.from), to: day(f.to) }) }}
      </p>
      <p class="tax-print-only text-sm">{{ t('payrollTaxes.previewYear') }}</p>
    </header>

    <Alert
      v-if="!f.applies && !nonprofit"
      tone="info"
      data-test="payroll-year-no-940"
      >{{ t('payrollTaxes.f940.noAccount') }}</Alert
    >
    <template v-if="f.applies && f.lines">
      <section class="space-y-2" data-test="payroll-year-940">
        <h2 class="text-lg font-semibold">
          {{ t('payrollTaxes.f940.title', { year: f.year }) }}
        </h2>
        <Card
          as="div"
          class="overflow-x-auto"
          tabindex="0"
          role="region"
          :aria-label="
            t('statement.frame', {
              title: t('payrollTaxes.f940.title', { year: f.year }),
            })
          "
        >
          <table class="tbl tbl-statement" data-test="payroll-year-940-table">
            <thead>
              <tr>
                <th scope="col">{{ t('payrollTaxes.col.line') }}</th>
                <th scope="col" class="num">
                  {{ t('payrollTaxes.f940.col.amount') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="l in FORM_940_LINES"
                :key="l"
                :data-line="l"
                data-test="payroll-year-940-line"
              >
                <th scope="row" class="th-row">
                  <span class="font-semibold">{{ l }}</span>
                  {{ t(`payrollTaxes.f940.line.${l}`) }}
                  <span
                    v-if="l === '6'"
                    class="block text-xs text-text-muted"
                    data-test="payroll-year-940-line6"
                    >{{ t('payrollTaxes.f940.line6Here') }}</span
                  >
                  <span
                    v-if="l === '10'"
                    class="block text-xs text-text-muted"
                    data-test="payroll-year-940-line910"
                    >{{ t('payrollTaxes.f940.line910Here') }}</span
                  >
                </th>
                <td
                  :class="
                    l === '4' || l === '5' || FORM_940_NOT_MONEY.has(l)
                      ? 'text-sm'
                      : 'num'
                  "
                >
                  {{ lineText(l) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <p class="text-sm font-semibold" data-test="payroll-year-balance">
          {{ balance }}
        </p>

        <div
          v-if="f.scheduleA.length"
          class="space-y-1"
          data-test="payroll-year-schedule-a"
        >
          <h3 class="font-semibold">{{ t('payrollTaxes.f940.scheduleA') }}</h3>
          <ul class="list-disc space-y-1 pl-5 text-sm">
            <li v-for="s in f.scheduleA" :key="s.state">
              {{
                t('payrollTaxes.f940.scheduleARow', {
                  state: s.state,
                  wages: money(s.futaWages),
                  rate: `${(Number(s.reduction) * 100).toFixed(1)}%`,
                  amount: money(s.amount),
                })
              }}
            </li>
          </ul>
        </div>
        <Alert
          v-if="f.unallocated.length"
          tone="warn"
          data-test="payroll-year-unallocated"
        >
          <p>{{ t('payrollTaxes.f940.unallocated') }}</p>
          <ul class="mt-1 list-disc pl-5">
            <li v-for="u in f.unallocated" :key="u.run">
              {{
                t('payrollTaxes.f940.unallocatedRow', {
                  run: u.run,
                  wages: money(u.futaWages),
                  states: u.states.join(', ') || '—',
                })
              }}
            </li>
          </ul>
        </Alert>

        <div
          v-if="f.part5Required"
          class="space-y-1"
          data-test="payroll-year-part5"
        >
          <h3 class="font-semibold">{{ t('payrollTaxes.f940.part5') }}</h3>
          <ul class="space-y-1 text-sm">
            <li
              v-for="l in FORM_940_PART5"
              :key="l"
              :data-line="l"
              data-test="payroll-year-part5-line"
            >
              <span class="font-semibold">{{ l }}</span>
              {{ t(`payrollTaxes.f940.line.${l}`) }}:
              <span class="tnum">{{ money(lines[l]) }}</span>
            </li>
          </ul>
        </div>
      </section>

      <section class="space-y-2" data-test="payroll-year-deposits">
        <h2 class="text-lg font-semibold">
          {{ t('payrollTaxes.f940.depositsTitle') }}
        </h2>
        <p class="text-sm text-text-muted">
          {{ t('payrollTaxes.f940.depositsWhat') }}
        </p>
        <Card
          as="div"
          class="overflow-x-auto"
          tabindex="0"
          role="region"
          :aria-label="
            t('statement.frame', {
              title: t('payrollTaxes.f940.depositsTitle'),
            })
          "
        >
          <table
            class="tbl tbl-statement"
            data-test="payroll-year-deposit-table"
          >
            <thead>
              <tr>
                <th scope="col">{{ t('payrollTaxes.quarter') }}</th>
                <th scope="col" class="num">
                  {{ t('payrollTaxes.f940.col.liability') }}
                </th>
                <th scope="col" class="num">
                  {{ t('payrollTaxes.f940.col.carriedIn') }}
                </th>
                <th scope="col">{{ t('payrollTaxes.col.due') }}</th>
                <th scope="col" class="num">
                  {{ t('payrollTaxes.f940.col.amountDue') }}
                </th>
                <th scope="col">{{ t('payrollTaxes.col.state') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="q in f.quarters"
                :key="q.quarter"
                :data-status="q.status"
                data-test="payroll-year-deposit"
              >
                <th scope="row" class="th-row">{{ quarterName(q.quarter) }}</th>
                <td class="num">{{ money(q.liability) }}</td>
                <td class="num">{{ money(q.carriedIn) }}</td>
                <td class="whitespace-nowrap">
                  {{ q.due ? day(q.due) : '—' }}
                </td>
                <td class="num">{{ money(q.amountDue) }}</td>
                <td>
                  <Badge :variant="tone(q)" data-test="payroll-year-status">{{
                    status(q)
                  }}</Badge>
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </section>

      <section class="space-y-2" data-test="payroll-year-940-ties">
        <h2 class="text-lg font-semibold">
          {{ t('payrollTaxes.f940.tiesTitle') }}
        </h2>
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
              data-test="payroll-year-tie-badge"
              >{{
                x.ok ? t('payrollTaxes.tieOk') : t('payrollTaxes.tieOff')
              }}</Badge
            >
            <span class="min-w-0 flex-1">{{ tie940(x) }}</span>
          </li>
        </ul>
      </section>
    </template>

    <section class="space-y-2" data-test="payroll-year-w3">
      <h2 class="text-lg font-semibold">
        {{ t('payrollTaxes.w3.title', { year: w.year }) }}
      </h2>
      <p class="text-sm text-text-muted">{{ t('payrollTaxes.w3.what') }}</p>
      <Card
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', {
            title: t('payrollTaxes.w3.title', { year: w.year }),
          })
        "
      >
        <table class="tbl tbl-statement" data-test="payroll-year-w3-table">
          <thead>
            <tr>
              <th scope="col">{{ t('payrollTaxes.w3.col.box') }}</th>
              <th scope="col" class="num">
                {{ t('payrollTaxes.f940.col.amount') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="b in W3_BOXES"
              :key="b"
              :data-box="b"
              data-test="payroll-year-w3-box"
            >
              <th scope="row" class="th-row">
                <span class="font-semibold">{{ b }}</span>
                {{ t(`payrollTaxes.w3.box.${b}`) }}
              </th>
              <td class="num">{{ money(w.w3[b]) }}</td>
            </tr>
            <tr data-box="c" data-test="payroll-year-w3-box">
              <th scope="row" class="th-row">
                <span class="font-semibold">c</span>
                {{ t('payrollTaxes.w3.box.c') }}
              </th>
              <td :class="w.w3.c === null ? 'text-sm' : 'num'">
                {{ w.w3.c === null ? t('payrollTaxes.w3.cUnknown') : w.w3.c }}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <ul
        v-if="w.w3.states.length || w.w3.localities.length"
        class="list-disc space-y-1 pl-5 text-sm"
        data-test="payroll-year-w3-places"
      >
        <li v-for="s in w.w3.states" :key="`s-${s.state}`">
          {{
            t('payrollTaxes.w3.stateRow', {
              state: s.state,
              wages: money(s['16']),
              tax: money(s['17']),
            })
          }}
        </li>
        <li v-for="l in w.w3.localities" :key="`l-${l.locality}`">
          {{
            t('payrollTaxes.w3.localityRow', {
              locality: l.locality,
              wages: money(l['18']),
              tax: money(l['19']),
            })
          }}
        </li>
      </ul>
      <h3 class="font-semibold">{{ t('payrollTaxes.w3.tiesTitle') }}</h3>
      <ul class="space-y-2 text-sm">
        <li
          v-for="x in w.ties"
          :key="x.tie"
          class="flex flex-wrap items-start gap-2"
          :data-tie="x.tie"
        >
          <Badge
            :variant="x.ok ? 'success' : 'warning'"
            size="compact"
            data-test="payroll-year-tie-badge"
            >{{
              x.ok ? t('payrollTaxes.tieOk') : t('payrollTaxes.tieOff')
            }}</Badge
          >
          <span class="min-w-0 flex-1">{{ tieW3(x) }}</span>
        </li>
      </ul>
      <p class="text-sm text-text-muted">
        {{ t('payrollTaxes.w3.notPerPerson') }}
      </p>
      <p class="text-sm text-text-muted" data-test="payroll-year-w3-boxes8to14">
        {{ t('payrollTaxes.w3.boxes8to14') }}
      </p>
    </section>
  </div>
</template>
