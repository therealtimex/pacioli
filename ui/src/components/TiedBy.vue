<script setup lang="ts">
/**
 * Issue 317: "tied by JV-1012", on a line of its own under the refund, so the
 * two links stay apart on a phone (Product/UX S3).
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';

const props = defineProps<{
  /** The journal entry that ties the refund to its note. */
  name: string;
}>();
const documents = computed(() => [
  { schemaName: 'JournalEntry', name: props.name },
]);
</script>

<template>
  <span class="block py-1 text-sm" data-test="tied-by"
    ><LinkedText
      :text="t('settle.tiedBy', { entry: name })"
      :documents="documents"
  /></span>
</template>
