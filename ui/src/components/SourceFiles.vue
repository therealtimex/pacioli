<script setup lang="ts">
/**
 * #36: a document's source files, on its document page and on an approval.
 *
 * Each file: name, type, size, SHA-256, and who attached it (the history's
 * note, with the time when the view gives one). "View" fetches the bytes
 * with the approver token in the header (never in a URL: a frame cannot
 * send a header), checks them against the hash, and shows an image in
 * place from a blob URL, or a PDF drawn by pdf.js in a sandboxed frame that
 * gets the bytes (SourceViewer, PdfFrame); anything else, or bytes that are
 * not what they say, is saved instead. 409 FILE_CHANGED is a warning.
 *
 * On an approval: files the approval signed (its snapshot's `sourceFiles`)
 * are said to be part of what is approved; a snapshot without them (made
 * before files were signed) lists the draft's files now, labelled as not
 * signed.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { ApiError, isTokenRefusal } from '../lib/api';
import { downloadBytes } from '../lib/download';
import {
  attachedBy,
  fileChanged,
  filesDiff,
  sameFiles,
  showAs,
  sizeParts,
  viewable,
  type SourceFile,
  type SourceHistory,
} from '../lib/sources';
import { t } from '../lib/session';
import { num, when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import SourceViewer from './SourceViewer.vue';

const props = withDefaults(
  defineProps<{
    schemaName: string;
    name: string;
    /** On an approval: the files its snapshot signed, or null (none signed). */
    signed?: SourceFile[] | null;
    onApproval?: boolean;
    /** Drawn as a card of its own (the document and approval pages). */
    boxed?: boolean;
  }>(),
  { signed: null, onApproval: false, boxed: false }
);

const live = ref<SourceFile[] | null>(null);
const history = ref<SourceHistory[]>([]);
const loadError = ref('');
async function load() {
  loadError.value = '';
  try {
    const out = await api.view<{
      sources: SourceFile[];
      history: SourceHistory[];
    }>(
      token(),
      `sources/${encodeURIComponent(props.schemaName)}/${encodeURIComponent(
        props.name
      )}`
    );
    live.value = out.sources ?? [];
    history.value = out.history ?? [];
  } catch (err) {
    live.value = null;
    loadError.value =
      err instanceof ApiError && err.status === 404 ? '' : handleError(err);
  }
}
onMounted(load);
watch(() => [props.schemaName, props.name], load);

/** What is listed: the signed files on an approval that has them, else the draft's. */
const files = computed<SourceFile[]>(() => props.signed ?? live.value ?? []);
const signedHere = computed(() => props.onApproval && props.signed !== null);
/** The draft's files differ from the signed ones (the approval is stale then). */
const changedSince = computed(
  () =>
    signedHere.value &&
    live.value !== null &&
    !sameFiles(props.signed ?? [], live.value)
);
const removed = computed(() =>
  history.value.filter((h) => h.kind === 'SourceRemoved')
);
/**
 * r26: once the draft's files changed, two lists: what was signed (a file
 * since replaced or removed is marked, and is not served), then the draft's
 * files that were not signed. Room for tools-dev's next round, which serves
 * a signed version while its approval is pending or approved.
 */
const diff = computed(() =>
  changedSince.value
    ? filesDiff(props.signed ?? [], live.value ?? [])
    : { gone: [], added: [] }
);
const groups = computed<{ key: string; title: string; files: SourceFile[] }[]>(
  () =>
    changedSince.value
      ? [
          { key: 'signed', title: t('sources.signedList'), files: files.value },
          { key: 'draft', title: t('sources.draftList'), files: diff.value.added },
        ]
      : [{ key: 'files', title: '', files: files.value }]
);
const isGone = (f: SourceFile) => diff.value.gone.includes(f);

// ---- Viewing one file ----
const viewing = ref<SourceFile | null>(null);
const kind = ref<'pdf' | 'image' | null>(null);
const url = ref('');
/**
 * The bytes shown, kept for the viewer's Save: the blob URL cannot be read
 * back (the page's CSP has connect-src 'self', which a blob: URL is not).
 */
const shownBytes = ref<Uint8Array | null>(null);
const busy = ref('');
const fileError = ref<{ sha: string; text: string; warn: boolean } | null>(
  null
);

function close() {
  viewing.value = null;
  kind.value = null;
  if (url.value) URL.revokeObjectURL(url.value);
  url.value = '';
  shownBytes.value = null;
}

async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  try {
    const d = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(d)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null; // no subtle crypto (not a secure context): the server checked it
  }
}

