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

/**
 * Text that a browser could take for a page or a drawing with scripts.
 * Text types (XML, CSV) are scanned whole; a binary file's first 4 KB only
 * (a PDF's or image's bytes are no page, and its own type is what is served).
 * verifier-2 r8: tags by name with any delimiter (`<svg/`), event handlers
 * inside a tag, and XSLT stylesheets.
 *
 * verifier-2 r9: the scan runs on up to 10 MB in the request, so it must be
 * linear. A tag body stops at the next `<` as well as `>` (`[^<>]*`), so each
 * `<` starts one scan that ends where the next one starts; `[^>]*` let every
 * `<a` run to the end of the file and back, which froze the server.
 * The handler rule names the events browsers run (`onload`, `onerror`,
 * `onmouseover`, ...), so business attributes such as `one`, `onHand` or
 * `ONLINE` pass. The XHTML and SVG namespaces count with a prefix too
 * (`xmlns:s=`). r10 note 2 and lead r8: the newer event attributes too
 * (`oncommand`, `onlanguagechange`, `onscrollsnapchange`,
 * `oncontentvisibilityautostatechange`, …).
 */
const HANDLER =
  'on(?:abort|activate|afterprint|animation[a-z]+|auxclick|before[a-z]+|begin|blur|cancel|canplay|canplaythrough|change|click|close|command|compositionend|compositionstart|compositionupdate|contentvisibilityautostatechange|context[a-z]+|copy|cuechange|cut|dblclick|devicemotion|deviceorientation|deviceorientationabsolute|drag|dragend|dragenter|dragleave|dragover|dragstart|drop|durationchange|emptied|end|ended|error|focus|focusin|focusout|formdata|fullscreen[a-z]+|gotpointercapture|hashchange|input|invalid|gesturechange|gestureend|gesturestart|key[a-z]+|languagechange|load|loadend|loadeddata|loadedmetadata|loadstart|lostpointercapture|message|messageerror|mouse[a-z]+|moz[a-z]+|offline|online|orientationchange|page[a-z]+|paste|pause|play|playing|pointer[a-z]+|popstate|progress|ratechange|readystatechange|rejectionhandled|repeat|reset|resize|scroll|scrollend|scrollsnapchange|scrollsnapchanging|search|securitypolicyviolation|seeked|seeking|select|selectionchange|selectstart|show|slotchange|stalled|storage|submit|suspend|timeupdate|toggle|touch[a-z]+|transition[a-z]+|unhandledrejection|unload|visibilitychange|volumechange|waiting|webkit[a-z]+|wheel|zoom)';
const MARKUP = new RegExp(
  [
    '<!doctype\\s+html',
    '<(?:svg|script|iframe|object|embed|html|body)\\b',
    `<[a-z][^<>]*\\s${HANDLER}\\s*=`,
    '<\\?xml-stylesheet',
  ].join('|'),
  'i'
);
/**
 * The XHTML and SVG namespaces, as XML compares them: exactly, letter case
 * included (verifier-2 r10 note 3: `HTTP://WWW.W3.ORG/1999/xhtml` is no
 * XHTML, so it is not refused). `xmlns` too is lower case in XML.
 */
