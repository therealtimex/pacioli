<script setup lang="ts">
/**
 * #21: the till receipt printed: tools-dev's PDF, `sale.receipt.pdf`, one
 * source of truth with the model shown on screen (TillReceipt.vue).
 * - The page fetches it with the token in the header (the link names the
 *   till-receipt view and the cash handed over; any other link is not
 *   followed), checks it is a PDF of the size given;
 * - PdfPrint prints it: the sandboxed pdf.js frame draws its pages as PNG
 *   pictures, and only those print, at the PDF's own width (80 mm); the
 *   frame never gets the token or a URL;
 * - "Save PDF" keeps the file instead. Nothing is stored.
 */
import { nextTick, ref, shallowRef } from 'vue';
import { ApiError, isTokenRefusal } from '../../lib/api';
import { downloadBytes } from '../../lib/download';
import { isPdf, pdfBytes, type PrintResult } from '../../lib/print';
import { receiptRequest, type Receipt } from '../../lib/till';
import { t } from '../../lib/session';
import { api, handleError, token } from '../../lib/useApi';
import { tillWaitOf } from '../../lib/tillWait';
import type { TillWait } from '../../lib/tillWait';
import Alert from '../ui/Alert.vue';
import CopyTag from '../CopyTag.vue';
import Button from '../ui/Button.vue';
import PdfPrint from '../PdfPrint.vue';

const props = defineProps<{ receipt: Receipt }>();

// ------------------------------------------------------------ the PDF
const busy = ref(false);
const error = ref('');
/** #79: a till's refusal (a receipt that isn't the cashier's): a wait. */
const wait = ref<TillWait | null>(null);
/** The fetched PDF, handed to PdfPrint. */
const drawing = shallowRef<Uint8Array | null>(null);

async function fetchPdf(): Promise<PrintResult & { bytesOf: Uint8Array }> {
  const req = receiptRequest(props.receipt.pdf);
  if (!req) throw new Error(t('till.print.noLink'));
  const p = (
    await api.view<{ receipt: PrintResult }>(token(), req.route, req.query)
  ).receipt;
  const bytes = pdfBytes(p.pdfBase64);
  if (!isPdf(bytes) || bytes.length !== p.bytes) throw new Error(t('print.bad'));
  return { ...p, bytesOf: bytes };
}

function failed(err: unknown) {
  // #79: asked before the token check, which would sign the cashier out.
  wait.value = tillWaitOf(err);
  error.value = wait.value
    ? ''
    : err instanceof ApiError && !isTokenRefusal(err)
    ? t('till.print.failed', { message: `${err.code}: ${err.message}` })
    : err instanceof ApiError
    ? handleError(err)
    : t('till.print.failed', {
        message: err instanceof Error ? err.message : String(err),
      });
  busy.value = false;
  drawing.value = null;
}

/** The frame could not draw the PDF (a damaged file). */
const frameFailed = (message: string) => failed(new Error(message));

/** Print tools-dev's PDF: fetched, then drawn and printed by PdfPrint. */
async function print(event?: MouseEvent) {
  if (busy.value) return;
  // Capture before awaiting: currentTarget is cleared after dispatch.
  const button = event?.currentTarget as HTMLElement | null | undefined;
  busy.value = true;
  error.value = '';
  try {
    drawing.value = (await fetchPdf()).bytesOf;
    wait.value = null;
  } catch (err) {
    failed(err);
    await nextTick();
    button?.focus();
  }
}
const printed = () => {
  busy.value = false;
};

async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const p = await fetchPdf();
    wait.value = null;
    downloadBytes(p.bytesOf, p.fileName, p.contentType || 'application/pdf');
    busy.value = false;
  } catch (err) {
    failed(err);
  }
}

defineExpose({ print });
</script>

<template>
  <div class="space-y-2" data-test="till-receipt-print">
    <div class="flex flex-wrap gap-2">
      <Button
        variant="outline"
        :loading="busy"
        data-test="till-print"
        @click="print"
        >{{ t('till.print') }}</Button
      >
      <Button
        variant="ghost"
        :disabled="busy"
        data-test="till-print-save"
        @click="save"
        >{{ t('till.print.save') }}</Button
      >
      <CopyTag />
    </div>
    <Alert v-if="error" tone="error" data-test="till-print-error">{{
      error
    }}</Alert>
    <Alert
      v-if="wait"
      tone="warn"
      data-test="till-wait"
      :data-reason="wait.reason"
    >
      <p>{{ wait.words }}</p>
    </Alert>

    <PdfPrint
      :bytes="drawing"
      :title="t('till.receipt.title')"
      @printed="printed"
      @error="frameFailed"
    />
  </div>
</template>
