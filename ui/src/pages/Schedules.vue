<script setup lang="ts">
/**
 * r20: prepaid expense and deferred revenue schedules as at a date (#38,
 * GET /api/view/allocations?asOf). Whether the balance accounts tie to the
 * schedules' remaining amounts first (and, when they do not, each account's
 * ledger and remaining and the difference), then each schedule: its kind
 * and source document (or the opening it was brought in at), its accounts,
 * months, monthly amount, months ended, posted and remaining, and what it
 * has reached but not yet posted. Read-only. A table from 640 px; labelled
 * cards below.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  allocationKind,
  lastMonth,
  scheduleTie,
  unpostedAllocation,
  type AllocationsView,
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

const view = useLoad(
  async () =>
    (
      await api.view<{ allocations: AllocationsView }>(token(), 'allocations', {
        asOf: asOf.value,
      })
    ).allocations
);
const tie = computed(() => (view.data.value ? scheduleTie(view.data.value) : []));
const kind = (k: string) => {
  const x = allocationKind(k);
  return x.labelKey ? t(x.label) : x.label;
};
onMounted(view.load);
watch(asOf, () => void view.load());
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="schedules">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('schedules.title') }}</h1>
      <p class="text-text-muted">{{ t('schedules.intro') }}</p>
    </div>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="schedules-form"
      @submit.prevent="apply"
    >
      <div class="space-y-1">
        <Label for="schedules-as-of">{{ t('assets.asOf') }}</Label>
        <Input
          id="schedules-as-of"
          v-model="form"
          type="date"
          size="sm"
          class="tnum"
          data-test="schedules-as-of"
        />
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>
    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Skeleton
      v-if="view.loading.value && !view.data.value"
      :label="t('app.loading')"
      :lines="4"
    />

    <template v-if="view.data.value">
      <EmptyState
        v-if="!view.data.value.schedules.length"
        data-test="schedules-none"
      >
        {{ t('schedules.none', { date: day(view.data.value.asOf) }) }}
      </EmptyState>
      <template v-else>
        <Alert v-if="view.data.value.ties" tone="ok" data-test="schedules-ties">
          {{ t('schedules.ties', { date: day(view.data.value.asOf) }) }}
        </Alert>
        <Alert v-else tone="error" data-test="schedules-no-tie">
          <strong
            >⚠
            {{
              t('schedules.noTie', { date: day(view.data.value.asOf) })
            }}</strong
          >
          {{ t('schedules.noTieHelp') }}
        </Alert>

        <Card as="div" class="overflow-x-auto">
          <table class="tbl tbl-cards" role="table" data-test="schedules-table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('schedules.schedule') }}</th>
                <th role="columnheader">{{ t('schedules.months') }}</th>
                <th class="num" role="columnheader">
                  {{ t('schedules.total') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('schedules.monthly') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('schedules.posted') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('schedules.remaining') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="s in view.data.value.schedules"
                :key="s.schedule"
                role="row"
                :data-schedule="s.schedule"
                data-test="schedule-row"
              >
                <td role="cell" class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="mono font-medium">{{ s.schedule }}</span>
                    <Badge
                      :variant="
                        s.kind === 'Deferred Revenue' ? 'info' : 'default'
                      "
                      size="compact"
                      data-test="schedule-kind"
                      >{{ kind(s.kind) }}</Badge
                    >
                  </div>
                  <p class="text-sm text-text-muted break-words">
                    {{ s.balanceAccount }} → {{ s.targetAccount }}
                  </p>
                  <p
                    v-if="s.source"
                    class="text-sm"
                    data-test="schedule-source"
                  >
                    {{ t('schedules.source') }}{{ ' ' }}
                    <router-link
                      class="link mono"
                      :to="{
                        name: 'document',
                        params: {
                          schemaName: s.source.schemaName,
                          name: s.source.name,
                        },
                      }"
                      >{{ s.source.name }}</router-link
                    >
                  </p>
                  <p
                    v-if="s.openingDate"
                    class="text-sm text-text-muted"
                    data-test="schedule-opening"
                  >
                    {{ t('schedules.opening', { date: day(s.openingDate) }) }}
                  </p>
                  <p
                    v-if="unpostedAllocation(s)"
                    class="text-sm text-status-warn-fg"
                    data-test="schedule-unposted"
                  >
                    {{
                      t('schedules.unposted', {
                        amount: amt(unpostedAllocation(s)),
                      })
                    }}
                  </p>
                </td>
                <td
                  role="cell"
                  class="tnum"
                  :data-label="t('schedules.months')"
                >
                  {{ s.startMonth }} – {{ lastMonth(s.startMonth, s.months) }}
                  <span class="block text-xs text-text-muted">{{
                    t('schedules.monthsEnded', {
                      ended: s.monthsEnded,
                      months: s.months,
                    })
                  }}</span>
                </td>
                <td role="cell" class="num" :data-label="t('schedules.total')">
                  {{ amt(s.total) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('schedules.monthly')"
                >
                  {{ amt(s.monthly) }}
                </td>
                <td role="cell" class="num" :data-label="t('schedules.posted')">
                  {{ amt(s.posted) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('schedules.remaining')"
                >
                  {{ amt(s.remaining) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>

        <section class="space-y-2" data-test="schedules-tie">
          <h2 class="text-lg font-semibold">{{ t('schedules.tie.title') }}</h2>
          <Card as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('tie.account') }}</th>
                  <th class="num" role="columnheader">{{ t('tie.ledger') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('schedules.remaining') }}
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
                  <td role="cell" class="break-words">{{ r.account }}</td>
                  <td role="cell" class="num" :data-label="t('tie.ledger')">
                    {{ amt(r.ledger) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('schedules.remaining')"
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
