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
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { session, t } from '../lib/session';
import {
  accountOutside,
  bookAccounts,
  bookCode,
  bookFieldRefusal,
  bookParams,
  narrowing,
  readerBookName,
  sectionAccounts,
  sectionParties,
  type AccountingBook,
  type BookSummary,
} from '../lib/accountingBooks';
import { csvFileName } from '../lib/statements';
import { api, handleError, token } from '../lib/useApi';
import { downloadBytes } from '../lib/download';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import CsvButton from '../components/CsvButton.vue';
import AccountingBookList from '../components/AccountingBookList.vue';
import AccountingBookSheet from '../components/AccountingBookSheet.vue';

const route = useRoute();
const router = useRouter();
const period = usePeriod();

const list = useLoad(
  async () =>
    (
      await api.view<{
        accountingBooks: { count: number; books: BookSummary[] };
      }>(token(), 'accounting-books')
    ).accountingBooks.books
);
const books = computed(() => list.data.value ?? []);
/** The book in the address, when the list has it and it applies. */
const chosen = computed<BookSummary | null>(() => {
  const id = String(route.query.book ?? '');
  return books.value.find((b) => b.id === id && b.applies) ?? null;
});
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

/** The last book read, kept on screen under a refusal at a field. */
let lastBook: AccountingBook | null = null;
const book = useLoad(async () => {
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
 * One name for the CSV and the PDF (Product/UX 108b S4-4): the book's code,
 * its narrowing, its dates.
 */
const fileName = (ext: 'csv' | 'pdf') =>
  csvFileName(
    bookCode(chosen.value?.id ?? ''),
    account.value,
    party.value,
    period.value.from,
    period.value.to
  ).replace(/\.csv$/, `.${ext}`);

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
async function savePdf() {
  if (!chosen.value) return;
  pdfBusy.value = true;
  pdfError.value = '';
  try {
    const p = await api.bookPdf(token(), params());
    downloadBytes(p.bytes, fileName('pdf'));
  } catch (err) {
    pdfError.value = handleError(err);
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
</script>

<template>
  <main
    class="mx-auto max-w-screen-2xl p-3 sm:p-6 space-y-4"
    data-test="accounting-books"
  >
    <h1 class="text-2xl font-semibold">{{ t('books.title') }}</h1>
    <p class="text-text-muted max-w-3xl">
      {{ t('books.intro') }}
      <router-link
        class="link"
        :to="{ name: 'statutory-forms' }"
        data-test="books-forms-link"
        >{{ t('books.formsLink') }}</router-link
      >
    </p>
    <Alert v-if="list.error.value" tone="error">{{ list.error.value }}</Alert>
    <Skeleton
      v-if="list.loading.value && !list.data.value"
      :label="t('app.loading')"
      :lines="3"
    />

    <!-- No book chosen: the list. -->
    <template v-if="list.data.value && !chosen">
      <Alert v-if="route.query.book" tone="warn" data-test="book-unknown">{{
        t('books.unknown', { book: String(route.query.book) })
      }}</Alert>
      <AccountingBookList :books="books" :query="keep" />
    </template>

    <template v-if="chosen">
      <p>
        <router-link
          class="link"
          :to="{ name: 'accounting-books', query: keep }"
          data-test="books-all"
          >{{ t('books.all') }}</router-link
        >
      </p>
      <div class="flex flex-wrap items-end gap-4">
        <div class="space-y-1 min-w-0 max-w-full">
          <Label for="book-choice">{{ t('books.choose') }}</Label>
          <Select
            id="book-choice"
            class="w-full max-w-full"
            :model-value="chosen.id"
            data-test="book-choice"
            @update:model-value="setBook"
          >
            <option
              v-for="b in books"
              :key="b.id"
              :value="b.id"
              :disabled="!b.applies"
            >
              {{ bookCode(b.id) }} · {{ b.name.local
              }}{{
                readerBookName(b, session.lang, t)
                  ? ` (${readerBookName(b, session.lang, t)})`
                  : ''
              }}{{ b.applies ? '' : ` (${t('books.notApplies')})` }}
            </option>
          </Select>
        </div>
        <PeriodPicker :from="period.from" :to="period.to" />
        <!-- Not while a field is refused: the file would be another book's. -->
        <CsvButton
          v-if="!hasProblem"
          :fetch-csv="csv"
          :file-name="fileName('csv')"
        />
        <Button
          v-if="canPdf && !hasProblem"
          variant="outline"
          size="sm"
          :loading="pdfBusy"
          data-test="book-pdf"
          @click="savePdf"
          >{{ t('books.pdf') }}</Button
        >
      </div>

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
      <Alert v-if="pdfError" tone="error" data-test="book-pdf-error">{{
        pdfError
      }}</Alert>

      <Alert v-if="book.error.value" tone="error">{{ book.error.value }}</Alert>
      <Skeleton
        v-if="book.loading.value && !book.data.value"
        :label="t('app.loading')"
        :lines="6"
      />
      <template v-if="book.data.value">
        <!-- A preview: said first, in one line (Product/UX 108b S3-3). -->
        <Alert
          v-if="book.data.value.book.status === 'preview'"
          tone="warn"
          data-test="book-preview"
        >
          <p class="font-semibold">{{ t('books.preview') }}</p>
        </Alert>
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
            {{ book.data.value.book.basis }} · {{ book.data.value.currency }}
          </p>
        </header>
        <p v-if="!book.data.value.sections.length" data-test="book-empty">
          {{ t('books.empty') }}
        </p>
        <AccountingBookSheet :book="book.data.value" />
      </template>
    </template>
  </main>
</template>
