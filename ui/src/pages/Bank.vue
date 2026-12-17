<script setup lang="ts">
/**
 * Bank accounts, and for one account its statement lines (matched / unmatched),
 * each match linking to its document (a draft says so). The description is
 * shown in full and wraps: it is often all that tells two equal lines apart.
 *
 * Task ga5 (G3 area 4, issue 160): the List template. The accounts and the
 * account's lines each load in their own StateBlock; the lines are 25 a
 * page (?page=), a new account or tab starting at page 1; the account is
 * the page's subject, picked in its table, and the tabs its only filter.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { lineCell, type BankLinesView, type BankView } from '../lib/views';
import { t, tn } from '../lib/session';
import { accountWords } from '../lib/ownerWords';
import { documentTypeName } from '../lib/docTypes';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { useListPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';
import BankAccounts from '../components/BankAccounts.vue';

const STATUSES = ['all', 'unreconciled', 'reconciled'] as const;
const route = useRoute();
const router = useRouter();
const account = computed(() => (typeof route.query.account === 'string' ? route.query.account : ''));
const status = computed(() =>
  STATUSES.includes(route.query.status as typeof STATUSES[number]) ? (route.query.status as string) : 'all'
);

const bank = useLoad(() => api.view<BankView>(token(), 'bank'));
const lines = useLoad(() =>
  api.view<BankLinesView>(token(), 'bank/lines', { account: account.value, status: status.value })
);
/** Its name on the page: an owner's without its number. */
const shownAccount = computed(() =>
  accountWords(
    account.value,
    (bank.data.value?.accounts ?? []).map((a) => a.account)
  )
);
const selected = computed(() => bank.data.value?.accounts.find((a) => a.account === account.value) ?? null);
// Line amounts are in the account's currency.
const lineCurrency = computed(() => (selected.value?.foreign ? selected.value.currency : null));

// A new account or tab starts at page 1 (no `page` in the address).
function pick(a: string) {
  void router.replace({ query: { account: a, status: status.value } });
}
function setStatus(s: string) {
  const rest = { ...route.query };
  delete rest.page;
  void router.replace({ query: { ...rest, status: s } });
}

onMounted(() => {
  void bank.load();
  if (account.value) void lines.load();
});
watch([account, status], () => account.value && void lines.load());

