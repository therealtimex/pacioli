<script setup lang="ts">
/**
 * Task 108b (issue 108): one accounting book as `accounting-book` gives
 * it, in the book's own columns: the group row (Chứng từ, Số phát sinh …),
 * each column's Vietnamese words (always: an accountant reads them) with
 * the reader's language under them (en, pl), and the letters row (A, B,
 * 1 …). Then each section: its heading, the form's fixed rows (bold) and
 * the entries, each opening its document. The book's self-check: an alert
 * above the book when it doesn't tie, and a card after it saying each
 * check plainly. Presentational: the page reads the book.
 *
 * Nothing scrolls sideways (#77): a book wider than its panel (S09 has
 * sixteen columns; S12 ten, too many beside the sidebar) becomes one card
 * per row, each cell named by its column, the way the app's ledgers do
 * under a width. Measured, not a breakpoint: the books' widths differ.
 */
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { session, t } from '../lib/session';
import WholeText from './WholeText.vue';
import { amt, day } from '../lib/format';
import {
  bookAmount,
  checkKey,
  hasGroups,
  headerGroups,
  screenColumns,
  type ScreenColumn,
  localWords,
  microBookNotes,
  wordKey,
  type AccountingBook,
  type BookCheck,
  type BookCheckItem,
  type BookColumn,
  type BookLabel,
  type BookRow,
  type BookSection,
} from '../lib/accountingBooks';
import Alert from './ui/Alert.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ book: AccountingBook }>();

/** Issue 204 (Product/UX S2-1): a foreign amount and its đồng in one cell. */
const columns = computed<ScreenColumn[]>(() =>
  screenColumns(props.book.columns)
);
const grouped = computed(() => hasGroups(columns.value));
const groups = computed(() => headerGroups(columns.value));
const byKey = computed(
  () => new Map(columns.value.map((c) => [c.key, c] as const))
);
const failing = computed(() =>
  props.book.checks.filter((c) => !c.ties && !c.notice)
);
/**
 * Issue 204: checks that name rows to look at (no foreign amount; đồng left
 * at 0 in the currency): the book still ties to the ledger, so a warning,
 * not the error.
 */
const notices = computed(() =>
  props.book.checks.filter((c) => !c.ties && c.notice)
);

/**
 * The words under the Vietnamese, in the reader's language: none in
 * Vietnamese (said once), the page's own words when it has them, else the
 * server's English.
 */
function readerWords(label: BookLabel): string {
  if (session.lang === 'vi') return '';
  const key = wordKey(label.en);
  const w = key ? t(key) : '';
  return w && w !== key ? w : label.en;
}
const columnOf = (key: string) => byKey.value.get(key) as ScreenColumn;
/** A cell with nothing in it, its đồng line included. */
const empty = (c: ScreenColumn, r: BookRow) =>
  !r.cells[c.key] && !(c.pair && r.cells[c.pair.key]);
/** Task vn10: some row of the book has a foreign amount in its note. */
const hasForeign = computed(() =>
  props.book.sections.some((s) => s.rows.some((r) => r.foreign?.length))
);
/** A card's name for a cell: "Số phát sinh Nợ (Movements Debit)". */
function cellLabel(c: ScreenColumn) {
  const both = (words: (l: BookLabel) => string) =>
    c.pair && words(c.label) && words(c.pair.label)
      ? `${words(c.label)} / ${words(c.pair.label)}`
      : words(c.label);
  // Issue 204 follow-up (Product/UX S4): the group and the column apart.
  const local = [c.group ? localWords(c.group) : '', both(localWords)]
    .filter(Boolean)
    .join(' – ');
  const reader = [c.group ? readerWords(c.group) : '', both(readerWords)]
    .filter(Boolean)
    .join(' – ');
  return reader ? `${local} (${reader})` : local;
}

