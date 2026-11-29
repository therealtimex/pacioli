/**
 * Source files (#36): the PDF, image, XML or spreadsheet a draft was made
 * from, kept so the approver can check the draft against it.
 *
 * - **Stored by content.** A file is written once to the data folder's
 *   `sources/` (next to the company file: in plugin mode the host's data
 *   folder) under its SHA-256, the folder 0700 and the file 0600, checked
 *   against that hash whenever it is read: a file changed on disk is never
 *   served as the one attached.
 * - **Recorded on the document.** A row of its `sourceFiles` child table
 *   (core-dev-2's `SourceFileLink`: file name, media type, size, hash),
 *   written through the model (`SourceLinks`). `sourceFilesFor` lists them,
 *   sorted by file name; the approval content signs them (content shape 4),
 *   so a source changed after the request makes the batch stale.
 * - **Types.** PDF, PNG, JPEG, WebP, XML, CSV and Excel only, each checked
 *   against the file's first bytes, not only its stated type. HTML and SVG,
 *   which a browser would run scripts from, are refused, whatever they are
 *   called. At most MAX_SOURCE_BYTES.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import fs from 'fs';
import { Doc } from 'fyo/model/doc';
import path from 'path';
import { AgentToolError, fieldError } from '../errors';

export const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
export const SOURCE_DOCUMENTS = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
] as const;
export type SourceDocument = typeof SOURCE_DOCUMENTS[number];

interface TypeRule {
  /** Shown in the browser (PDF and images); everything else downloads. */
  inline: boolean;
  sniff: (b: Buffer) => boolean;
}

const startsWith = (b: Buffer, bytes: number[]) =>
  bytes.every((x, i) => b[i] === x);

/** Text that a browser could take for a page or a drawing with scripts. */
function looksLikeMarkup(b: Buffer): boolean {
  const head = b
    .subarray(0, 4096)
    .toString('utf8')
    .replace(/^﻿/, '')
    .toLowerCase();
  return /<!doctype\s+html|<html[\s>]|<svg[\s>]|<script[\s>]|<body[\s>]|<iframe[\s>]|xmlns="http:\/\/www\.w3\.org\/(1999\/xhtml|2000\/svg)"/.test(
    head
  );
}

function isText(b: Buffer): boolean {
  if (b.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
    return true;
  } catch {
    return false;
  }
}

const XML: TypeRule = {
  inline: false,
  sniff: (b) =>
    isText(b) &&
    /^\s*</.test(b.subarray(0, 256).toString('utf8').replace(/^﻿/, '')) &&
    !looksLikeMarkup(b),
};

export const SOURCE_TYPES: Record<string, TypeRule> = {
  'application/pdf': {
    inline: true,
    sniff: (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]), // %PDF-
  },
  'image/png': {
    inline: true,
    sniff: (b) =>
      startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  'image/jpeg': {
    inline: true,
    sniff: (b) => startsWith(b, [0xff, 0xd8, 0xff]),
  },
  'image/webp': {
    inline: true,
    sniff: (b) =>
      startsWith(b, [0x52, 0x49, 0x46, 0x46]) &&
      b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
  'application/xml': XML,
  'text/xml': XML,
  'text/csv': {
    inline: false,
    sniff: (b) => isText(b) && !looksLikeMarkup(b),
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    inline: false,
    sniff: (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]), // a ZIP
  },
  'application/vnd.ms-excel': {
    inline: false,
    sniff: (b) =>
      startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), // OLE
  },
};

const MARKUP_TYPES = /html|svg|xhtml|javascript|ecmascript/i;
const MARKUP_NAMES = /\.(html?|xhtml|svgz?|js|mjs|htc|xht)$/i;

/** A file name as given, checked: no folders, no control characters. */
export function checkFileName(value: string, field = 'fileName'): string {
  const name = value.trim();
  if (!name || name.length > 200)
    throw fieldError(field, 'must be 1 to 200 characters');
  if (/[/\\\u0000-\u001f\u007f]/.test(name) || name === '.' || name === '..')
    throw fieldError(
      field,
      'must be a plain file name, without folders or control characters'
    );
  if (MARKUP_NAMES.test(name))
    throw fieldError(
      field,
      `"${name}" is HTML, SVG or script: a browser could run it, so it is not accepted as a source`,
      'VALIDATION_ERROR',
      { sourceCode: 'TYPE_REFUSED' }
    );
  return name;
}

