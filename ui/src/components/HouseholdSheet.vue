<script setup lang="ts">
/**
 * issue 112 part 1 (task 112): a household business's page as the view
 * gives it (see pages/Household.vue): money in and out, the revenue for
 * the year against the 1-billion threshold with its status, the duty once
 * over it and Pacioli's 80 % rule, the tax status, and the revenue book
 * S1a-HKD (words in an amount cell, such as "rates not confirmed", stay
 * words). The page puts the PDF button in the `book-actions` slot.
 *
 * core2 r131b (Product/UX r131 S2-1): under S2b-HKD, the status's other
 * books (S2c, S2d, S2e-HKD), each linked to Accounting books on the part's
 * own days.
 *
 * v2 (Product/UX S2-1, S2-2): the book is the tax status's (`bookFor`):
 * S1a-HKD, S2a-HKD with its business-line groups, or (core2 r131) S2b-HKD
 * for taxable income; with no status, the revenue lines under a plain
 * heading and a line saying why. A status taking effect inside the period
 * is said. The owner's Change (to Settings, task set3) goes in the `tax-status-actions`
 * slot; `canSetStatus` says whether this sign-in may set it.
 *
 * task 112b: a period that spans a change of status shows each status's
 * own book for its own span (the view's `parts`), each with its ties and
 * its PDF (the `book-actions` slot gets the part). The year's revenue is
 * "to" a day no later than today; the 80 % line shows only under or near
 * the threshold, with some revenue; each book's owner sentence is in the
 * page's language, the layout's note under it.
 *
 * issue 134 (task hh2): the `tax-card` slot, between the tax status and
 * the books, holds the quarter's VAT and PIT (HouseholdTaxCard).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { amt, day, num, today } from '../lib/format';
import { bookAmount } from '../lib/accountingBooks';
import {
  barWidth,
  householdParts,
  localText,
  revenueDay,
  showNearRule,
  THRESHOLD_STATUS,
  wordsIn,
  type HouseholdPart,
  type HouseholdView,
} from '../lib/household';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';
import WholeText from './WholeText.vue';

const props = withDefaults(
  defineProps<{ h: HouseholdView; canSetStatus?: boolean }>(),
  { canSetStatus: false }
);

const currency = computed(() => props.h.book.currency);
const money = (v: string | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : amt(v, currency.value);
const cell = (v: string, amount: boolean) =>
  amount ? bookAmount(v, currency.value) : v;
/**
 * Task vn12 (the verifier, issue 188 v10): a fixed row's words for a reader of en
 * or pl, under the form's own, as Accounting books shows them; none in
 * Vietnamese.
 */
const rowWords = (p: HouseholdPart, kind: string, column: string) => {
  if (session.lang === 'vi' || kind === 'entry') return '';
  const text =
    p.read.columns.find((c) => c.key === 'description') ??
    p.read.columns.find((c) => !c.amount);
  if (column !== text?.key) return '';
  const key = `books.row.${kind}`;
  const w = t(key);
  return w === key ? '' : w;
};
const th = computed(() => props.h.threshold);
const status = computed(() =>
  th.value ? THRESHOLD_STATUS[th.value.status] : null
);
const parts = computed(() => householdParts(props.h));
const split = computed(() => parts.value.length > 1);
const entries = (p: HouseholdPart) =>
  p.read.sections.flatMap((s) => s.rows).filter((r) => r.kind === 'entry')
    .length;
/** "VN-S2a-HKD" → "S2a-HKD". */
// task hh7 (Product/UX hh6 S4-2, hh7 S3-1): a code ("S2b-HKD") and the date
// to register by never break at their hyphens. Task ga8 (Product/UX ga8
// ask 1 (a), ask 4 Q2): shown in WholeText, whose spans keep them whole;
// the ids in links stay as they are.
const bookCode = (p: HouseholdPart) => (p.book ?? '').replace(/^VN-/, '');
const untied = (p: HouseholdPart) => p.read.checks.filter((c) => !c.ties);
/** Each change of status inside the period: where a part after the first starts. */
const changes = computed(() => parts.value.slice(1));
/** The owner's sentence about a book, in the page's language ('' for none). */
const ownerNote = (p: HouseholdPart) => {
  if (!p.book) return '';
  const key = `household.bookNote.${p.book}`;
  const w = t(key);
  return w === key ? '' : w;
};
const revenueTo = computed(() =>
  th.value ? revenueDay(th.value.asOf, today()) : null
);
/**
 * Task ga9 (Product/UX ga9 answer 1 §6): from 480 px the book is a table,
 * unless this book's own rows need more than its frame (a long invoice
 * number, an amount in the tens of billions): then cards there too, never
 * a sideways scroll. Read as AccountingBookSheet reads its books: the card
 * class off for one synchronous read, back before a paint; again on a
 * resize or once the fonts arrive. Below 480 px the cards are CSS's.
 */
