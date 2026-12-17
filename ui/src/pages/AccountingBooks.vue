<script setup lang="ts">
/**
 * Task 108b (issue 108, core2 r122): the accounting books (sổ kế toán) of
 * Circular 133, as the views give them. With no book chosen, the list
 * (`accounting-books`): each book by its code and names, with a line
 * saying what it is. With one (`?book=`), the book for a period, narrowed
 * to an account (and a party) where the book has one, in its own columns
 * and letters, with its self-check (AccountingBookSheet). CSV for
 * everyone; Save as PDF for the owner and an approver (the server refuses
 * a viewer the PDF, so a viewer isn't offered it). A read-only preview.
 *
 * Task 112b (the lead's decisions, 12-09): a type that keeps TT133's
 * chart hidden (a household business, a micro-enterprise) keeps its own
 * circular's books. Circular 133's DNN books don't apply to it, so they
 * aren't listed for it; asked for by address, the page says so in words.
 *
 * core2 r131b (Product/UX r131 S2-1, S2-2): the company's own books first,
 * the others folded under one line (a household's: the HKD books no tax
 * status of the year keeps); a household status book opens on its
 * status's days when the address has no period; a Circular 99 company is
 * told of Circular 99's books.
 *
 * Task ga3 (G3 area 3, issue 146): the Report template. The figures and
 * the layouts (AccountingBookSheet, AccountingBookList) are untouched.
 * - PageHeader: the title, the intro as before in its intro; back to
 *   Reports, or with a book chosen to All books; with a book, Download CSV
 *   and Save as PDF in its actions (same rules as before).
 * - The book choice is the page's own row; StatementBar with the period
 *   only (Product/UX ga3 ask 1, S2-1: it stays open on a phone); the
 *   narrowing form its own row.
 * - StateBlock for the list's read and the book's; a failure in words.
 * - Notices at their level: the preview stays an attention (S3-3); an
 *   unknown book an attention; muted lines and the info boxes notes; a
 *   PDF that didn't save a stop.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { hiddenChartTypeOf, typeWords } from '../lib/organizationType';
import { earlierTypeIn, typesFor } from '../lib/typeHistory';
import {
  accountOutside,
  bookAccounts,
  bookCode,
  bookFieldRefusal,
  bookParams,
  bookKeptNote,
  bookNotKeptLines,
  microBooksLines,
  microNeedsGroup,
  narrowing,
  ownAndOtherBooks,
  readerBookName,
  sectionAccounts,
  sectionParties,
  type AccountingBook,
  type BookSummary,
  type MicroBooksToday,
} from '../lib/accountingBooks';
import { csvFileName } from '../lib/statements';
import { api, handleError, token } from '../lib/useApi';
import { downloadBytes } from '../lib/download';
import { useLoad } from '../lib/useLoad';
import { steady, usePeriod } from '../lib/period';
import { defaultPeriod, periodFrom } from '../lib/views';
import { day, today } from '../lib/format';
import {
  hasGroupDays,
  type MicroSize,
  type MicroUntaken,
} from '../lib/microOwner';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import CsvButton from '../components/CsvButton.vue';
import AccountingBookList from '../components/AccountingBookList.vue';
import MicroSizeNotice from '../components/MicroSizeNotice.vue';
import MicroUntakenCard from '../components/MicroUntakenCard.vue';
import AccountingBookSheet from '../components/AccountingBookSheet.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();
/**
 * The list's period (ui r149): the address's, else the fiscal year; the
 * list is read on its last day. A book opened reads `period` below: the
 * same, except a household status book opened without one (core2 r131b).
 */
const listPeriod = usePeriod();

/**
 * tools r144: the list, and a micro-enterprise's books (`micro`). ui r149
 * (112b follow-up 8): on the period's last day (asOf), with the type in
 * force then, read again when the period's end moves.
 */
