/**
 * #36 source files: what a draft was made from (a supplier's PDF, a photo of
 * a receipt, an e-invoice XML), kept by the server beside the draft so the
 * approver can check one against the other. Routes (agent-tools/VIEW.md):
 * `document.sources`, `GET /api/view/sources/:schemaName/:name` (the list
 * and its history) and `GET /api/view/source-file/:sha256` (the bytes,
 * approver token in the header). No Vue, no DOM (tested in
 * ui/tests/testApprovalUi.spec.ts).
 */
import type { ApiError } from './api';

export interface SourceFile {
  fileName: string;
  mediaType: string;
  bytes: number;
  sha256: string;
  /**
   * Issue 231 part 2: not in the company's `sources/` folder, or no longer
   * its hash (list_sources, document.sources); absent when it's there.
   */
  missing?: true;
}

export interface SourceHistory {
  auditRecord: string;
  tool: string;
  kind: 'SourceAttached' | 'SourceRemoved' | string;
  before: Partial<SourceFile> | null;
  after: Partial<SourceFile> | null;
  /** "attach_source by <agent>: <reason>". */
  note: string | null;
  /** When it was recorded, if the view gives it. */
  at?: string | null;
}

export const SOURCE_DOCUMENTS = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
];

/** What the first bytes say a file is (the server checks the same way). */
export function sniff(b: Uint8Array): 'pdf' | 'png' | 'jpeg' | 'webp' | null {
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return 'pdf'; // %PDF-
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50))
    return 'webp';
  return null;
}

const IMAGE: Record<string, 'png' | 'jpeg' | 'webp'> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/webp': 'webp',
};

/**
 * How a file can be shown in the page: a PDF or an image whose bytes are
 * that type (stated type and content agree); anything else is saved.
 */
export function showAs(
  mediaType: string,
  bytes: Uint8Array
): 'pdf' | 'image' | 'download' {
  const kind = sniff(bytes);
  if (mediaType === 'application/pdf' && kind === 'pdf') return 'pdf';
  if (IMAGE[mediaType] && IMAGE[mediaType] === kind) return 'image';
  return 'download';
}

/** Whether the page will try to show it in place (before fetching). */
export function viewable(mediaType: string): boolean {
  return mediaType === 'application/pdf' || !!IMAGE[mediaType];
}

/** 409 FILE_CHANGED: the stored file no longer has its hash; not served. */
export function fileChanged(err: ApiError): boolean {
  const d = (err.details ?? {}) as Record<string, unknown>;
  return (
    err.code === 'FILE_CHANGED' ||
    (err.status === 409 && d.sourceCode === 'FILE_CHANGED')
  );
}

/** A size in KB or MB with one decimal ("12.3 KB"), as a number and a unit key. */
export function sizeParts(bytes: number): { value: string; unit: string } {
  if (bytes < 1024) return { value: String(bytes), unit: 'sources.size.b' };
  if (bytes < 1024 * 1024)
    return { value: (bytes / 1024).toFixed(1), unit: 'sources.size.kb' };
  return { value: (bytes / 1024 / 1024).toFixed(1), unit: 'sources.size.mb' };
}

/**
 * Who attached a file and why, from its history note ("attach_source by
 * <agent>: <reason>"), so the page says it in words and not the tool's
 * name (G3 S10d). Null for a note written any other way: the page then
 * shows the note as it is.
 */
export function attachNote(
  note: string | null | undefined
): { who: string; reason: string } | null {
  const m = /^\S+ by ([^:]+): (.+)$/s.exec(note ?? '');
  if (!m) return null;
  const who = m[1].trim();
  const reason = m[2].trim();
  return who && reason ? { who, reason } : null;
}

/**
 * Issue 231 part 2 (Product/UX S3-2 as built): who attached a file from the
 * screens, from the note "attach_source by human:<name>: Drafted in the
 * approval UI by <name>", so the page says "Attached by <name>": no tool,
 * no prefix, no server English. Null for any other note.
 */
export function attachedPerson(note: string | null | undefined): string | null {
  const m = /^\S+ by human:(.+?): Drafted in the approval UI by /s.exec(
    note ?? ''
  );
  return m?.[1].trim() || null;
}

/**
 * Sweep 12-19 item 28 (verifier v38 S4-2): who put a file back on a posted
 * record, from the SourcePutBack note "put_back_source by human:<name>: …".
 * Null for any other note.
 */
export function putBackPerson(note: string | null | undefined): string | null {
  const m = /^\S+ by human:(.+?): /s.exec(note ?? '');
  return m?.[1].trim() || null;
}

