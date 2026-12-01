<script setup lang="ts">
/**
 * #21, #45: print a PDF the page holds (the till receipt, a statement).
 * The sandboxed pdf.js frame draws its pages as PNG pictures (PdfFrame
 * mode print: it never gets the token or a URL), and only those pictures
 * print, each at its page's own width (80 mm for a receipt, A4 for a
 * statement). Give it `bytes` to print once; it says `printed` after the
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
const pages = ref<{ url: string; width: string }[]>([]);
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
  <div
    v-if="pages.length"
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
      :style="{ width: p.width }"
      data-test="print-page"
    />
  </div>
</template>

<style>
.pdf-print {
  display: none;
}
@media print {
  body.pdf-printing * {
    visibility: hidden;
  }
  body.pdf-printing .pdf-print,
  body.pdf-printing .pdf-print * {
    visibility: visible;
  }
  body.pdf-printing .pdf-print {
    display: block;
    position: absolute;
    left: 0;
    top: 0;
  }
  body.pdf-printing .pdf-print img {
    display: block;
    max-width: none;
    height: auto;
    break-after: page;
  }
  body.pdf-printing .pdf-print img:last-child {
    break-after: auto;
  }
}
</style>
