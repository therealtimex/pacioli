<script setup lang="ts">
/**
 * issue 102 (ui r159, words-r159 with Product/UX's answers): one Form 1120
 * summary as the view gives it (see pages/Form1120.vue).
 * - Page 1 by line: the printed label in English (as on the form), with
 *   the session's words under it in vi and pl, its amount and accounts.
 * - Meals; line 28 tied to the books' net income, each difference named.
 *   While `complete` is false the tie never says "explained" (Product/UX
 *   condition, task 99's S2): accounts on no line leave line 28 not final.
 * - The accounts outside the form and on no line; which schedules.
 * - Schedules L, M-1 and M-2 (English-only labels until r159b's glosses).
 * - Estimated tax (Schedule J line 14), with what isn't counted named in
 *   its heading (S3-3).
 * - What the preparer decides.
 * Never a signed amount in words (S3-2). On paper (the page's Print) the
 * preview sentence heads it, with which tax depreciation line 20 uses.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { scheduleCByKey } from '../lib/scheduleC';
import {
  missBy,
  schedulesWords,
  wayOf,
  type Form1120,
  type Form1120Line,
} from '../lib/form1120';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ f: Form1120 }>();

const money = (v: string | null) =>
  v === null ? '' : amt(v, props.f.currency);
/** "less" lines in parentheses, as the form prints them. */
const less = (v: string) => `(${money(v)})`;
/** The printed label's words in the session's language (en: none). */
const translated = (line: string) =>
  session.lang === 'en' ? '' : t(`f1120.line.${line}`);
const byWords = (a: { by: string; from?: string }) =>
  a.from ? t('scheduleC.by.group', { group: a.from }) : t(scheduleCByKey(a.by));
const zero = (v: string | null) => v === null || /^-?0(\.0+)?$/.test(v);

/** A short (or long) year: said, with its dates. */
const shortYear = computed(() => props.f.months !== 12);

/** issue 143: which tax depreciation the sheet uses, for the print. */
const depreciationSaid = computed(() => {
  const from = props.f.taxDepreciationFrom?.from ?? 'none';
  const year = props.f.taxYear;
  if (from === 'saved' && props.f.taxDepreciation !== null)
    return t('f1120.taxDepreciationSaved', {
      year,
      amount: money(props.f.taxDepreciation),
    });
  if (props.f.taxDepreciation !== null)
    return t('f1120.taxDepreciationGiven', {
      amount: money(props.f.taxDepreciation),
    });
  return t('f1120.taxDepreciationNone', { year });
});

/* ---- line 28 and the books ---- */
const notFinal = computed(() => !props.f.complete);
const tieMiss = computed(() => wayOf(props.f.tie.difference));
function diffWords(d: Form1120['tie']['differences'][number]) {
  if (d.kind === 'depreciation') {
    const w = wayOf(d.amount);
    // Negative: more tax depreciation than the books', line 28 is less.
    return w
      ? t(
          w.way === 'less'
            ? 'f1120.diff.depreciationMore'
            : 'f1120.diff.depreciationLess',
          { amount: money(w.amount) }
        )
      : '';
  }
  const key =
    {
      outside: 'f1120.diff.outside',
      'meals-not-deductible': 'f1120.diff.meals',
      unmapped: 'f1120.diff.unmapped',
    }[d.kind] ?? 'f1120.diff.any';
  return t(key, {
    account: d.account ?? '',
    amount: money(d.amount.replace(/^-/, '')),
    percent: 100 - props.f.meals.percent,
  });
}
/**
 * Product/UX words-r159 (task 99 v2's S2): scroll to the accounts on no
 * line and focus them, on the page; a "#" link would leave it (the app
 * routes by the "#").
 */
function showUnmapped() {
  const el = document.getElementById('form-1120-unmapped');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}

/* ---- the schedules' ties, never signed ---- */
const m1Miss = computed(() =>
  missBy(props.f.scheduleM1.tie.line10, props.f.scheduleM1.tie.line28)
);
const m2Miss = computed(() =>
  missBy(props.f.scheduleM2.tie.line8, props.f.scheduleM2.tie.scheduleL25)
);

