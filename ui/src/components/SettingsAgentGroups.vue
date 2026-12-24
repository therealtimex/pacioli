<script setup lang="ts">
/**
 * Task set3 (issue 142; Product/UX's settings audit §2 groups 5–8, sketch
 * answer Q4 and S4-3): what the agent sets, read only, from one read
 * (GET /api/view/settings):
 *
 * - Selling: part payments, payment terms, document numbers (sales invoices
 *   first, then each type the company uses, one per line), discounts and
 *   pricing (which switches are on; the account is said once, in group 7),
 *   the till (only with one); then the page's own Selling rows (the slot:
 *   card clearing, e-invoices).
 * - Stock, only while stock is on: the valuation (Fixed once stock has
 *   posted), the default location, the stock accounts.
 * - Accounts Pacioli posts to: exchange gain, loss and revaluation;
 *   discounts; write-off and round-off; payroll mappings (only when set).
 * - Your agent and people: Agent key, Sign-ins, Cashiers (with a till).
 *
 * Every row here is "Set by your agent" or Fixed: the owner changes them by
 * asking the agent. It shows nothing until the view is read (an older
 * server: the page goes on without these groups).
 */
import { computed } from 'vue';
import type { SettingsView } from '../../../agent-tools/viewTypes';
import { t, tn } from '../lib/session';
import { hasOwnerMenu } from '../lib/nav';
import { accountWords } from '../lib/ownerWords';
import SettingsGroup from './ui/SettingsGroup.vue';
import SettingsRow from './ui/SettingsRow.vue';
// Task ga8 (Product/UX ga8 ask 3 S3-2): the next number kept whole.
import WholeText from './WholeText.vue';

const props = defineProps<{
  view: SettingsView | null;
  /** Show the Selling group's own rows even before the view is read. */
  selling?: boolean;
  /** The chart of accounts, for the accountant's fold of an owner. */
  chart?: string | null;
}>();

const notSet = () => t('settings.agentSet.notSet');
const acc = (v: string | null | undefined) => v || notSet();
/** Outside the accountant's fold an owner reads no account number. */
const place = (v: string | null | undefined) =>
  v ? accountWords(v) : notSet();
const owner = computed(hasOwnerMenu);
const onOff = (on: boolean) => t(on ? 'settings.on' : 'settings.off');

/** Issue 363: whether agents need their key now, whatever the reason. */
const keyRule = computed(() => {
  const k = props.view?.agentKey;
  if (!k) return '';
  if (k.keptOn || k.stored === 'unreadable')
    return t('settings.agentKeyAlways.review');
  if (k.stored === 'on') return t('settings.on');
  return t(
    k.agentKeyRequired ? 'settings.agentKeyAlways.offNeeded' : 'settings.off'
  );
});

const days = (n: number | null) =>
  n === null
    ? t('settings.agentSet.terms.none')
    : tn('settings.agentSet.terms.days', n);
const termsValue = computed(() => {
  const p = props.view?.selling.paymentTerms;
  if (!p) return '';
  if (p.salesDays === null && p.purchaseDays === null)
    return t('settings.agentSet.terms.noneAtAll');
  return t('settings.agentSet.terms.value', {
    sales: days(p.salesDays),
    purchase: days(p.purchaseDays),
  });
});
/** A document type in words: ours, else its name. */
function typeName(schema: string): string {
  const key = `docType.${schema}`;
  const w = t(key);
  return w === key ? schema : w;
}
const pricingValue = computed(() => {
  const p = props.view?.selling.pricing;
  if (!p) return '';
  return t('settings.agentSet.pricing.value', {
    rules: onOff(p.pricingRules),
    coupons: onOff(p.coupons),
    discounts: onOff(p.discounting),
  });
});
const VALUATION: Record<'FIFO' | 'MovingAverage', string> = {
  FIFO: 'settings.agentSet.stock.fifo',
  MovingAverage: 'settings.agentSet.stock.movingAverage',
};
const valuationValue = computed(() => {
  const m = props.view?.stock?.valuationMethod;
  return m ? t(VALUATION[m]) : '';
});
const tills = computed(() => props.view?.selling.tills ?? 0);
</script>

