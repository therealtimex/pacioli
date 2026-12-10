<script setup lang="ts">
/**
 * Task 108b (issue 108): the accounting books a regional pack defines
 * (Vietnam: TT133's seven), as `accounting-books` lists them, in its
 * order: each by its form code, its Vietnamese name (an accountant reads
 * it), the name in the reader's language, and one line saying what it is.
 * A book that doesn't apply to the company is shown, not opened; so is a
 * micro book the tax group on the day doesn't keep (tools r147c), with
 * why ("From 2027-01-01", "No tax group yet", the group).
 * core2 r131b: a household status book opens on its status's days.
 */
import { session, t } from '../lib/session';
import {
  aboutKey,
  bookCode,
  bookKeptNote,
  bookOpens,
  localWords,
  openQuery,
  type BookSummary,
  type MicroBooksToday,
} from '../lib/accountingBooks';
import Card from './ui/Card.vue';

defineProps<{
  books: BookSummary[];
  /** The address's query a book keeps (the period). */
  query?: Record<string, string>;
  /** tools r147c: a micro-enterprise's books today, for the notes. */
  micro?: MicroBooksToday | null;
}>();

/** A word in the reader's language, or '' when the page has none. */
function word(key: string) {
  const w = t(key);
  return w === key ? '' : w;
}
/** The name in the reader's language (none in Vietnamese: it is above). */
function readerName(b: BookSummary) {
  if (session.lang === 'vi') return '';
  const w = word(`books.name.${b.id}`) || b.name.en;
  return w === localWords(b.name) ? '' : w;
}
</script>

<template>
  <ul class="grid gap-3 sm:grid-cols-2" data-test="book-list">
    <li
      v-for="b in books"
      :key="b.id"
      data-test="book-item"
      :data-book="b.id"
      :data-applies="bookOpens(b) ? 'yes' : 'no'"
    >
      <Card class="h-full p-4 space-y-1">
        <p class="text-sm font-semibold tnum text-text-muted">
          {{ bookCode(b.id) }}
        </p>
        <h2 class="font-semibold wrap-anywhere">
          <router-link
            v-if="bookOpens(b)"
            class="link"
            :to="{
              name: 'accounting-books',
              query: openQuery(b, query ?? {}),
            }"
            data-test="book-open"
            ><span lang="vi">{{ localWords(b.name) }}</span></router-link
          >
          <span v-else lang="vi">{{ localWords(b.name) }}</span>
        </h2>
        <p v-if="readerName(b)" class="text-sm text-text-muted wrap-anywhere">
          {{ readerName(b) }}
        </p>
        <p v-if="word(aboutKey(b.id))" class="text-sm" data-test="book-about">
          {{ word(aboutKey(b.id)) }}
        </p>
        <p v-if="!b.applies" class="text-sm text-text-muted">
          {{ t('books.notApplies') }}
        </p>
        <p
          v-else-if="bookKeptNote(b, micro, t)"
          class="text-sm text-text-muted"
          data-test="book-kept-note"
        >
          {{ bookKeptNote(b, micro, t) }}
        </p>
      </Card>
    </li>
  </ul>
</template>
