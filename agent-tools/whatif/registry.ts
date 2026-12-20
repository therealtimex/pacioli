/**
 * Issue 234 (round 1, RFC research/advisory/10 §5): a company's what-if
 * copies. The folder is the registry, as for companies:
 *
 *   <companyDir>/whatif/<copyId>/whatif.db      (folder 0700, file 0600)
 *
 * `<companyDir>` is the folder of the company's books: the data dir for
 * `main`, `companies/<id>` for the others. Copies are never registered as
 * companies and nothing opens them as books (check.ts). In round 1 nothing
 * reads or posts in a copy either: it is made, listed, refreshed (no
 * replay) and deleted.
 *
 * - At most PACIOLI_WHATIF_MAX folders per company (default 5, 1–20).
 * - A copy not made or refreshed for PACIOLI_WHATIF_TTL_DAYS (default 30;
 *   from round 2, used) is removed at boot and before a copy is made, each
 *   removal an AuditRecord WhatIfRemoved in the books.
 * - Made or refreshed only with free space of at least twice the books'
 *   file plus 100 MB (WHATIF_DISK).
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import path from 'path';
import { AgentToolError, fieldError } from '../errors';
import { sqlite, WHATIF_MARKER_TABLE } from './check';
import { heldCopies } from './holds';
import {
  buildCopyFile,
  COPY_FILE,
  CopyMarker,
  readMarker,
  Scrubbed,
  TEMP_FILE,
} from './builder';

export const WHATIF_FOLDER = 'whatif';
/**
 * Issue 234 round 3: snapshots for reads that never open a copy in place
 * (snapshot.ts). Not a copy id, so never listed or counted.
 */
export const READ_FOLDER = '.read';
const SNAPSHOT_NAME = /^([a-z0-9][a-z0-9-]{0,39})-[0-9a-f]{16}\.db$/;
const SNAPSHOT_SIDE_FILES = ['-journal', '-wal', '-shm'];
export const COPY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const WHATIF_TARGET_TYPE = 'WhatIfCopy';
const DEFAULT_MAX = 5;
const DEFAULT_TTL_DAYS = 30;
export const DISK_MARGIN_BYTES = 100 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A further company's file name (server/companyFolders.ts COMPANY_FILE). */
const COMPANY_FILE = 'pacioli.books.db';

/** For tests: the free space and the clock. */
export const registryHooks: {
  freeBytes?: (dir: string) => number;
  now?: () => Date;
} = {};

export const now = () => registryHooks.now?.() ?? new Date();

function intEnv(
  value: string | undefined,
  min: number,
  max: number,
  fallback: number
) {
  const n = Number(value);
  return value !== undefined &&
    value.trim() !== '' &&
    Number.isInteger(n) &&
    n >= min &&
    n <= max
    ? n
    : fallback;
}

export function whatIfMax(env: NodeJS.ProcessEnv = process.env): number {
  return intEnv(env.PACIOLI_WHATIF_MAX, 1, 20, DEFAULT_MAX);
}

export function whatIfTtlDays(env: NodeJS.ProcessEnv = process.env): number {
  return intEnv(env.PACIOLI_WHATIF_TTL_DAYS, 1, 3650, DEFAULT_TTL_DAYS);
}

/** What a tool shows of one copy. */
export interface WhatIfCopy {
  id: string;
  name: string;
  /** Relative to the company's folder. */
  file: string;
  asOf: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  sizeBytes: number;
  createdBy: string;
  reason: string;
  basedOn: { company: string; sourceSha256: string };
  simulated: true;
}

export type BrokenCopyReason =
  | 'no_copy_file'
  | 'no_marker'
  | 'marker_mismatch'
  | 'unreadable'
  /** `<id>.new` or `<id>.old`, a refresh's, not removed (lead: no marker of that copy). */
  | 'leftover';

export interface BrokenCopy {
  id: string;
  reason: BrokenCopyReason;
}

