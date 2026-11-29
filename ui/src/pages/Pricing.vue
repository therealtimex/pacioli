<script setup lang="ts">
/**
 * r20: pricing rules and coupon codes (#15; GET /api/view/pricing-rules and
 * /api/view/coupon-codes), on one page with two tabs. A rule: its title,
 * items, discount (a rate, a percentage off or an amount off per unit),
 * priority, whether a coupon is needed, its quantity and amount limits and
 * dates, and whether it applies today. A coupon: its rule, dates, amounts,
 * use limit, uses so far and remaining. Disabled ones on request.
 * Read-only.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  DISCOUNT_KIND_KEY,
  hasAmount,
  usedUp,
  validity,
  type CouponCode,
  type DiscountKind,
  type PricingRule,
  type Validity,
} from '../lib/lists';
import { t } from '../lib/session';
import { amt, dateRange, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
const tab = computed<'rules' | 'coupons'>(() =>
  route.query.tab === 'coupons' ? 'coupons' : 'rules'
);
const withDisabled = computed(() => route.query.disabled === '1');
function setQuery(q: Record<string, string | undefined>) {
  void router.replace({ query: { ...route.query, ...q } });
}
const includeDisabled = () => (withDisabled.value ? 'true' : undefined);

const rules = useLoad(
  async () =>
    (
      await api.view<{
        pricingRules: { count: number; pricingRules: PricingRule[] };
      }>(token(), 'pricing-rules', { includeDisabled: includeDisabled() })
    ).pricingRules.pricingRules
);
const coupons = useLoad(
  async () =>
    (
      await api.view<{
        couponCodes: { count: number; couponCodes: CouponCode[] };
      }>(token(), 'coupon-codes', { includeDisabled: includeDisabled() })
    ).couponCodes.couponCodes
);
// The rules' titles, for the coupons (disabled rules too).
const allRules = useLoad(
  async () =>
    (
      await api.view<{ pricingRules: { pricingRules: PricingRule[] } }>(
        token(),
        'pricing-rules',
        { includeDisabled: 'true' }
      )
    ).pricingRules.pricingRules
);
const ruleTitle = (name: string) =>
  allRules.data.value?.find((r) => r.name === name)?.title ?? '';

const now = today();
const VALIDITY: Record<
  Validity,
  { key: string; variant: 'success' | 'outline' | 'info' | 'default' }
> = {
  always: { key: 'pricing.validity.always', variant: 'success' },
  valid: { key: 'pricing.validity.valid', variant: 'success' },
  notYet: { key: 'pricing.validity.notYet', variant: 'info' },
  ended: { key: 'pricing.validity.ended', variant: 'outline' },
};
const v = (from: string | null, to: string | null) =>
  VALIDITY[validity(from, to, now)];
function discountText(d: PricingRule['discount']) {
  const key = DISCOUNT_KIND_KEY[d.kind as DiscountKind];
  if (!key) return `${d.kind} ${d.value}`;
  return t(key, { value: d.kind === 'percentage' ? num(d.value) : amt(d.value) });
}
/** A quantity or amount limit in words: from, up to, or from – to. */
function range(kind: 'quantity' | 'amount', from: string, to: string) {
  if (from && to) return t(`pricing.${kind}`, { from, to });
  return from
    ? t(`pricing.${kind}From`, { from })
    : t(`pricing.${kind}To`, { to });
}
function limits(r: PricingRule): string[] {
  const out: string[] = [];
  if (r.minQuantity || r.maxQuantity)
    out.push(
      range(
        'quantity',
        r.minQuantity ? num(r.minQuantity) : '',
        r.maxQuantity ? num(r.maxQuantity) : ''
      )
    );
  if (hasAmount(r.minAmount) || hasAmount(r.maxAmount))
    out.push(
      range(
        'amount',
        hasAmount(r.minAmount) ? amt(r.minAmount) : '',
        hasAmount(r.maxAmount) ? amt(r.maxAmount) : ''
      )
    );
  return out;
}
function load() {
  void (tab.value === 'coupons'
    ? Promise.all([coupons.load(), allRules.load()])
    : rules.load());
}
onMounted(load);
watch([tab, withDisabled], load);
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="pricing">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('pricing.title') }}</h1>
      <p class="text-text-muted">{{ t('pricing.intro') }}</p>
    </div>
    <Tabs
      :model-value="tab"
      :items="[
        {
          value: 'rules',
          label: t('pricing.tab.rules'),
          attrs: { 'data-tab': 'rules' },
        },
        {
          value: 'coupons',
          label: t('pricing.tab.coupons'),
          attrs: { 'data-tab': 'coupons' },
        },
      ]"
      :label="t('pricing.title')"
      id-base="pricing-tab"
      controls="pricing-panel"
      @update:model-value="
        (x) => setQuery({ tab: x === 'rules' ? undefined : x })
      "
    />
    <div
      id="pricing-panel"
      role="tabpanel"
      :aria-labelledby="`pricing-tab-${tab}`"
      class="space-y-4"
    >
      <label class="flex items-center gap-2 text-sm">
        <input
          :checked="withDisabled"
          type="checkbox"
          data-test="pricing-disabled"
          @change="
            setQuery({
              disabled: ($event.target as HTMLInputElement).checked
                ? '1'
                : undefined,
            })
          "
        />
        {{ t('lists.showDisabled') }}
      </label>

      <template v-if="tab === 'rules'">
        <Alert v-if="rules.error.value" tone="error">{{
          rules.error.value
        }}</Alert>
        <Skeleton
          v-if="rules.loading.value && !rules.data.value"
          :label="t('app.loading')"
          :lines="3"
        />
        <template v-if="rules.data.value">
          <EmptyState v-if="!rules.data.value.length" data-test="rules-none">
            {{ t('pricing.noRules') }}
          </EmptyState>
          <Card v-else as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table" data-test="rules-table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('pricing.rule') }}</th>
                  <th role="columnheader">{{ t('pricing.items') }}</th>
                  <th role="columnheader">{{ t('pricing.discount') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('pricing.priority') }}
                  </th>
                  <th role="columnheader">{{ t('pricing.valid') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="r in rules.data.value"
                  :key="r.name"
                  role="row"
                  :data-rule="r.name"
                  data-test="rule-row"
                >
                  <td role="cell" class="space-y-1">
                    <div class="font-medium break-words">{{ r.title }}</div>
                    <div class="mono text-xs text-text-muted">{{ r.name }}</div>
                    <div class="flex flex-wrap gap-1">
                      <Badge
                        v-if="!r.enabled"
                        variant="outline"
                        size="compact"
                        >{{ t('lists.disabled') }}</Badge
                      >
                      <Badge
                        v-if="r.couponOnly"
                        variant="info"
                        size="compact"
                        data-test="rule-coupon-only"
                        >{{ t('pricing.couponOnly') }}</Badge
                      >
                    </div>
                  </td>
                  <td role="cell" :data-label="t('pricing.items')">
                    <span
                      v-for="it in r.items"
                      :key="`${it.item}|${it.unit}`"
                      class="block break-words"
                      >{{ it.item }}{{ it.unit ? ` (${it.unit})` : '' }}</span
                    >
                  </td>
                  <td
                    role="cell"
                    :data-label="t('pricing.discount')"
                    data-test="rule-discount"
                  >
                    {{ discountText(r.discount) }}
                    <span
                      v-for="l in limits(r)"
                      :key="l"
                      class="block text-xs text-text-muted"
                      >{{ l }}</span
                    >
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('pricing.priority')"
                  >
                    {{ r.priority }}
                  </td>
                  <td
                    role="cell"
                    :data-label="t('pricing.valid')"
                    data-test="rule-validity"
                  >
                    <Badge
                      :variant="v(r.validFrom, r.validTo).variant"
                      size="compact"
                      >{{ t(v(r.validFrom, r.validTo).key) }}</Badge
                    >
                    <span
                      v-if="r.validFrom || r.validTo"
                      class="block text-xs text-text-muted tnum"
                      >{{ dateRange(r.validFrom, r.validTo) }}</span
                    >
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </template>
      </template>

      <template v-else>
        <Alert v-if="coupons.error.value" tone="error">{{
          coupons.error.value
        }}</Alert>
        <Skeleton
          v-if="coupons.loading.value && !coupons.data.value"
          :label="t('app.loading')"
          :lines="3"
        />
        <template v-if="coupons.data.value">
          <EmptyState
            v-if="!coupons.data.value.length"
            data-test="coupons-none"
          >
            {{ t('pricing.noCoupons') }}
          </EmptyState>
          <Card v-else as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table" data-test="coupons-table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('pricing.coupon') }}</th>
                  <th role="columnheader">{{ t('pricing.rule') }}</th>
                  <th role="columnheader">{{ t('pricing.valid') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('pricing.uses') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('pricing.remaining') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="c in coupons.data.value"
                  :key="c.code"
                  role="row"
                  :data-coupon="c.code"
                  data-test="coupon-row"
                >
                  <td role="cell" class="space-y-1">
                    <div class="mono font-medium">{{ c.code }}</div>
                    <div class="text-sm break-words">{{ c.name }}</div>
                    <div class="flex flex-wrap gap-1">
                      <Badge
                        v-if="!c.enabled"
                        variant="outline"
                        size="compact"
                        >{{ t('lists.disabled') }}</Badge
                      >
                      <Badge
                        v-if="usedUp(c)"
                        variant="outline"
                        size="compact"
                        data-test="coupon-used-up"
                        >{{ t('pricing.usedUp') }}</Badge
                      >
                    </div>
                    <span
                      v-if="hasAmount(c.minAmount) || hasAmount(c.maxAmount)"
                      class="block text-xs text-text-muted"
                      >{{
                        range(
                          'amount',
                          hasAmount(c.minAmount) ? amt(c.minAmount) : '',
                          hasAmount(c.maxAmount) ? amt(c.maxAmount) : ''
                        )
                      }}</span
                    >
                  </td>
                  <td role="cell" :data-label="t('pricing.rule')">
                    <span class="break-words">{{
                      ruleTitle(c.pricingRule) || c.pricingRule
                    }}</span>
                    <span class="block mono text-xs text-text-muted">{{
                      c.pricingRule
                    }}</span>
                  </td>
                  <td
                    role="cell"
                    :data-label="t('pricing.valid')"
                    data-test="coupon-validity"
                  >
                    <Badge
                      :variant="v(c.validFrom, c.validTo).variant"
                      size="compact"
                      >{{ t(v(c.validFrom, c.validTo).key) }}</Badge
                    >
                    <span
                      v-if="c.validFrom || c.validTo"
                      class="block text-xs text-text-muted tnum"
                      >{{ dateRange(c.validFrom, c.validTo) }}</span
                    >
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('pricing.uses')"
                    data-test="coupon-uses"
                  >
                    {{
                      c.maximumUse
                        ? t('lists.usedOf', { used: c.used, max: c.maximumUse })
                        : t('lists.usedNoLimit', { used: c.used })
                    }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('pricing.remaining')"
                    data-test="coupon-remaining"
                  >
                    {{
                      c.remaining === null ? t('pricing.noLimit') : c.remaining
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </template>
      </template>
    </div>
  </main>
</template>
