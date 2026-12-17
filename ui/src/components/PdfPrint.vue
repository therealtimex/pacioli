<script setup lang="ts">
/**
 * #21, #45: print a PDF the page holds (the till receipt, a statement).
 * The sandboxed pdf.js frame draws its pages as PNG pictures (PdfFrame
 * mode print: it never gets the token or a URL), and only those pictures
 * print, each at its page's own width (80 mm for a receipt, A4 for a
 * statement), or the paper's when that is narrower. They sit in the body,
 * beside the app, and the rest is out of the layout while they print: what
 * is only invisible still makes blank pages, and a page wider than the paper
 * shrinks the receipt (issue 203). Give it `bytes` to print once; it says `printed` after the
 * print dialog, `error` if the frame could not draw the PDF.
 */
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { pointsToMm, type PrintImage } from '../lib/print';
import PdfFrame from './PdfFrame.vue';

const props = defineProps<{ bytes: Uint8Array | null; title: string }>();
const emit = defineEmits<{
  (e: 'printed'): void;
  (e: 'error', message: string): void;
}>();

/** The PDF while the frame draws it. */
const drawing = shallowRef<Uint8Array | null>(null);
const pages = ref<{ url: string; width: string; sheet: boolean }[]>([]);
/** Wider than any receipt roll, in points (120 mm): a page of a document. */
const SHEET = 340;
const printed = ref(0);

function clearPages() {
  for (const p of pages.value) URL.revokeObjectURL(p.url);
  pages.value = [];
}
watch(
  () => props.bytes,
  (b) => {
    if (!b) return;
    clearPages();
    drawing.value = b;
  }
);

async function onImages(images: PrintImage[]) {
  drawing.value = null;
  pages.value = images.map((im) => ({
    url: URL.createObjectURL(new Blob([im.png], { type: 'image/png' })),
    width: pointsToMm(im.width),
    sheet: im.width > SHEET,
  }));
  await nextTick();
  const done = () => {
    document.body.classList.remove('pdf-printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  document.body.classList.add('pdf-printing');
  printed.value++;
  window.print();
  // The dialog is closed once print() returns (Chrome, Firefox); the
  // pictures stay printable until afterprint.
  emit('printed');
}
function onError(message: string) {
  drawing.value = null;
  emit('error', message);
}
onBeforeUnmount(() => {
  clearPages();
  document.body.classList.remove('pdf-printing');
});
</script>

<template>
  <PdfFrame
    v-if="drawing"
    :bytes="drawing"
    :title="title"
    mode="print"
    @images="onImages"
    @error="onError"
  />
  <Teleport v-if="pages.length" to="body">
    <div
      class="pdf-print"
      aria-hidden="true"
      data-test="print-pages"
      :data-printed="printed"
    >
      <img
        v-for="(p, i) in pages"
        :key="i"
        :src="p.url"
        alt=""
        :class="{ 'pdf-print-sheet': p.sheet }"
        :style="{ width: p.width }"
        data-test="print-page"
      />
    </div>
  </Teleport>
</template>

<style>
.pdf-print {
  display: none;
}
@media print {
  html:has(> body.pdf-printing) {
    background: none;
  }
  body.pdf-printing {
    display: block;
    min-height: 0;
    margin: 0;
    padding: 0;
    background: none;
  }
  body.pdf-printing > :not(.pdf-print) {
    display: none !important;
  }
  body.pdf-printing > .pdf-print {
    display: block;
  }
  body.pdf-printing .pdf-print img {
    display: block;
    max-width: 100%;
    height: auto;
    break-after: page;
  }
  /* A receipt keeps 1 mm more on each side: many 80 mm printers can't print
     the outer 4 mm, its own margin is 3.5 mm, and not every printer says so. */
  body.pdf-printing .pdf-print img:not(.pdf-print-sheet) {
    max-width: calc(100% - 2mm);
    margin: 0 1mm;
  }
  /* A document's page stays on one sheet, on Letter too. A receipt is as
     long as its lines and runs on. */
  body.pdf-printing .pdf-print .pdf-print-sheet {
    max-height: 100vh;
    object-fit: contain;
    object-position: left top;
  }
  body.pdf-printing .pdf-print img:last-child {
    break-after: auto;
  }
}
</style>
