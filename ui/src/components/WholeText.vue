<script setup lang="ts">
/**
 * Task ga6 (Product/UX ga6 ask 4, S3-2 and S4-1): a sentence whose ISO
 * dates and document numbers stay whole (lib/format wholeParts): a hyphen
 * is a break point, so "2025-01-" over "01" or "SINV-" over "1003" would
 * read as two things. The words are the caller's; only the breaks change.
 */
import { computed } from 'vue';
import { wholeParts } from '../lib/format';

const props = defineProps<{ text: string }>();
// Task ga8: a missing text (a log's reason from an old row) is no text.
const parts = computed(() => wholeParts(props.text ?? ''));
</script>

<template>
  <span
    ><template v-for="(p, k) in parts" :key="k"
      ><span v-if="p.whole" class="whitespace-nowrap">{{ p.text }}</span
      ><template v-else>{{ p.text }}</template></template
    ></span
  >
</template>