/** The books' file, real path; WHATIF_NO_FILE for books in memory. */
export function booksFileOf(fyo: Fyo): string {
  const dbPath = fyo.db.dbPath;
  if (!dbPath || dbPath === ':memory:' || !fs.existsSync(dbPath))
    throw new AgentToolError(
      'CONFLICT',
      "These books aren't kept in a file (they are in memory), so no what-if copy can be made of them (WHATIF_NO_FILE).",
      { reason: 'WHATIF_NO_FILE' }
    );
  return fs.realpathSync(dbPath);
}

export function whatIfRootOf(fyo: Fyo): string {
  return path.join(path.dirname(booksFileOf(fyo)), WHATIF_FOLDER);
}

function copyView(
  m: CopyMarker,
  file: string,
  ttlDays = whatIfTtlDays()
): WhatIfCopy {
  return {
    id: m.copyId,
    name: m.name,
    file: path.posix.join(WHATIF_FOLDER, m.copyId, COPY_FILE),
    asOf: m.asOf,
    createdAt: m.createdAt,
    lastUsedAt: m.lastUsedAt,
    expiresAt: new Date(
      Date.parse(m.lastUsedAt) + ttlDays * DAY_MS
    ).toISOString(),
    sizeBytes: fs.statSync(file).size,
    createdBy: m.createdBy,
    reason: m.reason,
    basedOn: { company: m.companyId, sourceSha256: m.sourceSha256 },
    simulated: true,
  };
}

type Entry =
  | { id: string; ok: true; marker: CopyMarker; file: string }
  | { id: string; ok: false; reason: BrokenCopyReason; file: string };

/**
 * Lead (RFC 10, after verify v1): a folder is removed only when its file's
 * marker names this company, the copy id and the copy's own path
 * (`whatif/<id>/whatif.db`). `file` is the copy file, or the temporary one
 * of a build that stopped midway.
 */
function markerOf(
  root: string,
  id: string,
  companyId: string,
  file: string
): boolean {
  try {
    const marker = fs.existsSync(file) ? readMarker(file) : null;
    return (
      !!marker &&
      marker.copyId === id &&
      marker.companyId === companyId &&
      marker.path === path.join(fs.realpathSync(root), id, COPY_FILE)
    );
  } catch {
    return false;
  }
}

/** One copy folder, read (never opened as books). */
function readEntry(root: string, id: string, companyId: string): Entry {
  const file = path.join(root, id, COPY_FILE);
  if (!fs.existsSync(file))
    return { id, ok: false, reason: 'no_copy_file', file };
  let marker: CopyMarker | null;
  try {
    marker = readMarker(file);
  } catch {
    return { id, ok: false, reason: 'unreadable', file };
  }
  if (!marker) return { id, ok: false, reason: 'no_marker', file };
  if (
    marker.copyId !== id ||
    marker.companyId !== companyId ||
    marker.path !== fs.realpathSync(file)
  )
    return { id, ok: false, reason: 'marker_mismatch', file };
  return { id, ok: true, marker, file };
}

/** The copy folders under `root`: names that are copy ids, folders only. */
function copyIds(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .filter(
      (id) => COPY_ID.test(id) && fs.statSync(path.join(root, id)).isDirectory()
    )
    .sort();
}

/** A refresh's `<id>.new` and `<id>.old` folders. */
function leftovers(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root)
    .filter((name) => {
      const m = /^(.+)\.(new|old)$/.exec(name);
      return (
        !!m &&
        COPY_ID.test(m[1]) &&
        fs.statSync(path.join(root, name)).isDirectory()
      );
    })
    .sort();
}

function entries(fyo: Fyo, companyId: string): Entry[] {
  const root = whatIfRootOf(fyo);
  return copyIds(root).map((id) => readEntry(root, id, companyId));
}

/**
 * Issue 234 round 2: the company's copy `id`, readable and this company's
 * (marker: company, id and path), or NOT_FOUND / CONFLICT WHATIF_BROKEN.
 */