/* ---- estimated tax ---- */
const et = computed(() => props.f.estimatedTax);
const noTaxAccount = computed(() => !et.value.accounts.length);
const fromLastYear = computed(
  () => props.f.scheduleM2.paidFromLastYear ?? null
);

const preparerKey = (item: string) => `f1120.preparer.${item}`;
/**
 * ui r163 (Product/UX, the preparer titles): every item the view can send
 * has a title (pinned against the view's source); one it adds later shows
 * its id, never its line twice.
 */
const preparerTitle = (p: { item: string }) => {
  const w = t(preparerKey(p.item));
  return w === preparerKey(p.item) ? p.item : w;
};
const page1Listed = (l: Form1120Line) => l.kind === 'listed';
/**
 * ui r159b (Product/UX r159a S4-1): "Schedule M-2, line 5a: 300.00" when
 * the line names a schedule; "Line 20: …" otherwise.
 */
const onLine = (line: string, amount: string) => {
  const m = /^(Schedule [^,]+), (.+)$/.exec(line);
  // ui r164 (Product/UX r163b S4): the short form "M-2 5b" too, now that
  // the titles leave the place to this part.
  const short = /^(K|L|M-1|M-2) ([0-9a-z]+)$/.exec(line);
  return m
    ? t('f1120.onScheduleLine', { schedule: m[1], line: m[2], amount })
    : short
    ? t('f1120.onScheduleLine', {
        schedule: `Schedule ${short[1]}`,
        line: short[2],
        amount,
      })
    : t('f1120.onLine', { line, amount });
};
</script>

