<script setup lang="ts">
/**
 * issue 99 (task 99): one Schedule C summary as the view gives it (see
 * pages/ScheduleC.vue): Parts I, II and III by line, each line's printed
 * label (English, as on the form) with the session's words under it in
 * vi and pl, its amount and the accounts on it; 24b's halving; line 30
 * listed, never computed; the tie of line 31 to the year's P&L with each
 * difference; the accounts outside Schedule C and those on no line; the
 * owner's draws; what the preparer decides; the 1099s received. On paper
 * (the page's Print) the preview sentence heads it.
 *
 * issue 174 (task us6; Product/UX us6 ask 1): the 1099s received matched
 * to line 1 as a figures list (S4), refunds and fees shown apart; the
 * statement to attach when the 1099-NEC total is above line 1 (the 2026
 * instructions' Line 1 sentence, quoted, and a draft that wraps, S3-5,
 * with Copy under it saying whether it copied); the 1099-K note.
 */
import { computed, nextTick, ref } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import {
  headerRows,
  scheduleCByKey,
  scheduleCLineKey,
  type ScheduleC,
  type ScheduleCLine,
} from '../lib/scheduleC';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ sc: ScheduleC }>();

const money = (v: string | null) =>
  v === null ? '' : amt(v, props.sc.currency);
const PARTS = ['I', 'II', 'III'] as const;
/** issue 172: the header's answers in words, for print. */
const headerAnswers = computed(() =>
  props.sc.header ? headerRows(props.sc.header, props.sc.year, day) : []
);
const linesOf = (part: string) =>
  props.sc.lines.filter((l) => l.part === part);
/** Part III only when the company keeps stock or has a cost of goods sold. */
const showPartIII = computed(() =>
  linesOf('III').some((l) => l.amount !== null && Number(l.amount) !== 0)
);
/** The printed label's words in the session's language (en: none). */
const translated = (l: ScheduleCLine) =>
  session.lang === 'en' ? '' : t(scheduleCLineKey(l.line));
/** A line's own note in the session's words, when the page has them. */
function noteWords(l: ScheduleCLine) {
  if (l.line === '24b')
    return t('scheduleC.mealsLine', {
      total: money(props.sc.meals.total),
      percent: props.sc.meals.percent,
      deductible: money(props.sc.meals.deductible),
    });
  const key = `scheduleC.note.${l.line}`;
  const w = t(key);
  return w === key ? l.note ?? '' : w;
}
const DIFF_KEYS: Record<string, string> = {
  'meals-not-deductible': 'scheduleC.diff.meals',
  outside: 'scheduleC.diff.outside',
  unmapped: 'scheduleC.diff.unmapped',
};
const preparerKey = (item: string) => `scheduleC.preparer.${item}`;
/** v2 (Product/UX S2): accounts on no line: line 31 isn't final. */
const unplaced = computed(() => props.sc.tie.unplaced);
const cents = (v: string) => BigInt(Math.round(Number(v) * 100));
const fromCents = (c: bigint) => {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};
/**
 * issue 177 follow-up (task usu1): what leaving them out does to line 31,
 * in words: the total is signed as that effect (income left out lowers
 * it), which a bare "−500.00" never said.
 */
const unplacedWords = computed(() => {
  const u = unplaced.value;
  if (!u) return '';
  const c = cents(u.amount);
  return t(
    c === 0n
      ? 'scheduleC.unplaced'
      : c < 0n
      ? 'scheduleC.unplacedLower'
      : 'scheduleC.unplacedHigher',
    { n: u.accounts, amount: money(fromCents(c < 0n ? -c : c)) }
  );
});
/**
 * Product/UX v2 S2: scroll to the accounts on no line and focus them,
 * on the page (a "#" link leaves it: the app routes by the "#").
 */
function showUnplaced() {
  const el = document.getElementById('schedule-c-unmapped');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}
