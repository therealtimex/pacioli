<script setup lang="ts">
/**
 * Issue 309: do the imported books match the old trial balance? A section of
 * the Trial balance page (Product/UX), with its own read, so that the page
 * shows whether or not this loads.
 *
 * Each kept comparison with its file, day, result and whether the books have
 * changed since, and its own Compare again. The newest is open. What a match
 * doesn't show stands beside every result. A viewer reads, and compares
 * nothing. The agent gives the file; nothing here corrects anything.
 */
import { computed, onMounted, ref } from 'vue';
import { ApiError } from '../lib/api';
import { amt, amtNamed, day, drcr, nonZero, when, zonedDay } from '../lib/format';
import {
  againRefusedKey,
  hasOldRounding,
  notProvenOf,
  partsOf,
  problemWords,
  groupsOf,
  SHOWN,
  type OldBooks,
  type OldBooksHead,
  type Measure,
} from '../lib/oldBooks';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import OldBooksCauses from './OldBooksCauses.vue';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import StateBlock from './ui/StateBlock.vue';

const FIRST = 3;
const VARIANT = {
  MATCHES: 'success',
  MATCHES_APART_FROM_ROUNDING: 'success',
  DOES_NOT_MATCH: 'warning',
} as const;

/** The one that is open; '' for the newest. */
const chosen = ref('');
const view = useLoad(async () =>
  (
    await api.view<{ oldBooks: OldBooks }>(
      token(),
      'old-books',
      chosen.value ? { comparison: chosen.value } : {}
    )
  ).oldBooks
);
onMounted(view.load);
const viewer = computed(() => session.role === 'viewer');
const c = computed(() => view.data.value?.comparison ?? null);
const all = computed(() => view.data.value?.comparisons ?? []);
const showAll = ref(false);
/** Long lists of the open one that are shown whole. */
const whole = ref(new Set<string>());
const rowsOf = <T,>(of: string, rows: readonly T[]) =>
  whole.value.has(of) ? rows : rows.slice(0, SHOWN);
function toggle(of: string) {
  const next = new Set(whole.value);
  if (!next.delete(of)) next.add(of);
  whole.value = next;
}
const list = computed(() =>
  showAll.value
    ? all.value
    : all.value.filter((x, i) => i < FIRST || x.comparison === c.value?.comparison)
);
const block = computed(() =>
  reportState(
    { data: view.data.value, error: view.error.value },
    !!view.data.value && !all.value.length
  )
);
const changed = (x: OldBooksHead) =>
  x.changedSince
    // No key ends in `.other`: that is a plural form.
    .map((k) => t(`oldBooks.changed.${k === 'other' ? 'else' : k}`))
    .join(', ');

async function open(id: string) {
  chosen.value = id;
  whole.value = new Set();
  await view.load({ keep: true });
}

const busy = ref('');
const failed = ref<{ of: string; words: string } | null>(null);
const said = ref('');
async function again(x: OldBooksHead) {
  if (busy.value) return;
  busy.value = x.comparison;
  failed.value = null;
  said.value = '';
  try {
    const { comparison } = await api.oldBooksAgain(token(), {
      comparison: x.comparison,
      approverId: session.name,
      approverKind: 'human',
    });
    await open(comparison);
    if (c.value?.comparison !== comparison) return;
    // It is the newest, at the top: the person may have been further down.
    void focusAfter(`#old-books-${comparison}`);
    said.value = t('oldBooks.said', {
        result: t(`oldBooks.outcome.${c.value.outcome}`),
      });
  } catch (err) {
    const key = err instanceof ApiError ? againRefusedKey(err.details) : null;
    failed.value = {
      of: x.comparison,
      words: key ? t(key, { file: x.fileName }) : errorWords(handleError(err)),
    };
  } finally {
    busy.value = '';
  }
}

