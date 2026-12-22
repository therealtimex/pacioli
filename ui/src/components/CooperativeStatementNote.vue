<script setup lang="ts">
/**
 * Issue 269: a cooperative's statements follow Circular 133 here, and the
 * rule for it is Circular 71/2024. Said above each of them when the view
 * says so, in the session's language, and printed with it.
 */
import { t } from '../lib/session';
import Notice from './ui/Notice.vue';

defineProps<{ data: object | null | undefined }>();
</script>

<template>
  <Notice
    v-if="data && 'cooperativeNote' in data"
    level="attention"
    data-test="cooperative-statement-note"
    >{{ t('statement.cooperative') }}</Notice
  >
</template>
