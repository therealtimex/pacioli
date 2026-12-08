<script setup lang="ts">
/** Trial balance for a period, plain or TT133; every account (a TT133 group too) opens its ledger. */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { trialBalanceRows, type PlainTrialBalance, type Tt133TrialBalance } from '../lib/views';
import { t } from '../lib/session';
import { amt } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePeriod } from '../lib/period';
import Alert from '../components/ui/Alert.vue';
import Tabs from '../components/ui/Tabs.vue';
import Card from '../components/ui/Card.vue';
import PeriodPicker from '../components/PeriodPicker.vue';

const route = useRoute();
const router = useRouter();
// Literal class names, so the Tailwind purge keeps them.
const INDENT = ['pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16'];
const period = usePeriod();
const format = computed(() => (route.query.format === 'tt133' ? 'tt133' : 'plain'));

const tb = useLoad(async () =>
  (
    await api.view<{ trialBalance: PlainTrialBalance | Tt133TrialBalance }>(
      token(),
      'trial-balance',
      { from: period.value.from, to: period.value.to, format: format.value }
    )
  ).trialBalance
);
const view = computed(() => (tb.data.value ? trialBalanceRows(tb.data.value) : null));

function setFormat(f: 'plain' | 'tt133') {
  void router.replace({ query: { ...route.query, format: f } });
}
function ledgerLink(account: string) {
  return { path: '/ledger', query: { account, from: period.value.from, to: period.value.to } };
}

onMounted(tb.load);
watch([period, format], () => void tb.load());
</script>

<template>
  <main
    class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4"
    data-test="trial-balance"
  >
    <h1 class="text-2xl font-semibold">{{ t('tb.title') }}</h1>
    <div class="flex flex-wrap items-end gap-4">
      <PeriodPicker :from="period.from" :to="period.to" />
      <Tabs
        :model-value="format"
        :items="
          (['plain', 'tt133'] as const).map((f) => ({
            value: f,
            label: t(`tb.format.${f}`),
            attrs: { 'data-format': f },
          }))
        "
        :label="t('tb.format')"
        id-base="tb-format"
        controls="tb-panel"
        @update:model-value="(f) => setFormat(f as 'plain' | 'tt133')"
      />
    </div>

    <Alert v-if="tb.error.value" tone="error">{{ tb.error.value }}</Alert>
    <p v-if="tb.loading.value && !view" class="text-text-muted">
      {{ t('app.loading') }}
    </p>
    <Alert v-if="view && !view.balanced" tone="error" data-test="tb-unbalanced">
      <strong>⚠ {{ t('tb.unbalanced') }}</strong>
    </Alert>

    <Card
      v-if="view"
      id="tb-panel"
      tabindex="0"
      as="div"
      class="overflow-x-auto box-hug"
      role="tabpanel"
      :aria-labelledby="`tb-format-${format}`"
    >
      <table class="tbl" data-test="tb-table">
        <thead>
          <tr>
            <th rowspan="2">{{ t('tb.col.account') }}</th>
            <th colspan="2" class="text-center">{{ t('tb.col.opening') }}</th>
            <th colspan="2" class="text-center">{{ t('tb.col.period') }}</th>
            <th colspan="2" class="text-center">{{ t('tb.col.closing') }}</th>
          </tr>
          <tr>
            <template v-for="i in 3" :key="`h${i}`">
              <th class="num">{{ t('batch.col.debit') }}</th>
              <th class="num">{{ t('batch.col.credit') }}</th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!view.rows.length">
            <td colspan="7" class="text-text-muted">{{ t('tb.empty') }}</td>
          </tr>
          <tr
            v-for="r in view.rows"
            :key="r.account"
            :class="r.isGroup ? 'bg-surface-subtle font-semibold' : ''"
          >
            <!-- Product/UX's U1 recheck 1 (lead r106): a long account name
                 wraps at its spaces, so the six figures fit 720 px of
                 content (1024 with the sidebar) in either font. -->
            <td class="tb-account">
              <span
                class="inline-block"
                :class="INDENT[Math.min(r.level, INDENT.length - 1)]"
              >
                <router-link
                  :to="ledgerLink(r.account)"
                  class="link"
                  :data-test="r.isGroup ? 'tb-group' : 'tb-account'"
                >
                  {{ r.label }}
                </router-link>
              </span>
            </td>
            <td class="num">{{ amt(r.openingDebit, null, true) }}</td>
            <td class="num">{{ amt(r.openingCredit, null, true) }}</td>
            <td class="num">{{ amt(r.debit, null, true) }}</td>
            <td class="num">{{ amt(r.credit, null, true) }}</td>
            <td class="num">{{ amt(r.closingDebit, null, true) }}</td>
            <td class="num">{{ amt(r.closingCredit, null, true) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr
            :class="
              view.balanced
                ? 'font-semibold'
                : 'font-bold bg-status-danger-surface text-status-danger-fg'
            "
            data-test="tb-total"
          >
            <td>{{ t('batch.total') }}</td>
            <td class="num">{{ amt(view.totals.openingDebit) }}</td>
            <td class="num">{{ amt(view.totals.openingCredit) }}</td>
            <td class="num">{{ amt(view.totals.debit) }}</td>
            <td class="num">{{ amt(view.totals.credit) }}</td>
            <td class="num">{{ amt(view.totals.closingDebit) }}</td>
            <td class="num">{{ amt(view.totals.closingCredit) }}</td>
          </tr>
        </tfoot>
      </table>
    </Card>
  </main>
</template>

<style>
.tb-account {
  min-width: 9rem;
}
</style>
