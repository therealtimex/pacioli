<script setup lang="ts">
import { t } from '../lib/session';

const LINKS = [
  { to: '/', key: 'nav.home', exact: true },
  { to: '/approvals', key: 'nav.approvals' },
  { to: '/tb', key: 'nav.trialBalance' },
  { to: '/bank', key: 'nav.bank' },
  { to: '/vat', key: 'nav.vat' },
  { to: '/activity', key: 'nav.activity' },
];
</script>

<template>
  <nav class="bg-gray-800 text-gray-100" data-test="nav">
    <div
      class="
        mx-auto
        max-w-6xl
        px-3
        sm:px-6
        flex
        gap-1
        overflow-x-auto
        whitespace-nowrap
      "
    >
      <router-link
        v-for="l in LINKS"
        :key="l.to"
        :to="l.to"
        class="px-3 py-2 text-sm hover:bg-gray-700"
        :exact-active-class="l.exact ? 'bg-gray-900 font-semibold' : ''"
        :active-class="l.exact ? '' : 'bg-gray-900 font-semibold'"
        >{{ t(l.key) }}</router-link
      >
    </div>
  </nav>
</template>
