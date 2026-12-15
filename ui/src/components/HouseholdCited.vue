<script setup lang="ts">
/**
 * Pacioli (task vn8): a sentence that cites a decree, its basis linked to
 * the signed text (a new tab, unmarked, as AccountingBooks' source), and
 * decree numbers, articles and code ranges kept whole on one line
 * (Product/UX ask 1 S3-1). Inline: the parent gives the element.
 */
import { computed } from 'vue';
import { citedSentence } from '../lib/householdReturns';

const props = defineProps<{ text: string; basis: string; url: string }>();
const s = computed(() => citedSentence(props.text, props.basis));
</script>

<template>
  <template v-for="(p, i) in s.before" :key="`b${i}`"
    ><span v-if="p.nowrap" class="whitespace-nowrap">{{ p.text }}</span
    ><template v-else>{{ p.text }}</template></template
  ><a
    v-if="s.link"
    class="link"
    :href="url"
    target="_blank"
    rel="noopener noreferrer"
    data-test="household-cited-link"
    ><template v-for="(p, i) in s.link" :key="`l${i}`"
      ><span v-if="p.nowrap" class="whitespace-nowrap">{{ p.text }}</span
      ><template v-else>{{ p.text }}</template></template
    ></a
  ><template v-for="(p, i) in s.after" :key="`a${i}`"
    ><span v-if="p.nowrap" class="whitespace-nowrap">{{ p.text }}</span
    ><template v-else>{{ p.text }}</template></template
  >
</template>
