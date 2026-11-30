<script setup lang="ts">
/**
 * #36: a PDF drawn by pdf.js in a sandboxed frame (ui/pdf-frame/, served
 * under its own CSP by server/routes/ui.ts).
 *
 * - The frame is `sandbox="allow-scripts"` only: an opaque origin, with no
 *   access to this page, its storage or the token.
 * - It gets the bytes this page fetched and hash-checked, never a URL or the
 *   token: a copy, as a transferred ArrayBuffer (this page keeps its own for
 *   Save). They are sent only to this frame's window, and only while its
 *   origin is opaque ('null'): a frame that is not sandboxed gets nothing.
 * - It reports back: shown (pages, worker mode), an error (a damaged PDF),
 *   and any CSP violation inside it (counted on data-violations).
 * - `mode="print"` (#21, the till receipt): the frame, out of sight, draws
 *   each page once at print resolution and sends back PNG bytes with the
 *   page size in points (`images`); anything not a PNG is dropped.
 */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { session, t } from '../lib/session';
import { isPng, type PrintImage } from '../lib/print';

const props = withDefaults(
  defineProps<{ bytes: Uint8Array; title: string; mode?: 'view' | 'print' }>(),
  { mode: 'view' }
);
const emit = defineEmits<{
  (e: 'error', message: string): void;
  (e: 'images', images: PrintImage[]): void;
}>();


/** The frame's page, relative (the UI may be served under a prefix). */
const FRAME_SRC = 'pdf-frame/pdf-frame.html';

// shallowRef: the element and its window as they are (compared by identity).
const frame = shallowRef<HTMLIFrameElement | null>(null);
const state = ref<'loading' | 'shown' | 'error'>('loading');
const worker = ref('');
const violations = ref(0);
let sent = false;

function theme(): 'light' | 'dark' {
  const set = document.documentElement.getAttribute('data-theme');
  if (set === 'light' || set === 'dark') return set;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function onMessage(e: MessageEvent) {
  const win = frame.value?.contentWindow ?? null;
  // Only this frame, and only while it is sandboxed (an opaque origin).
  if (!win || e.source !== win || e.origin !== 'null') return;
  const d = e.data as {
    pacioliPdf?: number;
    type?: string;
    pages?: number;
    worker?: string;
    message?: string;
    images?: { png?: unknown; width?: unknown; height?: unknown }[];
  };
  if (!d || d.pacioliPdf !== 1) return;
  if (d.type === 'ready' && !sent) {
    sent = true;
    const copy = props.bytes.slice();
    win.postMessage(
      {
        type: 'pdf',
        data: copy.buffer,
        theme: theme(),
        lang: session.lang,
        mode: props.mode,
        labels: {
          prev: t('sources.pdf.prev'),
          next: t('sources.pdf.next'),
          page: t('sources.pdf.page'),
          zoomIn: t('sources.pdf.zoomIn'),
          zoomOut: t('sources.pdf.zoomOut'),
          fit: t('sources.pdf.fit'),
          loading: t('sources.pdf.loading'),
          failed: t('sources.pdf.failed'),
        },
      },
      '*',
      [copy.buffer]
    );
  } else if (d.type === 'shown') {
    state.value = 'shown';
    worker.value = String(d.worker ?? '');
  } else if (d.type === 'error') {
    state.value = 'error';
    emit('error', String(d.message ?? ''));
  } else if (d.type === 'images' && props.mode === 'print') {
    const out: PrintImage[] = [];
    for (const im of Array.isArray(d.images) ? d.images : []) {
      if (!(im.png instanceof ArrayBuffer)) continue;
      const png = new Uint8Array(im.png);
      const width = Number(im.width);
      const height = Number(im.height);
      if (!isPng(png) || !(width > 0) || !(height > 0)) continue;
      out.push({ png, width, height });
    }
    if (out.length) emit('images', out);
    else {
      state.value = 'error';
      emit('error', 'no page could be drawn');
    }
  } else if (d.type === 'violation') {
    violations.value++;
  }
}

onMounted(() => window.addEventListener('message', onMessage));
onBeforeUnmount(() => window.removeEventListener('message', onMessage));
</script>

<template>
  <iframe
    ref="frame"
    :src="FRAME_SRC"
    sandbox="allow-scripts"
    referrerpolicy="no-referrer"
    :title="title"
    :class="
      mode === 'print'
        ? 'pdf-print-frame'
        : 'w-full border border-border rounded-md'
    "
    :style="mode === 'print' ? undefined : 'height: 70vh'"
    :data-test="mode === 'print' ? 'print-pdf' : 'source-pdf'"
    :data-state="state"
    :data-worker="worker"
    :data-violations="violations"
  />
</template>

<style>
/* Out of sight but laid out (a frame that is not rendered may not run). */
.pdf-print-frame {
  position: fixed;
  left: -10000px;
  top: 0;
  width: 400px;
  height: 400px;
  border: 0;
  opacity: 0;
  pointer-events: none;
}
</style>
