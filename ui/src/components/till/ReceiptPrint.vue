<script setup lang="ts">
/**
 * #21: the till receipt printed: tools-dev's PDF, `sale.receipt.pdf`, one
 * source of truth with the model shown on screen (TillReceipt.vue).
 * - The page fetches it with the token in the header (the link names the
 *   till-receipt view and the cash handed over; any other link is not
 *   followed), checks it is a PDF of the size given;
 * - the sandboxed pdf.js frame draws its pages as PNG pictures (PdfFrame
 *   mode print), and only those pictures print, at the PDF's own width
 *   (80 mm); the frame never gets the token or a URL;
 * - "Save PDF" keeps the file instead. Nothing is stored.
 */
import { nextTick, onBeforeUnmount, ref, shallowRef } from 'vue';
import { ApiError, isTokenRefusal } from '../../lib/api';
import { downloadBytes } from '../../lib/download';
import {
  isPdf,
  pdfBytes,
  pointsToMm,
  type PrintImage,
  type PrintResult,
} from '../../lib/print';
import { receiptRequest, type Receipt } from '../../lib/till';
import { t } from '../../lib/session';
import { api, handleError, token } from '../../lib/useApi';
import Alert from '../ui/Alert.vue';
import Button from '../ui/Button.vue';
import PdfFrame from '../PdfFrame.vue';

const props = defineProps<{ receipt: Receipt }>();

// ------------------------------------------------------------ the PDF
const busy = ref(false);
const error = ref('');
/** The fetched PDF while the frame draws it for printing. */
const drawing = shallowRef<Uint8Array | null>(null);
const pages = ref<{ url: string; width: string }[]>([]);
const printed = ref(0);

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
  error.value =
    err instanceof ApiError && !isTokenRefusal(err)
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

function clearPages() {
  for (const p of pages.value) URL.revokeObjectURL(p.url);
  pages.value = [];
}

/** Print tools-dev's PDF: fetched, drawn by the frame, the pictures printed. */
async function print() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  clearPages();
  try {
    drawing.value = (await fetchPdf()).bytesOf;
  } catch (err) {
    failed(err);
  }
}

async function onImages(images: PrintImage[]) {
  drawing.value = null;
  pages.value = images.map((im) => ({
    url: URL.createObjectURL(new Blob([im.png], { type: 'image/png' })),
    width: pointsToMm(im.width),
  }));
  await nextTick();
  const done = () => {
    document.body.classList.remove('till-printing');
    window.removeEventListener('afterprint', done);
    busy.value = false;
  };
  window.addEventListener('afterprint', done);
  document.body.classList.add('till-printing');
  printed.value++;
  window.print();
  // The dialog is closed once print() returns (Chrome, Firefox); the
  // pictures stay printable until afterprint.
  busy.value = false;
}

async function save() {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const p = await fetchPdf();
    downloadBytes(p.bytesOf, p.fileName, p.contentType || 'application/pdf');
    busy.value = false;
  } catch (err) {
    failed(err);
  }
}

onBeforeUnmount(() => {
  clearPages();
  document.body.classList.remove('till-printing');
});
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
    </div>
    <Alert v-if="error" tone="error" data-test="till-print-error">{{
      error
    }}</Alert>

    <PdfFrame
      v-if="drawing"
      :bytes="drawing"
      :title="t('till.receipt.title')"
      mode="print"
      @images="onImages"
      @error="frameFailed"
    />
    <div
      v-if="pages.length"
      class="till-print"
      aria-hidden="true"
      data-test="till-print-pages"
      :data-printed="printed"
    >
      <img
        v-for="(p, i) in pages"
        :key="i"
        :src="p.url"
        alt=""
        :style="{ width: p.width }"
        data-test="till-print-page"
      />
    </div>
  </div>
</template>

<style>
.till-print {
  display: none;
}
@media print {
  body.till-printing * {
    visibility: hidden;
  }
  body.till-printing .till-print,
  body.till-printing .till-print * {
    visibility: visible;
  }
  body.till-printing .till-print {
    display: block;
    position: absolute;
    left: 0;
    top: 0;
  }
  body.till-printing .till-print img {
    display: block;
    max-width: none;
    height: auto;
  }
}
</style>
