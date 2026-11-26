<script setup lang="ts">
/** One account's ledger for a period: opening, lines with running balance, closing. */
import { computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ledgerProblems, type LedgerView } from '../lib/views';
import { t } from '../lib/session';
import { amt, drcr, nonZero, num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/Alert.vue';
import PeriodPicker from '../components/PeriodPicker.vue';

const route = useRoute();
const period = usePeriod();
const account = computed(() => (typeof route.query.account === 'string' ? route.query.account : ''));

const ledger = useLoad(() =>
  api.view<LedgerView>(token(), 'ledger', {
    account: account.value,
    from: period.value.from,
    to: period.value.to,
  })
);
const problems = computed(() => (ledger.data.value ? ledgerProblems(ledger.data.value) : []));
const fx = computed(() => ledger.data.value?.accountCurrency ?? null);

onMounted(() => account.value && void ledger.load());
watch([account, period], () => account.value && void ledger.load());
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="ledger">
    <router-link
      :to="{ path: '/tb', query: { from: period.from, to: period.to } }"
      class="underline text-gray-700"
      >← {{ t('nav.trialBalance') }}</router-link
    >
    <h1 class="text-2xl font-semibold break-words">
      {{ t('ledger.title') }}: {{ ledger.data.value?.account ?? account }}
      <span v-if="fx" class="text-base font-normal text-gray-700"
        >({{ fx }})</span
      >
    </h1>
    <PeriodPicker :from="period.from" :to="period.to" />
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

    <div v-if="ledger.data.value" class="card overflow-x-auto">
      <table class="tbl" data-test="ledger-table">
        <thead>
          <tr>
            <th>{{ t('ledger.col.date') }}</th>
            <th>{{ t('ledger.col.document') }}</th>
            <th>{{ t('ledger.col.party') }}</th>
            <th>{{ t('ledger.col.remark') }}</th>
            <th class="num">{{ t('batch.col.debit') }}</th>
            <th class="num">{{ t('batch.col.credit') }}</th>
            <th class="num">{{ t('ledger.col.balance') }}</th>
            <template v-if="fx">
              <th class="num">
                {{ t('ledger.col.foreign', { currency: fx }) }}
              </th>
              <th class="num">{{ t('doc.col.rate') }}</th>
              <th class="num">
                {{ t('ledger.col.foreignBalance', { currency: fx }) }}
              </th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr class="bg-gray-50 font-semibold" data-test="ledger-opening">
            <td class="whitespace-nowrap">{{ ledger.data.value.fromDate }}</td>
            <td colspan="5">{{ t('ledger.opening') }}</td>
            <td class="num">{{ drcr(ledger.data.value.opening.balance) }}</td>
            <template v-if="fx">
              <td colspan="2"></td>
              <td class="num">
                {{ drcr(ledger.data.value.opening.foreignBalance, fx) }}
              </td>
            </template>
          </tr>
          <tr v-if="!ledger.data.value.lines.length">
            <td :colspan="fx ? 10 : 7" class="text-gray-600">
              {{ t('ledger.empty') }}
            </td>
          </tr>
          <tr v-for="(l, i) in ledger.data.value.lines" :key="i">
            <td class="whitespace-nowrap">{{ l.date }}</td>
            <td class="whitespace-nowrap">
              <router-link
                :to="{
                  name: 'document',
                  params: {
                    schemaName: l.referenceType,
                    name: l.referenceName,
                  },
                }"
                class="underline"
                data-test="ledger-doc"
                >{{ l.referenceType }} {{ l.referenceName }}</router-link
              >
            </td>
            <td>{{ l.party ?? '' }}</td>
            <td class="max-w-xs break-words">{{ l.remark ?? '' }}</td>
            <td class="num">{{ amt(l.debit, null, true) }}</td>
            <td class="num">{{ amt(l.credit, null, true) }}</td>
            <td class="num">{{ drcr(l.balance) }}</td>
            <template v-if="fx">
              <td class="num">
                {{ nonZero(l.foreignDebit) ? amt(l.foreignDebit, fx) : '' }}
                {{
                  nonZero(l.foreignCredit) ? '−' + amt(l.foreignCredit, fx) : ''
                }}
              </td>
              <td class="num">{{ num(l.exchangeRate) }}</td>
              <td class="num">{{ drcr(l.foreignBalance, fx) }}</td>
            </template>
          </tr>
        </tbody>
        <tfoot>
          <tr class="font-semibold">
            <td colspan="4">{{ t('ledger.totals') }}</td>
            <td class="num">{{ amt(ledger.data.value.totals.debit) }}</td>
            <td class="num">{{ amt(ledger.data.value.totals.credit) }}</td>
            <td></td>
            <td v-if="fx" colspan="3"></td>
          </tr>
          <tr class="font-bold bg-gray-50" data-test="ledger-closing">
            <td class="whitespace-nowrap">{{ ledger.data.value.toDate }}</td>
            <td colspan="5">{{ t('ledger.closing') }}</td>
            <td class="num">{{ drcr(ledger.data.value.closing.balance) }}</td>
            <template v-if="fx">
              <td colspan="2"></td>
              <td class="num">
                {{ drcr(ledger.data.value.closing.foreignBalance, fx) }}
              </td>
            </template>
          </tr>
        </tfoot>
      </table>
    </div>
  </main>
</template>
