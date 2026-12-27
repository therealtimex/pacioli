<script setup lang="ts">
/**
 * Issue 403 (Vietnam): on a journal entry's approval, the customs papers that
 * name it. Approving the entry doesn't confirm them, and that is said.
 */
import type { CustomsOfEntry } from '../../../agent-tools/viewTypes';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';

defineProps<{ papers: CustomsOfEntry[] }>();
</script>

<template>
  <Alert tone="info" data-test="customs-of-entry">
    <p class="font-semibold">{{ t('customsOfEntry.title') }}</p>
    <p
      v-for="p in papers"
      :key="`${p.part}/${p.declarationNo}`"
      data-test="customs-of-entry-line"
    >
      {{ t(`customsOfEntry.${p.part}`) }} ·
      <router-link
        class="link"
        :to="{
          name: 'customs-declaration',
          params: { name: p.declarationNo },
        }"
        >{{ t('customs.back', { name: p.declarationNo }) }}</router-link
      >
    </p>
    <p>{{ t('customsOfEntry.after') }}</p>
  </Alert>
</template>