const MARKUP_NAMESPACE =
  /xmlns(?::[\w.-]+)?\s*=\s*["']http:\/\/www\.w3\.org\/(?:1999\/xhtml|2000\/svg)["']/;
/**
 * A namespace value with a reference (`http&#58;//…`, `&ns;`, `&amp;`):
 * XML resolves it before binding the namespace, so one can spell the XHTML
 * or SVG namespace past MARKUP_NAMESPACE (verifier-2 r10 note 1). A legal
 * URN with `&amp;` is refused too (r11 note 2), and the reason says so.
 */
const NAMESPACE_REFERENCE = /xmlns(?::[\w.-]+)?\s*=\s*["'][^"'<>&]*&/;
/**
 * Declarations that can change what XML means (lead tools-task r9, from
 * verifier-2 r11 note 1): an entity (`<!ENTITY ns "…">` used as `&ns;`) or
 * an attribute default (`<!ATTLIST svg xmlns CDATA #FIXED "…">` declares a
 * namespace with no `=` in the document). Refused wherever they are, inside
 * a DOCTYPE or not, so a `>` in a quoted SYSTEM literal cannot hide them;
 * an internal subset (`<!DOCTYPE … [`) is refused as well. Invoice XML has
 * none of them. Linear: fixed strings, and a DOCTYPE scan bounded by the
 * next `<`, `>` or `[`.
 */
const XML_DECLARATIONS = /<!(?:ENTITY|ATTLIST)\b|<!DOCTYPE[^<>[]*\[/;

export function hasXmlDeclarations(b: Buffer): boolean {
  return XML_DECLARATIONS.test(b.toString('utf8'));
}

type MarkupFinding = 'markup' | 'namespaceReference' | null;

function findMarkup(b: Buffer, whole = false): MarkupFinding {
  const text = (whole ? b : b.subarray(0, 4096))
    .toString('utf8')
    .replace(/^\uFEFF/, '');
  if (MARKUP.test(text) || MARKUP_NAMESPACE.test(text)) return 'markup';
  if (NAMESPACE_REFERENCE.test(text)) return 'namespaceReference';
  return null;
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
    /^\s*</.test(b.subarray(0, 256).toString('utf8').replace(/^﻿/, '')),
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
    sniff: (b) => isText(b),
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
  // verifier-2 r8: a right-to-left override makes "invoice\u202Egpj.csv"
  // read as "invoicevsc.jpg" to the approver.
  if (/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/.test(name))
    throw fieldError(
      field,
      'must not contain text-direction control characters (they disguise what the name says)'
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
  const textType = SOURCE_TYPES[type] === XML || type === 'text/csv';
  // verifier-2 r10 note 4: the size before the scan.
  if (!bytes.length) throw fieldError('contentBase64', 'the file is empty');
  if (bytes.length > MAX_SOURCE_BYTES) {
    throw fieldError(
      'contentBase64',
      `the file is ${bytes.length} bytes; the limit is ${MAX_SOURCE_BYTES} (10 MB)`,
      'VALIDATION_ERROR',
      { sourceCode: 'TOO_LARGE' }
    );
  }
  if (SOURCE_TYPES[type] === XML && hasXmlDeclarations(bytes)) {
    throw fieldError(
      'contentBase64',
      'XML with a DTD declaration (<!ENTITY …>, <!ATTLIST …> or an internal subset <!DOCTYPE … [ … ]>) is refused: declarations can change what the XML means (an entity or an attribute default can declare the XHTML or SVG namespace) past this check, and invoice XML does not need them. Export the file without its DOCTYPE',
      'VALIDATION_ERROR',
      { sourceCode: 'XML_DTD_REFUSED' }
    );
  }
  if (MARKUP_TYPES.test(type)) {
    throw fieldError(
      field,
      'HTML and SVG are refused: a browser could run scripts from them',
      'VALIDATION_ERROR',
      { sourceCode: 'TYPE_REFUSED' }
    );
  }
  const finding = findMarkup(bytes, textType);
  if (finding) {
    throw fieldError(
      'contentBase64',
      finding === 'markup'
        ? 'HTML and SVG are refused: a browser could run scripts from them'
        : 'a namespace declared with a reference (&…; or &#…;) is refused: XML resolves the reference before it binds the namespace, so one can spell the XHTML or SVG namespace past this check. Write the namespace URI out in full; a URI that needs "&" (a URN with &amp;) cannot be accepted',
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

/** The extensions a name may have for each type (verifier-2 r8). */
const EXTENSIONS: Record<string, string[]> = {
  'application/pdf': ['pdf'],
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'application/xml': ['xml'],
  'text/xml': ['xml'],
  'text/csv': ['csv'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/vnd.ms-excel': ['xls'],
};

/** The name's extension must say what the file is, so the approver reads it right. */
export function checkExtension(fileName: string, mediaType: string): void {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  const allowed = EXTENSIONS[mediaType] ?? [];
  if (!ext || !allowed.includes(ext)) {
    throw fieldError(
      'fileName',
      `"${fileName}" must end in ${allowed
        .map((e) => `.${e}`)
        .join(' or ')} for ${mediaType}`,
      'VALIDATION_ERROR',
      { sourceCode: 'EXTENSION_MISMATCH' }
    );
  }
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

/** Out of `sources/`. The caller has seen that nothing names it any more. */
export function dropBytes(fyo: Fyo, sha: string): void {
  if (HEX64.test(sha))
    fs.rmSync(path.join(sourcesDir(fyo), sha), { force: true });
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
/* Kept with the backups (issue 231 part 2)                            */
/* ------------------------------------------------------------------ */

/**
 * Where the backups keep the source files: `backups/sources/` next to
 * `sources/` (local-app/backupSources.js copies them there after each
 * backup of the company file).
 */
export function keptSourcesDir(fyo: Fyo): string {
  return path.join(path.dirname(sourcesDir(fyo)), 'backups', 'sources');
}

/** Whether `file` is there and its content is `sha`. */
function holds(file: string, sha: string): boolean {
  try {
    return fs.existsSync(file) && sha256Of(fs.readFileSync(file)) === sha;
  } catch {
    return false;
  }
}

/** Whether the file attached as `sha` is there and matches its hash. */
export function isStored(fyo: Fyo, sha: string): boolean {
  return HEX64.test(sha) && holds(path.join(sourcesDir(fyo), sha), sha);
}

/** Whether the backups keep the file `sha`, matching its hash. */
export function isKept(fyo: Fyo, sha: string): boolean {
  return HEX64.test(sha) && holds(path.join(keptSourcesDir(fyo), sha), sha);
}

/**
 * The links, each with `missing: true` when its file isn't in `sources/`
 * or no longer matches its hash (it can't be served). The key is absent
 * when the file is there, so an answer without missing files is as before.
 */
export function withMissing<T extends { sha256: string }>(
  fyo: Fyo,
  links: T[]
): (T & { missing?: true })[] {
  return links.map((l) =>
    isStored(fyo, l.sha256) ? l : { ...l, missing: true as const }
  );
}

export interface PutBack {
  /** Hashes copied back into `sources/` from the backups. */
  putBack: string[];
  /** Hashes a document names that are still not there (none kept, or the kept copy doesn't match). */
  missing: string[];
  /** Kept copies left out because their content doesn't match their name. */
  badCopies: string[];
}

/**
 * Issue 231 part 2 (lead, LEAD-OK-231b L-2): each file a document names
 * that isn't in `sources/` is put back from `backups/sources/`, only when
 * the kept copy matches its hash, and never over a file that is there (one
 * there that doesn't match stays, and is reported missing by list_sources).
 * Through a temporary file and a link, so a copy cut short is never taken
 * for the file. Nothing named, or all there: nothing is read but the names.
 */
export async function putBackSources(fyo: Fyo): Promise<PutBack> {
  const out: PutBack = { putBack: [], missing: [], badCopies: [] };
  if (!fyo.schemaMap[SOURCE_LINK]) return out;
  const rows = (await fyo.db.getAllRaw(SOURCE_LINK, {
    fields: ['sha256'],
  })) as { sha256?: string }[];
  const named = [...new Set(rows.map((r) => String(r.sha256 ?? '')))]
    .filter((sha) => HEX64.test(sha))
    .sort();
  if (!named.length) return out;
  const dir = sourcesDir(fyo);
  const kept = keptSourcesDir(fyo);
  for (const sha of named) {
    const file = path.join(dir, sha);
    if (fs.existsSync(file)) continue;
    const copy = path.join(kept, sha);
    if (!fs.existsSync(copy)) {
      out.missing.push(sha);
      continue;
    }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.copyFileSync(copy, tmp, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(tmp, 0o600);
      // Checked as copied: a kept copy that doesn't match stays out.
      if (!holds(tmp, sha)) {
        out.badCopies.push(sha);
        out.missing.push(sha);
        continue;
      }
      // A link fails if the name exists: never over a file that is there.
      // Where the file system has no links, a copy that fails if it exists
      // (as placeBackup does).
      try {
        fs.linkSync(tmp, file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw error;
        fs.copyFileSync(tmp, file, fs.constants.COPYFILE_EXCL);
      }
      out.putBack.push(sha);
    } catch {
      if (!fs.existsSync(file)) out.missing.push(sha);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  return out;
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
 * and JournalEntry (core-dev-2, master fb25e44c), written through the
 * model. Behind an interface so a test or another store can stand in.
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