export function copyEntry(
  fyo: Fyo,
  companyId: string,
  id: string
): { marker: CopyMarker; file: string } {
  assertCopyId(id, 'copyId');
  const root = whatIfRootOf(fyo);
  const e = readEntry(root, id, companyId);
  if (e.ok) return { marker: e.marker, file: e.file };
  if (e.reason === 'no_copy_file' && !fs.existsSync(path.join(root, id)))
    throw notFound(id);
  throw fieldError(
    'copyId',
    `whatif/${id}/ is not a readable copy of this company (${e.reason}): it is not opened. A person checks what it holds and removes it by hand`,
    'CONFLICT',
    { reason: 'WHATIF_BROKEN', broken: e.reason }
  );
}

/** list_whatif: the company's copies and the folders that aren't one. */
export function listCopies(fyo: Fyo, companyId: string) {
  const ttlDays = whatIfTtlDays();
  const all = entries(fyo, companyId);
  return {
    copies: all.flatMap((e) =>
      e.ok ? [copyView(e.marker, e.file, ttlDays)] : []
    ),
    broken: [
      ...all.flatMap((e): BrokenCopy[] =>
        e.ok ? [] : [{ id: e.id, reason: e.reason }]
      ),
      ...leftovers(whatIfRootOf(fyo)).map(
        (id): BrokenCopy => ({ id, reason: 'leftover' })
      ),
    ],
    max: whatIfMax(),
    ttlDays,
  };
}

/** Free bytes on the disk holding `dir` (registryHooks.freeBytes in tests). */
export function freeBytesOf(dir: string): number {
  return (
    registryHooks.freeBytes?.(dir) ??
    (() => {
      // Node >= 18.15; not in the repo's @types/node@17.
      const s = (
        fs as unknown as {
          statfsSync(p: string): { bavail: number; bsize: number };
        }
      ).statfsSync(dir);
      return Number(s.bavail) * Number(s.bsize);
    })()
  );
}

function assertDisk(fyo: Fyo, dir: string) {
  const books = fs.statSync(booksFileOf(fyo)).size;
  const need = 2 * books + DISK_MARGIN_BYTES;
  const free = freeBytesOf(dir);
  if (free < need)
    throw new AgentToolError(
      'SERVICE_UNAVAILABLE',
      `Not enough free disk space for a what-if copy (WHATIF_DISK): ${mb(
        free
      )} free, ${mb(need)} needed (twice the books' file, ${mb(
        books
      )}, plus 100 MB). Delete a copy (delete_whatif) or free some space.`,
      { reason: 'WHATIF_DISK', freeBytes: free, neededBytes: need }
    );
}

export const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function makeFolder(dir: string) {
  fs.mkdirSync(dir, { mode: 0o700 });
  fs.chmodSync(dir, 0o700);
}

function ensureRoot(root: string) {
  if (!fs.existsSync(root)) makeFolder(root);
  else fs.chmodSync(root, 0o700);
}

/** A copy's target may never be, or resolve to, a books file. */
function assertNotBooks(fyo: Fyo, target: string) {
  const books = booksFileOf(fyo);
  if (path.resolve(target) === books || path.basename(target) === COMPANY_FILE)
    throw new Error(`refused: ${target} would be a books file`);
}

export function notFound(id: string) {
  return fieldError(
    'copyId',
    `there is no what-if copy "${id}" (list_whatif)`,
    'NOT_FOUND',
    { reason: 'WHATIF_NOT_FOUND' }
  );
}

export function assertCopyId(id: string, field = 'id') {
  if (!COPY_ID.test(id))
    throw fieldError(
      field,
      'a copy id is lowercase letters, digits and hyphens, at most 40, starting with a letter or digit (WHATIF_ID)',
      'VALIDATION_ERROR',
      { reason: 'WHATIF_ID' }
    );
}

