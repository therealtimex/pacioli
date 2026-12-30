<script setup lang="ts">
/**
 * #36: one source file shown in place, from the bytes SourceFiles fetched
 * (token in the header) and checked against the hash: an image in an <img>
 * from a blob URL; a PDF drawn by pdf.js in a sandboxed frame (PdfFrame),
 * which gets a copy of the bytes, never a URL. Save hands this page's bytes
 * to the download, outside the frame (a blob URL cannot be read back: the
 * page's CSP has connect-src 'self'). A PDF pdf.js cannot read says so and
 * leaves Save. Presentational (words as props); its Save is clicked in
 * ui/tests/testApprovalUi.spec.ts.
 */
import { ref, watch } from 'vue';
import { downloadBytes } from '../lib/download';
import type { SourceFile } from '../lib/sources';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import PdfFrame from './PdfFrame.vue';

const props = defineProps<{
  file: SourceFile | null;
  kind: 'pdf' | 'image' | null;
  url: string;
  bytes: Uint8Array | null;
  /** r27: which version this is (the route's X-Source-State), in words. */
  note?: string;
  labels: { save: string; close: string; unreadable: string };
}>();
const emit = defineEmits<{ (e: 'close'): void }>();

/**
 * pdf.js could not read the PDF (damaged, or not what it says). Not when the
 * viewer itself couldn't start: the frame says so, and Save stays.
 */
const unreadable = ref(false);
watch(
  () => props.file,
  () => (unreadable.value = false)
);

/** Save the file shown, from the bytes already fetched and checked (no second request). */
function save() {
  const f = props.file;
  const bytes = props.bytes;
  if (!f || !bytes) return;
  downloadBytes(bytes, f.fileName, f.mediaType, true);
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
      <span v-if="note" class="block font-medium" data-test="source-state">{{
        note
      }}</span>
      <span class="mono text-xs break-all">{{ file?.sha256 }}</span>
    </template>
    <img
      v-if="kind === 'image'"
      :src="url"
      :alt="file?.fileName ?? ''"
      class="max-w-full h-auto mx-auto"
      data-test="source-image"
    />
    <template v-else-if="kind === 'pdf' && bytes">
      <Alert v-if="unreadable" tone="warn" data-test="source-pdf-unreadable">{{
        labels.unreadable
      }}</Alert>
      <PdfFrame
        v-else
        :key="file?.sha256"
        :bytes="bytes"
        :title="file?.fileName ?? ''"
        @error="(_m: string, why?: string) => (unreadable = why !== 'notStarted')"
      />
    </template>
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
