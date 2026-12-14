<script setup lang="ts">
/**
 * issue 101 (ui r161, words-r161 with Product/UX's answers): one Form
 * 1120-S summary as the view gives it (see pages/Form1120S.vue). Form
 * 1120's sheet (Form1120Sheet.vue) in its parts, and:
 * - the distribution checks first, after the status notices (Q2), in the
 *   approval card's words (Q3), with the owner's way to settle one in
 *   Settings; hidden when there are none;
 * - Schedule K by line, tied to the books by line 18;
 * - Schedule M-2's column (a), the AAA: line 1 by how it is known, columns
 *   (b)–(d) for the preparer once, and the year's distributions;
 * - each shareholder's K-1 as a block (Q1).
 * The form's labels and every server sentence stay English (lang="en");
 * never a signed amount in words.
 */
import { computed } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { scheduleCByKey } from '../lib/scheduleC';
import { missBy, wayOf } from '../lib/form1120';
import {
  CHECK_NAMES,
  CHECK_STATUSES,
  openingKey,
  percentWords,
  schedulesWords1120S,
  type Form1120S,
  type Form1120SCheck,
  type Form1120SLine,
} from '../lib/form1120s';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ f: Form1120S }>();

const money = (v: string | null) =>
  v === null ? '' : amt(v, props.f.currency);
const less = (v: string) => `(${money(v)})`;
/** Page 1's printed label in the session's language (en: none). */
const translated = (line: string) =>
  session.lang === 'en' ? '' : t(`f1120s.line.${line}`);
const byWords = (a: { by: string; from?: string }) =>
  a.from ? t('scheduleC.by.group', { group: a.from }) : t(scheduleCByKey(a.by));
const zero = (v: string | null) => v === null || /^-?0(\.0+)?$/.test(v);
const listed = (l: Form1120SLine) => l.kind === 'listed' || l.amount === null;
const owner = computed(() => isOwnerSignIn());

const shortYear = computed(() => props.f.months !== 12);
/** issue 143: which tax depreciation the sheet uses, for the print. */
const depreciationSaid = computed(() => {
  const from = props.f.taxDepreciationFrom?.from ?? 'none';
  const year = props.f.taxYear;
  if (from === 'saved' && props.f.taxDepreciation !== null)
    return t('f1120s.taxDepreciationSaved', {
      year,
      amount: money(props.f.taxDepreciation),
    });
  if (props.f.taxDepreciation !== null)
    return t('f1120s.taxDepreciationGiven', {
      amount: money(props.f.taxDepreciation),
    });
  return t('f1120s.taxDepreciationNone', { year });
});

/* ---- the checks (Product/UX Q2/Q3) ---- */
const checkName = (c: Form1120SCheck) =>
  CHECK_NAMES[c.check] ? t(CHECK_NAMES[c.check]) : c.check;
const checkStatus = (c: Form1120SCheck) =>
  CHECK_STATUSES[c.status] ? t(CHECK_STATUSES[c.status]) : c.status;
/**
 * The owner's fix, when the check names one: the payroll codes on the
 * Shareholders page (task set5), the opening AAA in Settings.
 */
function checkFix(c: Form1120SCheck): { to: RouteLocationRaw; key: string } | null {
  if (!owner.value) return null;
  if (c.toState?.setting === 'shareholderPayrollCode')
    return {
      to: { name: 'shareholders', query: { focus: 'codes' } },
      key: 'f1120s.checks.statePayroll',
    };
  if (
    c.check === 'beyond-aaa' &&
    c.status === 'unknown' &&
    props.f.scheduleM2.opening.by === 'unknown'
  )
    return {
      to: { name: 'settings', query: { focus: 's-corp-aaa' } },
      key: 'f1120s.opening.open',
    };
  return null;
}

