<script setup lang="ts">
/**
 * core2 r165 (Product/UX words-core2-r165): under a statement's compare
 * range, when "previous year" meets a first fiscal year that isn't 12
 * months: the year compared with, by its dates and length (the server's
 * count, in the session's words), or that there's no earlier year.
 */
import { computed } from 'vue';
import { t, tn } from '../lib/session';
import {
  firstYearCompareText,
  type ComparedFirstYear,
  type NoComparison,
} from '../lib/statements';

const props = defineProps<{
  data:
    | {
        comparative?: { fiscalYear?: ComparedFirstYear } | null;
        noComparison?: NoComparison;
      }
    | null
    | undefined;
}>();
const text = computed(() => firstYearCompareText(props.data, t, tn));
</script>

<template>
  <p v-if="text" class="text-sm text-text-muted" data-test="first-year-compare">
    {{ text }}
  </p>
</template>
