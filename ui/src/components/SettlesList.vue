<script setup lang="ts">
/**
 * What a journal entry settles: each invoice (linked to its page), the party
 * and the amount. On a batch these come from the stored summary.
 */
import type { Settlement } from '../lib/view';
import { t } from '../lib/session';
import { amt } from '../lib/format';

defineProps<{ settles: Settlement[] }>();
</script>

<template>
  <ul class="space-y-0.5 text-sm" data-test="settles">
    <li
      v-for="(s, i) in settles"
      :key="`${s.invoice.schemaName} ${s.invoice.name} ${i}`"
      class="flex flex-wrap gap-x-2 break-words"
      data-test="settles-line"
    >
      <span class="text-gray-600">{{ t('settles.label') }}</span>
      <router-link
        :to="{
          name: 'document',
          params: { schemaName: s.invoice.schemaName, name: s.invoice.name },
        }"
        class="underline font-medium"
        data-test="settles-invoice"
        >{{ s.invoice.schemaName }} {{ s.invoice.name }}</router-link
      >
      <span v-if="s.party" data-test="settles-party">{{ s.party }}</span>
      <span class="num whitespace-nowrap font-medium" data-test="settles-amount"
        >· {{ amt(s.amount) }}</span
      >
    </li>
  </ul>
</template>
