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
 * and the section is one neutral line, not a red refusal. *
 * Issue 231 part 2 (Product/UX answer PRODUCTUX-231-p2.md), on its drafter's
 * own draft (`own`):
 * - "Attach a file" opens the system dialog (several files); type and size
 *   are checked here; each file goes up in turn under one status line; the
 *   files not attached are listed in one alert under the button, which
 *   takes focus (else the status line). Never by a name the draft has:
 *   the server gives a free one or says "already attached".
 * - Remove on each file; focus goes to the next file's Remove, the
 *   previous one's, or Attach.
 * - A missing file (`missing`) has no View; on its own draft, "Put the file
 *   back" sends a picked file, taken only when it has the row's hash.
 * - `changed` when a file was attached, removed or put back (the page reads
 *   the document again: a waiting request may have gone out of date).
 * On an approval, a signed file that is missing is called out (warn).
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { ApiError, isTokenRefusal } from '../lib/api';
import { saveKey } from '../lib/draftForm';
import { downloadBytes } from '../lib/download';
import {
  attachNote,
  attachedPerson,
  attachedBy,
  putBackOf,
  putBackPerson,
  ATTACH_ACCEPT,
  fileChanged,
  ownFileRefusal,
  pickCheck,
  sameFiles,
  toBase64,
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
import Button from './ui/Button.vue';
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
    /** Issue 231 part 2: its drafter's own draft (attach, remove, put back). */
    own?: boolean;
    /**
     * Issue 231 part 3: a posted (or cancelled) record: the owner or an
     * approver puts a missing file back (same SHA-256 only, recorded).
     */
    posted?: boolean;
  }>(),
  { signed: null, onApproval: false, boxed: false, own: false, posted: false }
);
const emit = defineEmits<{ (e: 'changed'): void }>();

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
      downloadBytes(got.bytes, f.fileName, 'application/octet-stream', true);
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


// ---- Issue 231 part 2: its drafter attaches, removes, puts back ----
const editable = computed(
  () => props.own && !props.onApproval && !viewer.value
);
/** Issue 231 part 3: Put the file back on a posted record (never a viewer). */
const postedPutBack = computed(
  () => props.posted && !props.own && !props.onApproval && !viewer.value
);
/** The hashes list_sources says are missing (on an approval: the signed ones too). */
const missingShas = computed(
  () =>
    new Set(
      [...(live.value ?? []), ...(props.signed ?? [])]
        .filter((f) => f.missing)
        .map((f) => f.sha256)
    )
);
const isMissing = (f: SourceFile) => missingShas.value.has(f.sha256);
const signedMissing = computed(
  () =>
    props.onApproval &&
    props.signed !== null &&
    (props.signed ?? []).some(isMissing)
);
const root = ref<HTMLElement | null>(null);
const picker = ref<HTMLInputElement | null>(null);
const putBackPicker = ref<HTMLInputElement | null>(null);
const sending = ref(false);
const progress = ref('');
const notAttached = ref<{ name: string; text: string }[]>([]);
const working = ref('');
let putBackFor: SourceFile | null = null;
const keyOf = (i = 0) => `${saveKey(Date.now(), Math.random, 'src')}-${i}`;
const body = () => ({
  draftedBy: session.name,
  schemaName: props.schemaName,
  name: props.name,
});
function refusedText(err: unknown): string {
  if (err instanceof ApiError && !isTokenRefusal(err)) {
    const k = ownFileRefusal(err.details);
    // Issue 231 part 3: on a posted record, the record names the file.
    if (k === 'ownFiles.refused.notSame' && postedPutBack.value)
      return t('ownFiles.refused.notSamePosted');
    return k
      ? t(k)
      : t('sources.failed', { message: `${err.code}: ${err.message}` });
  }
  return handleError(err);
}
const focusOn = async (test: string) => {
  await nextTick();
  root.value?.querySelector<HTMLElement>(`[data-test=${test}]`)?.focus();
};
function pick() {
  // Not disabled while sending (focus stays on it); a second pick waits.
  if (!sending.value) picker.value?.click();
}
async function picked(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const list = [...(input.files ?? [])];
  input.value = '';
  if (list.length) await attachAll(list);
}
async function attachAll(list: File[]) {
  sending.value = true;
  notAttached.value = [];
  const said: string[] = [];
  let attached = 0;
  try {
    for (const [i, f] of list.entries()) {
      const check = pickCheck(f);
      if ('refused' in check) {
        notAttached.value.push({
          name: f.name,
          text: t(`ownFiles.pick.${check.refused}`),
        });
        continue;
      }
      progress.value = t('ownFiles.sending', {
        n: i + 1,
        count: list.length,
        file: f.name,
      });
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const out = await api.attachOwnSource(token(), {
          ...body(),
          idempotencyKey: keyOf(i),
          fileName: f.name,
          mediaType: check.mediaType,
          contentBase64: toBase64(bytes),
        });
        const r = out.result ?? {};
        const as = r.file?.fileName ?? f.name;
        if (r.alreadyAttached)
          said.push(t('ownFiles.already', { file: f.name, as }));
        else {
          attached++;
          if (r.putBack) said.push(t('ownFiles.putBackAs', { file: as }));
          else if (r.renamedFrom)
            said.push(t('ownFiles.renamed', { file: r.renamedFrom, as }));
        }
        await load();
      } catch (err) {
        notAttached.value.push({ name: f.name, text: refusedText(err) });
      }
    }
  } finally {
    sending.value = false;
  }
  progress.value = [
    attached ? t('ownFiles.attached', { count: attached }) : '',
    ...said,
  ]
    .filter(Boolean)
    .join(' ');
  if (attached) emit('changed');
  await focusOn(notAttached.value.length ? 'own-not-attached' : 'own-status');
}
async function remove(f: SourceFile) {
  if (working.value) return;
  const at = split.value.unchanged.indexOf(f);
  working.value = f.fileName;
  fileError.value = null;
  try {
    await api.detachOwnSource(token(), {
      ...body(),
      idempotencyKey: keyOf(),
      fileName: f.fileName,
    });
    progress.value = t('ownFiles.removed', { file: f.fileName });
    await load();
    emit('changed');
    await nextTick();
    const removes = [
      ...(root.value?.querySelectorAll<HTMLElement>(
        '[data-test=source-remove]'
      ) ?? []),
    ];
    const next = removes[at] ?? removes[at - 1];
    if (next) next.focus();
    else await focusOn('own-attach');
  } catch (err) {
    fileError.value = { sha: f.sha256, text: refusedText(err), warn: false };
  } finally {
    working.value = '';
  }
}
function putBack(f: SourceFile) {
  if (working.value) return;
  putBackFor = f;
  putBackPicker.value?.click();
}
async function pickedBack(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  const f = putBackFor;
  putBackFor = null;
  if (!file || !f) return;
  working.value = f.fileName;
  fileError.value = null;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (postedPutBack.value)
      await api.putBackPostedSource(token(), {
        putBackBy: session.name,
        schemaName: props.schemaName,
        name: props.name,
        fileName: f.fileName,
        contentBase64: toBase64(bytes),
      });
    else
      await api.putBackOwnSource(token(), {
        ...body(),
        idempotencyKey: keyOf(),
        fileName: f.fileName,
        contentBase64: toBase64(bytes),
      });
    progress.value = t('ownFiles.putBackAs', { file: f.fileName });
    await load();
    emit('changed');
    await focusOn(postedPutBack.value ? 'posted-status' : 'own-status');
  } catch (err) {
    fileError.value = { sha: f.sha256, text: refusedText(err), warn: false };
  } finally {
    working.value = '';
  }
}

