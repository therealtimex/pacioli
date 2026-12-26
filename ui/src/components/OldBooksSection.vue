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
  NOT_PROVEN,
  problemWords,
  SHOWN,
  type OldBooks,
  type OldBooksHead,
} from '../lib/oldBooks';
import { focusAfter } from '../lib/focusHeading';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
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

const summary = computed(() =>
  c.value
    ? t(`oldBooks.summary.${c.value.outcome}`, {
        file: c.value.file.name,
        day: day(c.value.day),
        compared: zonedDay(c.value.comparedAt),
      })
    : ''
);
/** What else a person has to know to read the result. */
const notes = computed(() => {
  const x = c.value;
  if (!x) return [];
  const out: string[] = [];
  if (x.columnsReversed) out.push(t('oldBooks.note.reversed'));
  if (x.notClosed.length)
    out.push(t('oldBooks.note.notClosed', { codes: x.notClosed.join(', ') }));
  if (x.openingDrafts.length)
    out.push(t('oldBooks.note.drafts', { names: x.openingDrafts.join(', ') }));
  if (x.postedBefore)
    out.push(
      t('oldBooks.note.before', {
        n: x.postedBefore.rows,
        day: day(x.day),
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
  for (const b of x.bothSides)
    out.push(
      t('oldBooks.note.bothSides', {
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
  if (!x.isYearStart) out.push(t('oldBooks.note.midYear'));
  return out;
});
const tables = computed(() =>
  c.value
    ? ([
        ['differences', c.value.differences],
        ['rounded', c.value.rounded],
      ] as const).filter(([, lines]) => lines.length)
    : []
);
const side = (n: string | null) =>
  n === null ? t('oldBooks.notThere') : drcr(n);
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
                  {{
                    t('oldBooks.meta', {
                      day: day(x.day),
                      when: when(x.comparedAt),
                      who: x.comparedBy,
                    })
                  }}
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
                  <li v-for="(p, i) in c.fileProblems.slice(0, SHOWN)" :key="i">
                    {{ problemWords(p, t, (n) => amt(n)) }}
                  </li>
                </ul>
                <p v-if="c.fileProblems.length > SHOWN">
                  {{ t('oldBooks.more', { n: c.fileProblems.length - SHOWN }) }}
                </p>
              </div>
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
                      <th role="columnheader" class="num">
                        {{ t('oldBooks.col.old') }}
                      </th>
                      <th role="columnheader" class="num">Pacioli</th>
                      <th role="columnheader" class="num">
                        {{ t('oldBooks.col.difference') }}
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="l in lines.slice(0, SHOWN)"
                      :key="l.code"
                      role="row"
                    >
                      <td role="cell">
                        {{
                          l.name.startsWith(l.code)
                            ? l.name
                            : `${l.code} ${l.name}`
                        }}
                        <span
                          v-if="l.agreesWithin"
                          class="block text-sm text-text-muted"
                          >{{
                            t('oldBooks.within', { code: l.agreesWithin })
                          }}</span
                        >
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :data-label="t('oldBooks.col.old')"
                      >
                        {{ side(l.old) }}
                      </td>
                      <td role="cell" class="num" data-label="Pacioli">
                        {{ side(l.pacioli) }}
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :data-label="t('oldBooks.col.difference')"
                      >
                        {{ drcr(l.difference) }}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p v-if="lines.length > SHOWN">
                  {{ t('oldBooks.more', { n: lines.length - SHOWN }) }}
                </p>
              </div>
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
                  <li v-for="k in NOT_PROVEN" :key="k">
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
                <p v-if="c.heading.length">
                  {{ t('oldBooks.heading', { text: c.heading.join(' · ') }) }}
                </p>
                <p>{{ t('oldBooks.givenBy', { who: c.file.givenBy }) }}</p>
                <p class="break-all">
                  {{ t('oldBooks.fingerprint', { sha: c.file.sha256 }) }}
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
