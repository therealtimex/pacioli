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
 * - pdf.js too: this page fetches its two files (same origin, as every call:
 *   a web address in front of Pacioli refuses the frame's own requests) and
 *   sends them with the PDF; the frame checks their sha256 before it runs
 *   them. A frame that can't start says so here, and Save stays.
 * - It reports back: shown (pages, worker mode), an error (a damaged PDF),
 *   and any CSP violation inside it (counted on data-violations).
 * - `mode="print"` (#21, the till receipt): the frame, out of sight, draws
 *   each page once at print resolution and sends back PNG bytes with the
 *   page size in points (`images`); anything not a PNG is dropped.
 */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { session, t } from '../lib/session';
import { api } from '../lib/useApi';
import { isPng, type PrintImage } from '../lib/print';

const props = withDefaults(
  defineProps<{ bytes: Uint8Array; title: string; mode?: 'view' | 'print' }>(),
  { mode: 'view' }
);
const emit = defineEmits<{
  /** why: 'notStarted' when the viewer itself couldn't start (not the PDF). */
  (e: 'error', message: string, why?: 'notStarted'): void;
  (e: 'images', images: PrintImage[]): void;
}>();


/** The frame's page, relative (the UI may be served under a prefix). */
const FRAME_SRC = 'pdf-frame/pdf-frame.html';
/**
 * A frame that hasn't said it's ready by then won't (a web address in front
 * of Pacioli kept its files from it, say): it says so, and Save stays.
 */
const FRAME_WAIT_MS = 10_000;

// shallowRef: the element and its window as they are (compared by identity).
const frame = shallowRef<HTMLIFrameElement | null>(null);
const state = ref<'loading' | 'shown' | 'error'>('loading');
const worker = ref('');
const violations = ref(0);
let sent = false;
const notStarted = ref(false);

/** pdf.js's two files, fetched once for every frame of this page. */
let code: Promise<{ lib: ArrayBuffer; worker: ArrayBuffer }> | null = null;
function pdfjsCode(): Promise<{ lib: ArrayBuffer; worker: ArrayBuffer }> {
  code ??= Promise.all([
    api.pdfjsFile('pdf.min.mjs'),
    api.pdfjsFile('pdf.worker.min.mjs'),
  ]).then(([lib, worker]) => ({ lib, worker }));
  // Asked again by the next frame, not kept as a failure.
  code.catch(() => (code = null));
  return code;
}

function cannotStart(message: string) {
  if (state.value !== 'loading') return;
  state.value = 'error';
  notStarted.value = true;
  emit('error', message, 'notStarted');
}
let waiting: ReturnType<typeof setTimeout> | null = null;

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
    if (waiting) clearTimeout(waiting);
    void handOver(win);
  } else if (d.type === 'shown') {
    state.value = 'shown';
    worker.value = String(d.worker ?? '');
  } else if (d.type === 'error' && (d as { code?: unknown }).code === true) {
    cannotStart(String(d.message ?? ''));
  } else if (d.type === 'error') {
    state.value = 'error';
    emit('error', String(d.message ?? ''));
  } else if (d.type === 'images' && props.mode === 'print') {
    onImages(d.images);
  } else if (d.type === 'violation') {
    violations.value++;
  }
}

/** The PDF and pdf.js, as copies, to this frame's window only. */
async function handOver(win: Window) {
  let got: { lib: ArrayBuffer; worker: ArrayBuffer };
  try {
    got = await pdfjsCode();
  } catch (err) {
    cannotStart(err instanceof Error ? err.message : String(err));
    return;
  }
  // The frame may have gone (or been replaced) meanwhile.
  if (frame.value?.contentWindow !== win) return;
  const copy = props.bytes.slice();
  const lib = got.lib.slice(0);
  const pdfWorker = got.worker.slice(0);
  win.postMessage(
      {
        type: 'pdf',
        data: copy.buffer,
        code: { lib, worker: pdfWorker },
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
      [copy.buffer, lib, pdfWorker]
    );
}

function onImages(
  images: { png?: unknown; width?: unknown; height?: unknown }[] | undefined
) {
    const out: PrintImage[] = [];
    for (const im of Array.isArray(images) ? images : []) {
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
}

onMounted(() => {
  window.addEventListener('message', onMessage);
  waiting = setTimeout(() => {
    if (!sent) cannotStart('The PDF viewer did not start.');
  }, FRAME_WAIT_MS);
});
onBeforeUnmount(() => {
  window.removeEventListener('message', onMessage);
  if (waiting) clearTimeout(waiting);
});
</script>

<template>
  <p
    v-if="notStarted && mode !== 'print'"
    role="status"
    class="text-sm text-text-muted"
    data-test="pdf-not-started"
  >
    {{ t('sources.pdf.notStarted') }}
  </p>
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
