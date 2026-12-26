<script setup lang="ts">
/**
 * Issue 310: the files that came with an answer, by name. Nothing is fetched
 * before a click; then as a document's source files (SourceFiles.vue): checked
 * against the hash, an image or a PDF shown in place, anything else saved.
 */
import { onBeforeUnmount, ref } from 'vue';
import { downloadBytes } from '../lib/download';
import { showAs, type SourceFile } from '../lib/sources';
import { t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import SourceViewer from './SourceViewer.vue';

type AnswerFile = Pick<SourceFile, 'fileName' | 'mediaType' | 'sha256'>;
defineProps<{ files: AnswerFile[] }>();

const viewing = ref<SourceFile | null>(null);
const kind = ref<'pdf' | 'image' | null>(null);
const url = ref('');
const bytes = ref<Uint8Array | null>(null);
const busy = ref('');
const error = ref('');

function close() {
  if (url.value) URL.revokeObjectURL(url.value);
  viewing.value = kind.value = bytes.value = null;
  url.value = '';
}
onBeforeUnmount(close);

async function open(f: AnswerFile) {
  if (busy.value) return;
  busy.value = f.sha256;
  error.value = '';
  try {
    // The server compares it with its hash before it sends it.
    const got = await api.sourceFile(token(), f.sha256);
    const as = showAs(f.mediaType, got.bytes);
    if (as === 'download') {
      downloadBytes(got.bytes, f.fileName, 'application/octet-stream', true);
      return;
    }
    close();
    if (as === 'image')
      url.value = URL.createObjectURL(
        new Blob([got.bytes], { type: f.mediaType })
      );
    bytes.value = got.bytes;
    kind.value = as;
    viewing.value = f as SourceFile;
  } catch (err) {
    error.value = handleError(err);
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <div v-if="files.length" class="space-y-1" data-test="answer-files">
    <ul class="space-y-1 text-sm">
      <li v-for="f in files" :key="f.sha256 + f.fileName">
        <Button
          variant="link"
          size="sm"
          :loading="busy === f.sha256"
          class="break-words"
          data-test="answer-file"
          @click="open(f)"
          >{{ f.fileName }}</Button
        >
      </li>
    </ul>
    <Alert v-if="error" tone="error" data-test="answer-file-error">{{
      error
    }}</Alert>
    <SourceViewer
      :file="viewing"
      :kind="kind"
      :url="url"
      :bytes="bytes"
      :labels="{
        save: t('sources.save'),
        close: t('sources.close'),
        unreadable: t('sources.pdf.unreadable'),
      }"
      @close="close"
    />
  </div>
</template>