const tables = new Map<string, HTMLElement>();
const tooWide = ref<Record<string, boolean>>({});
function tableRef(key: string) {
  return (el: unknown) => {
    if (el) tables.set(key, el as HTMLElement);
    else tables.delete(key);
  };
}
function measure() {
  const wide: Record<string, boolean> = {};
  for (const [key, el] of tables) {
    const frame = el.parentElement?.clientWidth ?? 0;
    if (frame <= 0) continue;
    const on = el.classList.contains('hh-book-cards');
    if (on) el.classList.remove('hh-book-cards');
    const needed = el.scrollWidth;
    if (on) el.classList.add('hh-book-cards');
    wide[key] = needed > frame + 1;
  }
  if (JSON.stringify(wide) !== JSON.stringify(tooWide.value))
    tooWide.value = wide;
}
let observer: ResizeObserver | null = null;
function observe() {
  observer?.disconnect();
  if (typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(() => measure());
  for (const el of tables.values()) {
    if (el.parentElement) observer.observe(el.parentElement);
    observer.observe(el);
  }
}
onMounted(() => {
  measure();
  observe();
  if (typeof document !== 'undefined' && document.fonts?.ready)
    void document.fonts.ready.then(() => measure());
});
onBeforeUnmount(() => observer?.disconnect());
watch(
  () => [props.h, session.lang],
  () => {
    measure();
    observe();
  },
  { flush: 'post' }
);
const taxWords = computed(() => {
  const w = props.h.taxStatus.words;
  return w ? wordsIn(w, session.lang) : '';
});
</script>

<template>
  <div class="space-y-4" data-test="household-sheet">
    <div class="grid gap-4 sm:grid-cols-2" data-test="household-cash">
      <Card class="p-4 space-y-1">
        <h2 class="text-sm text-text-muted">{{ t('household.moneyIn') }}</h2>
        <p class="text-2xl font-semibold tabular-nums" data-test="household-in">
          {{ money(h.cash.in) }}
        </p>
      </Card>
      <Card class="p-4 space-y-1">
        <h2 class="text-sm text-text-muted">{{ t('household.moneyOut') }}</h2>
        <p
          class="text-2xl font-semibold tabular-nums"
          data-test="household-out"
        >
          {{ money(h.cash.out) }}
        </p>
      </Card>
      <p class="text-sm text-text-muted sm:col-span-2">
        {{ t('household.cashNote') }}
      </p>
    </div>

    <Card class="p-4 space-y-3" data-test="household-threshold">
      <h2 class="text-lg font-semibold">{{ t('household.threshold') }}</h2>
      <Alert
        v-if="h.thresholdRefusal"
        tone="info"
        data-test="household-threshold-refused"
        >{{ t('household.thresholdNoYear') }}</Alert
      >
      <template v-if="th && status">
        <p class="flex flex-wrap items-center gap-2">
          <span class="tabular-nums" data-test="household-revenue"
            ><WholeText
              :text="
                t(
                  revenueTo?.isToday
                    ? 'household.revenueToToday'
                    : 'household.revenueToDate',
                  {
                    year: th.year,
                    day: day(revenueTo?.day ?? th.asOf),
                    amount: money(th.revenueToDate),
                  }
                )
              "
          /></span>
          <Badge :variant="status.variant" data-test="household-status">{{
            t(status.key)
          }}</Badge>
        </p>
        <div
          class="h-3 w-full rounded bg-surface-subtle overflow-hidden"
          role="progressbar"
          :aria-valuenow="th.percentOfThreshold"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="t('household.threshold')"
        >
          <div
            class="h-full"
            :class="
              status.variant === 'success'
                ? 'bg-status-success-fg'
                : status.variant === 'warning'
                ? 'bg-status-warn-fg'
                : 'bg-status-danger-fg'
            "
            :style="{ width: `${barWidth(th.percentOfThreshold)}%` }"
          />
        </div>
        <p class="text-sm" data-test="household-limit">
          <WholeText
            :text="
              t('household.limit', {
                amount: money(th.threshold.amount),
                percent: num(th.percentOfThreshold),
                basis: wordsIn(th.threshold.basisWords, session.lang),
              })
            "
          />
        </p>
        <p v-if="th.crossedOn" class="text-sm" data-test="household-crossed-on">
          {{ t('household.crossedOn', { day: day(th.crossedOn) }) }}
        </p>
        <p v-if="th.status === 'overAllYear'" class="text-sm">
          {{
            t('household.priorYearOver', {
              year: th.priorYear.year,
              amount: money(th.priorYear.revenue),
            })
          }}
        </p>
        <!-- issue 140 (task hh6): the date to register by, once the year
          crosses; task hh7 (Product/UX hh6 S4-1): the alert's last sentence. -->
        <Alert v-if="th.duty.applies" tone="warn" data-test="household-duty"
          ><WholeText :text="wordsIn(th.duty.words, session.lang)" />{{ ' '
          }}<span
            v-if="th.duty.registration"
            class="font-medium"
            data-test="household-duty-register-by"
            ><WholeText
              :text="
                t('household.einvoiceRegisterBy', {
                  by: th.duty.registration.by,
                  quarter: wordsIn(
                    th.duty.registration.period.words,
                    session.lang
                  ),
                })
              " /></span
        ></Alert>
        <!-- Decree 254's triggers, whatever the revenue, from 1 July 2026. -->
        <p
          v-if="th.duty.otherTriggers"
          class="text-xs text-text-muted"
          data-test="household-duty-other"
        >
          <WholeText :text="wordsIn(th.duty.otherTriggers, session.lang)" />
        </p>
        <p
          v-if="showNearRule(th)"
          class="text-xs text-text-muted"
          data-test="household-rule"
        >
          <WholeText :text="wordsIn(th.rule, session.lang)" />
        </p>
      </template>
    </Card>

    <Card class="p-4 space-y-1" data-test="household-tax-status">
      <h2 class="text-lg font-semibold">{{ t('household.taxStatus') }}</h2>
      <p v-if="h.taxStatus.status">
        <WholeText :text="taxWords" />{{ ' '
        }}<span class="text-text-muted"
          ><WholeText
            :text="
              t('household.since', { day: day(h.taxStatus.effectiveFrom!) })
            "
        /></span>
      </p>
      <p v-else class="text-text-muted" data-test="household-tax-status-unset">
        {{
          t(
            canSetStatus
              ? 'household.taxStatusUnsetOwner'
              : 'household.taxStatusUnsetOther'
          )
        }}
      </p>
      <slot name="tax-status-actions" />
    </Card>

    <!-- issue 134 (Product/UX hh2 Q1): the tax card, between the status
         and the books. -->
    <slot name="tax-card" />

    <p
      v-for="c in changes"
      :key="c.from"
      class="text-sm"
      data-test="household-status-changed"
    >
      {{
        t('household.statusChanged', {
          day: day(c.from),
          status: c.status
            ? t(`household.taxStatusName.${c.status}`)
            : t('household.taxStatusNone'),
        })
      }}
    </p>
    <Card
      v-for="p in parts"
      :key="p.from"
      class="p-4 space-y-3"
      data-test="household-book"
      :data-from="p.from"
      :data-to="p.to"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="space-y-0.5">
          <h2 class="text-lg font-semibold" data-test="household-book-heading">
            <template v-if="p.book"
              >{{ localText(p.read.book.name) }} (<WholeText
                :text="bookCode(p)"
              />)</template
            ><template v-else>{{ t('household.revenueLines') }}</template>
          </h2>
          <p
            v-if="split"
            class="text-sm text-text-muted tabular-nums"
            data-test="household-part-span"
          >
            {{ t('household.partSpan', { from: day(p.from), to: day(p.to) }) }}
          </p>
        </div>
        <slot v-if="p.book" name="book-actions" :part="p" />
      </div>
      <Alert
        v-if="!p.status"
        tone="info"
        data-test="household-book-needs-status"
        ><WholeText
          :text="
            t(
              canSetStatus
                ? 'household.bookNeedsStatusOwner'
                : 'household.bookNeedsStatusOther'
            )
          "
      /></Alert>
      <Alert v-else-if="!p.book" tone="info" data-test="household-book-later">{{
        t('household.bookLater')
      }}</Alert>
      <slot name="book-alerts" :part="p" />
      <Alert
        v-for="c in untied(p)"
        :key="c.id"
        tone="error"
        data-test="household-untied"
        >{{ localText(c.label) }}: {{ c.differences.join('; ') }}</Alert
      >
      <!-- #71: a statement scrolls in its own frame, focusable and named.
        Task ga8 (Product/UX ga8 ask 4, Q3): a book with no entries in the
        period says so in the table's place: never an empty table. -->
      <div
        v-if="entries(p)"
        class="overflow-x-auto"
        role="region"
        tabindex="0"
        :aria-label="
          split
            ? `${localText(p.read.book.name)}, ${day(p.from)} – ${day(p.to)}`
            : localText(p.read.book.name)
        "
        data-test="household-book-frame"
      >
        <!-- Task ga9 (issue 169; Product/UX ga8 ask 5 S4-2, ga9 answer 1
          §6): below 480 px one card per row (the shared tbl-cards), each
          value named by its column, an empty one left out; from 480 px the
          table, numbers and dates kept whole by spans and the description
          never under 9 rem. The roles keep it a table for screen readers
          when the cards change its display; print keeps the table. -->
        <table
          :ref="tableRef(p.from)"
          class="w-full text-sm tbl-cards hh-book"
          :class="{ 'hh-book-cards': tooWide[p.from] }"
          role="table"
          data-test="household-book-table"
          :data-cards="tooWide[p.from] ? 'yes' : undefined"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th
                v-for="c in p.read.columns"
                :key="c.key"
                role="columnheader"
                scope="col"
                class="text-left px-1 py-2 sm:px-2"
                :class="{ 'text-right': c.amount }"
              >
                {{ localText(c.label) }} ({{ c.code }})
              </th>
            </tr>
          </thead>
          <tbody v-for="s in p.read.sections" :key="s.key" role="rowgroup">
            <tr v-if="s.heading" role="row" data-kind="heading">
              <th
                role="rowheader"
                scope="rowgroup"
                :colspan="p.read.columns.length"
                class="
                  hh-book-heading
                  text-left
                  px-1
                  py-2
                  sm:px-2
                  border-t border-border
                  font-semibold
                "
              >
                {{ s.heading }}
              </th>
            </tr>
            <tr
              v-for="(r, i) in s.rows"
              :key="i"
              role="row"
              :class="{ 'font-semibold': r.kind !== 'entry' }"
              :data-kind="r.kind"
            >
              <td
                v-for="c in p.read.columns"
                :key="c.key"
                role="cell"
                :data-label="`${localText(c.label)} (${c.code})`"
                class="px-1 py-2 sm:px-2 border-t border-border"
                :class="{
                  'text-right tabular-nums': c.amount,
                  'cell-none': !r.cells[c.key],
                  'hh-book-text': c.key === 'description',
                }"
              >
                <template v-if="c.amount || c.key === 'description'">{{
                  cell(r.cells[c.key] ?? '', c.amount)
                }}</template>
                <WholeText
                  v-else
                  :text="
                    /Date$/.test(c.key) && r.cells[c.key]
                      ? day(r.cells[c.key])
                      : r.cells[c.key] ?? ''
                  "
                />{{ ' '
                }}<span
                  v-if="r.cells[c.key] && rowWords(p, r.kind, c.key)"
                  class="
                    block
                    text-xs
                    font-normal
                    text-text-muted
                    wrap-anywhere
                  "
                  :lang="session.lang"
                  data-test="household-row-words"
                  >{{ rowWords(p, r.kind, c.key) }}</span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="text-text-muted" data-test="household-book-empty">
        {{ t('household.bookEmpty') }}
      </p>
      <p
        v-if="ownerNote(p)"
        class="text-sm text-text-muted"
        data-test="household-book-note"
      >
        <WholeText :text="ownerNote(p)" />
      </p>
      <!-- core2 r131b (Product/UX S2-1): the status's other books, each
        opened on this part's days (not the year's). -->
      <div
        v-if="p.otherBooks?.length"
        class="text-sm space-y-1"
        data-test="household-other-books"
      >
        <p>{{ t('household.otherBooks') }}</p>
        <ul class="list-disc pl-5 space-y-0.5">
          <li v-for="b in p.otherBooks" :key="b.id">
            <router-link
              class="link"
              :to="{
                name: 'accounting-books',
                query: { book: b.id, from: p.from, to: p.to },
              }"
              data-test="household-other-book"
              :data-book="b.id"
              ><span lang="vi">{{ localText(b.name) }}</span> (<WholeText
                :text="b.id.replace(/^VN-/, '')"
              />)</router-link
            >
          </li>
        </ul>
      </div>
      <details v-if="p.book" class="text-xs text-text-muted">
        <summary class="cursor-pointer">
          {{ t('household.technicalNote') }}
        </summary>
        <p class="mt-1" lang="en" data-test="household-book-status-note">
          <WholeText :text="p.read.book.statusNote ?? ''" />
        </p>
      </details>
    </Card>
  </div>