<template>
  <SettingsGroup
    v-if="view || selling"
    id-base="set-selling"
    :title="t('settings.group.selling')"
    data-group="selling"
  >
    <template v-if="view">
      <SettingsRow
        kind="agent"
        id-base="set-part-pay"
        :label="t('settings.agentSet.partPay.title')"
        :value="onOff(view.selling.partialPayments)"
        :help="t('settings.agentSet.partPay.what')"
        data-row="part-payments"
      />
      <SettingsRow
        kind="agent"
        id-base="set-terms"
        :label="t('settings.agentSet.terms.title')"
        :value="termsValue"
        :help="t('settings.agentSet.terms.what')"
        data-row="payment-terms"
      />
      <SettingsRow
        v-if="view.selling.numbering.length"
        kind="agent"
        id-base="set-numbers"
        :label="t('settings.agentSet.numbers.title')"
        :help="t('settings.agentSet.numbers.what')"
        data-row="document-numbers"
      >
        <template #value
          ><span
            v-for="n in view.selling.numbering"
            :key="n.schemaName"
            class="block"
            :data-schema="n.schemaName"
            data-test="numbering-line"
            ><WholeText
              :text="
                t('settings.agentSet.numbers.line', {
                  type: typeName(n.schemaName),
                  name: n.nextName,
                })
              " /></span
        ></template>
      </SettingsRow>
      <SettingsRow
        kind="agent"
        id-base="set-pricing"
        :label="t('settings.agentSet.pricing.title')"
        :value="pricingValue"
        :help="t('settings.agentSet.pricing.what')"
        data-row="pricing"
      />
      <SettingsRow
        v-if="tills"
        kind="agent"
        id-base="set-till"
        :label="t('settings.agentSet.till.title')"
        :value="tn('settings.agentSet.till.count', tills)"
        :help="t('settings.agentSet.till.what')"
        :to="{ name: 'till-cashiers' }"
        :link-label="t('settings.agentSet.people.cashiers')"
        data-row="till"
      />
    </template>
    <slot name="selling" />
  </SettingsGroup>

  <template v-if="view">
    <SettingsGroup
      v-if="view.stock"
      id-base="set-stock"
      :title="t('settings.group.stock')"
      data-group="stock"
    >
      <SettingsRow
        :kind="view.stock.fixed ? 'fixed' : 'agent'"
        id-base="set-valuation"
        :label="t('settings.agentSet.stock.valuation')"
        :value="valuationValue"
        :why="view.stock.fixed ? t('settings.agentSet.stock.fixedWhy') : ''"
        :help="
          view.stock.fixed ? '' : t('settings.agentSet.stock.valuationWhat')
        "
        data-row="stock-valuation"
      />
      <SettingsRow
        kind="agent"
        id-base="set-location"
        :label="t('settings.agentSet.stock.location')"
        :value="acc(view.stock.defaultLocation)"
        :help="t('settings.agentSet.stock.locationWhat')"
        data-row="stock-location"
      />
      <SettingsRow
        kind="agent"
        id-base="set-stock-accounts"
        :label="t('settings.agentSet.stock.accounts')"
        :help="t('settings.agentSet.stock.accountsWhat')"
        data-row="stock-accounts"
      >
        <template #value
          ><span class="block">{{
            t('settings.agentSet.stock.inHand', {
              account: place(view.stock.stockInHand),
            })
          }}</span
          ><span class="block">{{
            t('settings.agentSet.stock.notBilled', {
              account: place(view.stock.stockReceivedButNotBilled),
            })
          }}</span
          ><span class="block">{{
            t('settings.agentSet.stock.cogs', {
              account: place(view.stock.costOfGoodsSold),
            })
          }}</span></template
        >
      </SettingsRow>
    </SettingsGroup>

    <!-- Task vn12 (issue 116): an owner without a chart of accounts finds
         the accounts under one fold, as the accountant's. -->
    <component :is="owner ? 'details' : 'div'" data-test="settings-accountant">
      <summary v-if="owner" class="cursor-pointer mb-2">
        <h2 class="inline ui-settings-group-title">
          {{ t('nav.accountant') }}
        </h2>
      </summary>
      <SettingsGroup
        id-base="set-accounts"
        :title="t('settings.group.accounts')"
        data-group="accounts"
      >
        <SettingsRow
          v-if="owner && chart"
          kind="fixed"
          id-base="company-chart"
          :label="t('company.chart.label')"
          :value="chart"
          :why="t('company.chart.why')"
          data-row="company-chart"
        />
        <SettingsRow
          kind="agent"
          id-base="set-acc-exchange"
          :label="t('settings.agentSet.acc.exchange')"
          :help="t('settings.agentSet.acc.exchangeWhat')"
          data-row="exchange-accounts"
        >
          <template #value
            ><span class="block">{{
              t('settings.agentSet.acc.gain', {
                account: acc(view.accounts.exchangeGain),
              })
            }}</span
            ><span class="block">{{
              t('settings.agentSet.acc.loss', {
                account: acc(view.accounts.exchangeLoss),
              })
            }}</span
            ><span class="block">{{
              t('settings.agentSet.acc.revaluation', {
                account: acc(view.accounts.exchangeRevaluation),
              })
            }}</span></template
          >
        </SettingsRow>
        <SettingsRow
          kind="agent"
          id-base="set-acc-discount"
          :label="t('settings.agentSet.acc.discount')"
          :value="acc(view.accounts.discount)"
          :help="t('settings.agentSet.acc.discountWhat')"
          data-row="discount-account"
        />
        <SettingsRow
          kind="agent"
          id-base="set-acc-writeoff"
          :label="t('settings.agentSet.acc.writeOff')"
          :help="t('settings.agentSet.acc.writeOffWhat')"
          data-row="writeoff-accounts"
        >
          <template #value
            ><span class="block">{{
              t('settings.agentSet.acc.writeOffLine', {
                account: acc(view.accounts.writeOff),
              })
            }}</span
            ><span class="block">{{
              t('settings.agentSet.acc.roundOffLine', {
                account: acc(view.accounts.roundOff),
              })
            }}</span></template
          >
        </SettingsRow>
        <SettingsRow
          v-if="view.payroll.mappings.length"
          kind="agent"
          id-base="set-acc-payroll"
          :label="t('settings.agentSet.acc.payroll')"
          :value="view.payroll.mappings.join(', ')"
          :help="t('settings.agentSet.acc.payrollWhat')"
          data-row="payroll-mapping"
        />
      </SettingsGroup>
    </component>
  </template>

  <SettingsGroup
    id-base="set-people"
    :title="t('settings.group.people')"
    data-group="people"
  >
    <SettingsRow
      kind="open"
      id-base="set-agent-key"
      :label="t('settings.agentSet.people.agentKey')"
      :value="t('settings.agentSet.people.agentKeyValue')"
      :to="{ name: 'agent-key' }"
      data-row="agent-key"
    />
    <!-- Issue 363 (Product/UX): what is in force; it's changed there. -->
    <SettingsRow
      v-if="view?.agentKey"
      kind="open"
      id-base="set-agent-key-always"
      :label="t('agentKey.always.title')"
      :value="keyRule"
      :to="{ name: 'agent-key' }"
      :link-label="t('settings.agentKeyAlways.manage')"
      data-row="agent-key-always"
    />
    <!-- Issue 247 (Product/UX v1, decision 5): Sign-ins are under
         Approvals (Who approves) and Cashiers under Selling (Till); this
         group keeps Sign-ins only for an older server, whose Approvals
         has no Who approves row (no settings view). -->
    <SettingsRow
      v-if="!view"
      kind="open"
      id-base="set-sign-ins"
      :label="t('settings.agentSet.people.signIns')"
      :value="t('settings.agentSet.people.signInsValue')"
      :to="{ name: 'credentials' }"
      data-row="sign-ins"
    />
  </SettingsGroup>
</template>