/** Makes a copy of the books. The caller holds the company's write queue. */
export async function createCopy(
  fyo: Fyo,
  companyId: string,
  o: {
    id: string;
    name: string;
    createdBy: string;
    reason: string;
    callKey: string;
  }
): Promise<{ copy: WhatIfCopy; scrubbed: Scrubbed | null; resumed: boolean }> {
  assertCopyId(o.id);
  const books = booksFileOf(fyo);
  const root = whatIfRootOf(fyo);
  const folder = path.join(root, o.id);
  if (fs.existsSync(folder)) {
    const e = readEntry(root, o.id, companyId);
    // A call resumed after its copy was built: that copy.
    if (e.ok && e.marker.callKey === o.callKey)
      return {
        copy: copyView(e.marker, e.file),
        scrubbed: null,
        resumed: true,
      };
    throw fieldError(
      'id',
      `a what-if copy "${o.id}" exists already (list_whatif); refresh_whatif reads the books again`,
      'CONFLICT',
      { reason: 'WHATIF_EXISTS' }
    );
  }
  const max = whatIfMax();
  const ids = copyIds(root);
  if (ids.length >= max) {
    // Issue 234 round 3: copies held by a draft budget can't be deleted;
    // the refusal names them.
    const holds = await heldCopies(fyo);
    const held = ids.filter((id) => holds.has(id));
    throw new AgentToolError(
      'CONFLICT',
      `This company has ${
        ids.length
      } what-if copies, the most it may keep (WHATIF_LIMIT, PACIOLI_WHATIF_MAX=${max}). Delete one first (delete_whatif).${
        held.length
          ? ` ${held.map((id) => `"${id}"`).join(', ')} ${
              held.length > 1 ? 'are' : 'is'
            } kept as a draft budget's evidence (WHATIF_HELD) until that budget is approved or discarded.`
          : ''
      }`,
      { reason: 'WHATIF_LIMIT', max, held }
    );
  }
  ensureRoot(root);
  assertDisk(fyo, root);
  makeFolder(folder);
  try {
    const target = path.join(fs.realpathSync(folder), COPY_FILE);
    assertNotBooks(fyo, target);
    const at = now().toISOString();
    const built = await buildCopyFile({
      booksPath: books,
      folder,
      marker: {
        copyId: o.id,
        companyId,
        name: o.name,
        path: target,
        asOf: at,
        createdAt: at,
        lastUsedAt: at,
        createdBy: o.createdBy,
        reason: o.reason,
        callKey: o.callKey,
      },
      now: now(),
    });
    return {
      copy: copyView(built.marker, built.file),
      scrubbed: built.scrubbed,
      resumed: false,
    };
  } catch (e) {
    fs.rmSync(folder, { recursive: true, force: true });
    throw e;
  }
}

function setCopyMarkerPath(file: string, markerPath: string): void {
  const db = new (sqlite())(file, { fileMustExist: true });
  try {
    db.prepare(`UPDATE "${WHATIF_MARKER_TABLE}" SET "path" = ?`).run(
      markerPath
    );
  } finally {
    db.close();
  }
}

/** Reads the books again; R2 may replay in the whole new copy before swap. */
export async function refreshCopy<T = undefined>(
  fyo: Fyo,
  companyId: string,
  id: string,
  callKey: string,
  replay?: (file: string) => Promise<T>
): Promise<{
  copy: WhatIfCopy;
  before: WhatIfCopy;
  scrubbed: Scrubbed | null;
  resumed: boolean;
  replay?: T;
}> {
  assertCopyId(id, 'copyId');
  const books = booksFileOf(fyo);
  const root = whatIfRootOf(fyo);
  const e = readEntry(root, id, companyId);
  if (!e.ok) {
    if (e.reason === 'no_copy_file' && !fs.existsSync(path.join(root, id)))
      throw notFound(id);
    throw fieldError(
      'copyId',
      `whatif/${id}/ is not a readable copy of this company (${e.reason}): left in place. A person checks what it holds and removes it by hand; make a new copy under another id meanwhile`,
      'CONFLICT',
      { reason: 'WHATIF_BROKEN', broken: e.reason }
    );
  }
  const before = copyView(e.marker, e.file);
  if (e.marker.callKey === callKey)
    return { copy: before, before, scrubbed: null, resumed: true };
  assertDisk(fyo, root);
  const fresh = path.join(root, `${id}.new`);
  const old = path.join(root, `${id}.old`);
  fs.rmSync(fresh, { recursive: true, force: true });
  fs.rmSync(old, { recursive: true, force: true });
  makeFolder(fresh);
  let built;
  let replayResult: T | undefined;
  try {
    const at = now().toISOString();
    built = await buildCopyFile({
      booksPath: books,
      folder: fresh,
      marker: {
        ...e.marker,
        asOf: at,
        lastUsedAt: at,
        callKey,
      },
      now: now(),
    });
    if (replay) {
      // The gate checks the path of the connection it writes. During replay
      // it is .new; after replay it must name the final path for the swap.
      setCopyMarkerPath(built.file, fs.realpathSync(built.file));
      replayResult = await replay(built.file);
      setCopyMarkerPath(
        built.file,
        path.join(fs.realpathSync(root), id, COPY_FILE)
      );
    }
    // The swap: the old copy stays in place until the new one is whole.
    fs.renameSync(path.join(root, id), old);
    try {
      fs.renameSync(fresh, path.join(root, id));
    } catch (err) {
      fs.renameSync(old, path.join(root, id));
      throw err;
    }
  } catch (err) {
    fs.rmSync(fresh, { recursive: true, force: true });
    throw err;
  }
  fs.rmSync(old, { recursive: true, force: true });
  const finalFile = path.join(root, id, COPY_FILE);
  const finalMarker = readMarker(finalFile);
  if (!finalMarker) throw new Error('refreshed copy lost its marker');
  return {
    copy: copyView(finalMarker, finalFile),
    before,
    scrubbed: built.scrubbed,
    resumed: false,
    ...(replayResult === undefined ? {} : { replay: replayResult }),
  };
}

/** What delete_whatif and expiry record of a copy before it goes. */
export function copyBefore(
  fyo: Fyo,
  companyId: string,
  id: string
): WhatIfCopy | BrokenCopy | null {
  const root = whatIfRootOf(fyo);
  if (!fs.existsSync(path.join(root, id))) return null;
  const e = readEntry(root, id, companyId);
  return e.ok ? copyView(e.marker, e.file) : { id, reason: e.reason };
}

/** Removes a copy's folder: only one copyBefore read as this copy (`ok`). */
export function removeCopyFolder(fyo: Fyo, id: string): void {
  fs.rmSync(path.join(whatIfRootOf(fyo), id), {
    recursive: true,
    force: true,
  });
}

/**
 * Removes the copies not used for the TTL, each with an AuditRecord
 * WhatIfRemoved in the books, and what a crash left, when its file is this
 * copy's (marker of this company, id and path): `<id>.new` and `<id>.old`
 * folders, and copy folders holding only a build's temporary file. A
 * refresh stopped between its renames is put back first. Anything else is
 * left in place and listed (broken). Returns the removed copies' ids.
 */
export async function expireCopies(
  fyo: Fyo,
  companyId: string
): Promise<string[]> {
  const dbPath = fyo.db.dbPath;
  if (!dbPath || dbPath === ':memory:') return [];
  const root = whatIfRootOf(fyo);
  if (!fs.existsSync(root)) return [];
  // Verifier 234 S4-1 (lead): a refresh stopped between its two renames
  // left no `<id>`, the old copy in `<id>.old` and a whole new one in
  // `<id>.new`. The new one goes into place (else the old one back), so
  // the copy is never lost with its leftovers.
  for (const name of fs.readdirSync(root)) {
    const m = /^(.+)\.(new|old)$/.exec(name);
    const id = m?.[1];
    if (!id || !COPY_ID.test(id) || fs.existsSync(path.join(root, id)))
      continue;
    const whole = (suffix: string) =>
      markerOf(
        root,
        id,
        companyId,
        path.join(root, `${id}.${suffix}`, COPY_FILE)
      );
    const back = whole('new') ? 'new' : whole('old') ? 'old' : null;
    if (back) {
      fs.renameSync(path.join(root, `${id}.${back}`), path.join(root, id));
      console.log(
        `[pacioli] what-if copy ${id}: put back from ${id}.${back} (a refresh stopped midway)`
      );
    }
  }
  // What a crash left, removed only when its file is this copy's (lead):
  // a refresh's `<id>.new`/`<id>.old`, and a copy folder holding only the
  // temporary file of a build stopped after its marker. Anything else is
  // left, and list_whatif lists it.
  for (const name of leftovers(root)) {
    const id = name.replace(/\.(new|old)$/, '');
    const dir = path.join(root, name);
    if (
      markerOf(root, id, companyId, path.join(dir, COPY_FILE)) ||
      markerOf(root, id, companyId, path.join(dir, TEMP_FILE))
    )
      fs.rmSync(dir, { recursive: true, force: true });
  }
  for (const id of copyIds(root)) {
    const dir = path.join(root, id);
    if (
      !fs.existsSync(path.join(dir, COPY_FILE)) &&
      fs.readdirSync(dir).every((f) => f.startsWith(TEMP_FILE)) &&
      markerOf(root, id, companyId, path.join(dir, TEMP_FILE))
    )
      fs.rmSync(dir, { recursive: true, force: true });
  }
  sweepSnapshots(fyo, companyId);
  const at = now();
  const ttlDays = whatIfTtlDays();
  const removed: string[] = [];
  // Issue 234 round 3: a copy a draft budget names is its evidence: kept.
  const held = await heldCopies(fyo);
  for (const id of copyIds(root)) {
    const e = readEntry(root, id, companyId);
    if (!e.ok) continue;
    if (held.has(id)) continue;
    const last = Date.parse(e.marker.lastUsedAt);
    if (!(at.getTime() - last > ttlDays * DAY_MS)) continue;
    const before = copyView(e.marker, e.file, ttlDays);
    const name = `whatif-expired:${companyId}:${id}:${e.marker.createdAt}`;
    if (!(await fyo.db.exists(ModelNameEnum.AuditRecord, name)))
      await fyo.doc
        .getNewDoc(ModelNameEnum.AuditRecord, {
          name,
          run: `whatif-expiry:${at.toISOString()}`,
          source: 'whatif-expiry',
          kind: 'WhatIfRemoved',
          targetType: WHATIF_TARGET_TYPE,
          targetName: id,
          before: JSON.stringify(before),
          after: JSON.stringify(null),
          note: `expired: not made or refreshed for ${ttlDays} days (last ${e.marker.lastUsedAt})`,
        })
        .sync();
    fs.rmSync(path.join(root, id), { recursive: true, force: true });
    removed.push(id);
  }
  return removed;
}

/** A snapshot file and its SQLite side files. */
export function removeSnapshotFiles(file: string): void {
  for (const f of [file, ...SNAPSHOT_SIDE_FILES.map((x) => file + x)])
    fs.rmSync(f, { force: true });
}

/**
 * Issue 234 round 3 (lead's A control 3): expiry's sweep of `.read` files a
 * crash left (boot, create_whatif; the caller holds the queue, so no read is
 * running). Only a file named as a snapshot whose marker is this company's
 * copy of that id goes, with its side files; anything else is left.
 */
export function sweepSnapshots(fyo: Fyo, companyId: string): string[] {
  const dir = path.join(whatIfRootOf(fyo), READ_FOLDER);
  if (!fs.existsSync(dir)) return [];
  const removed: string[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const m = SNAPSHOT_NAME.exec(name);
    if (!m) continue;
    const file = path.join(dir, name);
    let marker: CopyMarker | null = null;
    try {
      marker = fs.statSync(file).isFile() ? readMarker(file) : null;
    } catch {
      marker = null;
    }
    if (!marker || marker.companyId !== companyId || marker.copyId !== m[1])
      continue;
    removeSnapshotFiles(file);
    removed.push(name);
  }
  return removed;
}
