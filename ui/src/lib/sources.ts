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

/** The record that attached this very file (same name and hash), latest first. */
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
