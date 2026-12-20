<script setup lang="ts">
/**
 * issue 100 P5 (ui r162, words-r162 with Product/UX's notes): one Form 1065
 * summary as the view gives it (see pages/Form1065.vue), in Form 1120-S's
 * sheet's parts (Form1120SSheet.vue), and:
 * - the checks first, "Checks on these figures": a name in the owner's
 *   words (the server lists only failures), its note in English; for the
 *   owner, a recorded-partner fix in Settings, and for the four the books
 *   can fix, that the agent can draft the correction; hidden when none;
 * - the Analysis of Net Income (Loss), and line 1 tied to the books;
 * - Schedule B question 4 (a small partnership) in words;
 * - Schedule M-2, the partners' capital, with its items and tie;
 * - each partner's K-1 as a block: item G, item J, the boxes, box 14
 *   code A, item L (book figures) and the partner's note.
 * The form's labels and every server sentence stay English (lang="en");
 * never a signed amount in words.
 */
import { computed } from 'vue';
import { isOwnerSignIn, t } from '../lib/session';
import { amt, day, num } from '../lib/format';
import { scheduleCByKey } from '../lib/scheduleC';
import { missBy, wayOf } from '../lib/form1120';
import {
  AGENT_FIXES,
  CHECK_NAMES,
  ITEM_L,
  itemLKey,
  type Form1065,
  type Form1065Check,
  type Form1065Line,
} from '../lib/form1065';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ f: Form1065 }>();

const money = (v: string | null) =>
  v === null ? '' : amt(v, props.f.currency);
const less = (v: string) => `(${money(v)})`;
const byWords = (a: { by?: string; from?: string }) =>
  a.from
    ? t('scheduleC.by.group', { group: a.from })
    : a.by
    ? t(scheduleCByKey(a.by))
    : '';
const zero = (v: string | null) => v === null || /^-?0(\.0+)?$/.test(v);
const listed = (l: Form1065Line) => l.kind === 'listed' || l.amount === null;
const owner = computed(() => isOwnerSignIn());
const shortYear = computed(() => props.f.months !== 12);
const pct = (p: string) =>
  t('sCorp.shareholders.pct', { percent: num(Number(p)) });

/* ---- the checks (Product/UX words-r162) ---- */
const checkName = (c: Form1065Check) =>
  CHECK_NAMES[c.check]
    ? t(CHECK_NAMES[c.check], { partner: c.partner ?? '' })
    : c.check;

/* ---- the Analysis of Net Income, line 1, and the books ---- */
const notFinal = computed(() => !props.f.complete);
const tieMiss = computed(() => wayOf(props.f.tie.difference));
function diffWords(d: Form1065['tie']['differences'][number]) {
  const key =
    {
      guaranteedPayments: 'f1065.diff.guaranteedPayments',
      outside: 'f1065.diff.outside',
      nondeductible: 'f1065.diff.nondeductible',
      taxExempt: 'f1065.diff.taxExempt',
      unmapped: 'f1065.diff.unmapped',
    }[d.kind] ?? 'f1120.diff.any';
  const account = (d as { account?: string }).account ?? '';
  return t(key, { account, amount: money(d.amount.replace(/^-/, '')) });
}
function showUnmapped() {
  const el = document.getElementById('form-1065-unmapped');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}

/* ---- Schedule B question 4 ---- */
const q4 = computed(() => props.f.schedules.question4 ?? null);
const limit = (id: string) =>
  props.f.schedules.limits?.find((l) => l.id === id)?.amount ?? null;

/* ---- the schedules' ties, never signed ---- */
const m1Miss = computed(() =>
  missBy(props.f.scheduleM1.tie.line9, props.f.scheduleM1.tie.analysisLine1)
);
const m2Miss = computed(() =>
  missBy(props.f.scheduleM2.tie.line9, props.f.scheduleM2.tie.line21)
);
function m2ItemWords(i: Form1065['scheduleM2']['items'][number]) {
  const p = {
    date: day(i.date),
    line: i.line,
    amount: money(i.amount),
    reference: i.referenceName,
  };
  // Product/UX r162 S3-1: an item with no entry (the line 3 vs books
  // difference) has no reference, so no "()".
  if (!i.referenceName.trim())
    return i.party
      ? t('f1065.m2ItemPartyNoReference', { ...p, party: i.party })
      : t('f1065.m2ItemNoReference', p);
  return i.party
    ? t('f1065.m2Item', { ...p, party: i.party })
    : t('f1065.m2ItemNoParty', p);
}

