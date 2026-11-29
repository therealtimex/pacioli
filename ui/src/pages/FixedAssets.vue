<script setup lang="ts">
/**
 * r20: the fixed asset register as at a date (#37, GET
 * /api/view/fixed-assets?asOf). Whether it ties to the ledger first (and,
 * when it does not, each account's ledger and register balances and the
 * difference), then each asset: status, cost, accumulated depreciation, net
 * book value; an asset brought in part-way with its opening date and the
 * depreciation before it; a disposed one with the date and its entry;
 * depreciation the schedule has reached but not yet posted. The totals are
 * of the assets not disposed. Read-only. A table from 640 px; labelled cards
 * below.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  assetStatus,
  registerTie,
  unpostedDepreciation,
  type FixedAssetRegister,
} from '../lib/assets';
import { t } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';

const route = useRoute();
const router = useRouter();
const asOf = computed(() =>
  typeof route.query.asOf === 'string' && route.query.asOf
    ? route.query.asOf
    : today()
);
const form = ref(asOf.value);
watch(asOf, (v) => (form.value = v));
function apply() {
  void router.replace({ query: { ...route.query, asOf: form.value } });
}

const reg = useLoad(
  async () =>
    (
      await api.view<{ fixedAssets: FixedAssetRegister }>(
        token(),
        'fixed-assets',
        { asOf: asOf.value }
      )
    ).fixedAssets
);
const tie = computed(() => (reg.data.value ? registerTie(reg.data.value) : []));
const status = (s: string) => {
  const x = assetStatus(s);
  return { text: x.labelKey ? t(x.label) : x.label, variant: x.variant };
};
onMounted(reg.load);
watch(asOf, () => void reg.load());
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="fixed-assets">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('assets.title') }}</h1>
      <p class="text-text-muted">{{ t('assets.intro') }}</p>
    </div>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="assets-form"
      @submit.prevent="apply"
    >
      <div class="space-y-1">
        <Label for="assets-as-of">{{ t('assets.asOf') }}</Label>
        <Input
          id="assets-as-of"
          v-model="form"
          type="date"
          size="sm"
          class="tnum"
          data-test="assets-as-of"
        />
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>
    <Alert v-if="reg.error.value" tone="error">{{ reg.error.value }}</Alert>
    <Skeleton
      v-if="reg.loading.value && !reg.data.value"
      :label="t('app.loading')"
      :lines="4"
    />

    <template v-if="reg.data.value">
      <EmptyState v-if="!reg.data.value.assets.length" data-test="assets-none">
        {{ t('assets.none', { date: day(reg.data.value.asOf) }) }}
      </EmptyState>
      <template v-else>
        <!-- The tie first: plain, as an unbalanced batch is. -->
        <Alert
          v-if="reg.data.value.ledger.ties"
          tone="ok"
          data-test="assets-ties"
        >
          {{ t('assets.ties', { date: day(reg.data.value.asOf) }) }}
        </Alert>
        <Alert v-else tone="error" data-test="assets-no-tie">
          <strong
            >⚠
            {{ t('assets.noTie', { date: day(reg.data.value.asOf) }) }}</strong
          >
          {{ t('assets.noTieHelp') }}
        </Alert>

        <Card as="div" class="overflow-x-auto">
          <table class="tbl tbl-cards" role="table" data-test="assets-table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('assets.asset') }}</th>
                <th role="columnheader">{{ t('assets.inService') }}</th>
                <th class="num" role="columnheader">{{ t('assets.cost') }}</th>
                <th class="num" role="columnheader">
                  {{ t('assets.accumulated') }}
                </th>
                <th class="num" role="columnheader">{{ t('assets.nbv') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="a in reg.data.value.assets"
                :key="a.asset"
                role="row"
                :data-asset="a.asset"
                :data-status="a.status"
                data-test="asset-row"
              >
                <td role="cell" class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-medium break-words">{{ a.name }}</span>
                    <Badge
                      :variant="status(a.status).variant"
                      size="compact"
                      data-test="asset-status"
                      >{{ status(a.status).text }}</Badge
                    >
                  </div>
                  <div class="mono text-xs text-text-muted">{{ a.asset }}</div>
                  <p
                    v-if="a.opening"
                    class="text-sm text-text-muted"
                    data-test="asset-opening"
                  >
                    {{
                      t('assets.opening', {
                        date: day(a.opening.date),
                        amount: amt(a.opening.accumulatedDepreciation),
                        months: a.opening.remainingLifeMonths,
                      })
                    }}
                  </p>
                  <p
                    v-if="a.disposal"
                    class="text-sm"
                    data-test="asset-disposal"
                  >
                    {{ t('assets.disposed', { date: day(a.disposal.date) })
                    }}{{ ' ' }}
                    <router-link
                      class="link mono"
                      :to="{
                        name: 'document',
                        params: {
                          schemaName: 'JournalEntry',
                          name: a.disposal.entry,
                        },
                      }"
                      >{{ a.disposal.entry }}</router-link
                    >
                  </p>
                  <p
                    v-if="unpostedDepreciation(a)"
                    class="text-sm text-status-warn-fg"
                    data-test="asset-unposted"
                  >
                    {{
                      t('assets.unposted', {
                        amount: amt(unpostedDepreciation(a)),
                      })
                    }}
                  </p>
                </td>
                <td
                  role="cell"
                  class="tnum"
                  :data-label="t('assets.inService')"
                >
                  {{ day(a.inServiceDate) }}
                  <span class="block text-xs text-text-muted">{{
                    t('assets.life', { months: a.usefulLifeMonths })
                  }}</span>
                </td>
                <td role="cell" class="num" :data-label="t('assets.cost')">
                  {{ amt(a.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.accumulated')"
                >
                  {{ amt(a.accumulatedDepreciation) }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.nbv')">
                  {{ amt(a.netBookValue) }}
                </td>
              </tr>
              <tr
                role="row"
                class="font-semibold bg-surface-subtle"
                data-test="assets-totals"
              >
                <td role="cell">
                  {{ t('assets.totals') }}
                  <span class="block text-xs font-normal text-text-muted">{{
                    t('assets.totalsHelp')
                  }}</span>
                </td>
                <td role="cell" class="cell-none"></td>
                <td role="cell" class="num" :data-label="t('assets.cost')">
                  {{ amt(reg.data.value.totals.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.accumulated')"
                >
                  {{ amt(reg.data.value.totals.accumulatedDepreciation) }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.nbv')">
                  {{ amt(reg.data.value.totals.netBookValue) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>

        <section class="space-y-2" data-test="assets-tie">
          <h2 class="text-lg font-semibold">{{ t('assets.tie.title') }}</h2>
          <Card as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('tie.account') }}</th>
                  <th class="num" role="columnheader">{{ t('tie.ledger') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('assets.tie.register') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('tie.difference') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="r in tie"
                  :key="r.account"
                  role="row"
                  :class="{ 'text-status-danger-fg font-semibold': !r.ties }"
                  :data-ties="r.ties ? 'yes' : 'no'"
                  data-test="tie-row"
                >
                  <td role="cell">
                    <span class="break-words">{{ r.account }}</span>
                    <span class="block text-xs text-text-muted font-normal">{{
                      t(r.kindKey)
                    }}</span>
                  </td>
                  <td role="cell" class="num" :data-label="t('tie.ledger')">
                    {{ amt(r.ledger) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('assets.tie.register')"
                  >
                    {{ amt(r.expected) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('tie.difference')"
                    data-test="tie-difference"
                  >
                    {{ r.ties ? '—' : amt(r.difference) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </section>
      </template>
    </template>
  </main>
</template>