const microToday = ref<MicroBooksToday | null>(null);
const listType = ref<string | null | undefined>(undefined);
const list = useLoad(async () => {
  const out = (
    await api.view<{
      accountingBooks: {
        count: number;
        books: BookSummary[];
        micro?: MicroBooksToday;
        organizationType?: string | null;
      };
    }>(token(), 'accounting-books', { asOf: listPeriod.value.to })
  ).accountingBooks;
  microToday.value = out.micro ?? null;
  listType.value =
    out.organizationType === undefined ? undefined : out.organizationType;
  return out.books;
});
/** The type in force on the period's last day, else today's (ui r149). */
const dayType = computed(() =>
  listType.value !== undefined
    ? listType.value
    : session.companyView?.organizationType
);
const hidden = computed(() => hiddenChartTypeOf(dayType.value));
/**
 * ui r151 (Product/UX S4, from r149): a household business that was a
 * type with Circular 133's books earlier in the period: one line saying
 * until when, with a link that reads a period ending that day (those
 * books), as Statutory forms has.
 */
const earlierType = computed(() => {
  if (hidden.value !== 'household') return null;
  const p = listPeriod.value;
  const s = earlierTypeIn(typesFor(session.company?.id), p, 'dnnBooks');
  if (!s) return null;
  return { to: s.to, from: p.from, type: typeWords(s.organizationType, t) };
});
/** After that link, focus goes to the first book once the list is read. */
let earlierFollowed = false;
watch(
  () => list.data.value,
  (data) => {
    // ui r151b (verifier-2 r111 S3-1): a read first sets the data to null;
    // keep the flag until the list is there to focus.
    if (!earlierFollowed || !data) return;
    earlierFollowed = false;
    void nextTick(() =>
      (
        document.querySelector('[data-test=book-open]') as HTMLElement | null
      )?.focus()
    );
  }
);
/** Statutory forms for this period (ui r151: not a bare link). */
const periodQuery = computed(() => ({
  from: listPeriod.value.from,
  to: listPeriod.value.to,
}));
/** core2 r131b (Product/UX S2-2): a Circular 99 company's own words. */
const tt99 = computed(() => dayType.value === 'tt99');
const all = computed(() => list.data.value ?? []);
/**
 * The company's own books, then the others (folded on the list): for a
 * hidden-chart type only those that apply (core2 r131b).
 */
const split = computed(() => ownAndOtherBooks(all.value, hidden.value));
const books = computed(() => [...split.value.own, ...split.value.others]);
/**
 * ui r153 (bookkeeper, v0.4.10): the Book choice lists the books in force,
 * not the other circulars' (they could never be chosen): the company's
 * own, then a household's books that apply but no status of its keeps
 * this year, under their heading.
 */
const choiceOthers = computed(() =>
  split.value.others.filter((b) => b.applies)
);
/** Such a company's address naming a book that isn't its own (a DNN book). */
const notOwn = computed<BookSummary | null>(() => {
  if (!hidden.value) return null;
  const id = String(route.query.book ?? '');
  return all.value.find((b) => b.id === id && !b.applies) ?? null;
});
/** A book in the Book choice: its code, local name, the reader's name, a kept note. */
function choiceWords(b: BookSummary): string {
  const reader = readerBookName(b, session.lang, t);
  const kept = bookKeptNote(b, microToday.value, t);
  return `${bookCode(b.id)} · ${b.name.local}${reader ? ` (${reader})` : ''}${
    kept ? ` (${kept})` : ''
  }`;
}
/** The book in the address, when the list has it and it applies. */
const chosen = computed<BookSummary | null>(() => {
  const id = String(route.query.book ?? '');
  return books.value.find((b) => b.id === id && b.applies) ?? null;
});
/**
 * The period: the address's; without one, a household status book's own
 * days (core2 r131b, Product/UX S2-1: its status's, in the year), else
 * the fiscal year.
 */
const period = steady(() =>
  periodFrom(
    route.query,
    chosen.value?.days ?? defaultPeriod(session.companyView, today())
  )
);
/** core2 r131c: the period is a household status book's own days. */
const onStatusDays = computed(
  () =>
    !!chosen.value?.days &&
    period.value.from === chosen.value.days.from &&
    period.value.to === chosen.value.days.to
);
/**
 * core2 r132b (Product/UX r132 S3-2, verifier-2 r132 S4-1): a period that
 * never touches the status's days: every day it shows is another status's.
 */
const outsideStatusDays = computed(
  () =>
    !!chosen.value?.days &&
    (period.value.to < chosen.value.days.from ||
      period.value.from > chosen.value.days.to)
);
/**
 * core2 r132b (Product/UX r132 S4-1): after "Open it on those days", focus
 * goes to the line that replaces the link, once. core2 r133 (Product/UX
 * r132b S4), as ui r151b: the flag set by the link waits for the list. A
 * period whose end changes rereads the list: the route makes the period the
 * status's days while the old list still shows, then the reread sets the
 * data to null and the line goes until it answers. So the flag stays until
 * the line is there to focus, and goes if the list is back on other days.
 */