/* ---- for the preparer ---- */
const preparerKey = (item: string) => `f1065.preparer.${item}`;
/**
 * Product/UX r162 S2-1: each item the view can send has a title
 * (PREPARER_ITEMS, pinned against the view); one it adds later shows its
 * id, never its line twice.
 */
const preparerTitle = (p: { item: string }) => {
  const w = t(preparerKey(p.item));
  return w === preparerKey(p.item) ? p.item : w;
};
/** "10, M-1 3" → "Line 10, M-1 3: …"; "10" → "Line 10: …". */
function onPlace(place: string, amount: string) {
  const m = /^(K|L|M-1|M-2) ([0-9a-z/, ]+)$/.exec(place);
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
  <div class="form-1065-sheet space-y-5" data-test="form-1065-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="form-1065-form">
        {{ t('f1065.formYear', { year: f.taxYear }) }}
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
      <p v-if="shortYear" class="text-sm" data-test="form-1065-short-year">
        {{
          t('f1120.shortYear', {
            months: f.months,
            from: day(f.fromDate),
            to: day(f.toDate),
          })
        }}
      </p>
      <p class="form-1065-print-only text-sm">{{ t('scheduleC.preview') }}</p>
      <p v-if="!f.complete" data-test="form-1065-not-final">
        <Badge variant="warning" size="compact">{{
          t('f1120.notFinal')
        }}</Badge>
        <button
          type="button"
          class="underline text-left text-sm"
          data-test="form-1065-not-final-link"
          @click="showUnmapped"
        >
          {{ t('f1065.notFinalWhy', { n: f.unmapped.length }) }}
        </button>
      </p>
    </header>

    <!-- Product/UX words-r162: what the owner acts on first; hidden when none. -->
    <section
      v-if="f.checks.length"
      class="space-y-1"
      data-test="form-1065-checks"
    >
      <h2 class="text-lg font-semibold">{{ t('f1065.checksTitle') }}</h2>
      <ul class="space-y-2 text-sm">
        <li v-for="(c, n) in f.checks" :key="n" :data-check="c.check">
          <span class="font-semibold wrap-anywhere">{{ checkName(c) }}</span>
          <template v-if="c.amount !== null">
            · <span class="tabular-nums">{{ money(c.amount) }}</span></template
          >
          <span
            class="block text-xs text-text-muted wrap-anywhere"
            lang="en"
            data-test="note"
            >{{ c.note }}</span
          >
          <RouterLink
            v-if="owner && c.check === 'not-a-partner'"
            :to="{ name: 'partners', query: { focus: 'record' } }"
            class="link text-xs form-1065-screen-only"
            data-test="form-1065-check-fix"
            >{{ t('f1065.check.recordPage') }}</RouterLink
          >
          <span
            v-else-if="owner && AGENT_FIXES.has(c.check)"
            class="block text-xs"
            data-test="form-1065-check-agent"
            >{{ t('f1065.check.agentDrafts') }}</span
          >
        </li>
      </ul>
    </section>

    <section class="space-y-2" data-test="form-1065-page1">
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
              <th scope="row" class="form-1065-id whitespace-nowrap">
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
                    <template v-if="byWords(a)">
                      ·
                      <span class="text-text-muted" data-test="by">{{
                        byWords(a)
                      }}</span></template
                    >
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
      data-test="form-1065-meals"
    >
      <h2 class="text-lg font-semibold">
        {{ t('f1065.mealsTitle', { line: f.meals.line }) }}
      </h2>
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

    <section class="space-y-2" data-test="form-1065-schedule-k">
      <h2 class="text-lg font-semibold">{{ t('f1065.kTitle') }}</h2>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <tbody>
            <tr v-for="l in f.scheduleK" :key="l.line" :data-line="l.line">
              <th scope="row" class="form-1065-id whitespace-nowrap">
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

    <section class="space-y-1" data-test="form-1065-analysis">
      <h2 class="text-lg font-semibold">{{ t('f1065.analysisTitle') }}</h2>
      <ul class="space-y-0.5 text-sm tabular-nums">
        <li data-line="1">
          {{ t('f1065.analysis.line1', { amount: money(f.analysis.line1) }) }}
        </li>
        <li
          v-for="k in (['generalPartners', 'limitedPartners', 'llcMembers'] as const)"
          :key="k"
          :data-row="k"
        >
          {{
            t(`f1065.analysis.${k}`, {
              amount:
                f.analysis.line2[k] === null ? '—' : money(f.analysis.line2[k]),
            })
          }}
        </li>
      </ul>
      <p
        class="text-xs text-text-muted wrap-anywhere"
        lang="en"
        data-test="form-1065-analysis-note"
      >
        {{ f.analysis.line2.note }}
      </p>
    </section>

    <section class="space-y-1" data-test="form-1065-tie">
      <h2 class="text-lg font-semibold">{{ t('f1065.tieTitle') }}</h2>
      <p class="text-sm">
        {{
          t('f1065.tie', {
            books: money(f.tie.netIncomePerBooks),
            line1: money(f.tie.analysisLine1),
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
        data-test="form-1065-ties"
      >
        <button type="button" class="underline text-left" @click="showUnmapped">
          {{ t('f1065.tieNotFinal') }}
        </button>
      </p>
      <p
        v-else
        class="text-sm font-semibold"
        :data-ties="tieMiss ? 'false' : 'true'"
        data-test="form-1065-ties"
      >
        {{
          tieMiss
            ? t(`f1065.tieMiss.${tieMiss.way}`, {
                amount: money(tieMiss.amount),
              })
            : t('f1120.ties')
        }}
      </p>
    </section>

    <section
      v-if="f.unmapped.length"
      id="form-1065-unmapped"
      tabindex="-1"
      class="space-y-1"
      data-test="form-1065-unmapped"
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
      data-test="form-1065-outside"
    >
      <h2 class="text-lg font-semibold">{{ t('f1065.outsideTitle') }}</h2>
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

    <section class="space-y-1" data-test="form-1065-schedules">
      <h2 class="text-lg font-semibold">{{ t('f1065.q4Title') }}</h2>
      <ul v-if="q4" class="space-y-0.5 text-sm" data-test="form-1065-q4">
        <li data-condition="a">
          {{
            t(q4.a ? 'f1065.q4.a' : 'f1065.q4.aNot', {
              amount: money(q4.totalReceipts),
              limit: money(limit('receipts') ?? '250000'),
            })
          }}
        </li>
        <li data-condition="b">
          {{
            t(q4.b ? 'f1065.q4.b' : 'f1065.q4.bNot', {
              amount: money(q4.totalAssets),
              limit: money(limit('assets') ?? '1000000'),
            })
          }}
        </li>
        <li class="text-xs text-text-muted wrap-anywhere" lang="en">
          {{ q4.ask }}
        </li>
        <li class="text-xs text-text-muted wrap-anywhere" lang="en">
          {{ q4.note }}
        </li>
      </ul>
      <p
        v-if="f.schedules.M3 === 'required' || f.schedules.M3 === 'notRequired'"
        class="text-sm"
        data-test="form-1065-m3"
      >
        {{ t(`f1065.m3.${f.schedules.M3}`) }}
      </p>
    </section>

    <section class="space-y-2" data-test="form-1065-schedule-l">
      <h2 class="text-lg font-semibold">{{ t('f1120.scheduleLTitle') }}</h2>
      <Card as="div" class="p-3 sm:p-4">
        <ol class="divide-y divide-border-subtle" data-test="form-1065-l-lines">
          <li
            v-for="l in f.scheduleL.lines"
            :key="l.line"
            :data-line="l.line"
            class="py-2 space-y-1"
          >
            <p>
              <span class="form-1065-id font-semibold">{{ l.line }}</span
              >{{ ' ' }}<span lang="en">{{ l.label }}</span>
            </p>
            <p
              v-if="l.beginning === null || l.end === null"
              class="text-sm"
              data-test="listed"
            >
              <Badge variant="warning" size="compact">{{
                t('scheduleC.listed')
              }}</Badge>
            </p>
            <p v-else class="grid grid-cols-2 gap-x-4 text-sm tabular-nums">
              <span data-test="beginning"
                ><span class="block text-xs text-text-muted">{{
                  t('f1120.col.beginning')
                }}</span
                >{{ l.less ? less(l.beginning) : money(l.beginning) }}</span
              >
              <span data-test="end"
                ><span class="block text-xs text-text-muted">{{
                  t('f1120.col.end')
                }}</span
                >{{ l.less ? less(l.end) : money(l.end) }}</span
              >
            </p>
            <p
              v-if="l.note"
              class="text-xs text-text-muted wrap-anywhere"
              lang="en"
              data-test="note"
            >
              {{ l.note }}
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
      <p class="text-sm" data-test="form-1065-l-tie">
        <template v-if="f.scheduleL.tie.ties">{{ t('f1120.lTies') }}</template>
        <span v-else lang="en">{{ f.scheduleL.tie.note }}</span>
      </p>
    </section>

    <section class="space-y-2" data-test="form-1065-schedule-m1">
      <h2 class="text-lg font-semibold">{{ t('f1120.scheduleM1Title') }}</h2>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <tbody>
            <tr
              v-for="l in f.scheduleM1.lines"
              :key="l.line"
              :data-line="l.line"
              :class="{ 'font-semibold': l.kind === 'total' }"
            >
              <th scope="row" class="form-1065-id whitespace-nowrap">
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
                  v-if="l.kind === 'listed' || l.amount === null"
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
      <p class="text-sm font-semibold" data-test="form-1065-m1-tie">
        {{
          m1Miss
            ? t(`f1065.m1Miss.${m1Miss.way}`, { amount: money(m1Miss.amount) })
            : t('f1065.m1Ties')
        }}
      </p>
    </section>

    <section class="space-y-2" data-test="form-1065-schedule-m2">
      <h2 class="text-lg font-semibold">{{ t('f1065.m2Title') }}</h2>
      <Card as="div" class="overflow-x-auto">
        <table class="tbl tbl-statement">
          <tbody>
            <tr
              v-for="l in f.scheduleM2.lines"
              :key="l.line"
              :data-line="l.line"
            >
              <th scope="row" class="form-1065-id whitespace-nowrap">
                {{ l.line }}
              </th>
              <td>
                <span lang="en">{{ l.label }}</span>
                <span
                  v-if="l.note"
                  class="block text-xs text-text-muted wrap-anywhere"
                  lang="en"
                  data-test="note"
                  >{{ l.note }}</span
                >
              </td>
              <td class="num whitespace-nowrap">{{ money(l.amount) }}</td>
            </tr>
          </tbody>
        </table>
      </Card>
      <div
        v-if="f.scheduleM2.items.length"
        class="space-y-1"
        data-test="form-1065-m2-items"
      >
        <h3 class="font-semibold">{{ t('f1065.m2ItemsTitle') }}</h3>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li v-for="(i, n) in f.scheduleM2.items" :key="n" :data-line="i.line">
            <span class="wrap-anywhere">{{ m2ItemWords(i) }}</span>
            <span
              class="block text-xs text-text-muted wrap-anywhere"
              lang="en"
              >{{ i.note }}</span
            >
          </li>
        </ul>
      </div>
      <p class="text-sm font-semibold" data-test="form-1065-m2-tie">
        {{
          m2Miss
            ? t(`f1065.m2Miss.${m2Miss.way}`, { amount: money(m2Miss.amount) })
            : t('f1065.m2Ties')
        }}
      </p>
    </section>

    <section v-if="f.k1.length" class="space-y-2" data-test="form-1065-k1">
      <h2 class="text-lg font-semibold">{{ t('f1065.k1Title') }}</h2>
      <Card
        v-for="k in f.k1"
        :key="k.partner"
        as="div"
        class="p-3 sm:p-4 space-y-2"
        :data-partner="k.partner"
      >
        <h3 class="font-semibold wrap-anywhere">
          {{ k.partner }}
          <Badge
            v-if="!k.recorded"
            variant="warning"
            size="compact"
            data-test="not-recorded"
            >{{ t('f1065.k1.notRecorded') }}</Badge
          >
        </h3>
        <p class="text-sm text-text-muted" lang="en" data-test="item-g">
          {{ k.itemG }}
        </p>
        <div class="overflow-x-auto">
          <table class="w-full text-sm tabular-nums" data-test="item-j">
            <caption class="text-left font-semibold">
              {{
                t('f1065.k1.itemJ')
              }}
            </caption>
            <thead>
              <tr class="text-left">
                <th scope="col"></th>
                <th scope="col" class="text-right">
                  {{ t('f1120.col.beginning') }}
                </th>
                <th scope="col" class="text-right">
                  {{ t('f1120.col.end') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr data-row="profit">
                <th scope="row" class="text-left font-normal">
                  {{ t('partners.today.profit') }}
                </th>
                <td class="text-right">{{ pct(k.itemJ.profit.beginning) }}</td>
                <td class="text-right">{{ pct(k.itemJ.profit.end) }}</td>
              </tr>
              <tr data-row="loss">
                <th scope="row" class="text-left font-normal">
                  {{ t('partners.today.losses') }}
                </th>
                <td class="text-right">{{ pct(k.itemJ.loss.beginning) }}</td>
                <td class="text-right">{{ pct(k.itemJ.loss.end) }}</td>
              </tr>
              <tr data-row="capital">
                <th scope="row" class="text-left font-normal">
                  {{ t('f1065.k1.capital') }}
                </th>
                <td
                  v-for="side in (['beginning', 'end'] as const)"
                  :key="side"
                  class="text-right"
                  :data-side="side"
                >
                  <template v-if="k.itemJ.capital[side].percent !== null">{{
                    pct(k.itemJ.capital[side].percent!)
                  }}</template>
                  <span v-else data-test="unknown">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- ui r164 (verifier-2 r134 S4-1): each note says its column. -->
        <ul
          class="text-xs text-text-muted wrap-anywhere"
          data-test="item-j-notes"
        >
          <li
            v-for="side in (['beginning', 'end'] as const)"
            v-show="k.itemJ.capital[side].note"
            :key="side"
            :data-side="side"
          >
            {{ t(`f1120.col.${side}`) }} ·{{ ' '
            }}<span lang="en">{{ k.itemJ.capital[side].note }}</span>
          </li>
          <li lang="en">{{ k.itemJ.capital.note }}</li>
        </ul>
        <ul class="space-y-0.5 text-sm" data-test="boxes">
          <li v-for="b in k.boxes" :key="b.box" :data-box="b.box">
            <span class="font-semibold">{{
              t('f1120s.k1Box', { box: b.box })
            }}</span>
            · <span lang="en">{{ b.label }}</span> ·
            <Badge v-if="b.amount === null" variant="warning" size="compact">{{
              t('scheduleC.listed')
            }}</Badge>
            <span v-else class="tabular-nums">{{ money(b.amount) }}</span>
          </li>
        </ul>
        <p class="text-sm" data-test="box-14a">
          {{
            k.selfEmployment.amount === null
              ? t('f1065.k1.selfEmploymentListed')
              : t('f1065.k1.selfEmployment', {
                  amount: money(k.selfEmployment.amount),
                })
          }}
          <span class="block text-xs text-text-muted wrap-anywhere" lang="en">{{
            k.selfEmployment.note
          }}</span>
        </p>
        <div class="space-y-1" data-test="item-l">
          <h4 class="font-semibold text-sm">{{ t('f1065.k1.itemL') }}</h4>
          <dl class="f1065-item-l grid gap-x-4 text-sm tabular-nums">
            <template v-for="row in ITEM_L" :key="row">
              <dt :data-row="row">{{ t(itemLKey(row)) }}</dt>
              <dd class="text-right">{{ money(k.itemL[row]) }}</dd>
            </template>
          </dl>
          <p class="text-xs text-text-muted wrap-anywhere" lang="en">
            {{ k.itemL.basisNote }}
          </p>
          <p
            v-if="k.itemL.currentYearNote"
            class="text-xs text-text-muted wrap-anywhere"
            lang="en"
          >
            {{ k.itemL.currentYearNote }}
          </p>
        </div>
        <p class="text-sm wrap-anywhere" lang="en" data-test="partner-note">
          {{ k.note }}
        </p>
      </Card>
      <p
        class="text-xs text-text-muted wrap-anywhere"
        lang="en"
        data-test="form-1065-k1-note"
      >
        {{ f.k1Note }}
      </p>
    </section>

    <section class="space-y-1" data-test="form-1065-preparer">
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

    <p class="text-xs text-text-muted" data-test="form-1065-source">
      {{ t('scheduleC.source', { checked: f.source.checkedOn }) }}
      <span class="block wrap-anywhere">{{ f.source.form }}</span>
      <span class="block wrap-anywhere">{{ f.source.instructions }}</span>
      <span class="block wrap-anywhere">{{ f.source.k1Form }}</span>
      <span class="block wrap-anywhere">{{ f.source.k1Instructions }}</span>
    </p>
  </div>
</template>

<style>
.f1065-item-l {
  grid-template-columns: minmax(0, 1fr) auto;
}
/* The form's line numbers as printed (4a, not 4A). */
.form-1065-sheet th.form-1065-id {
  text-transform: none;
}
.form-1065-print-only {
  display: none;
}
/* Print: the browser's, the summary alone, headed by the preview sentence. */
@media print {
  body.form-1065-printing * {
    visibility: hidden;
  }
  body.form-1065-printing .form-1065-sheet,
  body.form-1065-printing .form-1065-sheet * {
    visibility: visible;
  }
  body.form-1065-printing .form-1065-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.form-1065-printing .form-1065-print-only {
    display: block;
  }
  body.form-1065-printing .form-1065-screen-only {
    display: none;
  }
  body.form-1065-printing .form-1065-sheet tr {
    break-inside: avoid;
  }
}
</style>
