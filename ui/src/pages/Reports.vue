<script setup lang="ts">
/**
 * G3 S6 (D3): Reports' own page: the section's pages under short headings
 * (SectionPage), in place of a long list under Reports in the menu.
 */
import { t } from '../lib/session';
import PageHeader from '../components/ui/PageHeader.vue';
import SectionPage from '../components/SectionPage.vue';
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="reports">
    <PageHeader :title="t('nav.reports')" :intro="t('reports.intro')" />
    <SectionPage section="nav.reports" />
  </main>
</template>