let statusDaysFollowed = false;
watch(
  () => [list.data.value, onStatusDays.value] as const,
  ([data, on]) => {
    if (!statusDaysFollowed || !data) return;
    if (!on) {
      statusDaysFollowed = false;
      return;
    }
    void nextTick(() => {
      const line = document.getElementById('book-status-days');
      if (!statusDaysFollowed || !line) return;
      statusDaysFollowed = false;
      line.focus();
    });
  }
);
const narrow = computed(() => narrowing(chosen.value?.reads));
/** The narrowing in the address, only where the book has it. */
const q = (k: string) => {
  const v = route.query[k];
  return typeof v === 'string' ? v.trim() : '';
};
const account = computed(() => (narrow.value.account ? q('account') : ''));
const party = computed(() => (narrow.value.party ? q('party') : ''));

const params = () =>
  bookParams({
    book: chosen.value!.id,
    from: period.value.from,
    to: period.value.to,
    account: account.value,
    party: party.value,
  });
/** The accounts the chosen book keeps (S12: 131 and 331), or none. */
const accountList = computed(() => bookAccounts(chosen.value?.reads));
/**
 * Product/UX 108b S3-4: an account the book doesn't keep (511 on S12) is
 * said at its field, and not read (the server would give an empty book
 * that "ties").
 */
const outside = computed(() =>
  accountOutside(account.value, accountList.value)
);
/** "131 and 331", in the reader's language (Intl.ListFormat where there is one). */
type ListFormat = new (
  lang: string,
  opts: { type: 'conjunction' }
) => { format(xs: readonly string[]): string };
const listWords = (xs: readonly string[]) => {
  const LF = (Intl as unknown as { ListFormat?: ListFormat }).ListFormat;
  return LF
    ? new LF(session.lang, { type: 'conjunction' }).format(xs)
    : xs.join(', ');
};
/** Product/UX 108b S3-2: the server's refusal of the narrowing, in words. */
const refused = ref<{ account?: string; party?: string }>({});
const problems = computed(() => ({
  account: outside.value
    ? t('books.problem.accountOnly', {
        book: bookCode(chosen.value?.id ?? ''),
        accounts: listWords(accountList.value),
      })
    : refused.value.account,
  party: refused.value.party,
}));
const hasProblem = computed(
  () => !!(problems.value.account || problems.value.party)
);

/**
 * tools r147c (Product/UX S2 on r147b): a micro book no group keeping it is
 * in force for over the period, in words (the server's BOOK_NOT_KEPT).
 */
const notKept = ref<string[] | null>(null);
/** The last book read, kept on screen under a refusal at a field. */
let lastBook: AccountingBook | null = null;
/**
 * Product/UX r149 S3: a Circular 58 book over days in a fiscal year still
 * on Circular 132 isn't printed (the server refuses it,
 * TT132_YEAR_NOT_PRINTED; its note above says so): no Save as PDF, rather
 * than a refusal after the click. CSV stays.
 */
const tt132Book = computed(
  () => !!book.data.value?.micro?.spans.some((x) => x.regime === 'TT132')
);
const book = useLoad(async () => {
  notKept.value = null;
  if (!chosen.value) return null;
  const same = lastBook?.book.id === chosen.value.id ? lastBook : null;
  if (outside.value) return same;
  try {
    const b = (
      await api.view<{ accountingBook: AccountingBook }>(
        token(),
        'accounting-book',
        params()
      )
    ).accountingBook;
    lastBook = b;
    refused.value = {};
    return b;
  } catch (err) {
    const words = bookNotKeptLines(
      err,
      microToday.value,
      period.value,
      t,
      session.lang
    );
    if (words) {
      notKept.value = words;
      return null;
    }
    const at = bookFieldRefusal(err);
    if (!at) throw err;
    refused.value = {
      [at.field]:
        at.field === 'party'
          ? t('books.problem.party', { party: party.value })
          : t(
              at.kind === 'matches'
                ? 'books.problem.accountMatches'
                : 'books.problem.account',
              { account: account.value }
            ),
    };
    return same;
  }
});
/** The choices offered: what the book keeps, and what its sections show. */
const accountChoices = computed(() => [
  ...new Set([...accountList.value, ...sectionAccounts(book.data.value)]),
]);
const partyChoices = ref<string[]>([]);
watch(
  () => book.data.value,
  (b) => {
    if (!b || !narrow.value.party) return;
    partyChoices.value = [
      ...new Set([...partyChoices.value, ...sectionParties(b)]),
    ];
  }
);
async function csv() {
  return (
    await api.view<{ accountingBook: AccountingBook & { csv?: string } }>(
      token(),
      'accounting-book',
      { ...params(), format: 'csv' }
    )
  ).accountingBook.csv;
}

