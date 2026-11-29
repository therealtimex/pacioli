<script setup lang="ts">
import { t } from '../lib/session';

const LINKS = [
  { to: '/', key: 'nav.home', exact: true },
  { to: '/approvals', key: 'nav.approvals' },
  { to: '/tb', key: 'nav.trialBalance' },
  { to: '/pl', key: 'nav.profitAndLoss' },
  { to: '/bs', key: 'nav.balanceSheet' },
  { to: '/gl', key: 'nav.generalLedger' },
  { to: '/bank', key: 'nav.bank' },
  { to: '/vat', key: 'nav.vat' },
  { to: '/quotes', key: 'nav.quotes' },
  { to: '/prices', key: 'nav.prices' },
  { to: '/activity', key: 'nav.activity' },
  // #35: where the Human closes the month.
  { to: '/month-end', key: 'nav.monthEnd' },
  // #11: Require a second approver, and its action log.
  { to: '/settings', key: 'nav.settings' },
];
</script>

<template>
  <!-- Below 1024 px the links scroll sideways in one row; from 1024 px they
       wrap, so every page (Month end and Settings at the end too) is in
       sight on a laptop. -->
  <nav class="bg-chrome border-b border-border" data-test="nav">
    <div
      class="
        mx-auto
        max-w-6xl
        px-3
        sm:px-6
        py-1
        flex
        gap-1
        overflow-x-auto
        whitespace-nowrap
        lg:flex-wrap
        lg:overflow-visible
      "
    >
      <router-link
        v-for="l in LINKS"
        :key="l.to"
        :to="l.to"
        class="nav-link"
        :exact-active-class="l.exact ? 'nav-link-active' : ''"
        :active-class="l.exact ? '' : 'nav-link-active'"
        >{{ t(l.key) }}</router-link
      >
    </div>
  </nav>
</template>

<style>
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
