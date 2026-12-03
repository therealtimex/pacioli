<script setup lang="ts">
/**
 * The navigation: ten top links, five of them groups (Reports, Stock,
 * Till, Lists, Month end)
 * whose pages show in a second row while one of them is open. With r15's
 * pages a single row would have 18 links. Each row scrolls sideways below
 * 1024 px and wraps from 1024 px, so everything is in sight on a laptop.
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { session, t } from '../lib/session';
import { isIndia } from '../lib/gst';

interface Link {
  to: string;
  key: string;
  exact?: boolean;
  /** Other pages that belong to this link (a lead's page to Contacts). */
  also?: string[];
  /** r40 (#24): shown only for an India company (the GST register). */
  india?: boolean;
  /** #65: the approver's only (a cashier never sees it). */
  approverOnly?: boolean;
}
interface Group extends Link {
  children?: Link[];
}

const REPORTS: Link[] = [
  { to: '/tb', key: 'nav.trialBalance' },
  { to: '/pl', key: 'nav.profitAndLoss' },
  { to: '/bs', key: 'nav.balanceSheet' },
  // r15: #28 and #29.
  { to: '/cf', key: 'nav.cashFlow' },
  { to: '/equity', key: 'nav.changesInEquity' },
  { to: '/gl', key: 'nav.generalLedger' },
  // r15: #32, #27, the country's own forms.
  { to: '/forms', key: 'nav.statutoryForms' },
  { to: '/vat', key: 'nav.vat' },
  // r40 (#24): India's GST register, for an India company only.
  { to: '/gst', key: 'nav.gst', india: true },
  // #43: budgets against actuals.
  { to: '/budgets', key: 'nav.budgets' },
];
const LISTS: Link[] = [
  { to: '/quotes', key: 'nav.quotes' },
  // #47: sales and purchase orders.
  { to: '/orders', key: 'nav.orders' },
  { to: '/prices', key: 'nav.prices' },
  // r20: #15 pricing rules and coupons, #16 loyalty.
  { to: '/pricing', key: 'nav.pricing' },
  { to: '/loyalty', key: 'nav.loyalty' },
  // r15: #8, #10 and #13 (r20: a lead's own page).
  { to: '/tax-templates', key: 'nav.taxTemplates' },
  { to: '/contacts', key: 'nav.contacts', also: ['/leads'] },
  // r28: settings and masters that name a group account.
  { to: '/group-accounts', key: 'nav.groupRefs' },
  // #42 P4: cost centres and projects (read-only).
  { to: '/dimensions', key: 'nav.dimensions' },
  // r30 (#45): what is overdue, by party (a party's statement from there).
  { to: '/overdue', key: 'nav.overdue', also: ['/statement'] },
  // r34 (#22): the CSV mappings and what was imported with them.
  { to: '/csv-imports', key: 'nav.csvImports' },
];
// r20: the month's closing, and what it posts each month: depreciation of
// the fixed assets (#37) and the prepaid and deferred schedules (#38).
const MONTH_END: Link[] = [
  { to: '/month-end', key: 'nav.closing' },
  { to: '/assets', key: 'nav.assets' },
  { to: '/schedules', key: 'nav.schedules' },
];
// r22 (#18): the stock balance, its ledger and its tie to the accounts.
const STOCK: Link[] = [
  { to: '/stock/balance', key: 'nav.stockBalance' },
  { to: '/stock/ledger', key: 'nav.stockLedger' },
  { to: '/stock/tie', key: 'nav.stockTie' },
  // r27 (#20): where a batch or serial number is.
  { to: '/stock/trace', key: 'nav.stockTrace' },
  // r28: goods received, not yet invoiced (3389), tied to the account.
  { to: '/stock/received-not-billed', key: 'nav.rnb' },
];
// #21: the till, its closing and its sessions (the till page itself is
// exact: its closing and sessions are pages of their own).
const TILL: Link[] = [
  { to: '/till', key: 'nav.tillSell', exact: true },
  { to: '/till/close', key: 'nav.tillClose' },
  { to: '/till/sessions', key: 'nav.tillSessions' },
  // #65: the company's cashiers and their sign-ins.
  { to: '/till/cashiers', key: 'nav.tillCashiers', approverOnly: true },
];
const GROUPS: Group[] = [
  { to: '/', key: 'nav.home', exact: true },
  { to: '/approvals', key: 'nav.approvals' },
  { to: '/tb', key: 'nav.reports', children: REPORTS },
  { to: '/bank', key: 'nav.bank' },
  { to: '/stock/balance', key: 'nav.stock', children: STOCK },
  { to: '/till', key: 'nav.till', children: TILL },
  { to: '/quotes', key: 'nav.lists', children: LISTS },
  { to: '/activity', key: 'nav.activity' },
  // #35: where the Human closes the month; r20: with its registers.
  { to: '/month-end', key: 'nav.monthEnd', children: MONTH_END },
  // #11: Require a second approver, and its action log.
  { to: '/settings', key: 'nav.settings' },
  // #46: the company you're in; every company and New company for the owner.
  { to: '/companies', key: 'nav.companies' },
];

