<script setup lang="ts">
/**
 * One account's ledger for a period (a group: its whole tree): opening,
 * posted lines with the running balance, closing. Balances as the API states
 * them, checked only against themselves.
 *
 * #72 R2: opened from a statement figure, the address carries the
 * statement's own query (a cost centre or project, closing entries left
 * out, the opening from the fiscal year). They go to the view, so the
 * ledger adds up to the figure, and a chip says them; removing it shows
 * the whole ledger.
 *
 * Lead r130 (Product/UX S3): the chip says the movement as the balance
 * column does (Dr/Cr), with a cash-flow figure as that statement shows it;
 * the back link names the statement it came from (`via`, `back`).
 *
 * Task ga3 (G3 area 3, issue 146): the Report template's ledger.
 * - PageHeader: the account in the title (from the address, so it shows
 *   while it reads), back to the statement it was opened from.
 * - StatementBar with the period only (Product/UX ga3 ask 1, S2-1): it
 *   never closes on a phone, where the period is the page's only choice.
 *   The account is the page's subject, in the title, never in the bar.
 * - StateBlock: no account is its empty state, with the trial balance as
 *   its action; a failure in words with Try again.
 * - The problems are the page's one stop; the group's accounts a note.
 * - 50 lines a page (lead's OK on Q3, lib/reportPage ledgerPage): the view
 *   gives the whole period, the page shows a slice. Page 1 opens with the
 *   opening row; a later page with Brought forward; a page before the last
 *   ends with Carried forward; the last with the totals and the closing
 *   row. Every figure is the view's own. A new period starts at page 1.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { groupOwnAccounts, ledgerProblems, type LedgerView } from '../lib/views';
import { ledgerBack } from '../lib/statements';
import { t, tn } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt, day, drcr, nonZero } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import { errorWords } from '../lib/pageState';
import { LEDGER_PAGE_SIZE, ledgerPage, reportState } from '../lib/reportPage';
import { useListPage, withoutPage } from '../lib/listPage';
import Card from '../components/ui/Card.vue';
import Icon from '../components/ui/Icon.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';

const route = useRoute();
const router = useRouter();
const period = usePeriod();
const account = computed(() => (typeof route.query.account === 'string' ? route.query.account : ''));
/** #72 R2: the statement's query keys the ledger view takes. */
const FILTER_KEYS = ['costCenter', 'project', 'unassigned', 'closingEntries', 'since'] as const;
const filterQuery = computed(() => {
  const out: Record<string, string> = {};
  for (const k of FILTER_KEYS) {
    const v = route.query[k];
    if (typeof v === 'string' && v) out[k] = v;
  }
  return out;
});

const ledger = useLoad(async () =>
  (
    await api.view<{ ledger: LedgerView }>(token(), 'ledger', {
      account: account.value,
      from: period.value.from,
      to: period.value.to,
      ...filterQuery.value,
    })
  ).ledger
);
/**
 * #72 R2: the chip's words, from the answer's `filters` (what the server
 * applied), only when the address asked for something.
 */
const chip = computed(() => {
  const l = ledger.data.value;
  if (!l || !Object.keys(filterQuery.value).length) return null;
  const f = l.filters;
  if (!f) return null;
  const parts: string[] = [];
  if (f.costCenter)
    parts.push(
      f.costCenter === 'unassigned'
        ? t('ledger.filter.noCostCenter')
        : t('ledger.filter.costCenter', { name: f.costCenter })
    );
  if (f.project)
    parts.push(
      f.project === 'unassigned'
        ? t('ledger.filter.noProject')
        : t('ledger.filter.project', { name: f.project })
    );
  if (f.closingEntries === 'excluded')
    parts.push(t('ledger.filter.closingExcluded'));
  if (f.since === 'fiscalYear' && l.openingFrom)
    parts.push(t('ledger.filter.sinceFiscalYear', { date: day(l.openingFrom) }));
  if (l.movement !== undefined) {
    const moved = t('ledger.filter.movement', { amount: drcr(l.movement) });
    parts.push(
      back.value.figure !== null
        ? `${moved} ${t('ledger.filter.inCashFlow', {
            amount: amt(back.value.figure),
          })}`
        : moved
    );
  }
  return parts;
});
/** Lead r130: back to the statement it was opened from, or the trial balance. */
const back = computed(() => ledgerBack(route.query, period.value));
const BACK_WORDS = {
  pl: 'pl.title',
  bs: 'bs.title',
  cf: 'cf.title',
} as const;
const backWords = computed(() =>
  t(back.value.via ? BACK_WORDS[back.value.via] : 'nav.trialBalance')
);
function clearFilters() {
  const query: Record<string, unknown> = { ...route.query };
  for (const k of FILTER_KEYS) query[k] = undefined;
  void router.replace({ query: query as Record<string, string> });
}
const problems = computed(() => (ledger.data.value ? ledgerProblems(ledger.data.value, (s) => typeName(s)) : []));
const fx = computed(() => ledger.data.value?.foreignCurrency ?? null);
const group = computed(() => Boolean(ledger.data.value?.isGroup));
const own = computed(() => (ledger.data.value ? groupOwnAccounts(ledger.data.value) : []));
// Columns before the debit column, and in all.
const lead = computed(() => (group.value ? 5 : 4));
const width = computed(() => lead.value + 3 + (fx.value ? 2 : 0));

