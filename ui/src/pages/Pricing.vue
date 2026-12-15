<script setup lang="ts">
/**
 * r20: pricing rules and coupon codes (#15; GET /api/view/pricing-rules and
 * /api/view/coupon-codes), on one page with two tabs. A rule: its title,
 * items, discount (a rate, a percentage off or an amount off per unit),
 * priority, whether a coupon is needed, its quantity and amount limits and
 * dates, and whether it applies today. A coupon: its rule, dates, amounts,
 * use limit, uses so far and remaining. Disabled ones on request.
 * Read-only.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh: the tab shown); Tabs stay the views; "Show disabled" in
 * a FilterBar (Clear hides them again); each tab in StateBlock, its empty
 * state today's words, 25 a page with Pager. A new tab or filter starts
 * at page 1.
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
import { t, tn } from '../lib/session';
import { amt, dateRangeDays, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
const tab = computed<'rules' | 'coupons'>(() =>
  route.query.tab === 'coupons' ? 'coupons' : 'rules'
);
const withDisabled = computed(() => route.query.disabled === '1');
/** A new tab or filter: page 1. */
function setQuery(q: Record<string, string | undefined>) {
  void router.replace({ query: { ...withoutPage(route.query), ...q } });
}
function clearDisabled() {
  setQuery({ disabled: undefined });
  focusFirstFilter('pricing-disabled');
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
function load(): Promise<unknown> {
  return tab.value === 'coupons'
    ? Promise.all([coupons.load(), allRules.load()])
    : rules.load();
}
onMounted(() => void load());
watch([tab, withDisabled], () => void load());
/** The tab shown's read, for Refresh. */
const shownRead = computed(() => (tab.value === 'coupons' ? coupons : rules));
type Read = { error: { value: string }; data: { value: unknown[] | null } };
/** StateBlock's state for a tab's read. */
const stateOf = (r: Read) => {
  if (r.error.value) return 'error';
  if (!r.data.value) return 'loading';
  return r.data.value.length ? 'ready' : 'empty';
};
const rulesState = computed(() => stateOf(rules));
const couponsState = computed(() => stateOf(coupons));
const rulesPage = useListPage(() => rules.data.value ?? [], '#rules-table');
const couponsPage = useListPage(
  () => coupons.data.value ?? [],
  '#coupons-table'
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="pricing">
    <PageHeader :title="t('pricing.title')" :intro="t('pricing.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="shownRead.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="load"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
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
      <FilterBar
        :active="withDisabled ? 1 : 0"
        id-base="pricing-filters"
        @clear="clearDisabled"
      >
        <label class="flex items-center gap-2 text-sm">
          <input
            id="pricing-disabled"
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
      </FilterBar>

      <template v-if="tab === 'rules'">
        <StateBlock
          :state="rulesState"
          :rows="3"
          :error="errorWords(rules.error.value)"
          retry-focus="block"
          @retry="rules.load"
        >
          <template #empty
            ><span data-test="rules-none">{{
              t('pricing.noRules')
            }}</span></template
          >
          <Card as="div" class="overflow-x-auto">
            <table
              id="rules-table"
              class="tbl tbl-cards"
              role="table"
              data-test="rules-table"
            >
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
                  v-for="r in rulesPage.shown.value"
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
                      ><template
                        v-for="(d, k) in dateRangeDays(r.validFrom, r.validTo)"
                        :key="k"
                        ><template v-if="k">{{ ' – ' }}</template
                        ><span class="whitespace-nowrap">{{
                          d
                        }}</span></template
                      ></span
                    >
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
          <Pager
            :total="rulesPage.total.value"
            :page="rulesPage.page.value"
            class="mt-4"
          >
            <template #count>{{
              tn('pricing.ruleCount', rulesPage.total.value)
            }}</template>
          </Pager>
        </StateBlock>
      </template>

      <template v-else>
        <StateBlock
          :state="couponsState"
          :rows="3"
          :error="errorWords(coupons.error.value)"
          retry-focus="block"
          @retry="load"
        >
          <template #empty
            ><span data-test="coupons-none">{{
              t('pricing.noCoupons')
            }}</span></template
          >
          <Card as="div" class="overflow-x-auto">
            <table
              id="coupons-table"
              class="tbl tbl-cards"
              role="table"
              data-test="coupons-table"
            >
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
                  v-for="c in couponsPage.shown.value"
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
                      ><template
                        v-for="(d, k) in dateRangeDays(c.validFrom, c.validTo)"
                        :key="k"
                        ><template v-if="k">{{ ' – ' }}</template
                        ><span class="whitespace-nowrap">{{
                          d
                        }}</span></template
                      ></span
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
          <Pager
            :total="couponsPage.total.value"
            :page="couponsPage.page.value"
            class="mt-4"
          >
            <template #count>{{
              tn('pricing.couponCount', couponsPage.total.value)
            }}</template>
          </Pager>
        </StateBlock>
      </template>
    </div>
  </main>
</template>