async function open(f: SourceFile) {
  busy.value = f.sha256;
  fileError.value = null;
  try {
    const got = await api.sourceFile(token(), f.sha256);
    const digest = await sha256Hex(got.bytes);
    if (digest !== null && digest !== f.sha256) {
      fileError.value = { sha: f.sha256, text: t('sources.hashMismatch'), warn: true };
      return;
    }
    const as = showAs(f.mediaType, got.bytes);
    if (as === 'download') {
      downloadBytes(got.bytes, f.fileName, 'application/octet-stream');
      return;
    }
    close();
    // An image: a blob typed as checked above, for <img> (never parsed as a
    // page). A PDF: no URL at all; the viewer's sandboxed frame gets the
    // bytes (PdfFrame).
    if (as === 'image')
      url.value = URL.createObjectURL(new Blob([got.bytes], { type: f.mediaType }));
    shownBytes.value = got.bytes;
    kind.value = as;
    viewing.value = f;
  } catch (err) {
    fileError.value =
      err instanceof ApiError && fileChanged(err)
        ? { sha: f.sha256, text: t('sources.fileChanged'), warn: true }
        : err instanceof ApiError && err.status === 404 && isGone(f)
        ? { sha: f.sha256, text: t('sources.notServed'), warn: true }
        : {
            sha: f.sha256,
            text:
              err instanceof ApiError && !isTokenRefusal(err)
                ? t('sources.failed', { message: `${err.code}: ${err.message}` })
                : handleError(err),
            warn: false,
          };
  } finally {
    busy.value = '';
  }
}


const size = (bytes: number) => {
  const p = sizeParts(bytes);
  return `${num(p.value)} ${t(p.unit)}`;
};
const who = (f: SourceFile) => {
  const h = attachedBy(f, history.value);
  if (!h) return '';
  return h.at
    ? t('sources.attachedAt', { note: h.note ?? h.tool, at: when(h.at) })
    : t('sources.attached', { note: h.note ?? h.tool });
};
</script>

<template>
  <section
    v-if="files.length || removed.length || loadError || changedSince"
    class="space-y-2"
    :class="boxed ? 'ui-card p-4 sm:p-6' : ''"
    data-test="sources"
    :aria-label="t('sources.title')"
  >
    <h2 class="font-semibold text-lg">{{ t('sources.title') }}</h2>
    <Alert v-if="loadError" tone="error">{{ loadError }}</Alert>
    <Alert v-if="signedHere" tone="info" data-test="sources-signed">{{
      t('sources.signed')
    }}</Alert>
    <Alert
      v-else-if="onApproval && files.length"
      tone="warn"
      data-test="sources-unsigned"
      >{{ t('sources.unsigned') }}</Alert
    >
    <Alert v-if="changedSince" tone="warn" data-test="sources-changed">{{
      t('sources.changedSince')
    }}</Alert>

    <div
      v-for="g in groups"
      :key="g.key"
      class="space-y-2"
      :data-test="`sources-group-${g.key}`"
    >
      <h3 v-if="g.title" class="font-semibold">{{ g.title }}</h3>
      <ul class="space-y-2">
        <li
          v-for="f in g.files"
          :key="f.sha256 + f.fileName"
          class="rounded-md border border-border p-3 space-y-1"
          :data-source="f.fileName"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-semibold break-all"
              >{{ f.fileName }}{{ ' '
              }}<Badge
                v-if="isGone(f)"
                variant="warning"
                class="ml-1"
                data-test="source-gone"
                >{{ t('sources.gone') }}</Badge
              >{{ ' '
              }}<Badge
                v-if="g.key === 'draft'"
                variant="warning"
                class="ml-1"
                data-test="source-new"
                >{{ t('sources.new') }}</Badge
              ></span
            >
            <Button
              variant="outline"
              size="sm"
              :loading="busy === f.sha256"
              :data-test="viewable(f.mediaType) ? 'source-view' : 'source-save'"
              @click="open(f)"
            >
              {{
                viewable(f.mediaType) ? t('sources.view') : t('sources.save')
              }}
            </Button>
          </div>
          <p class="text-sm text-text-muted">
            {{ f.mediaType }} · {{ size(f.bytes) }}
          </p>
          <p class="text-xs">
            <span class="text-text-muted">SHA-256:</span>{{ ' '
            }}<span class="mono break-all" data-test="source-hash">{{
              f.sha256
            }}</span>
          </p>
          <p v-if="who(f)" class="text-sm text-text-muted break-words">
            {{ who(f) }}
          </p>
          <Alert
            v-if="fileError && fileError.sha === f.sha256"
            :tone="fileError.warn ? 'warn' : 'error'"
            data-test="source-error"
            >{{ fileError.text }}</Alert
          >
        </li>
      </ul>
    </div>
    <details v-if="removed.length" class="text-sm">
      <summary class="cursor-pointer link">
        {{ t('sources.removed', { count: removed.length }) }}
      </summary>
      <ul class="mt-1 space-y-1">
        <li v-for="h in removed" :key="h.auditRecord" class="break-words">
          {{ h.before?.fileName ?? '' }}
          <span v-if="h.note" class="block text-text-muted">{{ h.note }}</span>
        </li>
      </ul>
    </details>

    <SourceViewer
      :file="viewing"
      :kind="kind"
      :url="url"
      :bytes="shownBytes"
      :labels="{
        save: t('sources.save'),
        close: t('sources.close'),
        unreadable: t('sources.pdf.unreadable'),
      }"
      @close="close"
    />
  </section>
</template>