/** Cards when the table, as a table, is wider than its panel. */
const table = shallowRef<HTMLElement | null>(null);
const cards = ref(false);
/**
 * The table's width as a table, read without ever showing it as one
 * (verdict 108b v1 S2): the card class comes off the element for one
 * synchronous read and goes back before the browser can paint, so the
 * sheet on screen never flips to a table wider than its panel. Only then
 * is `cards` set, once. `book-fit` (cards by CSS in a content box under
 * 640 px, where no book fits) comes off for the read too, so the width
 * read is the table's there as well.
 */
const CARD_CLASSES = ['book-cards', 'book-fit'];
function measure() {
  const el = table.value;
  const w = el?.parentElement?.clientWidth ?? 0;
  if (!el || w <= 0) return;
  const on = CARD_CLASSES.filter((c) => el.classList.contains(c));
  for (const c of on) el.classList.remove(c);
  const needed = el.scrollWidth;
  for (const c of on) el.classList.add(c);
  cards.value = needed > w + 1;
}
let observer: ResizeObserver | null = null;
onMounted(() => {
  measure();
  const panel = table.value?.parentElement;
  if (typeof ResizeObserver !== 'undefined' && panel && table.value) {
    // A resize, or a font arriving (it draws wider than the fallback).
    observer = new ResizeObserver(() => measure());
    observer.observe(panel);
    observer.observe(table.value);
  }
  if (typeof document !== 'undefined' && document.fonts?.ready)
    void document.fonts.ready.then(() => measure());
});
onBeforeUnmount(() => observer?.disconnect());
// A new book or language: measured once its rows are drawn, before a paint.
watch(() => [props.book, session.lang], measure, { flush: 'post' });

/**
 * A cell: an amount grouped in the reader's way, else as the server says.
 * Issue 204: a foreign column in its section's currency; the rate as a
 * number in the reader's way.
 */
function cell(
  c: BookColumn & { amount?: boolean },
  v: string | undefined,
  s?: BookSection
) {
  if (!v) return '';
  if (c.key === 'exchangeRate' && /^\d+(\.\d+)?$/.test(v))
    return new Intl.NumberFormat(session.lang, {
      maximumFractionDigits: 6,
    }).format(Number(v));
  if (!c.amount) return v;
  return bookAmount(
    v,
    c.foreign && s?.currency ? s.currency : props.book.currency
  );
}
/**
 * Task vn10 (Product/UX S3-2, S3-3): the note's foreign amounts in the
 * reader's number format, each on one line; an entry's with its sign, since
 * it stands beside the balance.
 */
function noteText(r: BookRow) {
  if (!r.foreign?.length) return r.cells.note;
  return r.foreign
    .map(({ currency, amount }) => {
      const plus = r.kind === 'entry' && !amount.startsWith('-') ? '+' : '';
      return `${plus}${amt(amount, currency)}\u00a0${currency}`;
    })
    .join('; ');
}
const microNotes = computed(() => microBookNotes(props.book, session.lang));
/** The column a fixed row's words are in: the description, else the asset. */
const textKey = computed(() =>
  columns.value.some((c) => c.key === 'description')
    ? 'description'
    : 'assetName'
);
/** A fixed row's words for a reader of en or pl; none in Vietnamese. */
function rowWords(r: BookRow) {
  if (session.lang === 'vi') return '';
  const own = `books.row.${r.kind}.${r.tax ?? ''}`;
  if (r.tax && t(own) !== own) return t(own);
  const key = `books.row.${r.kind}`;
  const w = t(key);
  return w !== key ? w : '';
}
/**
 * Issue 204 follow-up (Product/UX S3-2): what a check names, in the
 * reader's words and number format; the server's English only for a
 * reason this page doesn't know.
 */
