<script setup lang="ts">
/**
 * One account's ledger for a period (a group: its whole tree): opening,
 * posted lines with the running balance, closing. Balances as the API states
 * them, checked only against themselves.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { groupOwnAccounts, ledgerProblems, type LedgerView } from '../lib/views';
import { t } from '../lib/session';
import { documentTypeName } from '../lib/docTypes';
import { amt, day, drcr, nonZero } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import PeriodPicker from '../components/PeriodPicker.vue';

const route = useRoute();
const period = usePeriod();
const account = computed(() => (typeof route.query.account === 'string' ? route.query.account : ''));

const ledger = useLoad(async () =>
  (
    await api.view<{ ledger: LedgerView }>(token(), 'ledger', {
      account: account.value,
      from: period.value.from,
      to: period.value.to,
    })
  ).ledger
);
const problems = computed(() => (ledger.data.value ? ledgerProblems(ledger.data.value, (s) => typeName(s)) : []));
const fx = computed(() => ledger.data.value?.foreignCurrency ?? null);
const group = computed(() => Boolean(ledger.data.value?.isGroup));
const own = computed(() => (ledger.data.value ? groupOwnAccounts(ledger.data.value) : []));
// Columns before the debit column, and in all.
const lead = computed(() => (group.value ? 5 : 4));
const width = computed(() => lead.value + 3 + (fx.value ? 2 : 0));

onMounted(() => account.value && void ledger.load());
watch([account, period], () => account.value && void ledger.load());
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="ledger">
    <router-link
      :to="{ path: '/tb', query: { from: period.from, to: period.to } }"
      class="link"
      >← {{ t('nav.trialBalance') }}</router-link
    >
    <h1 class="text-2xl font-semibold break-words">
      {{ t('ledger.title') }}: {{ ledger.data.value?.account ?? account }}
      <span v-if="fx" class="text-base font-normal text-text-muted"
        >({{ fx }})</span
      >
    </h1>
    <PeriodPicker :from="period.from" :to="period.to" />
    <p
      v-if="ledger.data.value?.isGroup"
      class="text-sm text-text-muted"
      data-test="ledger-group"
    >
      {{
        t('ledger.group', { accounts: ledger.data.value.accounts.join(', ') })
      }}
      <span v-if="own.length" class="block" data-test="ledger-group-own">{{
        t('ledger.groupOwn', { accounts: own.join(', ') })
      }}</span>
    </p>
    <Alert v-if="!account" tone="info">{{ t('ledger.pick') }}</Alert>
    <Alert v-if="ledger.error.value" tone="error">{{
      ledger.error.value
    }}</Alert>
    <Alert v-if="problems.length" tone="error" data-test="ledger-problems">
      <p class="font-semibold">⚠ {{ t('ledger.problems') }}</p>
      <ul class="list-disc pl-5">
        <li v-for="(p, i) in problems" :key="i">{{ t(p.key, p.params) }}</li>
      </ul>
    </Alert>

    <Card v-if="ledger.data.value" as="div" class="overflow-x-auto">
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
            class="bg-surface-subtle font-semibold"
            role="row"
            data-test="ledger-opening"
          >
            <td class="whitespace-nowrap" role="cell">
              {{ day(ledger.data.value.from) }}
            </td>
            <td :colspan="lead + 1" role="cell">{{ t('ledger.opening') }}</td>
            <td class="num" role="cell" :data-label="t('ledger.col.balance')">
              {{ drcr(ledger.data.value.openingBalance) }}
            </td>
            <template v-if="fx">
              <td class="cell-none" role="cell"></td>
              <td
                class="num"
                role="cell"
                :data-label="t('ledger.col.foreignBalance', { currency: fx })"
              >
                {{ drcr(ledger.data.value.foreignOpeningBalance, fx) }}
              </td>
            </template>
          </tr>
          <tr v-if="!ledger.data.value.lines.length" role="row">
            <td :colspan="width" class="text-text-muted" role="cell">
              {{ t('ledger.empty') }}
            </td>
          </tr>
          <tr
            v-for="(l, i) in ledger.data.value.lines"
            :key="i"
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
                >{{ typeName(l.referenceType) }}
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
            <td class="num" role="cell" :data-label="t('ledger.col.balance')">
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
                  nonZero(l.foreignCredit) ? '−' + amt(l.foreignCredit, fx) : ''
                }}
              </td>
              <td
                class="num"
                role="cell"
                :data-label="t('ledger.col.foreignBalance', { currency: fx })"
              >
                {{ drcr(l.foreignBalance, fx) }}
              </td>
            </template>
          </tr>
        </tbody>
        <tfoot role="rowgroup">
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
            <td :colspan="lead + 1" role="cell">{{ t('ledger.closing') }}</td>
            <td class="num" role="cell" :data-label="t('ledger.col.balance')">
              {{ drcr(ledger.data.value.closingBalance) }}
            </td>
            <template v-if="fx">
              <td class="cell-none" role="cell"></td>
              <td
                class="num"
                role="cell"
                :data-label="t('ledger.col.foreignBalance', { currency: fx })"
              >
                {{ drcr(ledger.data.value.foreignClosingBalance, fx) }}
              </td>
            </template>
          </tr>
        </tfoot>
      </table>
    </Card>
  </main>
</template>
