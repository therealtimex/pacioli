<script setup lang="ts">
/**
 * #6: Print a sales or purchase invoice or a payment as a PDF (a draft
 * prints watermarked DRAFT). The server draws it; the page saves the file
 * and keeps nothing. A document with text the bundled font cannot show
 * (Japanese, Chinese or Korean) says which font to add, and where.
 */
import { ref } from 'vue';
import { ApiError, isTokenRefusal } from '../lib/api';
import { downloadBytes } from '../lib/download';
import { fontMissing, isPdf, pdfBytes, type PrintResult } from '../lib/print';
import { t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = defineProps<{ schemaName: string; name: string; draft: boolean }>();
const busy = ref(false);
const error = ref('');
const done = ref('');

async function print() {
  busy.value = true;
  error.value = '';
  done.value = '';
  try {
    const p = (
      await api.view<{ print: PrintResult }>(
        token(),
        `print/${encodeURIComponent(props.schemaName)}/${encodeURIComponent(
          props.name
        )}`
      )
    ).print;
    const bytes = pdfBytes(p.pdfBase64);
    if (!isPdf(bytes) || bytes.length !== p.bytes) {
      error.value = t('print.bad');
      return;
    }
    downloadBytes(bytes, p.fileName, p.contentType || 'application/pdf');
    // lead r58: "1 page", by each language's plural rules.
    done.value = tn(p.watermark ? 'print.savedDraft' : 'print.saved', p.pages, {
      file: p.fileName,
    });
  } catch (err) {
    const font = err instanceof ApiError ? fontMissing(err) : null;
    error.value = font
      ? t('print.fontMissing', font)
      : err instanceof ApiError && !isTokenRefusal(err)
      ? t('print.failed', { message: `${err.code}: ${err.message}` })
      : handleError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="space-y-2" data-test="print">
    <Button
      variant="outline"
      :loading="busy"
      data-test="print-send"
      @click="print"
    >
      {{ draft ? t('print.draft') : t('print.send') }}
    </Button>
    <Alert v-if="done" tone="ok" data-test="print-done">{{ done }}</Alert>
    <Alert v-if="error" tone="error" data-test="print-error">{{ error }}</Alert>
  </div>
</template>
