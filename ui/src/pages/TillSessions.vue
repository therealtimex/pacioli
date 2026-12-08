<script setup lang="ts">
/**
 * #21, `#/till/sessions` (GET api/view/till-sessions): every
 * till session, newest first: open, closing requested (awaiting approval),
 * approved, posted or rejected; its batch; and, once posted, whether the
 * ledger ties to what was approved (the session's page shows the tie).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  TILL_STATUSES,
  tillLabel,
  tillStatusKey,
  type TillSessionRow,
} from '../lib/till';
import { session, t } from '../lib/session';
import { amt, whenBare, zoned } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import OwnerRunLine from '../components/till/OwnerRunLine.vue';
import CashierMark from '../components/till/CashierMark.vue';

usePageTitle(() => t('till.sessions.title'));

const route = useRoute();
const router = useRouter();
const status = computed(() =>
  typeof route.query.status === 'string' ? route.query.status : ''
);
const rows = useLoad(
  async () =>
    (
      await api.view<{ sessions: TillSessionRow[] }>(token(), 'till-sessions', {
        status: status.value,
      })
    ).sessions
);
onMounted(rows.load);
watch(status, () => void rows.load());
function setStatus(v: string) {
  void router.replace({ query: { ...route.query, status: v || undefined } });
}
const VARIANT: Record<string, 'info' | 'warning' | 'success' | 'danger' | 'outline'> = {
  open: 'info',
  closingRequested: 'warning',
  approved: 'outline',
  posted: 'success',
  rejected: 'danger',
  closed: 'success',
};
</script>

<template>
  <main
    class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4"
    data-test="till-sessions"
  >
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h1 class="text-2xl font-semibold">{{ t('till.sessions.title') }}</h1>
      <router-link class="link text-sm" :to="{ name: 'till' }">{{
        t('till.toTill')
      }}</router-link>
    </header>
    <!-- #65 P2: a cashier gets their own sessions only (the server's). -->
    <p class="text-text-muted" data-test="till-sessions-intro">
      {{
        t(
          session.role === 'cashier'
            ? 'till.sessions.introCashier'
            : 'till.sessions.intro'
        )
      }}
    </p>
    <OwnerRunLine />
    <div class="space-y-1">
      <Label for="till-status">{{ t('till.sessions.status') }}</Label>
      <Select
        id="till-status"
        :model-value="status"
        data-test="till-status"
        @update:model-value="setStatus"
      >
        <option value="">{{ t('till.sessions.all') }}</option>
        <option v-for="s in TILL_STATUSES" :key="s" :value="s">
          {{ t(`till.status.${s}`) }}
        </option>
      </Select>
    </div>
    <Alert v-if="rows.error.value" tone="error">{{ rows.error.value }}</Alert>
    <Skeleton
      v-if="rows.loading.value && !rows.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <p
      v-if="rows.data.value && !rows.data.value.length"
      class="text-text-muted"
      data-test="till-sessions-none"
    >
      {{ t('till.sessions.none') }}
    </p>
    <Card v-if="rows.data.value?.length" as="div" class="overflow-x-auto">
      <table class="tbl tbl-cards" role="table" data-test="till-sessions-table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('till.col.session') }}</th>
            <th role="columnheader">{{ t('till.col.till') }}</th>
            <th role="columnheader">{{ t('till.col.cashier') }}</th>
            <th role="columnheader">{{ zoned(t('till.col.opened')) }}</th>
            <th role="columnheader">{{ zoned(t('till.col.closed')) }}</th>
            <th class="num" role="columnheader">{{ t('till.col.sales') }}</th>
            <th class="num" role="columnheader">{{ t('till.col.total') }}</th>
            <th role="columnheader">{{ t('till.col.status') }}</th>
            <th role="columnheader">{{ t('till.col.tie') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="r in rows.data.value"
            :key="r.name"
            role="row"
            :data-session="r.name"
            data-test="till-session-row"
          >
            <td role="cell">
              <router-link
                class="link id whitespace-nowrap"
                :to="{ name: 'till-session', params: { name: r.name } }"
                >{{ r.name }}</router-link
              >
            </td>
            <td role="cell" :data-label="t('till.col.till')">
              {{ tillLabel(r.till) }}
            </td>
            <td
              role="cell"
              :data-label="t('till.col.cashier')"
              data-test="till-session-cashier"
            >
              {{ r.cashier }}<CashierMark :login="r.cashierLogin" />
            </td>
            <td
              class="tnum"
              role="cell"
              :data-label="zoned(t('till.col.opened'))"
            >
              {{ whenBare(r.openedAt) }}
            </td>
            <td
              class="tnum"
              role="cell"
              :data-label="zoned(t('till.col.closed'))"
            >
              {{ whenBare(r.closedAt) }}
            </td>
            <td class="num" role="cell" :data-label="t('till.col.sales')">
              {{ r.sales }}
            </td>
            <td class="num" role="cell" :data-label="t('till.col.total')">
              {{ amt(r.total, r.currency) }}
            </td>
            <td role="cell" :data-label="t('till.col.status')">
              <Badge :variant="VARIANT[r.status] ?? 'outline'">{{
                t(tillStatusKey(r.status) ?? r.status)
              }}</Badge>
              {{ ' ' }}
              <!-- A cashier doesn't open approvals: the id only. -->
              <span
                v-if="r.batch && session.role === 'cashier'"
                class="id ml-1 text-sm whitespace-nowrap"
                data-test="till-session-batch"
                >{{ r.batch }}</span
              >
              <router-link
                v-else-if="r.batch"
                class="link id ml-1 text-sm whitespace-nowrap"
                :to="{ name: 'detail', params: { id: r.batch } }"
                data-test="till-session-batch"
                >{{ r.batch }}</router-link
              >
            </td>
            <td
              role="cell"
              :data-label="t('till.col.tie')"
              data-test="till-session-tie"
            >
              <span v-if="r.ties === null" class="text-text-muted">{{
                t('till.tie.notYet')
              }}</span>
              <span v-else-if="r.ties" class="text-status-success-fg"
                >✓ {{ t('till.tie.ties') }}</span
              >
              <span v-else class="text-status-danger-fg font-semibold"
                >⚠ {{ t('till.tie.differs') }}</span
              >
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
  </main>
</template>
