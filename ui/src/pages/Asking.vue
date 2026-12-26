<script setup lang="ts">
/** Issue 310: Settings → People your agent may ask, the owner's only. */
import AskPeople from '../components/AskPeople.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import { t } from '../lib/session';
import { usePageTitle } from '../lib/usePageTitle';

usePageTitle(() => t('asking.title'));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="asking-page">
    <PageHeader :title="t('asking.title')" :intro="t('asking.intro')" />
    <AskPeople />
  </main>
</template>