/** The type checked against the bytes; refuses anything else. */
export function checkContent(
  mediaType: string,
  bytes: Buffer,
  field = 'mediaType'
): string {
  const type = mediaType.trim().toLowerCase().split(';')[0];
  if (MARKUP_TYPES.test(type) || looksLikeMarkup(bytes)) {
    throw fieldError(
      MARKUP_TYPES.test(type) ? field : 'contentBase64',
      'HTML and SVG are refused: a browser could run scripts from them',
      'VALIDATION_ERROR',
      { sourceCode: 'TYPE_REFUSED' }
    );
  }
  const rule = SOURCE_TYPES[type];
  if (!rule) {
    throw fieldError(
      field,
      `${type} is not accepted; use one of ${Object.keys(SOURCE_TYPES).join(
        ', '
      )}`,
      'VALIDATION_ERROR',
      { sourceCode: 'TYPE_REFUSED' }
    );
  }
  if (!bytes.length) throw fieldError('contentBase64', 'the file is empty');
  if (bytes.length > MAX_SOURCE_BYTES) {
    throw fieldError(
      'contentBase64',
      `the file is ${bytes.length} bytes; the limit is ${MAX_SOURCE_BYTES} (10 MB)`,
      'VALIDATION_ERROR',
      { sourceCode: 'TOO_LARGE' }
    );
  }
  if (!rule.sniff(bytes)) {
    throw fieldError(
      'contentBase64',
      `the file's content is not ${type} (its first bytes do not match)`,
      'VALIDATION_ERROR',
      { sourceCode: 'TYPE_MISMATCH' }
    );
  }
  return type;
}

export function isInline(mediaType: string): boolean {
  return Boolean(SOURCE_TYPES[mediaType]?.inline);
}

/* ------------------------------------------------------------------ */
/* The folder                                                          */
/* ------------------------------------------------------------------ */

let override: string | null = null;
/** Tests: an in-memory company has no data folder; give one. */
export function setSourcesDir(dir: string | null) {
  override = dir;
}

export function sourcesDir(fyo: Fyo): string {
  if (override) return override;
  const file = fyo.db.dbPath;
  if (!file || file === ':memory:') {
    throw new AgentToolError(
      'SERVICE_UNAVAILABLE',
      'The company has no data folder to keep source files in'
    );
  }
  return path.join(path.dirname(file), 'sources');
}

const HEX64 = /^[0-9a-f]{64}$/;