/** The latest put-back of this very file (same name and hash), if any. */
export function putBackOf(
  file: SourceFile,
  history: SourceHistory[]
): SourceHistory | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (
      h.kind === 'SourcePutBack' &&
      h.after?.fileName === file.fileName &&
      h.after?.sha256 === file.sha256
    )
      return h;
  }
  return null;
}

/** The record that attached this very file (same name and hash), latest first. */
export function attachedBy(
  file: SourceFile,
  history: SourceHistory[]
): SourceHistory | null {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (
      h.kind === 'SourceAttached' &&
      h.after?.fileName === file.fileName &&
      h.after?.sha256 === file.sha256
    )
      return h;
  }
  return null;
}

/**
 * The source files an approval signed, from its snapshot (content shape 4:
 * `sourceFiles`), or null for a snapshot without them.
 */
export function signedSources(snapshot: unknown): SourceFile[] | null {
  const doc = (snapshot as { action?: string; document?: unknown }) ?? {};
  // A cancel's or (#53) a confirm's snapshot wraps the document.
  const content = (
    doc.action === 'cancel' || doc.action === 'confirm' ? doc.document : doc
  ) as { sourceFiles?: unknown } | undefined;
  const list = content?.sourceFiles;
  if (!Array.isArray(list)) return null;
  return list
    .filter(
      (f): f is SourceFile =>
        !!f &&
        typeof f === 'object' &&
        typeof (f as SourceFile).sha256 === 'string'
    )
    .map((f) => ({
      fileName: String(f.fileName),
      mediaType: String(f.mediaType),
      bytes: Number(f.bytes),
      sha256: f.sha256,
    }));
}

/** Whether two lists name the same files (name and hash), in any order. */
export function sameFiles(a: SourceFile[], b: SourceFile[]): boolean {
  const key = (f: SourceFile) => `${f.fileName}\u0000${f.sha256}`;
  const x = a.map(key).sort();
  const y = b.map(key).sort();
  return x.length === y.length && x.every((k, i) => k === y[i]);
}

/**
 * r26: how the draft's files differ from the signed ones (name and hash):
 * the signed files no longer on the draft (replaced or removed after the
 * request; the server does not serve a hash no document names), and the
 * draft's files that were not signed (added, or a replacement).
 */
export function filesDiff(
  signed: SourceFile[],
  live: SourceFile[]
): { gone: SourceFile[]; added: SourceFile[] } {
  const key = (f: SourceFile) => `${f.fileName}\u0000${f.sha256}`;
  const onDraft = new Set(live.map(key));
  const wasSigned = new Set(signed.map(key));
  return {
    gone: signed.filter((f) => !onDraft.has(key(f))),
    added: live.filter((f) => !wasSigned.has(key(f))),
  };
}

/** The route's X-Source-State, or null when absent or unknown. */
export function sourceState(
  header: string | null
): 'attached' | 'approved' | null {
  const v = (header ?? '').trim().toLowerCase();
  return v === 'attached' || v === 'approved' ? v : null;
}

/**
 * r27 (master 373aa914): once a draft's files changed after the request,
 * each name that changed as a pair: the approved file (what the request
 * signed) and the current one (on the draft now); either may be missing (a
 * file added, or removed, since). Files with the same name and hash on both
 * sides are unchanged and not paired. Sorted by name.
 */
export interface SourcePair {
  fileName: string;
  approved: SourceFile | null;
  current: SourceFile | null;
}
export function sourcePairs(
  signed: SourceFile[],
  live: SourceFile[]
): { unchanged: SourceFile[]; pairs: SourcePair[] } {
  const { gone, added } = filesDiff(signed, live);
  const names = [...new Set([...gone, ...added].map((f) => f.fileName))].sort();
  const goneSet = new Set(gone);
  return {
    unchanged: signed.filter((f) => !goneSet.has(f)),
    pairs: names.map((fileName) => ({
      fileName,
      approved: gone.find((f) => f.fileName === fileName) ?? null,
      current: added.find((f) => f.fileName === fileName) ?? null,
    })),
  };
}

/** A file name from a Content-Disposition header (RFC 5987 first). */
export function dispositionName(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      /* fall through */
    }
  }
  const plain = /filename="([^"]*)"/i.exec(header);
  return plain ? plain[1] : null;
}

// ---- Issue 231 part 2: a person attaches files to their own draft ----

/** What attach_source takes, by the name's extension (the server checks the content). */
export const ATTACH_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  xml: 'application/xml',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
};
/**
 * Sweep 12-19 item 28 (Product/UX 231 p3 S4-1): a file's type as the types
 * line under Attach names it (PDF, PNG, JPEG, WebP, XML, CSV, Excel), not
 * the raw media type; one not in the list is shown as it is.
 */
