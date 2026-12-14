<script setup lang="ts">
/**
 * Issue 120, task inf0 piece 2 (lic): the owner confirms the UEN on a
 * party's older invoices (`/invoicenow/confirm?party=`), opened from the
 * GST F5 return's "Confirm older UENs" rows. The owner's only
 * (OWNER_PAGES). Everything on it is InvoiceNowConfirmForm's (its gallery
 * entry draws it); the page is its `main` and its tab title.
 */
import InvoiceNowConfirmForm from '../components/InvoiceNowConfirmForm.vue';
import { t } from '../lib/session';
import { usePageTitle } from '../lib/usePageTitle';

defineProps<{ party?: string }>();
usePageTitle(() => t('invoiceNowConfirm.title'));
</script>

<template>
  <main class="p-3 sm:p-6">
    <InvoiceNowConfirmForm :party="party ?? ''" />
  </main>
</template>