/* ---- Schedule K line 18 and the books ---- */
const notFinal = computed(() => !props.f.complete);
const tieMiss = computed(() => wayOf(props.f.tie.difference));
function diffWords(d: Form1120S['tie']['differences'][number]) {
  if (d.kind === 'depreciation') {
    const w = wayOf(d.amount);
    return w
      ? t(
          w.way === 'less'
            ? 'f1120s.diff.depreciationMore'
            : 'f1120s.diff.depreciationLess',
          { amount: money(w.amount) }
        )
      : '';
  }
  const key =
    {
      outside: 'f1120s.diff.outside',
      nondeductible: 'f1120s.diff.nondeductible',
      taxExempt: 'f1120s.diff.taxExempt',
      unmapped: 'f1120.diff.unmapped',
    }[d.kind] ?? 'f1120.diff.any';
  return t(key, {
    account: d.account ?? '',
    amount: money(d.amount.replace(/^-/, '')),
  });
}
function showUnmapped() {
  const el = document.getElementById('form-1120-s-unmapped');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}

/* ---- the schedules' ties, never signed ---- */
const m1Miss = computed(() =>
  missBy(props.f.scheduleM1.tie.line8, props.f.scheduleM1.tie.line18)
);

/* ---- Schedule M-2, column (a) ---- */
const opening = computed(() => props.f.scheduleM2.opening);
const openingWords = computed(() => {
  const key = openingKey(opening.value.by);
  return key
    ? t(key, { amount: money(opening.value.amount ?? '0') })
    : opening.value.note;
});
function distWords(d: Form1120S['scheduleM2']['distributions'][number]) {
  const p = {
    date: day(d.date),
    amount: money(d.amount),
    kind: t(`f1120s.distKind.${d.kind}`),
    reference: d.referenceName,
  };
  return d.party
    ? t('f1120s.dist', { ...p, party: d.party })
    : t('f1120s.distNoParty', p);
}

/* ---- for the preparer ---- */
const preparerKey = (item: string) => `f1120s.preparer.${item}`;
/**
 * ui r163 (Product/UX, the preparer titles): every item the view can send
 * has a title (pinned against the view's source); one it adds later shows
 * its id, never its line twice.
 */
const preparerTitle = (p: { item: string }) => {
  const w = t(preparerKey(p.item));
  return w === preparerKey(p.item) ? p.item : w;
};
/**
 * "K 16d" → "Schedule K, line 16d: …"; "20" → "Line 20: …"; ui r163
 * (Product/UX S4): "M-2 (a) 3" → "Schedule M-2, line 3: …", "M-2 (c)" →
 * "Schedule M-2, column (c): …".
 */
function onPlace(place: string, amount: string) {
  const m2 = /^M-2 \(([a-d])\)(?: ([0-9a-z]+))?$/.exec(place);
  if (m2)
    return m2[2]
      ? t('f1120.onScheduleLine', {
          schedule: 'Schedule M-2',
          line: m2[2],
          amount,
        })
      : t('f1120.onScheduleColumn', {
          schedule: 'Schedule M-2',
          column: m2[1],
          amount,
        });
  const m = /^(K|L) ([0-9a-z/, ]+)$/.exec(place);
  if (m)
    return t('f1120.onScheduleLine', {
      schedule: `Schedule ${m[1]}`,
      line: m[2],
      amount,
    });
  if (/^\d+[a-z]?$/.test(place)) return t('f1120.onLine', { line: place, amount });
  return `${place}: ${amount}`;
}
</script>

