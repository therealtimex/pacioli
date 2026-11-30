<script setup lang="ts">
/**
 * #21, `#/till/sessions/:name` (STUB route: GET
 * api/view/till-sessions/:name): one till session. Its sales; once its
 * closing is requested, the till section as stored in its batch; once
 * posted, #21's "done when": the ledger (posted invoices with the session's
 * id, payments by account, the till cash account) against the approved
 * till section, equal at the minor unit or each difference shown, as the
 * stock tie is.
 */
import { computed, onMounted, watch } from 'vue';
import { sign, tillStatusKey, type TillSession } from '../lib/till';
import { t } from '../lib/session';
import { amt, when } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import OwnerRunLine from '../components/till/OwnerRunLine.vue';
import SalesList from '../components/till/SalesList.vue';
import TillSectionCard from '../components/till/TillSectionCard.vue';

const props = defineProps<{ name: string }>();
usePageTitle(() => t('till.session.title', { session: props.name }));

const s = useLoad(
  async () =>
    (
      await api.view<{ session: TillSession }>(
        token(),
        `till-sessions/${encodeURIComponent(props.name)}`
      )
    ).session
);
onMounted(s.load);
watch(() => props.name, () => void s.load());
const cur = computed(() => s.data.value?.currency ?? null);
const tieLabel = (r: NonNullable<TillSession['tie']>['rows'][number]) =>
  r.key === 'method'
    ? t('till.tie.row.method', { method: r.method ?? '', account: r.account ?? '' })
    : r.key === 'cashAccount'
    ? t('till.tie.row.cashAccount', { account: r.account ?? '' })
    : t(`till.tie.row.${r.key}`);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="till-session">
    <router-link class="link" :to="{ name: 'till-sessions' }"
      >← {{ t('till.sessions.title') }}</router-link
    >
    <h1 class="text-2xl font-semibold">
      {{ t('till.session.title', { session: name }) }}
    </h1>
    <OwnerRunLine />
    <Alert v-if="s.error.value" tone="error">{{ s.error.value }}</Alert>
    <Skeleton
      v-if="s.loading.value && !s.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="s.data.value">
      <p class="text-sm text-text-muted">
        {{
          t('till.sessionLine', {
            session: s.data.value.name,
            at: when(s.data.value.openedAt),
            cashier: s.data.value.cashier,
          })
        }}
        · {{ t(tillStatusKey(s.data.value.status) ?? s.data.value.status) }}
        <router-link
          v-if="s.data.value.batch"
          class="link id ml-1"
          :to="{ name: 'detail', params: { id: s.data.value.batch } }"
          >{{ s.data.value.batch }}</router-link
        >
      </p>

      <template v-if="s.data.value.tie">
        <Alert v-if="s.data.value.tie.ties" tone="ok" data-test="till-ties">{{
          t('till.tie.tiesLong')
        }}</Alert>
        <Alert v-else tone="warn" data-test="till-no-tie">
          <strong>{{ t('till.tie.differsLong') }}</strong>
          {{ t('till.tie.differsHelp') }}
        </Alert>
        <Card as="div" class="overflow-x-auto">
          <table class="tbl tbl-cards" role="table" data-test="till-tie">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('till.tie.what') }}</th>
                <th class="num" role="columnheader">
                  {{ t('till.tie.approved') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('till.tie.ledger') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('till.tie.difference') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(r, i) in s.data.value.tie.rows"
                :key="i"
                role="row"
                :class="{
                  'text-status-warn-fg font-semibold': sign(r.difference) !== 0,
                }"
                data-test="till-tie-row"
              >
                <td role="cell">{{ tieLabel(r) }}</td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('till.tie.approved')"
                >
                  {{ amt(r.approved, cur) }}
                </td>
                <td class="num" role="cell" :data-label="t('till.tie.ledger')">
                  {{ amt(r.ledger, cur) }}
                </td>
                <td
                  class="num"
                  role="cell"
                  :data-label="t('till.tie.difference')"
                >
                  {{ amt(r.difference, cur) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </template>
      <Alert
        v-else-if="s.data.value.status !== 'posted'"
        tone="info"
        data-test="till-tie-not-yet"
        >{{ t('till.tie.notYetLong') }}</Alert
      >

      <TillSectionCard
        v-if="s.data.value.section"
        :section="s.data.value.section"
        source="stored"
      />

      <Card class="p-4 space-y-3">
        <h2 class="font-semibold text-lg">{{ t('till.sales.title') }}</h2>
        <SalesList
          :sales="s.data.value.sales"
          :currency="s.data.value.currency"
          :open="false"
        />
      </Card>
    </template>
  </main>
</template>
