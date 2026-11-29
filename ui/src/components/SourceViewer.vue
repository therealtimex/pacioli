<script setup lang="ts">
/**
 * #36: one source file shown in place, from the bytes SourceFiles fetched
 * (token in the header) and checked against the hash: an image in an <img>,
 * a PDF in a frame, both from a blob URL. Save hands those same bytes to the
 * download (the blob URL cannot be read back: the page's CSP has
 * connect-src 'self'). Presentational (words as props); its Save is clicked
 * in ui/tests/testApprovalUi.spec.ts.
 */
import { downloadBytes } from '../lib/download';
import type { SourceFile } from '../lib/sources';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';

const props = defineProps<{
  file: SourceFile | null;
  kind: 'pdf' | 'image' | null;
  url: string;
  bytes: Uint8Array | null;
  labels: { save: string; close: string };
}>();
const emit = defineEmits<{ (e: 'close'): void }>();

/** Save the file shown, from the bytes already fetched and checked (no second request). */
function save() {
  const f = props.file;
  const bytes = props.bytes;
  if (!f || !bytes) return;
  downloadBytes(bytes, f.fileName, f.mediaType);
}
</script>

<template>
  <Dialog
    id="source-viewer"
    :open="!!file"
    wide
    data-test="source-viewer"
    @close="emit('close')"
  >
    <template #title>{{ file?.fileName }}</template>
    <template #description>
      <span class="mono text-xs break-all">{{ file?.sha256 }}</span>
    </template>
    <img
      v-if="kind === 'image'"
      :src="url"
      :alt="file?.fileName ?? ''"
      class="max-w-full h-auto mx-auto"
      data-test="source-image"
    />
    <!-- A PDF: Chrome shows PDFs only in a frame without `sandbox` (any
         sandbox gives its error page). The blob is typed application/pdf
         after its bytes were checked as a PDF, so the browser's PDF viewer
         opens it, never the page. -->
    <iframe
      v-else-if="kind === 'pdf'"
      :src="url"
      :title="file?.fileName ?? ''"
      class="w-full border border-border rounded-md"
      style="height: 70vh"
      data-test="source-pdf"
    />
    <template #footer>
      <Button variant="outline" data-test="source-save-shown" @click="save">
        {{ labels.save }}
      </Button>
      <Button data-test="source-close" @click="emit('close')">{{
        labels.close
      }}</Button>
    </template>
  </Dialog>
</template>
