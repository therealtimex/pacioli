<script setup lang="ts">
/**
 * Issue 379: a bill, a debit note or a goods return that an older Pacioli would
 * read wrongly. Once it is posted, an older one doesn't open the company file
 * any more (agent-tools/opensOnlyIn.ts). A plain fact above the decision, and on
 * the draft's own page. It never refuses.
 */
import { t } from '../lib/session';
import type { OpensOnlyIn } from '../lib/view';
import Notice from './ui/Notice.vue';

defineProps<{ opensOnlyIn: OpensOnlyIn }>();
</script>

<template>
  <Notice level="note" data-test="opens-only-in">{{
    t('countsAsPaid.needs', { needs: opensOnlyIn.needs })
  }}</Notice>
</template>