onMounted(() => account.value && void ledger.load());
watch(
  [account, period, () => JSON.stringify(filterQuery.value)],
  ([a, , f], [aBefore, , fBefore]) => {
    // Another account or filter starts again at page 1. Another period
    // doesn't drop `page` here (task gp3, gp2 follow-up 1): PeriodPicker
    // already did when the owner picked it, and Back brings back the old
    // period with its own page.
    if (route.query.page && (a !== aBefore || f !== fBefore))
      void router.replace({ query: withoutPage(route.query) });
    if (account.value) void ledger.load();
  }
);

const title = computed(
  () => `${t('ledger.title')}: ${ledger.data.value?.account ?? account.value}`
);
const block = computed(() =>
  account.value
    ? reportState({ data: ledger.data.value, error: ledger.error.value })
    : 'empty'
);
/** 50 lines a page; a new page moves focus to the ledger's box. */
const { page, total: lineCount } = useListPage(
  () => ledger.data.value?.lines ?? [],
  '#ledger-box',
  LEDGER_PAGE_SIZE
);
const shown = computed(() =>
  ledgerPage(ledger.data.value?.lines ?? [], page.value)
);
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <main
    class="p-3 sm:p-6 space-y-4"
    data-test="ledger"
    :data-via="back.via ?? 'tb'"
  >
    <PageHeader :back="{ to: back.to, label: backWords }">
      <template #title
        >{{ title
        }}<template v-if="fx"
          >{{ ' '
          }}<span class="text-base font-normal text-text-muted"
            >({{ fx }})</span
          ></template
        ></template
      >
    </PageHeader>
    <Notice
      v-if="problems.length"
      level="stop"
      :title="t('ledger.problems')"
      data-test="ledger-problems"
    >
      <ul class="list-disc pl-5">
        <li v-for="(p, i) in problems" :key="i">{{ t(p.key, p.params) }}</li>
      </ul>
    </Notice>
    <StatementBar
      id-base="ledger"
      :from="period.from"
      :to="period.to"
      compare="none"
      :compare-options="[]"
      compare-words="pl.compare"
    />
    <p v-if="chip" class="ledger-chip" data-test="ledger-filters">
      <span class="min-w-0"
        ><span class="font-semibold">{{ t('ledger.filters') }}</span
        >{{ ' '
        }}<span data-test="ledger-filter-parts">{{
          chip.join(' · ')
        }}</span></span
      >
      <button
        type="button"
        class="ledger-chip-clear"
        :aria-label="t('ledger.filter.clear')"
        :title="t('ledger.filter.clear')"
        data-test="ledger-filters-clear"
        @click="clearFilters"
      >
        <Icon name="x" />
      </button>
    </p>
    <Notice
      v-if="ledger.data.value?.isGroup"
      level="note"
      data-test="ledger-group"
    >
      {{
        t('ledger.group', { accounts: ledger.data.value.accounts.join(', ') })
      }}
      <span v-if="own.length" class="block" data-test="ledger-group-own">{{
        t('ledger.groupOwn', { accounts: own.join(', ') })
      }}</span>
    </Notice>

    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(ledger.error.value)"
      retry-focus="block"
      @retry="ledger.load"
    >
      <template #empty
        ><span data-test="ledger-pick">{{ t('ledger.pick') }}</span></template
      >
      <template #empty-action>
        <router-link
          :to="{ path: '/tb', query: { from: period.from, to: period.to } }"
          class="btn btn-secondary"
          data-test="ledger-to-tb"
          >{{ t('ledger.toTrialBalance') }}</router-link
        >
      </template>
      <!-- Product/UX ga3 S4-3: the box and Pager hug the table. -->
      <div v-if="ledger.data.value" class="space-y-2 box-hug-content">
        <Card id="ledger-box" as="div" class="overflow-x-auto">
          <!-- Up to 639 px (the 560 px panel and a phone) one card per row: the
           date, then every fact labelled, only empty cells left out; the
           opening, totals and closing rows are cards too. From 640 px up,
           the table. -->
          <table
            class="tbl tbl-cards tbl-cards-wide"
            role="table"
            data-test="ledger-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('ledger.col.date') }}</th>
                <th role="columnheader">{{ t('ledger.col.document') }}</th>
                <th v-if="group" role="columnheader">
                  {{ t('doc.col.account') }}
                </th>
                <th role="columnheader">{{ t('ledger.col.party') }}</th>
                <th role="columnheader">{{ t('ledger.col.remark') }}</th>
                <th class="num" role="columnheader">
                  {{ t('batch.col.debit') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('batch.col.credit') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('ledger.col.balance') }}
                </th>
                <template v-if="fx">
                  <th class="num" role="columnheader">
                    {{ t('ledger.col.foreign', { currency: fx }) }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('ledger.col.foreignBalance', { currency: fx }) }}
                  </th>
                </template>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-if="shown.first"
                class="bg-surface-subtle font-semibold"
                role="row"
                data-test="ledger-opening"
              >
                <td class="whitespace-nowrap" role="cell">
                  {{ day(ledger.data.value.from) }}
                </td>
                <!-- core2 r132b (Product/UX r132 S3-1): the Opening Entry the books
              start with is the opening, as on Trial balance: named. -->
                <td :colspan="lead + 1" role="cell">
                  {{ t('ledger.opening') }}{{ ' '
                  }}<span
                    v-if="ledger.data.value.openingEntries?.length"
                    class="font-normal text-text-muted"
                    data-test="ledger-opening-entries"
                    >{{ '(' }}{{ t('ledger.openingIncludes') }}
                    <template
                      v-for="(e, i) in ledger.data.value.openingEntries"
                      :key="e.name"
                      >{{ i ? ',' : '' }}{{ ' '
                      }}<router-link
                        :to="{
                          name: 'document',
                          params: { schemaName: 'JournalEntry', name: e.name },
                        }"
                        class="link id"
                        >{{ e.name }}</router-link
                      ></template
                    >{{ ')' }}</span
                  >
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(ledger.data.value.openingBalance) }}
                </td>
                <template v-if="fx">
                  <td class="cell-none" role="cell"></td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="
                      t('ledger.col.foreignBalance', { currency: fx })
                    "
                  >
                    {{ drcr(ledger.data.value.foreignOpeningBalance, fx) }}
                  </td>
                </template>
              </tr>
              <tr
                v-if="shown.broughtForward"
                class="text-text-muted"
                role="row"
                data-test="ledger-brought"
              >
                <td class="cell-none" role="cell"></td>
                <td :colspan="lead + 1" role="cell">
                  {{ t('gl.broughtForward') }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(shown.broughtForward.balance) }}
                </td>
                <template v-if="fx">
                  <td class="cell-none" role="cell"></td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="
                      t('ledger.col.foreignBalance', { currency: fx })
                    "
                  >
                    {{ drcr(shown.broughtForward.foreignBalance, fx) }}
                  </td>
                </template>
              </tr>
              <tr v-if="!ledger.data.value.lines.length" role="row">
                <td :colspan="width" class="text-text-muted" role="cell">
                  {{ t('ledger.empty') }}
                </td>
              </tr>
              <tr
                v-for="(l, i) in shown.lines"
                :key="shown.start + i"
                role="row"
                data-test="ledger-line"
              >
                <td class="whitespace-nowrap" role="cell">{{ day(l.date) }}</td>
                <td
                  class="whitespace-nowrap"
                  role="cell"
                  :data-label="t('ledger.col.document')"
                >
                  <router-link
                    :to="{
                      name: 'document',
                      params: {
                        schemaName: l.referenceType,
                        name: l.referenceName,
                      },
                    }"
                    class="link"
                    data-test="ledger-doc"
                    >{{
                      l.openingEntry
                        ? t('ledger.openingEntry')
                        : typeName(l.referenceType)
                    }}
                    <span class="id">{{ l.referenceName }}</span></router-link
                  >
                </td>
                <td
                  v-if="group"
                  class="whitespace-nowrap"
                  :title="l.account"
                  role="cell"
                  :data-label="t('doc.col.account')"
                  data-test="ledger-line-account"
                >
                  {{ l.account.split(' - ')[0] }}
                </td>
                <td
                  class="break-words"
                  :class="{ 'cell-none': !l.party }"
                  role="cell"
                  :data-label="t('ledger.col.party')"
                >
                  {{ l.party ?? '' }}
                </td>
                <td
                  class="max-w-xs cell-remark"
                  :class="{ 'cell-none': !l.remark }"
                  role="cell"
                  :data-label="t('ledger.col.remark')"
                >
                  {{ l.remark ?? '' }}
                </td>
                <td
                  class="num"
                  :class="{ 'cell-none': !amt(l.debit, null, true) }"
                  role="cell"
                  :data-label="t('batch.col.debit')"
                >
                  {{ amt(l.debit, null, true) }}
                </td>
                <td
                  class="num"
                  :class="{ 'cell-none': !amt(l.credit, null, true) }"
                  role="cell"
                  :data-label="t('batch.col.credit')"
                >
                  {{ amt(l.credit, null, true) }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(l.balance) }}
                </td>
                <template v-if="fx">
                  <td
                    class="num"
                    :class="{
                      'cell-none':
                        !nonZero(l.foreignDebit) && !nonZero(l.foreignCredit),
                    }"
                    role="cell"
                    :data-label="t('ledger.col.foreign', { currency: fx })"
                  >
                    {{ nonZero(l.foreignDebit) ? amt(l.foreignDebit, fx) : '' }}
                    {{
                      nonZero(l.foreignCredit)
                        ? '−' + amt(l.foreignCredit, fx)
                        : ''
                    }}
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="
                      t('ledger.col.foreignBalance', { currency: fx })
                    "
                  >
                    {{ drcr(l.foreignBalance, fx) }}
                  </td>
                </template>
              </tr>
              <tr
                v-if="shown.carriedForward"
                class="text-text-muted"
                role="row"
                data-test="ledger-carried"
              >
                <td class="cell-none" role="cell"></td>
                <td :colspan="lead + 1" role="cell">
                  {{ t('gl.carriedForward') }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(shown.carriedForward.balance) }}
                </td>
                <template v-if="fx">
                  <td class="cell-none" role="cell"></td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="
                      t('ledger.col.foreignBalance', { currency: fx })
                    "
                  >
                    {{ drcr(shown.carriedForward.foreignBalance, fx) }}
                  </td>
                </template>
              </tr>
            </tbody>
            <tfoot v-if="shown.last" role="rowgroup">
              <tr class="font-semibold" role="row">
                <td :colspan="lead" role="cell">{{ t('ledger.totals') }}</td>
                <td class="num" role="cell" :data-label="t('batch.col.debit')">
                  {{ amt(ledger.data.value.totals.debit) }}
                </td>
                <td class="num" role="cell" :data-label="t('batch.col.credit')">
                  {{ amt(ledger.data.value.totals.credit) }}
                </td>
                <td class="cell-none" role="cell"></td>
                <td v-if="fx" colspan="2" class="cell-none" role="cell"></td>
              </tr>
              <tr
                class="font-bold bg-surface-subtle"
                role="row"
                data-test="ledger-closing"
              >
                <td class="whitespace-nowrap" role="cell">
                  {{ day(ledger.data.value.to) }}
                </td>
                <td :colspan="lead + 1" role="cell">
                  {{ t('ledger.closing') }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('ledger.col.balance')"
                >
                  {{ drcr(ledger.data.value.closingBalance) }}
                </td>
                <template v-if="fx">
                  <td class="cell-none" role="cell"></td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="
                      t('ledger.col.foreignBalance', { currency: fx })
                    "
                  >
                    {{ drcr(ledger.data.value.foreignClosingBalance, fx) }}
                  </td>
                </template>
              </tr>
            </tfoot>
          </table>
        </Card>
        <Pager :total="lineCount" :page="page" :page-size="LEDGER_PAGE_SIZE">
          <template #count>{{ tn('gl.count', lineCount) }}</template>
        </Pager>
      </div>
    </StateBlock>
  </main>
</template>

<style>
.ledger-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  max-width: 100%;
  border: 1px solid var(--color-border);
  border-radius: 9999px;
  padding: 0.25rem 0.375rem 0.25rem 0.875rem;
  background: var(--color-surface-subtle);
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.ledger-chip-clear {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 9999px;
  color: var(--color-text-muted);
}
.ledger-chip-clear:hover {
  color: var(--color-text);
  background: var(--color-surface);
}
.ledger-chip-clear:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-focus);
}
.ledger-chip-clear .ui-icon {
  width: 1rem;
  height: 1rem;
}
</style>
