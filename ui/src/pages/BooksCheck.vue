<script setup lang="ts">
/** Issue 361: Changes outside Pacioli, the owner's only, from Settings. */
import BooksCheckPanel from '../components/BooksCheckPanel.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import { t } from '../lib/session';
import { usePageTitle } from '../lib/usePageTitle';

usePageTitle(() => t('booksCheck.title'));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="books-check-page">
    <PageHeader :title="t('booksCheck.title')" :intro="t('booksCheck.intro')" />
    <BooksCheckPanel />
  </main>
</template>