function itemWords(i: BookCheckItem) {
  const sectionCurrency =
    props.book.sections.find((s) => s.key === i.section)?.currency ??
    i.section.split('|').pop() ??
    '';
  if (i.reason === 'zeroForeign' || i.reason === 'zeroDong') {
    const foreign = i.reason === 'zeroDong';
    return t(`books.foreign.${i.reason}.${i.side ?? 'debit'}`, {
      amount: `${amt(i.amount ?? '0', i.currency)}\u00a0${i.currency ?? ''}`,
      zero: foreign
        ? `${amt('0', props.book.currency)}\u00a0${props.book.currency}`
        : `${amt('0', sectionCurrency)}\u00a0${sectionCurrency}`,
    });
  }
  const key = `books.foreign.missing.${i.reason}`;
  const w = t(key);
  const why = w === key ? i.reason : w;
  return i.inOpening ? `${why}; ${t('books.foreign.inOpening')}` : why;
}
/** The rows or sections a check names. */
const countOf = (c: BookCheck) => c.items?.length ?? c.differences.length;
/** Issue 204 follow-up (Product/UX S3-1 d): from the warning to its check. */
function goToCheck(id: string) {
  const el = document.getElementById(`book-check-${id}`);
  el?.scrollIntoView({ block: 'start' });
  el?.focus({ preventScroll: true });
}

function checkWords(c: BookCheck) {
  const key = checkKey(c.id);
  const w = t(key);
  if (w !== key) return w;
  return session.lang === 'vi' ? localWords(c.label) : c.label.en;
}
</script>

