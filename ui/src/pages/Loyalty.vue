<script setup lang="ts">
/**
 * r20: the loyalty programs (#16, GET /api/view/loyalty-programs): each
 * program's dates, tiers (points per unit of the invoice total, from a
 * minimum spent), what a point is worth, how long points last, how many
 * customers are enrolled and how often it was used. Disabled programs on
 * request. A customer's points are on their own page, from the contact
 * page (CustomerLoyalty.vue). Read-only.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { LoyaltyProgram } from '../lib/lists';
import { t } from '../lib/session';
import { amt, dateRange } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Skeleton from '../components/ui/Skeleton.vue';

const route = useRoute();
const router = useRouter();
const withDisabled = computed(() => route.query.disabled === '1');
function toggleDisabled(e: Event) {
  const on = (e.target as HTMLInputElement).checked;
  void router.replace({
    query: { ...route.query, disabled: on ? '1' : undefined },
  });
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
onMounted(programs.load);
watch(withDisabled, () => void programs.load());
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="loyalty">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('loyalty.title') }}</h1>
      <p class="text-text-muted">{{ t('loyalty.intro') }}</p>
    </div>
    <label class="flex items-center gap-2 text-sm">
      <input
        :checked="withDisabled"
        type="checkbox"
        data-test="loyalty-disabled"
        @change="toggleDisabled"
      />
      {{ t('lists.showDisabled') }}
    </label>
    <Alert v-if="programs.error.value" tone="error">{{
      programs.error.value
    }}</Alert>
    <Skeleton
      v-if="programs.loading.value && !programs.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <template v-if="programs.data.value">
      <EmptyState v-if="!programs.data.value.length" data-test="loyalty-none">
        {{ t('loyalty.none') }}
      </EmptyState>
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
            <dt class="text-text-muted shrink-0">{{ t('loyalty.dates') }}:</dt>
            <dd class="tnum">{{ dateRange(p.fromDate, p.toDate) || '—' }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">
              {{ t('loyalty.pointValue') }}:
            </dt>
            <dd class="tnum" data-test="loyalty-point-value">
              {{ amt(p.pointValue) }}
            </dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">{{ t('loyalty.expiry') }}:</dt>
            <dd data-test="loyalty-expiry">
              {{
                p.expiryDays
                  ? t('loyalty.expiryDays', { days: p.expiryDays })
                  : t('loyalty.noExpiry')
              }}
            </dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">
              {{ t('loyalty.customers') }}:
            </dt>
            <dd class="tnum" data-test="loyalty-customers">
              {{ p.customers }}
            </dd>
          </div>
          <div class="flex gap-2">
            <dt class="text-text-muted shrink-0">{{ t('loyalty.uses') }}:</dt>
            <dd class="tnum">
              {{
                p.maximumUse
                  ? t('lists.usedOf', { used: p.used, max: p.maximumUse })
                  : t('lists.usedNoLimit', { used: p.used })
              }}
            </dd>
          </div>
          <div class="flex gap-2 min-w-0">
            <dt class="text-text-muted shrink-0">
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
    </template>
  </main>
</template>