/** S4-5: which way line 31 differs from the P&L's net profit. */
const direction = computed(() => {
  const d = cents(props.sc.tie.line31) - cents(props.sc.tie.profitAndLoss);
  if (d === 0n) return '';
  return t(d > 0n ? 'scheduleC.above' : 'scheduleC.below', {
    amount: money(fromCents(d > 0n ? d : -d)),
  });
});
/** S3-2: how far the 1099s received are above line 1. */
const overBy = computed(() =>
  props.sc.received1099.overLine1
    ? money(
        fromCents(
          cents(props.sc.received1099.total) -
            cents(props.sc.received1099.line1)
        )
      )
    : ''
);
/** issue 174: the match, as figures (Product/UX us6 ask 1, S4). */
const figures = computed(() => {
  const r = props.sc.received1099;
  return [
    ['nec', r.totals.nec],
    ['k', r.totals.k],
    ['together', r.total],
    ['line1', r.match.line1],
    ['difference', r.match.difference],
    ['refunds', r.match.refunds.amount],
    ['fees', r.match.fees.amount],
  ] as const;
});
/** The quote and the draft stay English: a screen reader reads them so. */
const english = computed(() => (session.lang === 'en' ? undefined : 'en'));
/** S3-5: Copy says what happened; on a refusal the draft is selected. */
const copied = ref('');
async function copyDraft() {
  const text = props.sc.received1099.statement?.draft ?? '';
  try {
    await navigator.clipboard.writeText(text);
    copied.value = t('scheduleC.rcv.copied');
  } catch {
    copied.value = t('scheduleC.rcv.copyFailed');
    await nextTick();
    const el = document.getElementById('schedule-c-draft');
    const sel = window.getSelection();
    if (el && sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
}
</script>

<template>
  <div class="schedule-c-sheet space-y-4" data-test="schedule-c-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="schedule-c-form">
        {{ t('scheduleC.formYear', { year: sc.year }) }}
      </p>
      <p class="text-sm text-text-muted">
        {{
          t('scheduleC.period', {
            from: day(sc.fromDate),
            to: day(sc.toDate),
            currency: sc.currency,
          })
        }}
      </p>
      <p class="schedule-c-print-only text-sm">
        {{ t('scheduleC.preview') }}
      </p>
      <!-- issue 172 (Product/UX us2 ask 1 Q4): the header answers, in
           print only; on screen the card above shows them. -->
      <dl
        class="schedule-c-print-only schedule-c-header-answers text-sm"
        data-test="schedule-c-header-answers"
      >
        <template v-for="r in headerAnswers" :key="r.id">
          <dt>{{ t(r.label) }}</dt>
          <dd>
            <span class="block">{{ t(r.answer.key, r.answer.vars) }}</span>
            <span
              v-if="r.more"
              class="block"
              data-test="schedule-c-header-more"
              >{{ t(r.more.key, r.more.vars) }}</span
            >
          </dd>
        </template>
      </dl>
    </header>

    <template v-for="part in PARTS" :key="part">
      <section
        v-if="part !== 'III' || showPartIII"
        class="space-y-2"
        :data-part="part"
      >
        <h2 class="text-lg font-semibold">{{ t(`scheduleC.part.${part}`) }}</h2>
        <Card as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-statement"
            :data-test="`schedule-c-part-${part}`"
          >
            <thead>
              <tr>
                <th scope="col">{{ t('scheduleC.col.line') }}</th>
                <th scope="col">{{ t('scheduleC.col.label') }}</th>
                <th scope="col" class="num">{{ t('scheduleC.col.amount') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="l in linesOf(part)"
                :key="l.line"
                :data-line="l.line"
                :class="{ 'font-semibold': l.kind === 'total' }"
              >
                <th scope="row" class="schedule-c-id whitespace-nowrap">
                  {{ l.line }}
                </th>
                <td>
                  <span lang="en">{{ l.label }}</span>
                  <span
                    v-if="translated(l)"
                    class="block text-sm text-text-muted"
                    >{{ translated(l) }}</span
                  >
                  <span
                    v-if="noteWords(l)"
                    class="block text-xs text-text-muted"
                    data-test="note"
                    >{{ noteWords(l) }}</span
                  >
                  <span
                    v-if="l.line === '31' && unplaced"
                    class="block text-sm font-semibold text-status-warn-fg"
                    data-test="not-final"
                    ><button
                      type="button"
                      class="underline text-left"
                      @click="showUnplaced"
                    >
                      {{ t('scheduleC.notFinal', { n: unplaced.accounts }) }}
                    </button></span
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
                        a.from
                          ? t('scheduleC.by.group', { group: a.from })
                          : t(scheduleCByKey(a.by))
                      }}</span>
                    </li>
                  </ul>
                </td>
                <td class="num whitespace-nowrap" data-test="value">
                  <Badge
                    v-if="l.listed"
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
    </template>

    <section class="space-y-1" data-test="schedule-c-tie">
      <h2 class="text-lg font-semibold">{{ t('scheduleC.tieTitle') }}</h2>
      <p class="text-sm">
        {{
          t('scheduleC.tie', {
            pl: money(sc.tie.profitAndLoss),
            line31: money(sc.tie.line31),
          })
        }}
      </p>
      <p v-if="direction" class="text-sm" data-test="schedule-c-direction">
        {{ direction }}
      </p>
      <ul
        v-if="sc.tie.differences.length"
        class="list-disc space-y-1 pl-5 text-sm"
      >
        <li v-for="(d, i) in sc.tie.differences" :key="i" :data-kind="d.kind">
          {{
            t(DIFF_KEYS[d.kind] ?? 'scheduleC.diff.any', {
              account: d.account ?? '',
              amount: money(d.amount),
              percent: 100 - sc.meals.percent,
            })
          }}
          <span
            v-if="d.kind === 'outside'"
            class="block text-xs text-text-muted"
            >{{ d.why }}</span
          >
        </li>
      </ul>
      <p
        v-if="unplaced"
        class="text-sm font-semibold text-status-warn-fg"
        data-ties="unplaced"
        data-test="schedule-c-ties"
      >
        <button type="button" class="underline text-left" @click="showUnplaced">
          {{ unplacedWords }}
        </button>
      </p>
      <p
        v-else
        class="text-sm font-semibold"
        :data-ties="sc.tie.ties ? 'true' : 'false'"
        data-test="schedule-c-ties"
      >
        {{
          sc.tie.ties
            ? t('scheduleC.ties')
            : t('scheduleC.notTie', { amount: money(sc.tie.difference) })
        }}
      </p>
    </section>

    <section
      v-if="sc.unmapped.length"
      id="schedule-c-unmapped"
      tabindex="-1"
      class="space-y-1"
      data-test="schedule-c-unmapped"
    >
      <!-- issue 177: the self-employment tax section's link focuses this. -->
      <h2
        id="schedule-c-unmapped-title"
        class="text-lg font-semibold"
        tabindex="-1"
      >
        {{ t('scheduleC.unmappedTitle') }}
      </h2>
      <p class="text-sm">{{ t('scheduleC.unmappedWhy') }}</p>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="u in sc.unmapped" :key="u.account" :data-account="u.account">
          <span class="wrap-anywhere">{{ u.account }}</span> ·
          {{ money(u.amount) }}
        </li>
      </ul>
    </section>

    <section
      v-if="sc.outside.length"
      class="space-y-1"
      data-test="schedule-c-outside"
    >
      <h2 class="text-lg font-semibold">{{ t('scheduleC.outsideTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="o in sc.outside" :key="o.account" :data-account="o.account">
          <span class="wrap-anywhere">{{ o.account }}</span> ·
          {{ money(o.amount) }}
          <span class="block text-xs text-text-muted">{{ o.why }}</span>
        </li>
      </ul>
    </section>

    <section class="space-y-1" data-test="schedule-c-preparer">
      <h2 class="text-lg font-semibold">{{ t('scheduleC.preparerTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="p in sc.forThePreparer" :key="p.item" :data-item="p.item">
          <span class="font-semibold">{{ t(preparerKey(p.item)) }}</span>
          <template v-if="p.amount !== null">
            ·
            {{
              p.item === 'meals-80-percent'
                ? t('scheduleC.mealsBefore', { amount: money(p.amount) })
                : t('scheduleC.onLine', {
                    line: p.line,
                    amount: money(p.amount),
                  })
            }}</template
          >
          <span class="block text-xs text-text-muted">{{ p.note }}</span>
        </li>
      </ul>
    </section>

    <section
      v-if="sc.draws.length"
      class="space-y-1"
      data-test="schedule-c-draws"
    >
      <h2 class="text-lg font-semibold">{{ t('scheduleC.drawsTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="d in sc.draws" :key="d.account">
          <span class="wrap-anywhere">{{ d.account }}</span> ·
          {{ money(d.amount) }}
        </li>
      </ul>
      <p class="text-xs text-text-muted">{{ t('scheduleC.drawsWhy') }}</p>
    </section>

    <section
      v-if="sc.received1099.forms.length"
      class="space-y-2"
      data-test="schedule-c-1099"
    >
      <h2 class="text-lg font-semibold">
        {{ t('scheduleC.received1099Title') }}
      </h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li
          v-for="(f, i) in sc.received1099.forms"
          :key="i"
          :data-form="f.form"
        >
          <span class="whitespace-nowrap">{{ f.form }}</span> ·
          <span class="break-words">{{ f.payer }}</span> ·
          <span class="tnum">{{ money(f.amount) }}</span
          ><template v-if="f.note">
            — <span class="break-words">{{ f.note }}</span></template
          >
        </li>
      </ul>
      <dl class="sc-rcv-figures text-sm" data-test="schedule-c-1099-figures">
        <template v-for="[k, v] in figures" :key="k">
          <dt>{{ t(`scheduleC.rcv.fig.${k}`) }}</dt>
          <dd class="tnum" :data-test="`schedule-c-1099-${k}`">
            {{ money(v) }}
          </dd>
        </template>
      </dl>
      <p
        v-if="overBy"
        class="text-sm font-semibold text-status-warn-fg"
        data-test="over-line-1"
      >
        {{ t('scheduleC.overLine1', { amount: overBy }) }}
      </p>
      <p
        v-if="sc.received1099.k"
        class="text-sm"
        data-test="schedule-c-1099-k-note"
      >
        {{ t('scheduleC.rcv.kNote') }}
      </p>
      <div
        v-if="sc.received1099.statement"
        class="sc-rcv-statement space-y-2 rounded-md border border-border p-3"
        data-test="schedule-c-statement"
      >
        <h3 id="schedule-c-statement" class="font-semibold" tabindex="-1">
          {{ t('scheduleC.rcv.statementTitle') }}
        </h3>
        <p class="text-sm">{{ t('scheduleC.rcv.statementWhy') }}</p>
        <blockquote
          class="border-l-2 border-border pl-3 text-sm"
          :lang="english"
          data-test="schedule-c-statement-quote"
        >
          “{{ sc.received1099.statement.instruction }}”
        </blockquote>
        <p class="text-xs text-text-muted wrap-anywhere">
          {{ sc.received1099.statement.source }}
        </p>
        <p class="text-sm">{{ t('scheduleC.rcv.statementDraft') }}</p>
        <pre
          id="schedule-c-draft"
          class="sc-rcv-draft rounded-md bg-surface-subtle p-3 text-sm"
          :lang="english"
          data-test="schedule-c-draft"
          >{{ sc.received1099.statement.draft }}</pre
        >
        <div class="schedule-c-no-print flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            data-test="schedule-c-copy"
            @click="copyDraft"
            >{{ t('scheduleC.rcv.copy') }}</Button
          >
          <span role="status" class="text-sm" data-test="schedule-c-copied">{{
            copied
          }}</span>
        </div>
      </div>
      <p class="text-xs text-text-muted">
        {{ t('scheduleC.received1099Why') }}
      </p>
    </section>

    <p class="text-xs text-text-muted" data-test="schedule-c-source">
      {{ t('scheduleC.source', { checked: sc.source.checkedOn }) }}
      <span class="block wrap-anywhere">{{ sc.source.form }}</span>
      <span class="block wrap-anywhere">{{ sc.source.instructions }}</span>
    </p>
  </div>
</template>

<style>
/* The form's line numbers as printed (16a, not 16A). */
.schedule-c-sheet th.schedule-c-id {
  text-transform: none;
}
.schedule-c-print-only {
  display: none;
}
/* Print: the browser's, the summary alone, headed by the preview sentence. */
@media print {
  /* PUX us6 ask 2 S4-2: the statement is what gets attached: one page. */
  .sc-rcv-statement {
    break-inside: avoid;
  }
  body.schedule-c-printing * {
    visibility: hidden;
  }
  body.schedule-c-printing .schedule-c-sheet,
  body.schedule-c-printing .schedule-c-sheet * {
    visibility: visible;
  }
  body.schedule-c-printing .schedule-c-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.schedule-c-printing .schedule-c-print-only {
    display: block;
  }
  body.schedule-c-printing dl.schedule-c-header-answers {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0 1rem;
  }
  body.schedule-c-printing .schedule-c-sheet tr {
    break-inside: avoid;
  }
  /* issue 174: the statement prints without its Copy button. */
  body.schedule-c-printing .schedule-c-sheet .schedule-c-no-print {
    display: none;
  }
}
/* issue 174 (Product/UX us6 ask 1, S3-5): the draft wraps, on screen and
   on paper; S4: the match's figures, amounts right-aligned. */
.schedule-c-sheet pre.sc-rcv-draft {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-family: inherit;
}
.schedule-c-sheet dl.sc-rcv-figures {
  display: grid;
  grid-template-columns: minmax(0, max-content) max-content;
  gap: 0.125rem 1.5rem;
}
.schedule-c-sheet dl.sc-rcv-figures dd {
  text-align: right;
}
</style>
