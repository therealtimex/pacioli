<script setup lang="ts">
/**
 * Home: the company, what waits for approval, the bank accounts (ledger
 * next to statement, a difference as a warning), the charts for the fiscal
 * year so far (loaded last) and the agent's last actions. Each part loads on its own, so one failing does not hide the rest.
 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  bankAccountInUse,
  referenceLink,
  type AgentActionsView,
  type BankView,
  type CompanyView,
} from '../lib/views';
import { session, t, tn } from '../lib/session';
import { day, when } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import BankAccounts from '../components/BankAccounts.vue';
import HomeCharts from '../components/HomeCharts.vue';

const router = useRouter();
const company = useLoad(async () => {
  const { company: c } = await api.view<{ company: CompanyView }>(
    token(),
    'company'
  );
  session.companyView = c;
  return c;
});
const waiting = useLoad(async () => {
  const [b, a] = await Promise.all([
    api.listBatches(token(), 'pending'),
    api.listApprovals(token(), 'pending'),
  ]);
  return { batches: b.batches.length, singles: a.approvals.length };
});
const bank = useLoad(() => api.view<BankView>(token(), 'bank'));
// Accounts never used (no statement, no lines, no balance) stay on the Bank page.
const bankShown = computed(() =>
  (bank.data.value?.accounts ?? []).filter(bankAccountInUse)
);
const bankHidden = computed(
  () => (bank.data.value?.accounts.length ?? 0) - bankShown.value.length
);
/** "2 batches and 1 single approval", leaving out a part that is zero. */
const waitingText = computed(() => {
  const w = waiting.data.value;
  if (!w) return '';
  const parts = [
    w.batches ? tn('count.batch', w.batches) : '',
    w.singles ? tn('count.single', w.singles) : '',
  ].filter(Boolean);
  return t('home.waitingCount', { what: parts.join(t('list.and')) });
});
// #35: the books closed up to …, and the way to month end.
const lock = useLoad(async () => (await api.periodLock(token())).periodLock);
const actions = useLoad(() =>
  api.view<AgentActionsView>(token(), 'agent-actions', { limit: '5' })
);

// The charts (#26) start only once the company, what waits for approval
// and the bank have answered, so they never hold those up.
const chartsReady = ref(false);
onMounted(() => {
  const first = [company.load(), waiting.load(), bank.load()];
  void actions.load();
  void lock.load();
  void Promise.allSettled(first).then(() => (chartsReady.value = true));
});
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="home">
    <Card class="p-4 sm:p-6 space-y-1" data-test="home-company">
      <Alert v-if="company.error.value" tone="error">{{
        company.error.value
      }}</Alert>
      <template v-if="company.data.value">
        <h1 class="text-2xl font-semibold">
          {{ company.data.value.companyName }}
        </h1>
        <p class="text-text-muted">
          {{ company.data.value.country }} · {{ company.data.value.currency }}
          <template v-if="company.data.value.fiscalYearStart">
            · {{ t('home.fiscalYear') }}
            {{ day(company.data.value.fiscalYearStart) }} –
            {{ day(company.data.value.fiscalYearEnd) }}
          </template>
        </p>
        <p v-if="lock.data.value" class="text-sm" data-test="home-lock">
          {{
            lock.data.value.lockDate
              ? t('close.lockedTo', { date: lock.data.value.lockDate })
              : t('close.notLocked')
          }}
          <router-link :to="{ name: 'month-end' }" class="link ml-1">{{
            t('home.monthEnd')
          }}</router-link>
        </p>
      </template>
      <p v-else-if="company.loading.value" class="text-text-muted">
        {{ t('app.loading') }}
      </p>
    </Card>

    <Card class="p-4 sm:p-6 space-y-2" data-test="home-waiting">
      <h2 class="font-semibold text-lg">{{ t('home.waiting') }}</h2>
      <Alert v-if="waiting.error.value" tone="error">{{
        waiting.error.value
      }}</Alert>
      <template v-else-if="waiting.data.value">
        <router-link
          v-if="waiting.data.value.batches + waiting.data.value.singles > 0"
          :to="{ path: '/approvals', query: { status: 'pending' } }"
          class="
            inline-block
            rounded-md
            border-2 border-status-warn-border
            bg-status-warn-surface
            text-status-warn-fg
            px-3
            py-2
            font-semibold
          "
          data-test="waiting-link"
        >
          {{ waitingText }}
          →
        </router-link>
        <p v-else class="text-text-muted">{{ t('list.emptyPending') }}</p>
      </template>
    </Card>

    <Card class="p-4 sm:p-6 space-y-2" data-test="home-bank">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold text-lg">{{ t('home.bank') }}</h2>
        <router-link to="/bank" class="text-sm link">{{
          t('home.allBank')
        }}</router-link>
      </div>
      <Alert v-if="bank.error.value" tone="error">{{ bank.error.value }}</Alert>
      <BankAccounts
        v-if="bankShown.length"
        :accounts="bankShown"
        @pick="(a) => router.push({ path: '/bank', query: { account: a } })"
      />
      <p
        v-if="bankHidden"
        class="text-sm text-text-muted"
        data-test="bank-hidden"
      >
        {{ tn('home.bankHidden', bankHidden) }}
      </p>
    </Card>

    <Card v-if="chartsReady && company.data.value" class="p-4 sm:p-6">
      <HomeCharts
        :fiscal-year-start="company.data.value.fiscalYearStart ?? null"
        :fiscal-year-end="company.data.value.fiscalYearEnd ?? null"
        :currency="company.data.value.currency"
        :bank-accounts="bankShown.map((a) => a.account)"
        :bank-failed="Boolean(bank.error.value)"
      />
    </Card>

    <Card class="p-4 sm:p-6 space-y-2" data-test="home-activity">
      <div class="flex items-center justify-between gap-2">
        <h2 class="font-semibold text-lg">{{ t('home.activity') }}</h2>
        <router-link to="/activity" class="text-sm link">{{
          t('home.allActivity')
        }}</router-link>
      </div>
      <Alert v-if="actions.error.value" tone="error">{{
        actions.error.value
      }}</Alert>
      <ul v-if="actions.data.value" class="divide-y divide-border-subtle">
        <li
          v-for="a in actions.data.value.actions"
          :key="a.idempotencyKey"
          class="py-2"
        >
          <span class="text-sm text-text-muted">{{ when(a.created) }}</span>
          {{ ' ' }}
          <span class="ml-1 font-medium">{{ a.tool }}</span>
          {{ ' ' }}
          <router-link
            v-if="referenceLink(a.referenceType, a.referenceName)"
            :to="referenceLink(a.referenceType, a.referenceName)!"
            class="ml-1 link"
            >{{ a.referenceName }}</router-link
          >
          <span class="block text-sm text-text-muted break-words">{{
            a.reason
          }}</span>
        </li>
      </ul>
    </Card>
  </main>
</template>