/**
 * The layout note in the reader's language (Product/UX 108b S3-3): the
 * page's own words for a book it knows, else the server's note.
 */
function layoutNote(b: AccountingBook['book']) {
  const key = `books.layout.${b.id}`;
  const w = t(key);
  return w !== key ? w : b.statusNote;
}

/** The PDF is an approver's (the owner or a named approver), not a viewer's. */
const canPdf = computed(() => session.role === 'approver');
const pdfBusy = ref(false);
const pdfError = ref('');
/**
 * tools r144b (Product/UX S4): one name for the book's CSV and PDF, the
 * book's whole id as the server's PDF has it:
 * "VN-S03a-DNN_2026-01-01_2026-12-31.csv" and the same with ".pdf".
 * ui r147 (Product/UX 108b S4-4): a narrowed book's name carries its
 * narrowing after the id ("VN-S12-DNN_131_<party>_…"), so two narrowings
 * don't share a file name.
 */
function bookFileName(ext: 'csv' | 'pdf'): string {
  if (!chosen.value) return `book.${ext}`;
  return csvFileName(
    chosen.value.id,
    account.value,
    party.value,
    period.value.from,
    period.value.to
  ).replace(/\.csv$/, `.${ext}`);
}
async function savePdf() {
  if (!chosen.value) return;
  pdfBusy.value = true;
  pdfError.value = '';
  try {
    const p = await api.bookPdf(token(), params());
    // tools r144b (Product/UX S4): the CSV's name, with .pdf.
    downloadBytes(p.bytes, bookFileName('pdf'));
  } catch (err) {
    // ui r149 (issue 116, 116-6): a Circular 58 book over a Circular 132
    // year is read, not printed: said in words, not the server's code.
    const d = (err as { details?: { reason?: unknown } } | null)?.details;
    pdfError.value =
      d?.reason === 'TT132_YEAR_NOT_PRINTED'
        ? t('books.micro.tt132NotPrinted')
        : handleError(err);
  } finally {
    pdfBusy.value = false;
  }
}

/** Another book: its period kept, the narrowing dropped. */
function setBook(id: string) {
  const rest = { ...route.query };
  delete rest.account;
  delete rest.party;
  void router.replace({ query: { ...rest, book: id } });
}
/** The address's query a book in the list keeps: the period only. */
const keep = computed(() => {
  const out: Record<string, string> = {};
  for (const k of ['from', 'to'])
    if (typeof route.query[k] === 'string')
      out[k] = route.query[k] as string;
  return out;
});

/** The narrowing being typed; applied to the address on "Show". */
const accountInput = ref('');
const partyInput = ref('');
watch(
  [account, party],
  ([a, p]) => {
    accountInput.value = a;
    partyInput.value = p;
  },
  { immediate: true }
);
function applyNarrowing() {
  const next: Record<string, unknown> = { ...route.query };
  const a = accountInput.value.trim();
  const p = partyInput.value.trim();
  if (a) next.account = a;
  else delete next.account;
  if (p && narrow.value.party) next.party = p;
  else delete next.party;
  // The same narrowing again (a refused one, say): read it again, the book
  // kept meanwhile, rather than clear what was said without a read.
  const same =
    (next.account ?? '') === (route.query.account ?? '') &&
    (next.party ?? '') === (route.query.party ?? '');
  if (same) return void book.load({ keep: true });
  void router.replace({ query: next as typeof route.query });
}

/**
 * One read on open (ui r143's way): the list on mount; the book when the
 * list has chosen it, and again only when the book, its dates or its
 * narrowing change (by value).
 */
onMounted(() => void list.load());
/**
 * issue 116 (task vn12): under the list, what the books leave out over the
 * period, and the size warning above it; an approver's reads (a viewer's
 * are refused). Read after the list, on their own: they take longer.
 */