/** By more than rounding: the movements of these days can't be all of it. */
const opensApart = computed(
  () =>
    c.value?.kind === 'period' &&
    c.value.differences.some((l) =>
      nonZero(l.figures.opening?.unexplained ?? '0')
    )
);
const summary = computed(() => {
  const x = c.value;
  if (!x) return '';
  const words = {
    file: x.file.name,
    day: day(x.day),
    compared: zonedDay(x.comparedAt),
  };
  if (x.kind === 'opening') return t(`oldBooks.summary.${x.outcome}`, words);
  const isExplained =
    x.outcome === 'DOES_NOT_MATCH' && x.causes && x.causes.found.length > 0;
  const said = isExplained
    ? 'WITH_JOURNAL'
    : x.outcome === 'MATCHES_APART_FROM_ROUNDING' && hasOldRounding(x)
    ? 'ROUNDED_IN_BOTH'
    : x.outcome;
  return t(`oldBooks.summaryPeriod.${said}`, {
    ...words,
    from: day(x.fromDate),
  });
});
const entriesThatDiffer = computed(() =>
  c.value?.kind === 'period' && c.value.causes
    ? c.value.causes.found.length + c.value.causes.more
    : 0
);
/** The accounts above them can take more than a phone's screen. */
function toCauses() {
  const at = '#old-books-causes-title';
  document.querySelector(at)?.scrollIntoView({ block: 'start' });
  void focusAfter(at);
}
const meta = (x: OldBooksHead) => {
  const words = {
    day: day(x.day),
    when: when(x.comparedAt),
    who: x.comparedBy,
  };
  return x.fromDate
    ? t('oldBooks.metaPeriod', { ...words, from: day(x.fromDate) })
    : t('oldBooks.meta', words);
};
/** Entries of a period that weren't posted: the first thing to look at. */
const drafts = computed(() => {
  if (c.value?.kind !== 'period' || !c.value.draftDocuments.count) return '';
  const { count, names } = c.value.draftDocuments;
  const said = t('oldBooks.note.draftDocuments', { names: names.join(', ') });
  return count > names.length
    ? `${said}. ${t('oldBooks.more', { n: count - names.length })}`
    : said;
});
/** What else a person has to know to read the result. */
const notes = computed(() => {
  const x = c.value;
  if (!x) return [];
  const out: string[] = [];
  if (x.columnsReversed) out.push(t('oldBooks.note.reversed'));
  if (x.kind === 'period') {
    if (x.outcome === 'DOES_NOT_MATCH' && x.balancesAgree)
      out.push(t('oldBooks.note.balancesAgree'));
    if (x.roundedBefore)
      out.push(
        t('oldBooks.note.roundedBefore', {
          day: day(x.roundedBefore.compareFrom),
        })
      );
  }
  if (x.kind === 'opening' && x.notClosed.length)
    out.push(t('oldBooks.note.notClosed', { codes: x.notClosed.join(', ') }));
  if (x.openingDrafts.length)
    out.push(t('oldBooks.note.drafts', { names: x.openingDrafts.join(', ') }));
  if (x.postedBefore)
    out.push(
      t('oldBooks.note.before', {
        n: x.postedBefore.rows,
        day: day(x.fromDate ?? x.day),
        first: day(x.postedBefore.first),
      })
    );
  if (x.lastYearsResultMoved)
    out.push(
      t('oldBooks.note.yearResult', { amount: drcr(x.lastYearsResultMoved) })
    );
  for (const m of x.otherCodes)
    out.push(
      m.amount
        ? t('oldBooks.note.otherCodePart', {
            from: m.from,
            to: m.to,
            amount: drcr(m.amount),
          })
        : t('oldBooks.note.otherCode', { from: m.from, to: m.to })
    );
  for (const g of x.kind === 'period' ? x.comparedTogether : []) {
    for (const m of g.movedByImport)
      out.push(
        m.amount
          ? t('oldBooks.note.togetherPart', {
              from: m.from,
              to: m.to,
              amount: drcr(m.amount),
            })
          : t('oldBooks.note.together', { from: m.from, to: m.to })
      );
    for (const m of g.movedByOldBooks)
      out.push(
        t('oldBooks.note.movedByOldBooks', {
          from: m.from,
          to: m.to,
          amount: amt((m.amount ?? '0').replace('-', '')),
        })
      );
    for (const m of g.apartAtEnd)
      out.push(
        t('oldBooks.note.apartAtEnd', {
          from: m.from,
          to: m.to,
          amount: drcr(m.amount ?? '0'),
        })
      );
  }
  for (const b of x.bothSides)
    out.push(
      t(`oldBooks.note.bothSides${'at' in b ? `.${b.at}` : ''}`, {
        code: b.code,
        debit: amt(b.debit),
        credit: amt(b.credit),
      })
    );
  for (const f of x.foreign.compared)
    out.push(
      t(
        nonZero(f.difference)
          ? 'oldBooks.note.foreignOff'
          : 'oldBooks.note.foreignRight',
        {
          code: f.code,
          old: amtNamed(f.old, f.currency),
          pacioli: amtNamed(f.pacioli, f.currency),
        }
      )
    );
  for (const f of x.foreign.notCompared)
    out.push(
      t('oldBooks.note.foreignNot', { code: f.code, currency: f.currency })
    );
  if (x.fileRounding.length) out.push(t('oldBooks.note.fileRounding'));
  if (x.kind === 'opening' && !x.isYearStart) out.push(t('oldBooks.note.midYear'));
  return out;
});
const tables = computed(() =>
  c.value
    ? ([
        ['differences', groupsOf(c.value, 'differences')],
        ['rounded', groupsOf(c.value, 'rounded')],
      ] as const).filter(([, lines]) => lines.length)
    : []
);
const bothWords = (by: string) =>
  t(
    by.startsWith('-') ? 'oldBooks.bothLess' : 'oldBooks.bothMore',
    { amount: amt(by.replace('-', '')) }
  );
