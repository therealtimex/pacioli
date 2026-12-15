<script setup lang="ts">
/**
 * Issue 120, task gn1: the owner corrects, or removes, a Singapore
 * customer's wrong GST registration number (`/party-gst?party=`), opened
 * from the agent's refused change. The owner's only (OWNER_PAGES).
 * Everything on it is PartyGstCorrectionForm's (its gallery entry draws
 * it); the page is its `main` and its tab title.
 */
import PartyGstCorrectionForm from '../components/PartyGstCorrectionForm.vue';
import { t } from '../lib/session';
import { usePageTitle } from '../lib/usePageTitle';

defineProps<{ party?: string }>();
usePageTitle(() => t('partyGst.title'));
</script>

<template>
  <main class="p-3 sm:p-6">
    <PartyGstCorrectionForm :party="party ?? ''" />
  </main>
</template>
