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
 */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { session, t } from '../lib/session';

const props = defineProps<{ bytes: Uint8Array; title: string }>();
const emit = defineEmits<{ (e: 'error', message: string): void }>();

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
    class="w-full border border-border rounded-md"
    style="height: 70vh"
    data-test="source-pdf"
    :data-state="state"
    :data-worker="worker"
    :data-violations="violations"
  />
</template>