const ownerMicro = computed(
  () =>
    hidden.value === 'micro' &&
    session.role === 'approver' &&
    !!list.data.value &&
    !route.query.book
);
const readUntaken = async (offset?: number) =>
  (
    await api.view<{ microUntaken: MicroUntaken }>(token(), 'micro-untaken', {
      from: listPeriod.value.from,
      to: listPeriod.value.to,
      ...(offset ? { offset: String(offset) } : {}),
    })
  ).microUntaken;
const untaken = useLoad(() => readUntaken());
const size = useLoad(
  async () =>
    (await api.view<{ microSize: MicroSize | null }>(token(), 'micro-size'))
      .microSize
);
/**
 * Product/UX S3-1: the size is said above the books, so the list waits for
 * it and nothing jumps; not for long, and not for a failed read. Later than
 * that, it goes under the books.
 */
const SIZE_WAIT_MS = 1500;
const sizeState = ref<'unread' | 'reading' | 'late' | 'above' | 'below'>(
  'unread'
);
let sizeTimer: ReturnType<typeof setTimeout> | undefined;
async function readSize() {
  if (sizeState.value !== 'unread') return;
  sizeState.value = 'reading';
  let late = false;
  sizeTimer = setTimeout(() => {
    late = true;
    sizeState.value = 'late';
  }, SIZE_WAIT_MS);
  await size.load();
  clearTimeout(sizeTimer);
  sizeState.value = late ? 'below' : 'above';
}
onBeforeUnmount(() => clearTimeout(sizeTimer));
const sizePending = computed(
  () =>
    ownerMicro.value &&
    (sizeState.value === 'unread' || sizeState.value === 'reading')
);
const untakenBlock = computed(() =>
  reportState({ data: untaken.data.value, error: untaken.error.value })
);
const moreBusy = ref(false);
const moreError = ref('');
async function moreUntaken() {
  const had = untaken.data.value;
  if (!had || had.nextOffset === null) return;
  moreBusy.value = true;
  moreError.value = '';
  try {
    const next = await readUntaken(had.nextOffset);
    // Another period read meanwhile: these rows are not its.
    if (untaken.data.value === had)
      untaken.data.value = {
        ...next,
        entries: [...had.entries, ...next.entries],
      };
    // The last page takes the button away: on to the first new entry.
    if (next.nextOffset === null && next.entries.length)
      await focusAfter(
        `[data-test=micro-untaken-entry]:nth-child(${
          had.entries.length + 1
        }) a`
      );
  } catch (err) {
    moreError.value = handleError(err);
  } finally {
    moreBusy.value = false;
  }
}
watch(
  () =>
    ownerMicro.value
      ? `${listPeriod.value.from}/${listPeriod.value.to}`
      : '',
  (now) => {
    if (!now) return;
    moreError.value = '';
    void untaken.load();
    void readSize();
  },
  { immediate: true }
);
watch(
  () => listPeriod.value.to,
  () => void list.load()
);
let lastId = '';
watch(
  () =>
    [
      chosen.value?.id ?? '',
      period.value.from,
      period.value.to,
      account.value,
      party.value,
    ].join('\u0000'),
  () => {
    refused.value = {};
    // The same book, another period or narrowing: kept on screen meanwhile.
    const id = chosen.value?.id ?? '';
    const keep = id !== '' && id === lastId;
    if (id !== lastId) partyChoices.value = [];
    lastId = id;
    void book.load(keep ? { keep: true } : undefined);
  }
);
/** Task ga3: back to Reports, or with a book chosen to All books. */
const back = computed(() =>
  chosen.value
    ? {
        to: { name: 'accounting-books', query: keep.value },
        label: t('books.all'),
      }
    : reportsBack()
);
const listBlock = computed(() =>
  reportState({
    data: sizePending.value ? null : list.data.value,
    error: list.error.value,
  })
);
const bookBlock = computed(() =>
  reportState({ data: book.data.value, error: book.error.value })
);
/** Nothing to read for the book: said by its own notice, or at a field. */
const bookSaid = computed(
  () => !!notKept.value || (hasProblem.value && !book.data.value)
);
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="accounting-books"
  >
    <PageHeader :title="t('books.title')" :back="back">
      <template #intro>
        <template v-if="hidden">
          <!-- Task ga8 (verifier v5): one real space after the intro, before
            the micro lines or the household's or landlord's link. -->
          <WholeText :text="t(`books.intro.${hidden}`)" />{{ ' '
          }}<template v-if="hidden === 'micro' && microToday && !notKept">
            <template
              v-for="(line, i) in microBooksLines(
                microToday,
                t,
                session.lang,
                today()
              )"
              :key="i"
              >{{ i ? ' ' : ''
              }}<span data-test="books-micro"><WholeText :text="line" /></span
            ></template>
            <!-- tools r146: where the owner sets a missing group. -->
            <template v-if="isOwnerSignIn() && microNeedsGroup(microToday)"
              >{{ ' '
              }}<router-link
                class="link"
                :to="{ name: 'settings', query: { focus: 'tax-group' } }"
                data-test="books-micro-settings"
                >{{ t('books.micro.setGroup') }}</router-link
              ></template
            >
          </template>
          <!-- issue 139 (task hh5): a landlord's page, as a household's. -->
          <router-link
            v-if="hidden === 'household' || hidden === 'landlord'"
            class="link"
            :to="{ name: hidden }"
            :data-test="`books-${hidden}-link`"
            >{{
              t(
                hidden === 'household'
                  ? 'forms.householdLink'
                  : 'forms.landlordLink'
              )
            }}</router-link
          >
        </template>
        <template v-else>
          {{ t(tt99 ? 'books.intro.tt99' : 'books.intro') }}
          <router-link
            class="link"
            :to="{ name: 'statutory-forms', query: periodQuery }"
            data-test="books-forms-link"
            >{{ t('books.formsLink') }}</router-link
          >
        </template>
      </template>
      <template v-if="chosen && list.data.value" #actions>
        <!-- Not while a field is refused: the file would be another book's. -->
        <CsvButton
          v-if="!hasProblem && !notKept"
          :fetch-csv="csv"
          :file-name="bookFileName('csv')"
        />
        <Button
          v-if="canPdf && !hasProblem && !tt132Book && !notKept"
          variant="outline"
          size="sm"
          :loading="pdfBusy"
          data-test="book-pdf"
          @click="savePdf"
          >{{ t('books.pdf') }}</Button
        >
      </template>
    </PageHeader>
    <Notice v-if="earlierType" level="note" data-test="books-earlier-type">
      {{
        t('books.earlierTypeLine', {
          to: earlierType.to,
          type: earlierType.type,
        })
      }}{{ ' '
      }}<router-link
        class="link"
        :to="{
          name: 'accounting-books',
          query: { from: earlierType.from, to: earlierType.to },
        }"
        data-test="books-earlier-type-link"
        @click="earlierFollowed = true"
        >{{
          t('forms.earlierTypeLink', {
            from: earlierType.from,
            to: earlierType.to,
          })
        }}</router-link
      >
    </Notice>
    <StateBlock
      :state="listBlock"
      :rows="4"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <!-- No book chosen: the list. -->
      <div
        v-if="list.data.value && !chosen"
        class="space-y-4"
        data-test="books-all"
      >
        <MicroSizeNotice
          v-if="ownerMicro && sizeState === 'above' && size.data.value"
          :size="size.data.value"
          :is-owner="isOwnerSignIn()"
        />
        <Notice
          v-else-if="ownerMicro && size.error.value"
          level="note"
          data-test="micro-size-failed"
          >{{ t('microSize.failed') }}</Notice
        >
        <Notice v-if="notOwn" level="note" data-test="book-not-own">{{
          t(`books.notOwn.${hidden}`, { book: bookCode(notOwn.id) })
        }}</Notice>
        <Notice
          v-else-if="route.query.book"
          level="attention"
          data-test="book-unknown"
          >{{ t('books.unknown', { book: String(route.query.book) }) }}</Notice
        >
        <p
          v-if="hidden && !books.length"
          class="text-text-muted"
          data-test="books-none-yet"
        >
          {{ t('books.noneYet') }}
        </p>
        <AccountingBookList
          :books="split.own"
          :query="keep"
          :micro="microToday"
        />
        <details v-if="split.others.length" data-test="books-others">
          <summary class="cursor-pointer link w-fit">
            {{
              t(
                hidden === 'household'
                  ? 'books.others.household'
                  : 'books.others',
                {
                  n: split.others.length,
                }
              )
            }}
          </summary>
          <div class="mt-3">
            <AccountingBookList
              :books="split.others"
              :query="keep"
              :micro="microToday"
            />
          </div>
        </details>
        <template v-if="ownerMicro">
          <MicroSizeNotice
            v-if="sizeState === 'below' && size.data.value"
            :size="size.data.value"
            :is-owner="isOwnerSignIn()"
          />
          <StateBlock
            :state="untakenBlock"
            :rows="3"
            :error="errorWords(untaken.error.value)"
            @retry="untaken.load"
          >
            <MicroUntakenCard
              v-if="untaken.data.value && hasGroupDays(untaken.data.value)"
              :untaken="untaken.data.value"
              :currency="session.companyView?.currency ?? 'VND'"
              :busy="moreBusy"
              @more="moreUntaken"
            />
          </StateBlock>
          <Notice
            v-if="moreError"
            level="stop"
            data-test="micro-untaken-more-error"
            >{{ moreError }}</Notice
          >
        </template>
      </div>

      <!-- Product/UX ga3 ask 4 S3-1: the Book row, the bar and what follows stand apart. -->
      <div v-if="chosen" class="space-y-4" data-test="book-chosen">
        <!-- The book is the page's subject: its own row, above the bar. -->
        <div class="space-y-1 min-w-0 max-w-full">
          <Label for="book-choice">{{ t('books.choose') }}</Label>
          <Select
            id="book-choice"
            class="w-full max-w-full"
            :model-value="chosen.id"
            data-test="book-choice"
            @update:model-value="setBook"
          >
            <option v-for="b in split.own" :key="b.id" :value="b.id">
              {{ choiceWords(b) }}
            </option>
            <optgroup
              v-if="choiceOthers.length"
              :label="
                t('books.others.household', { n: String(choiceOthers.length) })
              "
              data-test="book-choice-others"
            >
              <option v-for="b in choiceOthers" :key="b.id" :value="b.id">
                {{ choiceWords(b) }}
              </option>
            </optgroup>
          </Select>
        </div>
        <StatementBar
          id-base="book"
          :from="period.from"
          :to="period.to"
          compare="none"
          :compare-options="[]"
          compare-words="pl.compare"
        />
        <!-- core2 r131c: only while the period is the status's days. -->
        <Notice
          v-if="onStatusDays"
          id="book-status-days"
          tabindex="-1"
          level="note"
          data-test="book-status-days"
        >
          {{
            t('books.statusDays', {
              from: day(chosen.days?.from),
              to: day(chosen.days?.to),
            })
          }}
        </Notice>
        <!-- core2 r132 item 4 (Product/UX r131b S3): a period reaching
          outside the status's days mixes in another status's: said, with a
          link back to the status's days. -->
        <Notice
          v-else-if="
            chosen.days &&
            (period.from < chosen.days.from || period.to > chosen.days.to)
          "
          level="note"
          data-test="book-status-days-mixed"
          :data-outside="outsideStatusDays ? 'yes' : 'no'"
        >
          {{
            t(
              outsideStatusDays
                ? 'books.statusDaysOutside'
                : 'books.statusDaysMixed',
              {
                from: day(chosen.days.from),
                to: day(chosen.days.to),
              }
            )
          }}{{ ' '
          }}<router-link
            class="link"
            :to="{
              name: 'accounting-books',
              query: {
                ...route.query,
                book: chosen.id,
                from: chosen.days.from,
                to: chosen.days.to,
              },
            }"
            data-test="book-status-days-link"
            @click="statusDaysFollowed = true"
            >{{ t('books.statusDaysLink') }}</router-link
          >
        </Notice>

        <!-- The narrowing the book has: an account; a party (S12). -->
        <form
          v-if="narrow.account"
          class="flex flex-wrap items-end gap-2"
          data-test="book-narrowing"
          @submit.prevent="applyNarrowing"
        >
          <div class="space-y-1">
            <Label for="book-account">{{ t('books.account') }}</Label>
            <Input
              id="book-account"
              v-model="accountInput"
              size="sm"
              class="w-40"
              list="book-account-choices"
              :placeholder="
                t('books.accountHint', { code: accountList[0] ?? '131' })
              "
              :aria-invalid="!!problems.account"
              :aria-describedby="
                problems.account ? 'book-account-problem' : undefined
              "
              data-test="book-account"
            />
            <datalist id="book-account-choices">
              <option v-for="a in accountChoices" :key="a" :value="a" />
            </datalist>
            <FieldError
              v-if="problems.account"
              id="book-account-problem"
              field="account"
              data-test="book-account-problem"
              >{{ problems.account }}</FieldError
            >
          </div>
          <div v-if="narrow.party" class="space-y-1">
            <Label for="book-party">{{ t('books.party') }}</Label>
            <Input
              id="book-party"
              v-model="partyInput"
              size="sm"
              class="w-60 max-w-full"
              list="book-party-choices"
              :aria-invalid="!!problems.party"
              :aria-describedby="
                problems.party ? 'book-party-problem' : undefined
              "
              data-test="book-party"
            />
            <datalist id="book-party-choices">
              <option v-for="p in partyChoices" :key="p" :value="p" />
            </datalist>
            <FieldError
              v-if="problems.party"
              id="book-party-problem"
              field="party"
              data-test="book-party-problem"
              >{{ problems.party }}</FieldError
            >
          </div>
          <Button
            variant="outline"
            size="sm"
            type="submit"
            data-test="book-narrow"
            @click.prevent="applyNarrowing"
            >{{ t('books.narrow') }}</Button
          >
        </form>
        <Notice v-if="pdfError" level="stop" data-test="book-pdf-error">{{
          pdfError
        }}</Notice>

        <!-- Task vp1 (issue 154, Product/UX ga4 ask 1 S3-2): a Book choice
             that lands on a book not kept says so to a screen reader (the
             note isn't announced; StateBlock isn't there to say anything).
             Always present, empty with a book: VatReturn's way. -->
        <p role="status" class="sr-only" data-test="book-not-kept-said">
          {{ notKept ? notKept.join(' ') : '' }}
        </p>
        <Notice v-if="notKept" level="note" data-test="book-not-kept">
          <template v-for="(line, i) in notKept" :key="i"
            >{{ i ? ' ' : '' }}<WholeText :text="line" /></template
          ><template
            v-if="isOwnerSignIn() && microToday && microNeedsGroup(microToday)"
            >{{ ' '
            }}<router-link
              class="link"
              :to="{ name: 'settings', query: { focus: 'tax-group' } }"
              data-test="book-not-kept-set-group"
              >{{ t('books.micro.setGroup') }}</router-link
            ></template
          >
        </Notice>
        <StateBlock
          v-if="!bookSaid"
          :state="bookBlock"
          :rows="8"
          :error="errorWords(book.error.value)"
          retry-focus="block"
          @retry="book.load"
        >
          <div v-if="book.data.value" class="space-y-4">
            <!-- A preview: said first, in one line (Product/UX 108b S3-3). -->
            <Notice
              v-if="book.data.value.book.status === 'preview'"
              level="attention"
              :title="t('books.preview')"
              data-test="book-preview"
            />
            <!-- How the book is read, in the reader's language, when asked. -->
            <details class="text-sm" data-test="book-layout">
              <summary class="cursor-pointer link w-fit">
                {{ t('books.layoutTitle') }}
              </summary>
              <p class="mt-1 max-w-3xl" data-test="book-layout-note">
                {{ layoutNote(book.data.value.book) }}
              </p>
              <p class="mt-1 max-w-3xl break-words">
                {{
                  book.data.value.book.source.kind === 'secondary'
                    ? t('books.sourceSecondary')
                    : t('books.source')
                }}
                <a
                  class="link"
                  :href="book.data.value.book.source.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-test="book-source"
                  >{{ book.data.value.book.source.text }}</a
                >
              </p>
            </details>

            <header class="space-y-1">
              <h2 class="text-xl font-semibold" lang="vi">
                {{ bookCode(book.data.value.book.id) }} ·
                {{ book.data.value.book.name.local }}
              </h2>
              <p v-if="session.lang !== 'vi'" class="text-text-muted">
                {{ readerBookName(book.data.value.book, session.lang, t) }}
              </p>
              <p class="text-sm text-text-muted">
                {{ book.data.value.book.basis }} ·
                {{ book.data.value.currency }}
              </p>
            </header>
            <p v-if="!book.data.value.sections.length" data-test="book-empty">
              {{ t('books.empty') }}
            </p>
            <AccountingBookSheet :book="book.data.value" />
          </div>
        </StateBlock>
      </div>
    </StateBlock>
  </main>
</template>
