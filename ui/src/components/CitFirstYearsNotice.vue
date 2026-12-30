<script setup lang="ts">
/**
 * Was the company first registered in the last three years? Then it may be
 * exempt from this tax (agent-tools/firstYears.ts). A question only: the tax
 * is shown as if it were due.
 */
import Notice from './ui/Notice.vue';
import { t } from '../lib/session';

defineProps<{ year: number; registeredFrom: number }>();
</script>

<template>
  <Notice level="attention" data-test="cit-first-years">
    <p>
      <strong>{{
        t('citFirstYears.question', { from: String(registeredFrom) })
      }}</strong>
      {{ t('citFirstYears.text', { year: String(year) }) }}
    </p>
  </Notice>
</template>
