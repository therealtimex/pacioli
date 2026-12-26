<script setup lang="ts">
/**
 * "Download CSV" for a statement: asks the view for format=csv (the same
 * figures, the CSV layout of agent-tools/README.md) and saves it.
 */
import { ref } from 'vue';
import { t } from '../lib/session';
import { handleError } from '../lib/useApi';
import { errorWords } from '../lib/pageState';
import { downloadText } from '../lib/download';
import CopyTag from './CopyTag.vue';
import Button from './ui/Button.vue';

const props = defineProps<{
  fetchCsv: () => Promise<string | undefined>;
  fileName: string;
}>();
/**
 * ui r153 (Product/UX r152 S4-1): a page with another refusal beside this
 * one (Statutory forms' PDF) shows one alert: `run` tells it a new try
 * started, `clearError` takes this one's away when the other's starts.
 */
const emit = defineEmits<{ (e: 'run'): void }>();
const busy = ref(false);
const error = ref('');
defineExpose({ clearError: () => void (error.value = '') });

async function run() {
  busy.value = true;
  error.value = '';
  emit('run');
  try {
    const csv = await props.fetchCsv();
    if (!csv) throw new Error(t('csv.empty'));
    downloadText(csv, props.fileName);
  } catch (err) {
    // Task gp3 (gp1 follow-up 6): the words, without the code in front
    // ("INTERNAL: …"), as StateBlock says a failed read.
    error.value = errorWords(handleError(err));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <span class="inline-flex flex-wrap items-center gap-2">
    <Button
      variant="outline"
      size="sm"
      :loading="busy"
      data-test="csv"
      @click="run"
    >
      {{ t('csv.download') }}
    </Button>
    <CopyTag />
    <span v-if="error" role="alert" class="text-sm text-status-danger-fg">{{
      error
    }}</span>
  </span>
</template>