<template>
  <div class="form-1120-s-sheet space-y-5" data-test="form-1120-s-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="form-1120-s-form">
        {{ t('f1120s.formYear', { year: f.taxYear }) }}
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
      <p v-if="shortYear" class="text-sm" data-test="form-1120-s-short-year">
        {{
          t('f1120.shortYear', {
            months: f.months,
            from: day(f.fromDate),
            to: day(f.toDate),
          })
        }}
      </p>
      <p class="form-1120-s-print-only text-sm">{{ t('scheduleC.preview') }}</p>
      <p v-if="!f.complete" data-test="form-1120-s-not-final">
        <Badge variant="warning" size="compact">{{
          t('f1120.notFinal')
        }}</Badge>
        <button
          type="button"
          class="underline text-left text-sm"
          data-test="form-1120-s-not-final-link"
          @click="showUnmapped"
        >
          {{ t('f1120s.notFinalWhy', { n: f.unmapped.length }) }}
        </button>
      </p>
      <!-- issue 143 (PRODUCTUX-1 Q5, S3-3): on paper only (the card says it
           on screen), in all three cases. -->
      <p
        class="form-1120-s-print-only text-sm"
        data-test="form-1120-s-tax-depreciation"
      >
        {{ depreciationSaid }}
      </p>
    </header>

    <!-- Product/UX Q2: what the owner acts on first; hidden when none. -->
    <section
      v-if="f.checks.length"
      class="space-y-1"
      data-test="form-1120-s-checks"
    >
      <h2 class="text-lg font-semibold">{{ t('f1120s.checksTitle') }}</h2>
      <ul class="space-y-2 text-sm">
        <li
          v-for="(c, n) in f.checks"
          :key="n"
          :data-check="c.check"
          :data-status="c.status"
        >
          <span class="font-semibold">{{ checkName(c) }}</span>
          <template v-if="c.shareholder">
            · <span class="wrap-anywhere">{{ c.shareholder }}</span></template
          >
          ·
          <Badge
            :variant="c.status === 'flag' ? 'warning' : 'info'"
            size="compact"
            data-test="status"
            >{{ checkStatus(c) }}</Badge
          >
          <span
            class="block text-xs text-text-muted wrap-anywhere"
            lang="en"
            data-test="note"
            >{{ c.note }}</span
          >
          <RouterLink
            v-if="checkFix(c)"
            :to="checkFix(c)!.to"
            class="link text-xs form-1120-s-screen-only"
            data-test="form-1120-s-check-fix"
            >{{ t(checkFix(c)!.key) }}</RouterLink
          >
        </li>
      </ul>
    </section>

    <section class="space-y-2" data-test="form-1120-s-page1">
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
              <th scope="row" class="form-1120-s-id whitespace-nowrap">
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
                  lang="en"
                  data-test="note"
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
                  v-if="listed(l)"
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
      data-test="form-1120-s-meals"
    >
      <h2 class="text-lg font-semibold">{{ t('f1120s.mealsTitle') }}</h2>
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

    <section class="space-y-2" data-test="form-1120-s-schedule-k">
      <h2 class="text-lg font-semibold">{{ t('f1120s.kTitle') }}</h2>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <tbody>
            <tr
              v-for="l in f.scheduleK"
              :key="l.line"
              :data-line="l.line"
              :class="{ 'font-semibold': l.line === '18' }"
            >
              <th scope="row" class="form-1120-s-id whitespace-nowrap">
                {{ l.line }}
              </th>
              <td>
                <span lang="en">{{ l.label }}</span>
                <span
                  v-if="l.note"
                  class="block text-xs text-text-muted"
                  lang="en"
                  data-test="note"
                  >{{ l.note }}</span
                >
              </td>
              <td class="num whitespace-nowrap" data-test="value">
                <Badge
                  v-if="listed(l)"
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

    <section class="space-y-1" data-test="form-1120-s-tie">
      <h2 class="text-lg font-semibold">{{ t('f1120s.tieTitle') }}</h2>
      <p class="text-sm">
        {{
          t('f1120s.tie', {
            books: money(f.tie.netIncomePerBooks),
            line18: money(f.tie.line18),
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
        data-test="form-1120-s-ties"
      >
        <button type="button" class="underline text-left" @click="showUnmapped">
          {{ t('f1120s.tieNotFinal') }}
        </button>
      </p>
      <p
        v-else
        class="text-sm font-semibold"
        :data-ties="tieMiss ? 'false' : 'true'"
        data-test="form-1120-s-ties"
      >
        {{
          tieMiss
            ? t(`f1120s.tieMiss.${tieMiss.way}`, {
                amount: money(tieMiss.amount),
              })
            : t('f1120.ties')
        }}
      </p>
    </section>

    <section
      v-if="f.unmapped.length"
      id="form-1120-s-unmapped"
      tabindex="-1"
      class="space-y-1"
      data-test="form-1120-s-unmapped"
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
      data-test="form-1120-s-outside"
    >
      <h2 class="text-lg font-semibold">{{ t('f1120s.outsideTitle') }}</h2>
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

    <section class="space-y-1" data-test="form-1120-s-schedules">
      <h2 class="text-lg font-semibold">{{ t('f1120.schedulesTitle') }}</h2>
      <p class="text-sm wrap-anywhere" data-test="form-1120-s-schedules-words">
        {{ schedulesWords1120S(f.schedules, money, t) }}
      </p>
    </section>

    <section class="space-y-2" data-test="form-1120-s-schedule-l">
      <h2 class="text-lg font-semibold">{{ t('f1120.scheduleLTitle') }}</h2>
      <Card as="div" class="p-3 sm:p-4">
        <ol
          class="divide-y divide-border-subtle"
          data-test="form-1120-s-l-lines"
        >
          <li
            v-for="l in f.scheduleL.lines"
            :key="l.line"
            :data-line="l.line"
            class="py-2 space-y-1"
          >
            <p>
              <span class="form-1120-s-id font-semibold">{{ l.line }}</span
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
      <p class="text-sm" data-test="form-1120-s-l-tie">
        <template v-if="f.scheduleL.tie.ties">{{ t('f1120.lTies') }}</template>
        <span v-else lang="en">{{ f.scheduleL.tie.note }}</span>
      </p>
    </section>

    <section class="space-y-2" data-test="form-1120-s-schedule-m1">
      <h2 class="text-lg font-semibold">{{ t('f1120.scheduleM1Title') }}</h2>
      <p
        v-if="f.scheduleM1.state === 'M3Instead'"
        class="text-sm"
        data-test="form-1120-s-m3"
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
              <th scope="row" class="form-1120-s-id whitespace-nowrap">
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
          <span class="block text-xs text-text-muted" lang="en">{{
            i.rule
          }}</span>
        </li>
      </ul>
      <p class="text-sm font-semibold" data-test="form-1120-s-m1-tie">
        {{
          m1Miss
            ? t(`f1120s.m1Miss.${m1Miss.way}`, {
                amount: money(m1Miss.amount),
              })
            : t('f1120s.m1Ties')
        }}
        <span
          v-if="m1Miss && f.unmapped.length"
          class="block font-normal"
          data-test="form-1120-s-m1-unmapped"
          >{{ t('f1120s.m1Unmapped') }}</span
        >
      </p>
    </section>

    <section class="space-y-2" data-test="form-1120-s-schedule-m2">
      <h2 class="text-lg font-semibold">{{ t('f1120s.m2Title') }}</h2>
      <p class="text-sm" data-test="form-1120-s-m2-other-columns">
        {{ t('f1120s.m2OtherColumns') }}
        <Badge variant="warning" size="compact">{{
          t('scheduleC.listed')
        }}</Badge>
      </p>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <thead>
            <tr>
              <th scope="col">{{ t('scheduleC.col.line') }}</th>
              <th scope="col">{{ t('scheduleC.col.label') }}</th>
              <th scope="col" class="num">{{ t('f1120s.m2ColA') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="l in f.scheduleM2.lines"
              :key="l.line"
              :data-line="l.line"
            >
              <th scope="row" class="form-1120-s-id whitespace-nowrap">
                {{ l.line }}
              </th>
              <td>
                <span lang="en">{{ l.label }}</span>
                <span
                  v-if="l.line === '1'"
                  class="block text-xs"
                  data-test="form-1120-s-opening"
                  :data-by="opening.by"
                  >{{ openingWords }}
                  <RouterLink
                    v-if="opening.by === 'unknown' && owner"
                    :to="{ name: 'settings', query: { focus: 's-corp-aaa' } }"
                    class="link form-1120-s-screen-only"
                    data-test="form-1120-s-opening-fix"
                    >{{ t('f1120s.opening.open') }}</RouterLink
                  ></span
                >
              </td>
              <td class="num whitespace-nowrap">
                <template v-if="l.aaa !== null">{{ money(l.aaa) }}</template>
                <span v-else data-test="unknown">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <div
        v-if="f.scheduleM2.distributions.length"
        class="space-y-1"
        data-test="form-1120-s-distributions"
      >
        <h3 class="font-semibold">{{ t('f1120s.distTitle') }}</h3>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li
            v-for="(d, n) in f.scheduleM2.distributions"
            :key="n"
            :data-kind="d.kind"
          >
            {{ distWords(d) }}
          </li>
        </ul>
      </div>
      <p
        class="text-xs text-text-muted wrap-anywhere"
        lang="en"
        data-test="form-1120-s-m2-note"
      >
        {{ f.scheduleM2.note }}
      </p>
    </section>

    <!--
      ui r163b: k1 is null while the year's shareholders aren't all recorded:
      our line (words-r163b Q1), then the view's k1Note, in English, once.
    -->
    <section
      v-if="f.k1 === null || f.k1.length"
      class="space-y-2"
      data-test="form-1120-s-k1"
    >
      <h2 class="text-lg font-semibold">{{ t('f1120s.k1Title') }}</h2>
      <div v-if="f.k1 === null" data-test="form-1120-s-k1-none">
        <p class="text-sm">{{ t('f1120s.k1None') }}</p>
        <p
          class="text-xs text-text-muted wrap-anywhere"
          lang="en"
          data-test="form-1120-s-k1-why"
        >
          {{ f.k1Note }}
        </p>
      </div>
      <Card
        v-for="k in f.k1 ?? []"
        :key="k.shareholder"
        as="div"
        class="p-3 sm:p-4 space-y-1"
        :data-shareholder="k.shareholder"
      >
        <h3 class="font-semibold wrap-anywhere">{{ k.shareholder }}</h3>
        <p class="text-sm" data-test="share">
          {{
            t('f1120s.k1Share', {
              percent: percentWords(k.percent),
              days: k.shareDays,
            })
          }}
        </p>
        <ul class="space-y-0.5 text-sm" data-test="boxes">
          <li v-for="b in k.boxes" :key="b.box" :data-box="b.box">
            <span class="font-semibold">{{
              t('f1120s.k1Box', { box: b.box })
            }}</span>
            · <span lang="en">{{ b.label }}</span> ·
            <span class="tabular-nums">{{ money(b.amount) }}</span>
          </li>
        </ul>
        <p class="text-sm" data-test="distributions">
          {{ t('f1120s.k1Distributions', { amount: money(k.distributions) }) }}
        </p>
      </Card>
      <p
        v-if="f.k1 !== null"
        class="text-xs text-text-muted wrap-anywhere"
        lang="en"
        data-test="form-1120-s-k1-note"
      >
        {{ f.k1Note }}
      </p>
    </section>

    <section class="space-y-1" data-test="form-1120-s-preparer">
      <h2 class="text-lg font-semibold">{{ t('scheduleC.preparerTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="(p, n) in f.forThePreparer" :key="n" :data-item="p.item">
          <span class="font-semibold">{{ preparerTitle(p) }}</span>
          <template v-if="p.amount !== null">
            · {{ onPlace(p.line, money(p.amount)) }}
          </template>
          <span class="block text-xs text-text-muted" lang="en">{{
            p.note
          }}</span>
        </li>
      </ul>
    </section>

    <p class="text-xs text-text-muted" data-test="form-1120-s-source">
      {{ t('scheduleC.source', { checked: f.source.checkedOn }) }}
      <span class="block wrap-anywhere">{{ f.source.form }}</span>
      <span class="block wrap-anywhere">{{ f.source.instructions }}</span>
      <span class="block wrap-anywhere">{{ f.source.k1Instructions }}</span>
    </p>
  </div>
</template>

<style>
/* The form's line numbers as printed (16d, not 16D). */
.form-1120-s-sheet th.form-1120-s-id {
  text-transform: none;
}
.form-1120-s-print-only {
  display: none;
}
/* Print: the browser's, the summary alone, headed by the preview sentence. */
@media print {
  body.form-1120-s-printing * {
    visibility: hidden;
  }
  body.form-1120-s-printing .form-1120-s-sheet,
  body.form-1120-s-printing .form-1120-s-sheet * {
    visibility: visible;
  }
  body.form-1120-s-printing .form-1120-s-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.form-1120-s-printing .form-1120-s-print-only {
    display: block;
  }
  body.form-1120-s-printing .form-1120-s-screen-only {
    display: none;
  }
  body.form-1120-s-printing .form-1120-s-sheet tr {
    break-inside: avoid;
  }
}
</style>
