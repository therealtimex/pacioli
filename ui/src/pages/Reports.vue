<script setup lang="ts">
/**
 * G3 S6 (D3): Reports' own page: the section's pages under short headings
 * (SectionPage), in place of a long list under Reports in the menu.
 * Task vn12 piece 7: in an owner's menu it's the accountant's page, with
 * the pages that show account numbers.
 */
import { computed } from 'vue';
import { hasOwnerMenu } from '../lib/nav';
import { t } from '../lib/session';
import PageHeader from '../components/ui/PageHeader.vue';
import SectionPage from '../components/SectionPage.vue';

const section = computed(() =>
  hasOwnerMenu() ? 'nav.accountant' : 'nav.reports'
);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="reports">
    <PageHeader
      :title="t(section)"
      :intro="
        t(section === 'nav.accountant' ? 'accountant.intro' : 'reports.intro')
      "
    />
    <SectionPage :section="section" />
  </main>
</template>