/** A balance has a side; debit and credit are each one already. */
const shown = (m: Measure | null, n: string | null) =>
  n === null
    ? t('oldBooks.notThere')
    : m === 'debit' || m === 'credit'
    ? amt(n)
    : drcr(n);
</script>

<template>
  <section
    class="space-y-3"
    aria-labelledby="old-books-title"
    data-test="old-books"
  >
    <h2 id="old-books-title" class="text-lg font-semibold">
      {{ t('oldBooks.title') }}
    </h2>
    <p role="status" class="sr-only" data-test="old-books-said">{{ said }}</p>
    <StateBlock
      :state="block"
      :rows="3"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <template #empty>{{ t('oldBooks.none') }}</template>
      <ul class="space-y-3">
        <li v-for="x in list" :key="x.comparison">
          <Card
            as="div"
            class="p-4 space-y-3"
            data-test="old-books-record"
            :data-outcome="x.outcome"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p
                  :id="`old-books-${x.comparison}`"
                  class="font-semibold break-words"
                >
                  {{ x.fileName }}
                </p>
                <p class="text-sm text-text-muted">
                  {{ meta(x) }}
                </p>
              </div>
              <Badge :variant="VARIANT[x.outcome]">{{
                t(`oldBooks.outcome.${x.outcome}`)
              }}</Badge>
            </div>
            <Notice
              v-if="x.changedSince.length"
              level="attention"
              data-test="old-books-stale"
              >{{ t('oldBooks.stale', { what: changed(x) }) }}</Notice
            >
            <div class="flex flex-wrap gap-2">
              <Button
                v-if="!viewer"
                variant="outline"
                size="sm"
                :loading="busy === x.comparison"
                :disabled="!!busy && busy !== x.comparison"
                :aria-label="t('oldBooks.againOf', { file: x.fileName })"
                data-test="old-books-again"
                @click="again(x)"
                >{{ t('oldBooks.again') }}</Button
              >
              <Button
                v-if="x.comparison !== c?.comparison"
                variant="ghost"
                size="sm"
                :aria-label="t('oldBooks.openOf', { file: x.fileName })"
                data-test="old-books-open"
                @click="open(x.comparison)"
                >{{ t('oldBooks.open') }}</Button
              >
            </div>
            <Alert
              v-if="failed?.of === x.comparison"
              tone="error"
              data-test="old-books-failed"
              >{{ failed.words }}</Alert
            >

            <div
              v-if="c && x.comparison === c.comparison"
              class="space-y-4"
              data-test="old-books-result"
            >
              <p>{{ summary }}</p>
              <div v-if="c.fileProblems.length" class="space-y-1">
                <h3 class="font-semibold">{{ t('oldBooks.problems') }}</h3>
                <ul class="list-disc pl-5" data-test="old-books-problems">
                  <li
                    v-for="(p, i) in rowsOf('problems', c.fileProblems)"
                    :key="i"
                  >
                    {{ problemWords(p, t, (n) => amt(n)) }}
                  </li>
                </ul>
                <Button
                  v-if="c.fileProblems.length > SHOWN"
                  variant="link"
                  :aria-expanded="whole.has('problems')"
                  data-test="old-books-more-problems"
                  @click="toggle('problems')"
                  >{{
                    whole.has('problems')
                      ? t('oldBooks.first', { n: SHOWN })
                      : t('oldBooks.all', { n: c.fileProblems.length })
                  }}</Button
                >
              </div>
              <p v-if="drafts" data-test="old-books-drafts">{{ drafts }}</p>
              <Button
                v-if="entriesThatDiffer"
                variant="link"
                data-test="old-books-to-causes"
                @click="toCauses"
                >{{ t('oldBooks.toCauses', { n: entriesThatDiffer }) }}</Button
              >
              <p
                v-if="c.kind === 'period' && c.closedOnlyInOldBooks"
                data-test="old-books-closed-there"
              >
                {{ t('oldBooks.note.closedThere') }}
              </p>
              <template v-if="c.kind === 'period'">
                <p
                  v-for="m in c.movedTwice"
                  :key="m.from"
                  data-test="old-books-moved-twice"
                >
                  {{
                    t('oldBooks.note.movedTwice', {
                      from: m.from,
                      to: m.to,
                      amount: drcr(m.amount ?? '0'),
                    })
                  }}
                </p>
              </template>
              <div
                v-for="[kind, lines] in tables"
                :key="kind"
                class="space-y-1"
              >
                <h3 :id="`old-books-${kind}`" class="font-semibold">
                  {{ t(`oldBooks.${kind}`) }}
                </h3>
                <table
                  class="tbl tbl-cards tbl-cards-wide"
                  role="table"
                  :aria-labelledby="`old-books-${kind}`"
                  :data-test="`old-books-${kind}`"
                >
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">{{ t('tb.col.account') }}</th>
                      <th v-if="c.kind === 'period'" role="columnheader">
                        {{ t('oldBooks.col.figure') }}
                      </th>
                      <th role="columnheader" class="num">
                        {{ t('oldBooks.col.old') }}
                      </th>
                      <th role="columnheader" class="num">Pacioli</th>
                      <th role="columnheader" class="num">
                        <!-- It may wrap: `.num` keeps a figure whole. -->
                        <span class="whitespace-normal">{{
                          t('oldBooks.col.difference')
                        }}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody
                    v-for="l in rowsOf(kind, lines)"
                    :key="l.code"
                    role="rowgroup"
                    class="tbl-group"
                  >
                    <tr v-for="(f, i) in l.figures" :key="i" role="row">
                      <td
                        v-if="!i"
                        role="cell"
                        class="align-top"
                        :rowspan="l.figures.length"
                      >
                        <span
                          :class="
                            c.kind === 'period' &&
                            'font-semibold sm:font-normal'
                          "
                          >{{
                            l.name.startsWith(l.code)
                              ? l.name
                              : `${l.code} ${l.name}`
                          }}</span
                        >{{ ' ' }}
                        <span
                          v-if="l.comparedWith.length"
                          class="block text-sm text-text-muted"
                          data-test="old-books-with"
                          >{{
                            t('oldBooks.with', {
                              codes: l.comparedWith.join(', '),
                            })
                          }}</span
                        >
                        <span
                          v-if="l.within"
                          class="block text-sm text-text-muted"
                          >{{ t('oldBooks.within', { code: l.within }) }}</span
                        >
                        <span
                          v-if="l.bothBy"
                          class="block text-sm text-text-muted"
                          data-test="old-books-both-by"
                          >{{ bothWords(l.bothBy) }}</span
                        >
                        <template v-if="!f.measure">
                          <span
                            v-for="p in partsOf(f)"
                            :key="p.key"
                            class="block text-sm text-text-muted"
                            data-test="old-books-part"
                            >{{
                              t(p.key, { amount: shown(f.measure, p.amount) })
                            }}</span
                          >
                        </template>
                      </td>
                      <td
                        v-if="f.measure"
                        role="cell"
                        class="font-medium sm:font-normal sm:whitespace-nowrap"
                      >
                        {{ t(`oldBooks.figure.${f.measure}`) }}
                        <span
                          v-if="
                            kind === 'differences' && !nonZero(f.unexplained)
                          "
                          class="block text-sm font-normal text-text-muted"
                          >{{ t('oldBooks.onlyRounding') }}</span
                        >
                        <span
                          v-for="p in partsOf(f)"
                          :key="p.key"
                          class="block text-sm font-normal text-text-muted"
                          data-test="old-books-part"
                          >{{
                            t(p.key, { amount: shown(f.measure, p.amount) })
                          }}</span
                        >
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :data-label="t('oldBooks.col.old')"
                      >
                        {{ shown(f.measure, f.old) }}
                      </td>
                      <td role="cell" class="num" data-label="Pacioli">
                        {{ shown(f.measure, f.pacioli) }}
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :data-label="t('oldBooks.col.difference')"
                      >
                        {{ shown(f.measure, f.difference) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <Button
                  v-if="lines.length > SHOWN"
                  variant="link"
                  :aria-expanded="whole.has(kind)"
                  :data-test="`old-books-more-${kind}`"
                  @click="toggle(kind)"
                  >{{
                    whole.has(kind)
                      ? t('oldBooks.first', { n: SHOWN })
                      : t('oldBooks.all', { n: lines.length })
                  }}</Button
                >
              </div>
              <p
                v-if="opensApart"
                class="font-medium"
                data-test="old-books-opens-apart"
              >
                {{ t('oldBooks.opensApart') }}
              </p>
              <OldBooksCauses
                v-if="c.kind === 'period' && c.causes && c.journalFile"
                :causes="c.causes"
                :file="c.journalFile.name"
              />
              <p
                v-else-if="
                  c.kind === 'period' && c.outcome === 'DOES_NOT_MATCH'
                "
                data-test="old-books-give-journal"
              >
                {{ t('oldBooks.giveJournal') }}
              </p>
              <ul
                v-if="notes.length"
                class="list-disc pl-5"
                data-test="old-books-notes"
              >
                <li v-for="(n, i) in notes" :key="i">{{ n }}</li>
              </ul>
              <div class="space-y-1">
                <h3 class="font-semibold">{{ t('oldBooks.notProven') }}</h3>
                <ul class="list-disc pl-5" data-test="old-books-not-proven">
                  <li v-for="k in notProvenOf(c.kind)" :key="k">
                    {{ t(`oldBooks.notProven.${k}`) }}
                  </li>
                </ul>
              </div>
              <div class="space-y-1" data-test="old-books-file">
                <h3 class="font-semibold">
                  {{ t('oldBooks.file') }}
                </h3>
                <p>
                  {{
                    t('oldBooks.fileTotals', {
                      debit: amt(c.fileTotals.closingDebit),
                      credit: amt(c.fileTotals.closingCredit),
                    })
                  }}
                </p>
                <p v-if="c.kind === 'period'">
                  {{
                    t('oldBooks.fileMovements', {
                      debit: amt(c.fileTotals.periodDebit),
                      credit: amt(c.fileTotals.periodCredit),
                    })
                  }}
                </p>
                <p v-if="c.heading.length">
                  {{ t('oldBooks.heading', { text: c.heading.join(' · ') }) }}
                </p>
                <p>{{ t('oldBooks.givenBy', { who: c.file.givenBy }) }}</p>
                <p class="break-all">
                  {{ t('oldBooks.fingerprint', { sha: c.file.sha256 }) }}
                </p>
                <p
                  v-if="c.kind === 'period' && c.journalFile"
                  class="break-all"
                  data-test="old-books-journal-file"
                >
                  {{
                    t('oldBooks.journalFile', {
                      file: c.journalFile.name,
                      sha: c.journalFile.sha256,
                    })
                  }}
                </p>
                <p
                  v-if="
                    c.kind === 'period' &&
                    c.journalFile &&
                    !c.journalFile.isKept
                  "
                >
                  {{
                    t('oldBooks.refused.FILE_MISSING', {
                      file: c.journalFile.name,
                    })
                  }}
                </p>
                <p v-if="!c.file.isKept">
                  {{
                    t('oldBooks.refused.FILE_MISSING', { file: c.file.name })
                  }}
                </p>
              </div>
            </div>
          </Card>
        </li>
      </ul>
      <Button
        v-if="list.length < all.length"
        variant="link"
        data-test="old-books-all"
        @click="showAll = true"
        >{{ t('oldBooks.all', { n: all.length }) }}</Button
      >
    </StateBlock>
  </section>
</template>