const TYPE_NAMES: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
  'application/xml': 'XML',
  'text/xml': 'XML',
  'text/csv': 'CSV',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
  'application/vnd.ms-excel': 'Excel',
};
export function typeName(mediaType: string): string {
  return TYPE_NAMES[mediaType.trim().toLowerCase()] ?? mediaType;
}

/** Product/UX S3-2: the dialog offers only these (a phone: its photos and camera). */
export const ATTACH_ACCEPT = [
  ...Object.keys(ATTACH_TYPES).map((e) => `.${e}`),
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
].join(',');
/** At most 10 MB a file, as attach_source. */
export const MAX_ATTACH_BYTES = 10 * 1024 * 1024;

export type PickRefusal = 'type' | 'size' | 'empty';
/**
 * Product/UX (b): a picked file's type (by its extension) and size are
 * checked here, so most refusals come before 10 MB are sent; only content
 * that isn't its type needs the server.
 */
export function pickCheck(f: {
  name: string;
  size: number;
}): { mediaType: string } | { refused: PickRefusal } {
  // Sweep 12-19 item 28: the name as the server stores it, trimmed.
  const ext = /\.([a-z0-9]+)$/i.exec(f.name.trim())?.[1]?.toLowerCase() ?? '';
  const mediaType = ATTACH_TYPES[ext];
  if (!mediaType) return { refused: 'type' };
  if (f.size === 0) return { refused: 'empty' };
  if (f.size > MAX_ATTACH_BYTES) return { refused: 'size' };
  return { mediaType };
}

/**
 * "scan.pdf" → "scan (2).pdf": the first name not taken (the server's rule).
 * Sweep 12-19 item 28 (verifier v36 S4): names compared trimmed, as
 * attach_source stores them, so " scan.pdf" beside "scan.pdf" is taken.
 */
export function freeFileName(name: string, taken: Set<string>): string {
  const fileName = name.trim();
  const names = new Set([...taken].map((n) => n.trim()));
  if (!names.has(fileName)) return fileName;
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  for (let n = 2; ; n++) {
    const c = `${stem} (${n})${ext}`;
    if (!names.has(c)) return c;
  }
}

/** A file picked on the form, waiting for Save (Product/UX (c)). */
export interface FileChip<F> {
  file: F;
  fileName: string;
  mediaType: string;
  /** The name it was picked under, when that one was taken. */
  renamedFrom?: string;
}
/**
 * Product/UX (c), S2-3 before Save: each picked file is checked; a name
 * taken among the chips gets a free one; the same file picked again (name,
 * size and time alike) is left out and said.
 */
export function addChips<
  F extends { name: string; size: number; lastModified?: number }
>(
  chips: FileChip<F>[],
  picked: F[]
): {
  chips: FileChip<F>[];
  refused: { name: string; reason: PickRefusal }[];
  again: string[];
} {
  const out = [...chips];
  const refused: { name: string; reason: PickRefusal }[] = [];
  const again: string[] = [];
  for (const f of picked) {
    const check = pickCheck(f);
    if ('refused' in check) {
      refused.push({ name: f.name, reason: check.refused });
      continue;
    }
    if (
      out.some(
        (c) =>
          c.file.name === f.name &&
          c.file.size === f.size &&
          c.file.lastModified === f.lastModified
      )
    ) {
      again.push(f.name);
      continue;
    }
    const fileName = freeFileName(f.name, new Set(out.map((c) => c.fileName)));
    out.push({
      file: f,
      fileName,
      mediaType: check.mediaType,
      // Only a name changed for a clash is said, not one only trimmed.
      ...(fileName !== f.name.trim() ? { renamedFrom: f.name } : {}),
    });
  }
  return { chips: out, refused, again };
}

/** The bytes as base64, for the JSON body (in pieces: no argument-count limit). */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * A refusal of an own-draft file call, as the key of its words (null: the
 * general error text): who drafted it, the core's type, size and draft
 * rules, and a put-back that isn't the same file.
 */
export function ownFileRefusal(details: unknown): string | null {
  const d = (details ?? {}) as Record<string, unknown>;
  if (d.reason === 'NOT_YOUR_DRAFT') return 'ownFiles.refused.notYours';
  if (d.reason === 'NOT_THE_SAME_FILE') return 'ownFiles.refused.notSame';
  switch (d.sourceCode) {
    case 'TYPE_REFUSED':
      return 'ownFiles.refused.type';
    case 'TYPE_MISMATCH':
      return 'ownFiles.refused.mismatch';
    case 'TOO_LARGE':
      return 'ownFiles.refused.size';
    case 'NOT_A_DRAFT':
      return 'ownFiles.refused.notDraft';
    default:
      return null;
  }
}