const route = useRoute();
const under = (to: string) =>
  route.path === to || route.path.startsWith(`${to}/`);
const within = (l: Link) =>
  (l.exact ? route.path === l.to : under(l.to)) || (l.also ?? []).some(under);
/** #65: a cashier sees only the till. */
const groups = computed(() =>
  session.role === 'cashier' ? GROUPS.filter((g) => g.to === '/till') : GROUPS
);
/** The group the current page belongs to, if any. */
const openGroup = computed(
  () => groups.value.find((g) => g.children?.some(within)) ?? null
);
/** A group's links for this company (the GST register: India only). */
const shown = (links: Link[]) =>
  links.filter(
    (l) =>
      (!l.india || isIndia(session.companyView?.country)) &&
      (!l.approverOnly || session.role !== 'cashier')
  );
const active = (g: Group) =>
  g.children
    ? openGroup.value === g
    : g.exact
    ? route.path === g.to
    : within(g);
</script>

<template>
  <nav class="bg-chrome border-b border-border" data-test="nav">
    <div class="nav-row">
      <router-link
        v-for="g in groups"
        :key="g.key"
        :to="g.to"
        class="nav-link"
        :class="{ 'nav-link-active': active(g) }"
        :aria-current="active(g) && !g.children ? 'page' : undefined"
        :data-nav="g.key"
        >{{ t(g.key) }}</router-link
      >
    </div>
    <div
      v-if="openGroup"
      class="nav-row border-t border-border"
      :aria-label="t(openGroup.key)"
      role="group"
      data-test="subnav"
    >
      <router-link
        v-for="l in shown(openGroup.children ?? [])"
        :key="l.to"
        :to="l.to"
        class="nav-link"
        :class="{ 'nav-link-active': within(l) }"
        :aria-current="within(l) ? 'page' : undefined"
        >{{ t(l.key) }}</router-link
      >
    </div>
  </nav>
</template>

<style>
.nav-row {
  margin-left: auto;
  margin-right: auto;
  max-width: 72rem;
  padding: 0.25rem 0.75rem;
  display: flex;
  gap: 0.25rem;
  overflow-x: auto;
  white-space: nowrap;
}
@media (min-width: 640px) {
  .nav-row {
    padding-left: 1.5rem;
    padding-right: 1.5rem;
  }
}
@media (min-width: 1024px) {
  .nav-row {
    flex-wrap: wrap;
    overflow: visible;
  }
}
.nav-link {
  border-radius: var(--radius-md);
  padding: 0.375rem 0.75rem;
  font-size: 0.875rem;
  color: var(--color-text-muted);
  text-decoration: none;
}
.nav-link:hover {
  background: var(--color-chrome-hover);
  color: var(--color-text);
}
.nav-link-active {
  background: var(--color-chrome-selected);
  color: var(--color-text);
  font-weight: 600;
}
.nav-link:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--color-focus);
}
</style>