const accountsState = computed(() => {
  if (bank.error.value) return 'error';
  if (!bank.data.value) return 'loading';
  return bank.data.value.accounts.length ? 'ready' : 'empty';
});
const linesState = computed(() => {
  if (lines.error.value) return 'error';
  if (!lines.data.value) return 'loading';
  return lines.data.value.lines.length ? 'ready' : 'empty';
});
const { page, shown, total } = useListPage(
  () => lines.data.value?.lines ?? [],
  '#bank-lines-panel'
);
/** Refresh: the accounts, and the account's lines when one is picked. */
function refresh() {
  if (bank.loading.value || lines.loading.value) return;
  void bank.load({ keep: true });
  if (account.value) void lines.load({ keep: true });
}
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="bank">
    <PageHeader :title="t('bank.title')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="
            bank.loading.value || lines.loading.value ? 'true' : undefined
          "
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>

    <StateBlock
      :state="accountsState"
      :rows="3"
      :error="errorWords(bank.error.value)"
      empty-icon="bank"
      @retry="bank.load"
    >
      <template #empty>{{ t('bank.noAccounts') }}</template>
      <template #empty-description>{{ t('bank.noAccountsHelp') }}</template>
      <BankAccounts
        v-if="bank.data.value"
        :accounts="bank.data.value.accounts"
        :selected="account"
        @pick="pick"
      />
    </StateBlock>

    <section v-if="account" class="space-y-2" data-test="bank-lines">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-semibold text-lg break-words">
          {{ t('bank.lines', { account: shownAccount }) }}
        </h2>
        <Tabs
          :model-value="status"
          :items="
            STATUSES.map((s) => ({
              value: s,
              label: t(`bank.status.${s}`),
              attrs: { 'data-status-filter': s },
            }))
          "
          :label="t('list.filter')"
          id-base="bank-status"
          controls="bank-lines-panel"
          @update:model-value="setStatus"
        />
      </div>
      <div
        id="bank-lines-panel"
        role="tabpanel"
        :aria-labelledby="`bank-status-${status}`"
      >
        <StateBlock
          :state="linesState"
          :rows="5"
          :error="errorWords(lines.error.value)"
          retry-focus="block"
          @retry="lines.load"
        >
          <template #empty>{{ t(`bank.empty.${status}`) }}</template>
          <Card as="div" class="overflow-x-auto">
            <!-- Below 480 px each line is a card (tbl-cards in styles.css); the
                 roles keep it a table for screen readers. -->
            <table class="tbl tbl-cards bank-lines-tbl" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('ledger.col.date') }}</th>
                  <th role="columnheader">{{ t('bank.col.description') }}</th>
                  <th role="columnheader" class="num">
                    {{ t('bank.col.in') }}
                  </th>
                  <th role="columnheader" class="num">
                    {{ t('bank.col.out') }}
                  </th>
                  <th role="columnheader">{{ t('bank.col.match') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="l in shown"
                  :key="l.name"
                  :data-line="l.name"
                  role="row"
                >
                  <td class="whitespace-nowrap" role="cell">
                    {{ day(l.date) }}
                  </td>
                  <td
                    class="cell-text"
                    role="cell"
                    data-test="line-description"
                  >
                    {{ l.description ?? '' }}
                    <span
                      v-if="l.reference"
                      class="block text-xs text-text-muted"
                      >{{ l.reference }}</span
                    >
                  </td>
                  <td
                    class="num whitespace-nowrap"
                    :class="{ 'cell-none': l.direction !== 'in' }"
                    role="cell"
                    :data-label="t('bank.col.in')"
                  >
                    {{
                      l.direction === 'in'
                        ? amt(l.foreignAmount ?? l.amount, lineCurrency)
                        : ''
                    }}
                  </td>
                  <td
                    class="num whitespace-nowrap"
                    :class="{ 'cell-none': l.direction !== 'out' }"
                    role="cell"
                    :data-label="t('bank.col.out')"
                  >
                    {{
                      l.direction === 'out'
                        ? amt(
                            String(l.foreignAmount ?? l.amount).replace(
                              /^-/,
                              ''
                            ),
                            lineCurrency
                          )
                        : ''
                    }}
                  </td>
                  <td
                    class="cell-wrap"
                    role="cell"
                    :data-label="t('bank.col.match')"
                    data-test="line-match-cell"
                  >
                    <!-- Link and label both from lineCell: they cannot disagree. -->
                    <router-link
                      v-if="lineCell(l).match"
                      :to="{ name: 'document', params: lineCell(l).match! }"
                      class="link"
                      data-test="line-match"
                      >✓&nbsp;{{ typeName(lineCell(l).match!.schemaName) }}
                      <span
                        class="whitespace-nowrap"
                        data-test="line-match-name"
                        >{{
                        lineCell(l).match!.name
                        }}</span
                      ></router-link
                    >
                    <span
                      v-else-if="lineCell(l).state === 'reconciled'"
                      class="text-status-success-fg"
                      data-test="line-reconciled"
                      >✓ {{ t('bank.reconciled') }}</span
                    >
                    <span
                      v-if="lineCell(l).state === 'drafted'"
                      class="block text-xs font-semibold text-status-warn-fg"
                      data-test="line-drafted"
                      >{{ t('bank.drafted') }}</span
                    >
                    <span
                      v-else-if="lineCell(l).state === 'unmatched'"
                      class="font-semibold text-status-warn-fg"
                      data-test="line-unmatched"
                      >{{ t('bank.unmatched') }}</span
                    >
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
          <Pager :total="total" :page="page" class="mt-4">
            <template #count>{{ tn('bank.lineCount', total) }}</template>
          </Pager>
          <!-- Product/UX ga5 S4-2: right under the count, so "1–25 of 200"
               reads with "the first 200 of 340". -->
          <Notice
            v-if="lines.data.value?.truncated"
            level="note"
            class="mt-2"
            data-test="bank-truncated"
            >{{
              t('bank.truncated', {
                shown: lines.data.value.lines.length,
                total: lines.data.value.total,
              })
            }}</Notice
          >
        </StateBlock>
      </div>
    </section>
    <Notice
      v-else-if="bank.data.value?.accounts.length"
      level="note"
      data-test="bank-pick"
      >{{ t('bank.pick') }}</Notice
    >
  </main>
</template>

<style>
/* Task ga5 (G3 area 4): the statement lines stay a table from 480 px
   (design.md: the bank statement fits the panel). Between 480 and 639 px
   the description's floor (cell-text's 8.75 rem) and the cell padding are
   narrower here, and the money headings wrap, so the five columns fit 480 in every language and both
   fonts; the description still wraps, whole. */
@media (min-width: 480px) and (max-width: 639px) {
  .bank-lines-tbl .cell-text {
    min-width: 6.5rem;
  }
  .bank-lines-tbl th,
  .bank-lines-tbl td {
    padding-left: 0.375rem;
    padding-right: 0.375rem;
  }
  /* "Money in", "Money out": the headings wrap between their words (num
     keeps the figures on one line). */
  .bank-lines-tbl th.num {
    white-space: normal;
  }
}
</style>