<template>
  <div class="form-1120-sheet space-y-5" data-test="form-1120-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="form-1120-form">
        {{ t('f1120.formYear', { year: f.taxYear }) }}
      </p>
      <p class="text-sm text-text-muted">
        {{
          t('scheduleC.period', {
            from: day(f.fromDate),
            to: day(f.toDate),
            currency: f.currency,
          })
        }}
      </p>
      <p v-if="shortYear" class="text-sm" data-test="form-1120-short-year">
        {{
          t('f1120.shortYear', {
            months: f.months,
            from: day(f.fromDate),
            to: day(f.toDate),
          })
        }}
      </p>
      <p class="form-1120-print-only text-sm">{{ t('scheduleC.preview') }}</p>
      <p v-if="!f.complete" data-test="form-1120-not-final">
        <Badge variant="warning" size="compact">{{
          t('f1120.notFinal')
        }}</Badge>
        <button
          type="button"
          class="underline text-left text-sm"
          data-test="form-1120-not-final-link"
          @click="showUnmapped"
        >
          {{ t('f1120.notFinalWhy', { n: f.unmapped.length }) }}
        </button>
      </p>
      <!-- issue 143 (PRODUCTUX-1 Q5, S3-3): on paper only (the card says it
           on screen), in all three cases. -->
      <p
        class="form-1120-print-only text-sm"
        data-test="form-1120-tax-depreciation"
      >
        {{ depreciationSaid }}
      </p>
    </header>

    <section class="space-y-2" data-test="form-1120-page1">
      <h2 class="text-lg font-semibold">{{ t('f1120.page1Title') }}</h2>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <thead>
            <tr>
              <th scope="col">{{ t('scheduleC.col.line') }}</th>
              <th scope="col">{{ t('scheduleC.col.label') }}</th>
              <th scope="col" class="num">{{ t('scheduleC.col.amount') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="l in f.page1"
              :key="l.line"
              :data-line="l.line"
              :class="{ 'font-semibold': l.kind === 'total' }"
            >
              <th scope="row" class="form-1120-id whitespace-nowrap">
                {{ l.line }}
              </th>
              <td>
                <span lang="en">{{ l.label }}</span>
                <span
                  v-if="translated(l.line)"
                  class="block text-sm text-text-muted"
                  data-test="gloss"
                  >{{ translated(l.line) }}</span
                >
                <span
                  v-if="l.note"
                  class="block text-xs text-text-muted"
                  data-test="note"
                  lang="en"
                  >{{ l.note }}</span
                >
                <ul
                  v-if="l.accounts.length"
                  class="mt-1 space-y-0.5 text-xs font-normal"
                  data-test="accounts"
                >
                  <li
                    v-for="a in l.accounts"
                    :key="a.account"
                    :data-account="a.account"
                  >
                    <span class="wrap-anywhere">{{ a.account }}</span>
                    · <span class="tabular-nums">{{ money(a.amount) }}</span>
                    ·
                    <span class="text-text-muted" data-test="by">{{
                      byWords(a)
                    }}</span>
                  </li>
                </ul>
              </td>
              <td class="num whitespace-nowrap" data-test="value">
                <Badge
                  v-if="page1Listed(l)"
                  variant="warning"
                  size="compact"
                  data-test="listed"
                  >{{ t('scheduleC.listed') }}</Badge
                >
                <template v-else>{{ money(l.amount) }}</template>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </section>

    <section
      v-if="!zero(f.meals.total)"
      class="space-y-1"
      data-test="form-1120-meals"
    >
      <h2 class="text-lg font-semibold">{{ t('f1120.mealsTitle') }}</h2>
      <p class="text-sm">
        {{
          t('f1120.meals', {
            total: money(f.meals.total),
            percent: f.meals.percent,
            deductible: money(f.meals.deductible),
            notDeductible: money(f.meals.notDeductible),
          })
        }}
      </p>
    </section>

    <section class="space-y-1" data-test="form-1120-tie">
      <h2 class="text-lg font-semibold">{{ t('f1120.tieTitle') }}</h2>
      <p class="text-sm">
        {{
          t('f1120.tie', {
            books: money(f.tie.netIncomePerBooks),
            line28: money(f.tie.line28),
          })
        }}
      </p>
      <ul
        v-if="f.tie.differences.length"
        class="list-disc space-y-1 pl-5 text-sm"
      >
        <li v-for="(d, i) in f.tie.differences" :key="i" :data-kind="d.kind">
          {{ diffWords(d) }}
          <span class="block text-xs text-text-muted wrap-anywhere" lang="en">{{
            d.why
          }}</span>
        </li>
      </ul>
      <p
        v-if="notFinal"
        class="text-sm font-semibold text-status-warn-fg"
        data-ties="not-final"
        data-test="form-1120-ties"
      >
        <button type="button" class="underline text-left" @click="showUnmapped">
          {{ t('f1120.tieNotFinal') }}
        </button>
      </p>
      <p
        v-else
        class="text-sm font-semibold"
        :data-ties="tieMiss ? 'false' : 'true'"
        data-test="form-1120-ties"
      >
        {{
          tieMiss
            ? t(`f1120.tieMiss.${tieMiss.way}`, {
                amount: money(tieMiss.amount),
              })
            : t('f1120.ties')
        }}
      </p>
    </section>

    <section
      v-if="f.unmapped.length"
      id="form-1120-unmapped"
      tabindex="-1"
      class="space-y-1"
      data-test="form-1120-unmapped"
    >
      <h2 class="text-lg font-semibold">{{ t('f1120.unmappedTitle') }}</h2>
      <p class="text-sm">{{ t('f1120.unmappedWhy') }}</p>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="u in f.unmapped" :key="u.account" :data-account="u.account">
          <span class="wrap-anywhere">{{ u.account }}</span> ·
          {{ money(u.amount) }}
          <span class="block text-xs text-text-muted" lang="en">{{
            u.why
          }}</span>
        </li>
      </ul>
    </section>

    <section
      v-if="f.outside.length"
      class="space-y-1"
      data-test="form-1120-outside"
    >
      <h2 class="text-lg font-semibold">{{ t('f1120.outsideTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="o in f.outside" :key="o.account" :data-account="o.account">
          <span class="wrap-anywhere">{{ o.account }}</span> ·
          {{ money(o.amount) }}
          <span class="block text-xs text-text-muted wrap-anywhere" lang="en">{{
            o.why
          }}</span>
        </li>
      </ul>
    </section>

    <section class="space-y-1" data-test="form-1120-schedules">
      <h2 class="text-lg font-semibold">{{ t('f1120.schedulesTitle') }}</h2>
      <p class="text-sm wrap-anywhere" data-test="form-1120-schedules-words">
        {{ schedulesWords(f.schedules, money, t) }}
      </p>
    </section>

    <section class="space-y-2" data-test="form-1120-schedule-l">
      <h2 class="text-lg font-semibold">{{ t('f1120.scheduleLTitle') }}</h2>
      <!-- Lines as blocks, not a four-column table: it fits at 390. -->
      <Card as="div" class="p-3 sm:p-4">
        <ol class="divide-y divide-border-subtle" data-test="form-1120-l-lines">
          <li
            v-for="l in f.scheduleL.lines"
            :key="l.line"
            :data-line="l.line"
            class="py-2 space-y-1"
          >
            <p>
              <span class="form-1120-id font-semibold">{{ l.line }}</span
              >{{ ' ' }}<span lang="en">{{ l.label }}</span>
            </p>
            <p class="grid grid-cols-2 gap-x-4 text-sm tabular-nums">
              <span data-test="beginning"
                ><span class="block text-xs text-text-muted">{{
                  t('f1120.col.beginning')
                }}</span
                >{{ l.less ? less(l.beginning) : money(l.beginning) }}
                <span
                  v-if="l.net"
                  class="block text-xs text-text-muted"
                  data-test="net"
                  >{{
                    t('f1120.net', { amount: money(l.net.beginning) })
                  }}</span
                ></span
              >
              <span data-test="end"
                ><span class="block text-xs text-text-muted">{{
                  t('f1120.col.end')
                }}</span
                >{{ l.less ? less(l.end) : money(l.end) }}
                <span
                  v-if="l.net"
                  class="block text-xs text-text-muted"
                  data-test="net"
                  >{{ t('f1120.net', { amount: money(l.net.end) }) }}</span
                ></span
              >
            </p>
            <ul
              v-if="l.accounts.length"
              class="space-y-0.5 text-xs"
              data-test="accounts"
            >
              <li
                v-for="a in l.accounts"
                :key="a.account"
                :data-account="a.account"
              >
                <span class="wrap-anywhere">{{ a.account }}</span>
                ·
                <span class="tabular-nums">{{ money(a.end) }}</span>
              </li>
            </ul>
          </li>
        </ol>
      </Card>
      <p
        class="text-sm"
        data-test="form-1120-l-tie"
        :lang="f.scheduleL.tie.ties ? undefined : 'en'"
      >
        {{ f.scheduleL.tie.ties ? t('f1120.lTies') : f.scheduleL.tie.note }}
      </p>
    </section>

    <section class="space-y-2" data-test="form-1120-schedule-m1">
      <h2 class="text-lg font-semibold">{{ t('f1120.scheduleM1Title') }}</h2>
      <p
        v-if="f.scheduleM1.state === 'M3Instead'"
        class="text-sm"
        data-test="form-1120-m3"
      >
        {{ t('f1120.m3Instead') }}
      </p>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <tbody>
            <tr
              v-for="l in f.scheduleM1.lines"
              :key="l.line"
              :data-line="l.line"
              :class="{ 'font-semibold': l.kind === 'total' }"
            >
              <th scope="row" class="form-1120-id whitespace-nowrap">
                {{ l.line }}
              </th>
              <td>
                <span lang="en">{{ l.label }}</span>
                <span
                  v-if="l.note"
                  class="block text-xs text-text-muted"
                  lang="en"
                  >{{ l.note }}</span
                >
              </td>
              <td class="num whitespace-nowrap">
                <Badge
                  v-if="l.kind === 'listed'"
                  variant="warning"
                  size="compact"
                  >{{ t('scheduleC.listed') }}</Badge
                >
                <template v-else>{{ money(l.amount) }}</template>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <ul
        v-if="f.scheduleM1.items.length"
        class="list-disc space-y-1 pl-5 text-sm"
      >
        <li v-for="(i, n) in f.scheduleM1.items" :key="n" :data-line="i.line">
          {{ t('f1120.onLine', { line: i.line, amount: money(i.amount) }) }}
          <span class="block text-xs text-text-muted">{{ i.rule }}</span>
        </li>
      </ul>
      <p class="text-sm font-semibold" data-test="form-1120-m1-tie">
        {{
          m1Miss
            ? t(`f1120.m1Miss.${m1Miss.way}`, { amount: money(m1Miss.amount) })
            : t('f1120.m1Ties')
        }}
        <span
          v-if="m1Miss && f.unmapped.length"
          class="block font-normal"
          data-test="form-1120-m1-unmapped"
          >{{ t('f1120.m1Unmapped') }}</span
        >
      </p>
    </section>

    <section class="space-y-2" data-test="form-1120-schedule-m2">
      <h2 class="text-lg font-semibold">{{ t('f1120.scheduleM2Title') }}</h2>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <tbody>
            <tr
              v-for="l in f.scheduleM2.lines"
              :key="l.line"
              :data-line="l.line"
            >
              <th scope="row" class="form-1120-id whitespace-nowrap">
                {{ l.line }}
              </th>
              <td>
                <span lang="en">{{ l.label }}</span>
                <!-- core2 r155 (Product/UX r155 S3-1): line 1's note. -->
                <span
                  v-if="l.note"
                  class="block text-xs text-text-muted"
                  data-test="form-1120-m2-line-note"
                  lang="en"
                  >{{ l.note }}</span
                >
              </td>
              <td class="num whitespace-nowrap">{{ money(l.amount) }}</td>
            </tr>
          </tbody>
        </table>
      </Card>
      <ul
        v-if="f.scheduleM2.items.length"
        class="list-disc space-y-1 pl-5 text-sm"
        data-test="form-1120-m2-items"
      >
        <li
          v-for="(i, n) in f.scheduleM2.items"
          :key="n"
          :data-line="i.line"
          :data-counted="i.counted === false ? 'no' : undefined"
        >
          <!-- core2 r153: paid and counted in an earlier year; listed only. -->
          <span
            v-if="i.counted === false"
            class="font-semibold"
            data-test="form-1120-m2-not-counted"
            >{{ t('f1120.m2NotCounted') }} ·
          </span>
          {{
            t('f1120.m2Item', {
              line: i.line,
              date: day(i.date),
              account: i.account,
              amount: money(i.amount),
              reference: i.referenceName,
            })
          }}
          <span v-if="i.party" class="block text-xs">{{ i.party }}</span>
          <span v-if="i.note" class="block text-xs text-text-muted" lang="en">{{
            i.note
          }}</span>
        </li>
      </ul>
      <p class="text-sm font-semibold" data-test="form-1120-m2-tie">
        {{
          m2Miss
            ? t(`f1120.m2Miss.${m2Miss.way}`, { amount: money(m2Miss.amount) })
            : t('f1120.m2Ties')
        }}
      </p>
      <!-- core2 r156 (Product/UX r155 S3-1): the tie's reasons after the
           page's own opener; the note is never cut. -->
      <ul
        v-if="f.scheduleM2.tie.reasons?.length"
        class="list-disc space-y-1 pl-5 text-sm"
        data-test="form-1120-m2-reasons"
      >
        <li v-for="(r, n) in f.scheduleM2.tie.reasons" :key="n" lang="en">
          {{ r }}
        </li>
      </ul>
      <div
        v-if="fromLastYear && fromLastYear.payments.length"
        class="space-y-1"
        data-test="form-1120-m2-last-year"
      >
        <h3 class="font-semibold">{{ t('f1120.fromLastYearTitle') }}</h3>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li v-for="(p, n) in fromLastYear.payments" :key="n">
            {{
              t('f1120.payment', {
                date: day(p.date),
                amount: money(p.amount),
                reference: p.referenceName,
              })
            }}
          </li>
        </ul>
        <p v-if="fromLastYear.note" class="text-xs text-text-muted" lang="en">
          {{ fromLastYear.note }}
        </p>
      </div>
    </section>

    <section class="space-y-2" data-test="form-1120-estimated-tax">
      <h2 class="text-lg font-semibold">{{ t('f1120.estimatedTitle') }}</h2>
      <p
        v-if="noTaxAccount"
        class="text-sm"
        data-test="form-1120-no-tax-account"
      >
        {{ t('f1120.noTaxAccount') }}
      </p>
      <template v-else>
        <ul
          v-if="et.payments.length"
          class="list-disc space-y-1 pl-5 text-sm"
          data-test="form-1120-payments"
        >
          <li v-for="(p, n) in et.payments" :key="n">
            {{
              t('f1120.payment', {
                date: day(p.date),
                amount: money(p.amount),
                reference: p.referenceName,
              })
            }}
            ·
            {{
              p.installment === null
                ? t('f1120.afterFourth')
                : t('f1120.installmentN', { n: p.installment })
            }}
          </li>
        </ul>
        <ul class="space-y-1 text-sm" data-test="form-1120-installments">
          <li
            v-for="i in et.installments"
            :key="i.installment"
            :data-installment="i.installment"
          >
            {{
              t('f1120.installmentLine', {
                n: i.installment,
                due: day(i.due),
                paid: money(i.paid),
              })
            }}
            <span
              v-if="i.printed !== i.due"
              class="block text-xs text-text-muted"
              >{{ t('f1120.movedFrom', { printed: day(i.printed) }) }}</span
            >
          </li>
        </ul>
        <p class="text-sm font-semibold" data-test="form-1120-et-total">
          {{ t('f1120.estimatedTotal', { amount: money(et.total) }) }}
        </p>
        <p class="text-xs text-text-muted wrap-anywhere" lang="en">
          {{ et.note }}
        </p>
      </template>
      <div
        v-if="et.earlierYear.payments.length"
        class="space-y-1"
        data-test="form-1120-earlier-year"
      >
        <h3 class="font-semibold">{{ t('f1120.earlierYearTitle') }}</h3>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li v-for="(p, n) in et.earlierYear.payments" :key="n">
            {{
              t('f1120.payment', {
                date: day(p.date),
                amount: money(p.amount),
                reference: p.referenceName,
              })
            }}
          </li>
        </ul>
      </div>
      <div
        v-if="et.paidToExpense.length"
        class="space-y-1"
        data-test="form-1120-to-expense"
      >
        <h3 class="font-semibold">{{ t('f1120.toExpenseTitle') }}</h3>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li v-for="x in et.paidToExpense" :key="x.account">
            <span class="wrap-anywhere">{{ x.account }}</span> ·
            {{ money(x.amount) }}
            <span v-for="(p, n) in x.payments" :key="n" class="block text-xs">{{
              t('f1120.payment', {
                date: day(p.date),
                amount: money(p.amount),
                reference: p.referenceName,
              })
            }}</span>
          </li>
        </ul>
        <p class="text-xs text-text-muted">{{ t('f1120.toExpenseWhy') }}</p>
      </div>
    </section>

    <section class="space-y-1" data-test="form-1120-preparer">
      <h2 class="text-lg font-semibold">{{ t('scheduleC.preparerTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="(p, n) in f.forThePreparer" :key="n" :data-item="p.item">
          <span class="font-semibold">{{ preparerTitle(p) }}</span>
          <template v-if="p.amount !== null">
            · {{ onLine(p.line, money(p.amount)) }}
          </template>
          <span class="block text-xs text-text-muted" lang="en">{{
            p.note
          }}</span>
        </li>
      </ul>
    </section>

    <p class="text-xs text-text-muted" data-test="form-1120-source">
      {{ t('scheduleC.source', { checked: f.source.checkedOn }) }}
      <span class="block wrap-anywhere">{{ f.source.form }}</span>
      <span class="block wrap-anywhere">{{ f.source.instructions }}</span>
    </p>
  </div>
</template>

<style>
/* The form's line numbers as printed (29a, not 29A). */
.form-1120-sheet th.form-1120-id {
  text-transform: none;
}
.form-1120-print-only {
  display: none;
}
/* Print: the browser's, the summary alone, headed by the preview sentence. */
@media print {
  body.form-1120-printing * {
    visibility: hidden;
  }
  body.form-1120-printing .form-1120-sheet,
  body.form-1120-printing .form-1120-sheet * {
    visibility: visible;
  }
  body.form-1120-printing .form-1120-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.form-1120-printing .form-1120-print-only {
    display: block;
  }
  body.form-1120-printing .form-1120-screen-only {
    display: none;
  }
  body.form-1120-printing .form-1120-sheet tr {
    break-inside: avoid;
  }
}
</style>