export function sha256Of(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Writes the bytes under their hash (once); returns the hash. */
export function storeBytes(fyo: Fyo, bytes: Buffer): string {
  const sha = sha256Of(bytes);
  const dir = sourcesDir(fyo);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const file = path.join(dir, sha);
  if (fs.existsSync(file) && sha256Of(fs.readFileSync(file)) === sha)
    return sha;
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, bytes, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return sha;
}

/**
 * The bytes stored under `sha`, checked against it; null when the file is
 * missing or no longer matches (changed on disk).
 */
export function readBytes(fyo: Fyo, sha: string): Buffer | null {
  if (!HEX64.test(sha)) return null;
  const file = path.join(sourcesDir(fyo), sha);
  if (!fs.existsSync(file)) return null;
  const bytes = fs.readFileSync(file);
  return sha256Of(bytes) === sha ? bytes : null;
}

/* ------------------------------------------------------------------ */
/* The records: the document's `sourceFiles` rows                      */
/* ------------------------------------------------------------------ */

/**
 * One source file on a document: a row of its `sourceFiles` child table
 * (`SourceFileLink`, core-dev-2's schema, signed in content shape 4).
 */
export interface SourceLink {
  fileName: string;
  mediaType: string;
  bytes: number;
  sha256: string;
}

/**
 * Where a document's source files are recorded. Lead (tools-task r6 add):
 * the `sourceFiles` child table on SalesInvoice, PurchaseInvoice, Payment
 * and JournalEntry, written through the model. Until core-dev-2's schema
 * lands the tools work against this interface (the tests give their own).
 */
export interface SourceLinks {
  /** Whether `schemaName` can record sources at all. */
  available(fyo: Fyo, schemaName: string): boolean;
  list(fyo: Fyo, schemaName: string, name: string): Promise<SourceLink[]>;
  /** Adds the link, or replaces the one with the same file name. */
  put(
    fyo: Fyo,
    schemaName: string,
    name: string,
    link: SourceLink
  ): Promise<void>;
  remove(
    fyo: Fyo,
    schemaName: string,
    name: string,
    fileName: string
  ): Promise<void>;
  /** The documents whose links name `sha256`. */
  withHash(
    fyo: Fyo,
    sha256: string
  ): Promise<{ schemaName: string; name: string; link: SourceLink }[]>;
}

export const SOURCE_TABLE = 'sourceFiles';
export const SOURCE_LINK = 'SourceFileLink';

const linkOf = (r: Record<string, unknown>): SourceLink => ({
  fileName: r.fileName as string,
  mediaType: r.mediaType as string,
  bytes: Number(r.bytes),
  sha256: r.sha256 as string,
});

/** The child table, through the model (drafts are saved with doc.sync). */
export const childTableLinks: SourceLinks = {
  available(fyo, schemaName) {
    return Boolean(
      fyo.schemaMap[schemaName]?.fields.some(
        (f) =>
          f.fieldname === SOURCE_TABLE &&
          (f as { target?: string }).target === SOURCE_LINK
      )
    );
  },
  async list(fyo, schemaName, name) {
    const doc = await fyo.doc.getDoc(schemaName, name);
    return ((doc[SOURCE_TABLE] ?? []) as Record<string, unknown>[]).map(linkOf);
  },
  async put(fyo, schemaName, name, link) {
    const doc = await fyo.doc.getDoc(schemaName, name);
    const rows = (doc[SOURCE_TABLE] ?? []) as Doc[];
    const row = rows.find((r) => r.fileName === link.fileName);
    if (row) {
      await row.set({ ...link });
    } else {
      await doc.append(SOURCE_TABLE, { ...link });
    }
    await doc.sync();
  },
  async remove(fyo, schemaName, name, fileName) {
    const doc = await fyo.doc.getDoc(schemaName, name);
    const rows = (doc[SOURCE_TABLE] ?? []) as Doc[];
    const row = rows.find((r) => r.fileName === fileName);
    if (row) await doc.remove(SOURCE_TABLE, row.idx as number);
    await doc.sync();
  },
  async withHash(fyo, sha256) {
    if (!fyo.schemaMap[SOURCE_LINK]) return [];
    const rows = (await fyo.db.getAllRaw(SOURCE_LINK, {
      fields: [
        'parent',
        'parentSchemaName',
        'fileName',
        'mediaType',
        'bytes',
        'sha256',
      ],
      filters: { sha256 },
    })) as Record<string, unknown>[];
    return rows.map((r) => ({
      schemaName: r.parentSchemaName as string,
      name: r.parent as string,
      link: linkOf(r),
    }));
  },
};

let links: SourceLinks = childTableLinks;
export const getSourceLinks = () => links;
/** Tests (until core-dev-2's schema lands): another recorder. */
export function setSourceLinks(l: SourceLinks) {
  links = l;
}

const byName = (a: SourceLink, b: SourceLink) =>
  a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0;

/**
 * The files attached to a document, sorted by file name: what the approval
 * content signs (#36, core-dev-2) and what the approval page shows. None
 * for a document type that cannot record sources.
 */
export async function sourceFilesFor(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<SourceLink[]> {
  if (!links.available(fyo, schemaName)) return [];
  return (await links.list(fyo, schemaName, name)).sort(byName);
}

/** The links that name a hash (to serve a file, it must be attached). */
export async function linksWithHash(fyo: Fyo, sha: string) {
  if (!HEX64.test(sha)) return [];
  return links.withHash(fyo, sha);
}
