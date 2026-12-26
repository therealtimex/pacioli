<script setup lang="ts">
/**
 * Issue 376 (Product/UX S3): beside a button that makes a file or a paper:
 * which copy it comes from. A file's name can be changed; this is said
 * before it is made. Nothing in the books.
 */
import { session, t } from '../lib/session';
</script>

<template>
  <span
    v-if="session.companyCopy?.id"
    class="text-sm text-text-muted"
    data-test="copy-tag"
    >{{ t('copy.from', { id: session.companyCopy.id }) }}</span
  >
</template>
