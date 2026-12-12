<script setup lang="ts">
/**
 * G3 S6 Screen: Reports' own page (ui/src/pages/Reports.vue) from its real
 * parts, PageHeader and SectionPage, in the app's shell (the entry).
 */
import { t } from '../../src/lib/session';
import PageHeader from '../../src/components/ui/PageHeader.vue';
import SectionPage from '../../src/components/SectionPage.vue';
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4">
    <PageHeader :title="t('nav.reports')" :intro="t('reports.intro')" />
    <SectionPage section="nav.reports" />
  </main>
</template>