const size = (bytes: number) => {
  const p = sizeParts(bytes);
  return `${num(p.value)} ${t(p.unit)}`;
};
const errorOf = (f: SourceFile) =>
  fileError.value && fileError.value.sha === f.sha256 ? fileError.value : null;
/** Sweep 12-19 item 28 (verifier v38 S4-2): a put-back, said on its card. */
const putBackBy = (f: SourceFile) => {
  const h = putBackOf(f, history.value);
  const person = h ? putBackPerson(h.note) : null;
  if (!h || !person) return '';
  return h.at
    ? t('ownFiles.putBackAtBy', { who: person, at: when(h.at) })
    : t('ownFiles.putBackBy', { who: person });
};
const who = (f: SourceFile) => {
  const h = attachedBy(f, history.value);
  if (!h) return '';
  // Who and why, in words: not the tool's name (G3 S10d).
  const person = attachedPerson(h.note);
  if (person)
    return h.at
      ? t('ownFiles.attachedAtBy', { who: person, at: when(h.at) })
      : t('ownFiles.attachedBy', { who: person });
  const by = attachNote(h.note);
  if (by)
    return h.at
      ? t('sources.attachedAtBy', {
          who: by.who,
          reason: by.reason,
          at: when(h.at),
        })
      : t('sources.attachedBy', { who: by.who, reason: by.reason });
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
    v-else-if="
      files.length || removed.length || loadError || changedSince || editable
    "
    ref="root"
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
    <Alert v-if="signedMissing" tone="warn" data-test="sources-missing">{{
      t('ownFiles.signedMissing')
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
          :put-back-by="putBackBy(f)"
          :busy="busy === f.sha256"
          :error="errorOf(f)"
          :own="editable"
          :put-back="postedPutBack"
          :missing="isMissing(f)"
          :working="working === f.fileName"
          @open="open"
          @remove="remove"
          @put-back="putBack"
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
              :missing="isMissing(p.approved)"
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
              :missing="isMissing(p.current)"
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
    <input
      v-if="editable || postedPutBack"
      ref="putBackPicker"
      type="file"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      data-test="own-put-back-picker"
      @change="pickedBack"
    />
    <p
      v-if="postedPutBack && progress"
      class="text-sm"
      role="status"
      tabindex="-1"
      data-test="posted-status"
    >
      {{ progress }}
    </p>
    <div v-if="editable" class="space-y-2" data-test="own-files">
      <p v-if="!files.length" class="text-text-muted" data-test="own-none">
        {{ t('ownFiles.none') }}
      </p>
      <input
        ref="picker"
        type="file"
        multiple
        class="sr-only"
        tabindex="-1"
        aria-hidden="true"
        :accept="ATTACH_ACCEPT"
        data-test="own-picker"
        @change="picked"
      />
      <Button
        variant="outline"
        :aria-busy="sending"
        data-test="own-attach"
        @click="pick"
        >{{ t('ownFiles.attach') }}</Button
      >
      <p class="text-sm text-text-muted" data-test="own-types">
        {{ t('ownFiles.types') }}
      </p>
      <p class="text-sm" role="status" tabindex="-1" data-test="own-status">
        {{ progress }}
      </p>
      <Alert
        v-if="notAttached.length"
        tone="error"
        tabindex="-1"
        data-test="own-not-attached"
      >
        <p>{{ t('ownFiles.notAttached') }}</p>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="(r, i) in notAttached" :key="i" class="break-words">
            <span class="font-semibold">{{ r.name }}:</span>{{ ' '
            }}{{ r.text }}
          </li>
        </ul>
      </Alert>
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