<template>
  <div class="space-y-4" data-test="book-sheet">
    <!-- A check that doesn't tie: said before the book. -->
    <Alert v-if="failing.length" tone="error" data-test="book-check-alert">
      <p class="font-semibold">{{ t('books.check.alertTitle') }}</p>
      <p class="mt-1">{{ t('books.check.why') }}</p>
      <ul class="mt-1 list-disc pl-5">
        <li v-for="c in failing" :key="c.id">{{ checkWords(c) }}</li>
      </ul>
    </Alert>

    <Alert
      v-if="notices.length && !failing.length"
      tone="warn"
      data-test="book-check-notice"
    >
      <p class="font-semibold">{{ t('books.check.noticeTitle') }}</p>
      <p class="mt-1">{{ t('books.check.noticeWhy') }}</p>
      <!-- Issue 204 follow-up (Product/UX S3-1 d): each check with its
           count, and a way to it: the checks card is below the book. -->
      <ul class="mt-1 list-disc pl-5">
        <li v-for="c in notices" :key="c.id" data-test="book-notice-item">
          <!-- A block: a button is drawn inline-block, and the bullet would
               sit by its last line when it wraps (390 px). -->
          <button
            type="button"
            class="link block text-left"
            :data-check="c.id"
            data-test="book-notice-go"
            @click="goToCheck(c.id)"
          >
            {{ checkWords(c) }}{{ ' '
            }}<span
              class="tnum whitespace-nowrap"
              data-test="book-notice-count"
              >{{ t('books.check.toLookAtCount', { count: countOf(c) }) }}</span
            >
          </button>
        </li>
      </ul>
    </Alert>

    <!-- ui r149 (issue 116): a Circular 58 book's own notes (a TT132
         year; kept for part of the period only). -->
    <Alert v-if="microNotes.length" tone="info" data-test="book-micro-notes">
      <p v-for="(n, i) in microNotes" :key="i" data-test="book-micro-note">
        {{ n }}
      </p>
    </Alert>

    <!-- An empty book: its line and checks, no empty table (Product/UX
         108b S4-2). -->
    <Card
      v-if="book.sections.length"
      tabindex="0"
      as="div"
      class="overflow-x-auto"
      :class="{ 'px-4': cards }"
      data-test="book-panel"
    >
      <table
        ref="table"
        class="tbl book-table book-fit"
        :class="{ 'book-cards': cards }"
        role="table"
        data-test="book-table"
        :data-cards="cards ? 'yes' : 'no'"
      >
        <thead role="rowgroup" data-test="book-head">
          <tr role="row">
            <template v-for="g in groups" :key="g.first">
              <th
                v-if="g.group"
                role="columnheader"
                scope="colgroup"
                :colspan="g.span"
                class="book-group"
              >
                <span class="th-wrap block" lang="vi">{{
                  localWords(g.group)
                }}</span>
                <span
                  v-if="readerWords(g.group)"
                  class="th-wrap block text-xs font-normal"
                  >{{ readerWords(g.group) }}</span
                >
              </th>
              <th
                v-else
                role="columnheader"
                scope="col"
                :rowspan="grouped ? 2 : 1"
                :class="{
                  num: columnOf(g.first).amount,
                  'book-foreign': hasForeign && g.first === 'note',
                }"
              >
                <span class="th-wrap block" lang="vi">{{
                  localWords(columnOf(g.first).label)
                }}</span>
                <span
                  v-if="readerWords(columnOf(g.first).label)"
                  class="th-wrap block text-xs font-normal"
                  >{{ readerWords(columnOf(g.first).label) }}</span
                >
              </th>
            </template>
          </tr>
          <tr v-if="grouped" role="row">
            <template v-for="c in columns" :key="c.key">
              <th
                v-if="c.group"
                role="columnheader"
                scope="col"
                :class="{ num: c.amount }"
              >
                <template
                  v-for="(l, k) in c.pair ? [c.label, c.pair.label] : [c.label]"
                  :key="k"
                >
                  <span
                    class="th-wrap block"
                    :class="{ 'text-text-muted': k === 1 }"
                    lang="vi"
                    >{{ localWords(l) }}</span
                  >
                  <span
                    v-if="readerWords(l)"
                    class="th-wrap block text-xs font-normal"
                    :class="{ 'text-text-muted': k === 1 }"
                    >{{ readerWords(l) }}</span
                  >
                </template>
              </th>
            </template>
          </tr>
          <tr role="row" class="book-letters" data-test="book-letters">
            <!-- A space between the letters: read as "A B C", not "ABC". -->
            <th
              v-for="(c, i) in columns"
              :key="c.key"
              role="columnheader"
              scope="col"
              class="text-center text-xs font-normal"
              data-test="book-letter"
            >
              {{ i ? ' ' : ''
              }}{{ c.pair ? `${c.code}/${c.pair.code}` : c.code }}
            </th>
          </tr>
        </thead>
        <tbody
          v-for="s in book.sections"
          :key="s.key"
          role="rowgroup"
          :data-section="s.key"
        >
          <tr v-if="s.heading" role="row" data-test="book-section">
            <th
              role="rowheader"
              scope="colgroup"
              :colspan="columns.length"
              class="book-section-heading"
              lang="vi"
            >
              {{ s.heading }}
            </th>
          </tr>
          <tr
            v-for="(r, i) in s.rows"
            :key="i"
            role="row"
            :class="{ 'font-semibold': r.kind !== 'entry' }"
            data-test="book-row"
            :data-kind="r.kind"
          >
            <td
              v-for="c in columns"
              :key="c.key"
              role="cell"
              :data-label="cellLabel(c)"
              :class="{
                'cell-none': empty(c, r),
                num: c.amount,
                'whitespace-nowrap':
                  c.key.endsWith('Date') || c.key === 'voucherNo' || c.amount,
                'book-foreign': hasForeign && c.key === 'note',
                'book-text': c.key === 'description' || c.key === 'assetName',
              }"
              :lang="c.key === 'description' ? 'vi' : undefined"
            >
              <router-link
                v-if="r.reference && c.key === 'voucherNo' && r.cells[c.key]"
                class="link id"
                :to="{
                  name: 'document',
                  params: {
                    schemaName: r.reference.referenceType,
                    name: r.reference.referenceName,
                  },
                }"
                data-test="book-doc"
                >{{ r.cells[c.key] }}</router-link
              >
              <template v-else-if="c.key === 'note'">{{
                noteText(r)
              }}</template>
              <!-- Issue 204: the foreign amount, its đồng under it, muted;
                   the đồng keeps its line when there is no foreign amount
                   (Product/UX S2-1). -->
              <template v-else-if="c.pair && !empty(c, r)"
                ><span class="block" data-test="book-pair-foreign">{{
                  cell(c, r.cells[c.key], s) || '\u00a0'
                }}</span
                >{{ ' '
                }}<span
                  class="block text-text-muted"
                  data-test="book-pair-dong"
                  >{{ cell(c.pair, r.cells[c.pair.key], s) || '\u00a0' }}</span
                ></template
              >
              <!-- Issue 204 follow-up (Product/UX S4): "SINV-1001" whole. -->
              <!-- Product/UX 204fu S4: dates too, on cards (white-space:
                   normal there): "2026-02-" over "01" would read as two. -->
              <WholeText
                v-else-if="c.key === 'description' || c.key.endsWith('Date')"
                :text="cell(c, r.cells[c.key], s)"
              />
              <template v-else>{{ cell(c, r.cells[c.key], s) }}</template>
              <!-- A fixed row's words in the reader's language, under the
                   form's (verifier 108b v2 S4: pl read English there). -->
              <span
                v-if="
                  r.kind !== 'entry' &&
                  c.key === textKey &&
                  r.cells[c.key] &&
                  rowWords(r)
                "
                class="block text-xs font-normal text-text-muted"
                :lang="session.lang"
                data-test="book-row-words"
                >{{ rowWords(r) }}</span
              >
            </td>
          </tr>
          <!-- Issue 263: older payments' write-offs went in and out of cash. -->
          <tr v-if="s.oldWriteOffs" role="row" data-test="book-old-write-offs">
            <td role="cell" :colspan="columns.length" class="text-sm">
              {{
                t('books.oldWriteOffs', {
                  amount: bookAmount(s.oldWriteOffs.amount, book.currency),
                })
              }}
            </td>
          </tr>
          <tr
            v-for="x in s.correctedTax ?? []"
            :key="x.kind"
            role="row"
            data-test="book-corrected-tax"
          >
            <td role="cell" :colspan="columns.length" class="text-sm">
              {{
                t(`books.correctedTax.${x.kind}`, {
                  amount: bookAmount(x.amount, book.currency),
                  date: day(x.updatedOn),
                })
              }}
              {{ t('books.correctedTax.keep') }}
            </td>
          </tr>
          <!-- Issue 272: payments closed for less, in the costs. -->
          <tr
            v-for="x in s.writeOffCosts ?? []"
            :key="x.kind"
            role="row"
            data-test="book-write-off-costs"
          >
            <td role="cell" :colspan="columns.length" class="text-sm">
              {{
                t(`books.writeOffCosts.${x.kind}`, {
                  amount: bookAmount(x.amount, book.currency),
                })
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>

    <!-- The book's own checks, each said plainly. -->
    <Card class="p-4 space-y-2" data-test="book-checks">
      <h2 class="font-semibold text-lg">{{ t('books.check.title') }}</h2>
      <ul class="space-y-2">
        <li
          v-for="c in book.checks"
          :key="c.id"
          :id="`book-check-${c.id}`"
          tabindex="-1"
          data-test="book-check"
          :data-ties="c.ties ? 'yes' : 'no'"
          class="text-sm scroll-mt-4"
        >
          <p>
            <span class="font-semibold">{{ checkWords(c) }}:</span>{{ ' '
            }}<span
              :class="
                c.ties
                  ? 'text-status-success-fg'
                  : c.notice
                  ? 'text-status-warn-fg'
                  : 'text-status-danger-fg'
              "
              >{{
                c.ties
                  ? t('books.check.ties')
                  : c.notice
                  ? t('books.check.toLookAt')
                  : t('books.check.differs')
              }}</span
            >
          </p>
          <!-- Issue 204 follow-up (Product/UX S3-1 a, b; S3-2): the rows
               named, each opening its entry, in the reader's words. -->
          <ul v-if="c.items?.length" class="list-disc pl-5">
            <li
              v-for="(i, k) in c.items"
              :key="k"
              class="break-words tnum"
              data-test="book-item"
              :data-reason="i.reason"
              :data-opening="i.inOpening ? 'yes' : undefined"
            >
              <template v-if="i.reference"
                ><router-link
                  class="link id"
                  :to="{
                    name: 'document',
                    params: {
                      schemaName: i.reference.referenceType,
                      name: i.reference.referenceName,
                    },
                  }"
                  data-test="book-item-doc"
                  >{{ i.reference.referenceName }}</router-link
                >{{ ' '
                }}<span class="whitespace-nowrap">{{ day(i.date) }}</span
                >{{ ' ' }}</template
              ><span lang="vi" data-test="book-item-heading">{{
                i.reference ? `(${i.heading}):` : `${i.heading}:`
              }}</span
              >{{ ' '
              }}<span data-test="book-item-words">{{ itemWords(i) }}</span>
            </li>
          </ul>
          <ul v-else-if="c.differences.length" class="list-disc pl-5">
            <li
              v-for="(d, k) in c.differences"
              :key="k"
              class="break-words tnum"
              data-test="book-difference"
            >
              {{ d }}
            </li>
          </ul>
        </li>
      </ul>
    </Card>
  </div>
</template>

<style>
.book-table th {
  vertical-align: bottom;
}
/* Product/UX S3-1 (task 108b): a book is a table where one fits (S12 at
   1280 beside the sidebar). Its headings are the form's own words, in
   their own case, not spaced capitals, and the cells are a little closer:
   the form's columns are many and narrow. */
.tbl.book-table th {
  text-transform: none;
  letter-spacing: normal;
}
.tbl.book-table th,
.tbl.book-table td {
  padding-left: 0.25rem;
  padding-right: 0.25rem;
}
.book-table .book-group {
  text-align: center;
}
.book-table .book-letters th {
  vertical-align: top;
}
.book-table .book-section-heading {
  text-align: left;
  background: var(--color-surface-subtle);
}
.book-table .book-text {
  min-width: 9rem;
  overflow-wrap: anywhere;
}
/* Task vn10 (Product/UX S4-1): a foreign amount apart from the balance. */
@container content (min-width: 640px) {
  .tbl.book-table:not(.book-cards) .book-foreign {
    padding-left: 1rem;
  }
}
/* A book wider than its panel: one card per row (the app's card rules,
   styles.css, as a class the sheet sets when it measures the table too
   wide, not at a width). */
.book-cards thead {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.book-cards,
.book-cards tbody,
.book-cards tr,
.book-cards th,
.book-cards td {
  display: block;
}
.book-cards tr {
  border-bottom: 1px solid var(--color-border-subtle);
  padding: 0.5rem 0;
}
.book-cards td {
  border: 0;
  padding: 0.125rem 0;
  text-align: left;
  min-width: 0;
  max-width: none;
  white-space: normal;
  overflow-wrap: anywhere;
}
.book-cards td.cell-none {
  display: none;
}
.book-cards td[data-label]::before {
  content: attr(data-label) ': ';
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-text-muted);
}
.book-cards .book-section-heading {
  padding: 0.5rem;
  overflow-wrap: anywhere;
}
/* Verdict 108b v1 S2: in a content box under 640 px no book fits as a
   table (the narrowest, S03b, needs about 730 px), so it is cards by CSS
   there, at once on a resize, before the sheet can measure: the rules
   above, word for word, for `book-fit` (a UI test checks). */
@container content (max-width: 639px) {
  .book-fit thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .book-fit,
  .book-fit tbody,
  .book-fit tr,
  .book-fit th,
  .book-fit td {
    display: block;
  }
  .book-fit tr {
    border-bottom: 1px solid var(--color-border-subtle);
    padding: 0.5rem 0;
  }
  .book-fit td {
    border: 0;
    padding: 0.125rem 0;
    text-align: left;
    min-width: 0;
    max-width: none;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .book-fit td.cell-none {
    display: none;
  }
  .book-fit td[data-label]::before {
    content: attr(data-label) ': ';
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-text-muted);
  }
  .book-fit .book-section-heading {
    padding: 0.5rem;
    overflow-wrap: anywhere;
  }
}
</style>