</template>

<style>
/* Task ga9 (Product/UX ga9 answer 1 §6): the household book from 480 px is
   a table whose description never shrinks under 9 rem (it wraps, a long
   word too), as AccountingBookSheet's .book-text; below 480 px it is
   cards (tbl-cards, styles.css), where a fixed row (a total, VAT, PIT)
   stays bold on its own tint and a section heading spans the card.
   Product/UX ga9 answer 3: in either card layout a whole value (a voucher
   number, a date) is an inline block no wider than its card: one that
   fits is drawn whole as before, and only one wider than the whole card
   wraps inside it (at its hyphen first), so the frame never scrolls
   sideways. The table and print keep every value whole. */
@media (min-width: 480px) {
  .hh-book .hh-book-text {
    min-width: 9rem;
    overflow-wrap: anywhere;
  }
}
/* A book too wide for its frame from 480 px: the cards of styles.css's
   tbl-cards, word for word, by this class (as AccountingBookSheet's
   book-cards).
   Screen only: on paper (wider than 479 px) the book stays the table,
   whatever the screen measured. */
@media screen {
  .hh-book-cards thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .hh-book-cards,
  .hh-book-cards tbody,
  .hh-book-cards tfoot,
  .hh-book-cards tr,
  .hh-book-cards td {
    display: block;
  }
  .hh-book-cards tr {
    border-bottom: 1px solid var(--color-border-subtle);
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
  }
  .hh-book.hh-book-cards td {
    border: 0;
    padding-top: 0.125rem;
    padding-bottom: 0.125rem;
    text-align: left;
    min-width: 0;
    max-width: none;
    overflow-wrap: anywhere;
  }
  .hh-book-cards td.cell-none {
    display: none;
  }
  .hh-book-cards td[data-label]::before {
    content: attr(data-label) ': ';
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.025em;
    color: var(--color-text-muted);
  }
  .hh-book-cards tr[data-kind='heading'],
  .hh-book-cards .hh-book-heading {
    display: block;
    overflow-wrap: anywhere;
  }
  .hh-book-cards
    tr[data-kind]:not([data-kind='entry']):not([data-kind='heading']) {
    background: var(--color-surface-subtle);
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }
  .hh-book-cards td .whitespace-nowrap {
    display: inline-block;
    max-width: 100%;
    vertical-align: top;
    white-space: normal;
    overflow-wrap: anywhere;
  }
}
@media (max-width: 479px) {
  .hh-book tr[data-kind='heading'],
  .hh-book .hh-book-heading {
    display: block;
    overflow-wrap: anywhere;
  }
  .hh-book tr[data-kind]:not([data-kind='entry']):not([data-kind='heading']) {
    background: var(--color-surface-subtle);
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }
  .hh-book td {
    overflow-wrap: anywhere;
  }
  .hh-book td .whitespace-nowrap {
    display: inline-block;
    max-width: 100%;
    vertical-align: top;
    white-space: normal;
    overflow-wrap: anywhere;
  }
}
</style>
