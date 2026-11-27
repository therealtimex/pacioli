<script setup lang="ts">
/**
 * Bank accounts, and for one account its statement lines (matched / unmatched),
 * each match linking to its document (a draft says so). The description is
 * shown in full and wraps: it is often all that tells two equal lines apart.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { lineCell, type BankLinesView, type BankView } from '../lib/views';
import { t } from '../lib/session';
import { amt } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/Alert.vue';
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
const selected = computed(() => bank.data.value?.accounts.find((a) => a.account === account.value) ?? null);
// Line amounts are in the account's currency.
const lineCurrency = computed(() => (selected.value?.foreign ? selected.value.currency : null));

function pick(a: string) {
  void router.replace({ query: { account: a, status: status.value } });
}
function setStatus(s: string) {
  void router.replace({ query: { ...route.query, status: s } });
}

onMounted(() => {
  void bank.load();
  if (account.value) void lines.load();
});
watch([account, status], () => account.value && void lines.load());
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="bank">
    <h1 class="text-2xl font-semibold">{{ t('bank.title') }}</h1>
    <Alert v-if="bank.error.value" tone="error">{{ bank.error.value }}</Alert>

    <BankAccounts
      v-if="bank.data.value"
      :accounts="bank.data.value.accounts"
      :selected="account"
      @pick="pick"
    />

    <section v-if="account" class="space-y-2" data-test="bank-lines">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-semibold text-lg break-words">
          {{ t('bank.lines', { account }) }}
        </h2>
        <div class="flex gap-1" role="group">
          <button
            v-for="s in STATUSES"
            :key="s"
            class="btn py-1"
            :class="status === s ? 'btn-primary' : 'btn-plain'"
            :aria-pressed="status === s"
            :data-status-filter="s"
            @click="setStatus(s)"
          >
            {{ t(`bank.status.${s}`) }}
          </button>
        </div>
      </div>
      <Alert v-if="lines.error.value" tone="error">{{
        lines.error.value
      }}</Alert>
      <div v-if="lines.data.value" class="card overflow-x-auto">
        <table class="tbl">
          <thead>
            <tr>
              <th>{{ t('ledger.col.date') }}</th>
              <th>{{ t('bank.col.description') }}</th>
              <th class="num">{{ t('bank.col.in') }}</th>
              <th class="num">{{ t('bank.col.out') }}</th>
              <th>{{ t('bank.col.match') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!lines.data.value.lines.length">
              <td colspan="5" class="text-gray-600">{{ t('list.empty') }}</td>
            </tr>
            <tr
              v-for="l in lines.data.value.lines"
              :key="l.name"
              :data-line="l.name"
            >
              <td class="whitespace-nowrap">{{ l.date }}</td>
              <td class="cell-text" data-test="line-description">
                {{ l.description ?? '' }}
                <span v-if="l.reference" class="block text-xs text-gray-600">{{
                  l.reference
                }}</span>
              </td>
              <td class="num whitespace-nowrap">
                {{
                  l.direction === 'in'
                    ? amt(l.foreignAmount ?? l.amount, lineCurrency)
                    : ''
                }}
              </td>
              <td class="num whitespace-nowrap">
                {{
                  l.direction === 'out'
                    ? amt(
                        String(l.foreignAmount ?? l.amount).replace(/^-/, ''),
                        lineCurrency
                      )
                    : ''
                }}
              </td>
              <td class="cell-wrap" data-test="line-match-cell">
                <!-- Link and label both from lineCell: they cannot disagree. -->
                <router-link
                  v-if="lineCell(l).match"
                  :to="{ name: 'document', params: lineCell(l).match! }"
                  class="underline"
                  data-test="line-match"
                  >✓&nbsp;{{ lineCell(l).match!.schemaName }}
                  {{ lineCell(l).match!.name }}</router-link
                >
                <span
                  v-else-if="lineCell(l).state === 'reconciled'"
                  class="text-green-800"
                  data-test="line-reconciled"
                  >✓ {{ t('bank.reconciled') }}</span
                >
                <span
                  v-if="lineCell(l).state === 'drafted'"
                  class="block text-xs font-semibold text-yellow-800"
                  data-test="line-drafted"
                  >{{ t('bank.drafted') }}</span
                >
                <span
                  v-else-if="lineCell(l).state === 'unmatched'"
                  class="font-semibold text-yellow-800"
                  data-test="line-unmatched"
                  >{{ t('bank.unmatched') }}</span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="lines.data.value?.truncated" class="text-sm text-gray-700">
        {{
          t('bank.truncated', {
            shown: lines.data.value.lines.length,
            total: lines.data.value.total,
          })
        }}
      </p>
    </section>
    <Alert v-else-if="bank.data.value" tone="info">{{ t('bank.pick') }}</Alert>
  </main>
</template>
