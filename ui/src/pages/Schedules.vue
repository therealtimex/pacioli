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
 *
 * Task ga7 (G3 area 8, issue 164): the List template. PageHeader with
 * Refresh; As at in StatementBar, on change (Product/UX ga7 Q2); StateBlock
 * for loading, failed and empty. Ties: an ok Alert. Doesn't tie: an
 * attention right above the schedules. The whole table, no Pager (its
 * figures are every schedule's); cards while the content is under 52 rem
 * (Product/UX ga7 S4-1).
 *
 * issue 255: above the schedules, and also when there are none: the accounts
 * for costs or income in advance that hold a balance and have no schedule. It
 * is a reminder, so the schedules can agree beside it. issues 282 and 283:
 * the schedules a cancelled or returned source stopped or changed, in the
 * server's words.
 */
import LinkedText from '../components/LinkedText.vue';
import WholeText from '../components/WholeText.vue';
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  allocationKind,
  changedSchedules,
  lastMonth,
  needsLooking,
  schedulesAgree,
  scheduleTie,
  serverWords,
  unpostedAllocation,
  type AllocationsView,
} from '../lib/assets';
import { session, t } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';

const route = useRoute();
const router = useRouter();
const asOf = computed(() =>
  typeof route.query.asOf === 'string' && route.query.asOf
    ? route.query.asOf
    : today()
);
/** #72 R1: the date applies on change, once it is whole. */
function setBar(key: string, v: string) {
  if (key === 'date')
    void router.replace({ query: { ...route.query, asOf: v || undefined } });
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
/** issue 255 and issues 282, 283: what is said above the schedules. */
const without = computed(() => [
  ...(view.data.value?.accountsWithoutSchedule ?? []).map((x) => ({
    key: x.account,
    documents: [],
    ...serverWords(x.words, session.lang),
  })),
  // Issue 319: the bills behind such a balance.
  ...(view.data.value?.billsWithoutSchedule ?? []).map((x) => ({
    key: `${x.account} ${x.name}`,
    documents: [{ schemaName: 'PurchaseInvoice', name: x.name }],
    ...serverWords(x.words, session.lang),
  })),
  ...(view.data.value?.invoicesWithoutSchedule ?? []).map((x) => ({
    key: `${x.account} ${x.name}`,
    documents: [{ schemaName: 'SalesInvoice', name: x.name }],
    ...serverWords(x.words, session.lang),
  })),
]);
/** Issue 319, Vietnam: 3387 is only for money received. */
const unpaid = computed(() =>
  (view.data.value?.unpaidDeferred ?? []).map((x) => ({
    key: `${x.account} ${x.invoice}`,
    documents: [{ schemaName: 'SalesInvoice', name: x.invoice }],
    ...serverWords(x.words, session.lang),
  }))
);
/** Issue 319: made with an older version; they still draft. */
const above = computed(() =>
  (view.data.value?.aboveSource ?? []).map((x) => ({
    key: x.schedules.join(' '),
    ...serverWords(x.words, session.lang),
  }))
);
const changed = computed(() =>
  view.data.value
    ? changedSchedules(view.data.value).map((x) => ({
        schedule: x.schedule,
        ...serverWords(x.words, session.lang),
      }))
    : []
);
const kind = (k: string) => {
  const x = allocationKind(k);
  return x.labelKey ? t(x.label) : x.label;
};
// A failed Refresh is said, not the old answer as if fresh (verifier ga7
// v4 must 1; master's DonorRestrictions pattern).
const block = computed(() =>
  reportState(
    {
      data: view.error.value ? null : view.data.value,
      error: view.error.value,
    },
    // Issue 282: with every source cancelled, an account may still not tie.
    !view.data.value?.schedules.length &&
      view.data.value?.ties !== false &&
      !changed.value.length &&
      !without.value.length &&
      !unpaid.value.length
  )
);
const refresh = () =>
  view.loading.value ? undefined : view.load({ keep: true });
onMounted(view.load);
watch(asOf, () => void view.load());
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="schedules">
    <PageHeader :title="t('schedules.title')" :intro="t('schedules.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="view.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <StatementBar
      id-base="schedules"
      :date="asOf"
      compare="none"
      :compare-options="[]"
      compare-words="pl.compare"
      @set="setBar"
    />
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <template #empty>
        <span data-test="schedules-none"
          ><WholeText
            :text="
              t('schedules.none', { date: day(view.data.value?.asOf ?? asOf) })
            "
        /></span>
      </template>
      <div v-if="view.data.value" class="space-y-4">
        <Alert
          v-if="
            view.data.value.schedules.length && schedulesAgree(view.data.value)
          "
          tone="ok"
          data-test="schedules-ties"
        >
          {{ t('schedules.ties', { date: day(view.data.value.asOf) }) }}
        </Alert>
        <Notice
          v-else-if="!schedulesAgree(view.data.value)"
          level="attention"
          data-test="schedules-no-tie"
          ><template #title
            ><WholeText
              :text="
                t('schedules.noTie', { date: day(view.data.value.asOf) })
              " /></template
          >{{ t('schedules.noTieHelp') }}</Notice
        >

        <Notice
          v-if="without.length"
          :level="needsLooking(view.data.value) ? 'attention' : 'note'"
          data-test="schedules-without"
          ><template #title
            ><WholeText
              :text="
                t('schedules.without', { date: day(view.data.value.asOf) })
              "
          /></template>
          <ul class="space-y-2">
            <li
              v-for="x in without"
              :key="x.key"
              :lang="x.lang"
              class="break-words"
              data-test="schedules-without-line"
            >
              <LinkedText :text="x.text" :documents="x.documents" />
            </li>
          </ul>
        </Notice>
        <Notice
          v-if="unpaid.length"
          level="attention"
          data-test="schedules-unpaid"
          ><template #title
            ><WholeText
              :text="
                t('schedules.unpaid', { date: day(view.data.value.asOf) })
              "
          /></template>
          <ul class="space-y-2">
            <li
              v-for="x in unpaid"
              :key="x.key"
              :lang="x.lang"
              class="break-words"
              data-test="schedules-unpaid-line"
            >
              <LinkedText :text="x.text" :documents="x.documents" />
            </li>
          </ul>
        </Notice>
        <Notice
          v-if="above.length"
          level="attention"
          :title="t('schedules.above')"
          data-test="schedules-above"
          ><ul class="space-y-2">
            <li
              v-for="x in above"
              :key="x.key"
              :lang="x.lang"
              class="break-words"
              data-test="schedules-above-line"
            >
              {{ x.text }}
            </li>
          </ul>
          <p class="mt-2">{{ t('schedules.aboveHelp') }}</p></Notice
        >
        <Notice
          v-if="changed.length"
          level="attention"
          data-test="schedules-changed"
          ><template #title>{{ t('schedules.changed') }}</template>
          <ul class="space-y-2">
            <li
              v-for="x in changed"
              :key="x.schedule"
              :lang="x.lang"
              class="break-words"
              data-test="schedules-changed-line"
            >
              {{ x.text }}
            </li>
          </ul>
        </Notice>
        <p
          v-if="!view.data.value.schedules.length"
          class="text-text-muted"
          data-test="schedules-none-below"
        >
          <WholeText
            :text="t('schedules.none', { date: day(view.data.value.asOf) })"
          />
        </p>

        <Card
          v-if="view.data.value.schedules.length"
          as="div"
          class="overflow-x-auto"
        >
          <table
            class="tbl tbl-cards tbl-cards-content"
            role="table"
            data-test="schedules-table"
          >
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
                  <!-- Product/UX ga7 ask 3 S3-1: each month whole; the range
                    may break at its dash. -->
                  <span class="whitespace-nowrap" data-test="schedule-from">{{
                    s.startMonth
                  }}</span>
                  –
                  <span class="whitespace-nowrap" data-test="schedule-to">{{
                    lastMonth(s.startMonth, s.months)
                  }}</span>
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

        <section v-if="tie.length" class="space-y-2" data-test="schedules-tie">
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
      </div>
    </StateBlock>
  </main>
</template>
