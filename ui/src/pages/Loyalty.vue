<script setup lang="ts">
/**
 * r20: the loyalty programs (#16, GET /api/view/loyalty-programs): each
 * program's dates, tiers (points per unit of the invoice total, from a
 * minimum spent), what a point is worth, how long points last, how many
 * customers are enrolled and how often it was used. Disabled programs on
 * request. A customer's points are on their own page, from the contact
 * page (CustomerLoyalty.vue). Read-only.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh); "Show disabled" in a FilterBar (Clear hides them
 * again); the programs in StateBlock, its empty state today's words. No
 * Pager for them: a company has a program or two. The customers issue 290
 * names have one, five a page.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ForeignSalePoints, LoyaltyProgram } from '../lib/lists';
import { session, t, tn } from '../lib/session';
import { amt, dateRangeDays } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { focusFirstFilter, useListPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Notice from '../components/ui/Notice.vue';
import Pager from '../components/ui/Pager.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const route = useRoute();
const router = useRouter();
const withDisabled = computed(() => route.query.disabled === '1');
function setDisabled(on: boolean) {
  void router.replace({
    query: { ...route.query, disabled: on ? '1' : undefined },
  });
}
function toggleDisabled(e: Event) {
  setDisabled((e.target as HTMLInputElement).checked);
}
function clearDisabled() {
  setDisabled(false);
  focusFirstFilter('loyalty-disabled');
}

const programs = useLoad(
  async () =>
    (
      await api.view<{
        loyaltyPrograms: { count: number; loyaltyPrograms: LoyaltyProgram[] };
      }>(token(), 'loyalty-programs', {
        includeDisabled: withDisabled.value ? 'true' : undefined,
      })
    ).loyaltyPrograms.loyaltyPrograms
);
/** Issue 290: customers whose sales in another currency have other points
 * than the rule's. Beside the programs, so its failure hides none of them. */
const foreign = useLoad(
  async () =>
    (
      await api.view<{ foreignSalePoints: ForeignSalePoints }>(
        token(),
        'foreign-sale-points'
      )
    ).foreignSalePoints
);
/** A few at a time: the programs are what the page is for (Product/UX). */
const FEW = 5;
const {
  page: foreignPage,
  shown: foreignShown,
  total: foreignTotal,
} = useListPage(
  () =>
    [...(foreign.data.value?.customers ?? [])].sort((a, b) =>
      a.party.localeCompare(b.party, session.lang, { numeric: true })
    ),
  '#loyalty-foreign-list',
  FEW
);
function load() {
  void programs.load();
  void foreign.load();
}
onMounted(load);
watch(withDisabled, () => void programs.load());
/** StateBlock's state: a failure, still loading, none, or the programs. */
const block = computed(() => {
  if (programs.error.value) return 'error';
  if (!programs.data.value) return 'loading';
  return programs.data.value.length ? 'ready' : 'empty';
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="loyalty">
    <PageHeader :title="t('loyalty.title')" :intro="t('loyalty.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="programs.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="load"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <FilterBar
      :active="withDisabled ? 1 : 0"
      id-base="loyalty-filters"
      @clear="clearDisabled"
    >
      <label class="flex items-center gap-2 text-sm">
        <input
          id="loyalty-disabled"
          :checked="withDisabled"
          type="checkbox"
          data-test="loyalty-disabled"
          @change="toggleDisabled"
        />
        {{ t('lists.showDisabled') }}
      </label>
    </FilterBar>
    <StateBlock
      :state="block"
      :rows="3"
      :error="errorWords(programs.error.value)"
      retry-focus="block"
      @retry="programs.load"
    >
      <template #empty
        ><span data-test="loyalty-none">{{ t('loyalty.none') }}</span></template
      >
      <div class="space-y-4">
        <Notice
          v-if="foreign.error.value"
          level="note"
          data-test="loyalty-foreign-failed"
          >{{ t('loyalty.foreign.failed') }}</Notice
        >
        <Notice
          v-else-if="foreign.data.value?.count"
          level="attention"
          :title="t('loyalty.foreign.title')"
          data-test="loyalty-foreign-customers"
        >
          <ul id="loyalty-foreign-list" class="space-y-1 my-1">
            <li v-for="c in foreignShown" :key="c.party" class="break-words">
              <router-link
                class="link"
                :to="{ name: 'customer-loyalty', params: { party: c.party } }"
                >{{ c.party }}</router-link
              >
            </li>
          </ul>
          <Pager :total="foreignTotal" :page="foreignPage" :page-size="FEW">
            <template #count>{{
              tn('loyalty.foreign.customers', foreignTotal)
            }}</template>
          </Pager>
          <p class="mt-2">
            {{ t('loyalty.foreign.open') }} {{ t('loyalty.foreign.why') }}
          </p>
        </Notice>
        <Card
          v-for="p in programs.data.value"
          :key="p.name"
          class="p-4 space-y-3"
          :data-program="p.name"
          data-test="loyalty-program"
        >
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-semibold break-words">{{ p.name }}</h2>
            <Badge
              :variant="p.enabled ? 'success' : 'outline'"
              size="compact"
              data-test="loyalty-enabled"
              >{{ p.enabled ? t('lists.enabled') : t('lists.disabled') }}</Badge
            >
          </div>
          <dl class="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div class="flex gap-2">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('loyalty.dates') }}:
              </dt>
              <dd class="tnum">
                <template
                  v-for="(d, k) in dateRangeDays(p.fromDate, p.toDate)"
                  :key="k"
                  ><template v-if="k">{{ ' – ' }}</template
                  ><span class="whitespace-nowrap">{{ d }}</span></template
                ><template v-if="!p.fromDate && !p.toDate">—</template>
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('loyalty.pointValue') }}:
              </dt>
              <dd class="tnum" data-test="loyalty-point-value">
                {{ amt(p.pointValue) }}
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('loyalty.expiry') }}:
              </dt>
              <dd data-test="loyalty-expiry">
                {{
                  p.expiryDays
                    ? t('loyalty.expiryDays', { days: p.expiryDays })
                    : t('loyalty.noExpiry')
                }}
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('loyalty.customers') }}:
              </dt>
              <dd class="tnum" data-test="loyalty-customers">
                {{ p.customers }}
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('loyalty.uses') }}:
              </dt>
              <dd class="tnum">
                {{
                  p.maximumUse
                    ? t('lists.usedOf', { used: p.used, max: p.maximumUse })
                    : t('lists.usedNoLimit', { used: p.used })
                }}
              </dd>
            </div>
            <div class="flex gap-2 min-w-0">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('loyalty.expenseAccount') }}:
              </dt>
              <dd class="break-words min-w-0">{{ p.expenseAccount }}</dd>
            </div>
          </dl>
          <div class="space-y-1">
            <h3 class="text-sm font-semibold">{{ t('loyalty.tiers') }}</h3>
            <ul class="text-sm space-y-1" data-test="loyalty-tiers">
              <li v-for="(tier, i) in p.tiers" :key="i" class="break-words">
                <span class="font-medium">{{
                  tier.name ?? t('loyalty.tierUnnamed')
                }}</span
                >{{ ' ' }}
                <span class="text-text-muted">{{
                  t('loyalty.tier', {
                    points: tier.pointsPerUnit,
                    from: amt(tier.minimumSpent),
                  })
                }}</span>
              </li>
            </ul>
          </div>
        </Card>
        <Notice level="note" data-test="loyalty-basis">{{
          t('loyalty.basis')
        }}</Notice>
      </div>
    </StateBlock>
  </main>
</template>
