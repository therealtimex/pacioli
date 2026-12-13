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
 *
 * #95 r139 (Product/UX S3 2): a viewer's sign-in can't read source files
 * (the server refuses `sources` and `source-file` to it): nothing is asked,
 * and the section is one neutral line, not a red refusal.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { ApiError, isTokenRefusal } from '../lib/api';
import { downloadBytes } from '../lib/download';
import {
  attachNote,
  attachedBy,
  fileChanged,
  sameFiles,
  showAs,
  sizeParts,
  sourcePairs,
  type SourceFile,
  type SourceHistory,
} from '../lib/sources';
import { session, t } from '../lib/session';
import { num, when } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import SourceFileCard from './SourceFileCard.vue';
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
/** A viewer's sign-in: source files aren't theirs to read. */
const viewer = computed(() => session.role === 'viewer');
async function load() {
  loadError.value = '';
  if (viewer.value) return;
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
 * r27 (master 373aa914): once the draft's files changed, the files that did
 * not change, then each changed name as a pair side by side: the approved
 * file (what the request signed) and the current one (on the draft now).
 * The route serves the approved version while the request can still post
 * (X-Source-State: approved); after it is rejected, superseded or lapsed it
 * is 404, said as not served.
 */
const split = computed(() =>
  changedSince.value
    ? sourcePairs(props.signed ?? [], live.value ?? [])
    : { unchanged: files.value, pairs: [] }
);
const gone = computed(
  () =>
    new Set(
      split.value.pairs.flatMap((p) => (p.approved ? [p.approved] : []))
    )
);
const isGone = (f: SourceFile) => gone.value.has(f);

// ---- Viewing one file ----
const viewing = ref<SourceFile | null>(null);
const kind = ref<'pdf' | 'image' | null>(null);
const url = ref('');
/**
 * The bytes shown, kept for the viewer's Save: the blob URL cannot be read
 * back (the page's CSP has connect-src 'self', which a blob: URL is not).
 */
const shownBytes = ref<Uint8Array | null>(null);
/** The route's X-Source-State for the file shown (said once files changed). */
const shownState = ref<'attached' | 'approved' | null>(null);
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
  shownState.value = null;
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
    shownState.value = got.state;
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
const errorOf = (f: SourceFile) =>
  fileError.value && fileError.value.sha === f.sha256 ? fileError.value : null;
const who = (f: SourceFile) => {
  const h = attachedBy(f, history.value);
  if (!h) return '';
  // Who and why, in words: not the tool's name (G3 S10d).
  const by = attachNote(h.note);
  if (by)
    return h.at
      ? t('sources.attachedAtBy', { ...by, at: when(h.at) })
      : t('sources.attachedBy', by);
  return h.at
    ? t('sources.attachedAt', { note: h.note ?? h.tool, at: when(h.at) })
    : t('sources.attached', { note: h.note ?? h.tool });
};
</script>

<template>
  <section
    v-if="viewer"
    class="space-y-2"
    :class="boxed ? 'ui-card p-4 sm:p-6' : ''"
    data-test="sources"
    :aria-label="t('sources.title')"
  >
    <h2 class="font-semibold text-lg">{{ t('sources.title') }}</h2>
    <p class="text-text-muted" data-test="sources-viewer">
      {{ t('sources.viewer') }}
    </p>
  </section>
  <section
    v-else-if="files.length || removed.length || loadError || changedSince"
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

    <h3 v-if="changedSince && split.unchanged.length" class="font-semibold">
      {{ t('sources.unchanged') }}
    </h3>
    <ul class="space-y-2" data-test="sources-list">
      <li v-for="f in split.unchanged" :key="f.sha256 + f.fileName">
        <SourceFileCard
          :file="f"
          :size="size(f.bytes)"
          :who="who(f)"
          :busy="busy === f.sha256"
          :error="errorOf(f)"
          @open="open"
        />
      </li>
    </ul>
    <template v-if="split.pairs.length">
      <h3 class="font-semibold">{{ t('sources.changedFiles') }}</h3>
      <ul class="space-y-3" data-test="sources-pairs">
        <li
          v-for="p in split.pairs"
          :key="p.fileName"
          class="grid gap-2 sm:grid-cols-2"
          :data-pair="p.fileName"
          data-test="source-pair"
        >
          <div class="space-y-1 min-w-0" data-test="pair-approved">
            <p class="text-sm font-semibold">
              {{ t('sources.approvedFile') }}
            </p>
            <SourceFileCard
              v-if="p.approved"
              :file="p.approved"
              :size="size(p.approved.bytes)"
              :who="who(p.approved)"
              :busy="busy === p.approved.sha256"
              :error="errorOf(p.approved)"
              @open="open"
            />
            <p v-else class="text-sm text-text-muted" data-test="pair-none">
              {{ t('sources.noneApproved') }}
            </p>
          </div>
          <div class="space-y-1 min-w-0" data-test="pair-current">
            <p class="text-sm font-semibold">
              {{ t('sources.currentFile') }}
            </p>
            <SourceFileCard
              v-if="p.current"
              :file="p.current"
              :size="size(p.current.bytes)"
              :who="who(p.current)"
              :busy="busy === p.current.sha256"
              :error="errorOf(p.current)"
              :badge="{ text: t('sources.notSigned'), test: 'source-new' }"
              @open="open"
            />
            <p v-else class="text-sm text-text-muted" data-test="pair-none">
              {{ t('sources.noneCurrent') }}
            </p>
          </div>
        </li>
      </ul>
    </template>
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
      :note="changedSince && shownState ? t(`sources.state.${shownState}`) : ''"
      :labels="{
        save: t('sources.save'),
        close: t('sources.close'),
        unreadable: t('sources.pdf.unreadable'),
      }"
      @close="close"
    />
  </section>
</template>
