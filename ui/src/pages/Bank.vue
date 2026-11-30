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
import { documentTypeName } from '../lib/docTypes';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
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
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);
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
      <Alert v-if="lines.error.value" tone="error">{{
        lines.error.value
      }}</Alert>
      <Card
        v-if="lines.data.value"
        id="bank-lines-panel"
        as="div"
        class="overflow-x-auto"
        role="tabpanel"
        :aria-labelledby="`bank-status-${status}`"
      >
        <!-- Below 480 px each line is a card (tbl-cards in styles.css); the
             roles keep it a table for screen readers. -->
        <table class="tbl tbl-cards" role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('ledger.col.date') }}</th>
              <th role="columnheader">{{ t('bank.col.description') }}</th>
              <th role="columnheader" class="num">{{ t('bank.col.in') }}</th>
              <th role="columnheader" class="num">{{ t('bank.col.out') }}</th>
              <th role="columnheader">{{ t('bank.col.match') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr v-if="!lines.data.value.lines.length" role="row">
              <td colspan="5" class="text-text-muted" role="cell">
                {{ t('list.empty') }}
              </td>
            </tr>
            <tr
              v-for="l in lines.data.value.lines"
              :key="l.name"
              :data-line="l.name"
              role="row"
            >
              <td class="whitespace-nowrap" role="cell">{{ day(l.date) }}</td>
              <td class="cell-text" role="cell" data-test="line-description">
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
                        String(l.foreignAmount ?? l.amount).replace(/^-/, ''),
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
      <p v-if="lines.data.value?.truncated" class="text-sm text-text-muted">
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
