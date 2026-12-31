/**
 * One release for one showing (the Lead, 29 December 2026; core-dev's D1-D4).
 *
 * An answer that shows a company's keys goes only to a browser on this
 * computer (server/ownPage.ts). Where the address is the only way in, the
 * owner gives a release outside Pacioli's routes: a value of their own, as the
 * Local App's setting `PACIOLI_KEY_RELEASE` or in the file `key-release` in the
 * data folder. No route, tool or answer gives one or names its value.
 *
 * - A value counts once it has at least 12 characters. Behind the owner's
 *   sign-in it is no secret: what makes it safe is that nobody else can put
 *   it there. At the first key there is no sign-in yet, so there the word
 *   itself keeps a stranger out: one that nobody could guess (the README).
 * - The first time Pacioli sees a value, it makes `key-release.seen-<digest>`
 *   (O_EXCL, fsynced with its folder) before anything is shown. The 10
 *   minutes count from the time in it, over a restart, an update or a crash.
 * - A showing first does every check of today, then makes
 *   `key-release.used-<digest>` (O_EXCL), then shows: one showing of one act.
 * - An act that used one up and then failed adds `key-release.not-shown-
 *   <digest>`: the value stays used, but the owner isn't told that keys were
 *   shown (the Lead's L1). Without that record it reads as shown.
 * - A value's state only moves forward: unseen → seen → used, or run out.
 *   No file is ever rewritten. A record this version can't read, or a
 *   clock that went back before it, counts as closed.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { HttpError } from './http';

/** The setting, read as an env variable: the Local App's or a server's own. */
export const RELEASE_SETTING = 'PACIOLI_KEY_RELEASE';
/** The folder of the records; start.js sets it to the data folder. */
export const RELEASE_DIR = 'PACIOLI_KEY_RELEASE_DIR';
export const RELEASE_FILE = 'key-release';
export const RELEASE_MINUTES = 10;
export const RELEASE_MIN_LENGTH = 12;
/** So long the owner's Companies page says that keys were shown. */
export const SHOWN_DAYS = 30;
const FORMAT = 1;

export interface OpenRelease {
  digest: string;
  seenAt: string;
  until: string;
  /** This request used it up (useRelease). */
  spent?: boolean;
}

type Now = () => number;
let wallClock: Now = () => Date.now();
let monotonic: Now = () => performance.now();
/** Specs only: a clock set back, or forward. */
export function setReleaseClocks(wall?: Now, mono?: Now): void {
  wallClock = wall ?? (() => Date.now());
  monotonic = mono ?? (() => performance.now());
}

/** When this run first read or wrote each value's record (D4). */
const readInRun = new Map<string, { wall: number; mono: number }>();

function dir(env: NodeJS.ProcessEnv): string | null {
  const d = env[RELEASE_DIR]?.trim();
  return d ? path.resolve(d) : null;
}

/** What was given, of any length: the setting first, then the file. */
function written(env: NodeJS.ProcessEnv, folder: string): string {
  let value = env[RELEASE_SETTING]?.trim() ?? '';
  if (!value) {
    try {
      value = fs.readFileSync(path.join(folder, RELEASE_FILE), 'utf8').trim();
    } catch {
      value = '';
    }
  }
  return value;
}

/** The value given, or null: a short one counts as none. */
function given(env: NodeJS.ProcessEnv, folder: string): string | null {
  const value = written(env, folder);
  return value.length >= RELEASE_MIN_LENGTH ? value : null;
}

/**
 * For the start's own log, which only who runs the computer reads: a value too
 * short to count, or its owner restarts twice to find out. No answer says it.
 */
export function tooShortWords(
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const folder = dir(env);
  if (!folder || !written(env, folder) || given(env, folder)) return null;
  return `The one-time permission (${RELEASE_SETTING}, or the file ${RELEASE_FILE} in the data folder) has fewer than ${RELEASE_MIN_LENGTH} characters, so it was ignored: no key can be shown with it. Choose a longer one, then start Pacioli again.`;
}

const digestOf = (value: string) =>
  crypto.createHash('sha256').update(value, 'utf8').digest('hex');
const seenFile = (folder: string, digest: string) =>
  path.join(folder, `${RELEASE_FILE}.seen-${digest}`);
const usedFile = (folder: string, digest: string) =>
  path.join(folder, `${RELEASE_FILE}.used-${digest}`);

const notShownFile = (folder: string, digest: string) =>
  path.join(folder, `${RELEASE_FILE}.not-shown-${digest}`);

/** Make a record once, O_EXCL, and fsync it and its folder. */
function makeOnce(file: string, record: object): boolean {
  let fd: number;
  try {
    fd = fs.openSync(file, 'wx', 0o600);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw e;
  }
  try {
    fs.writeSync(fd, JSON.stringify({ format: FORMAT, ...record }) + '\n');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    const d = fs.openSync(path.dirname(file), 'r');
    try {
      fs.fsyncSync(d);
    } finally {
      fs.closeSync(d);
    }
  } catch {
    // A folder that can't be opened for fsync (Windows): the file is synced.
  }
  return true;
}

/** The time in a seen record, or null where this version can't read it. */
function seenTime(file: string): number | null {
  try {
    const r = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      format?: unknown;
      seenAt?: unknown;
    };
    if (r.format !== FORMAT || typeof r.seenAt !== 'string') return null;
    const t = Date.parse(r.seenAt);
    return Number.isFinite(t) ? t : null;
  } catch {
    return null;
  }
}

/**
 * Record a value seen for the first time (at start, and at every guarded
 * act), and say whether it is open now. Never throws for a release: a folder
 * that can't be written gives none.
 */
export function openRelease(
  env: NodeJS.ProcessEnv = process.env
): OpenRelease | null {
  const folder = dir(env);
  if (!folder) return null;
  const value = given(env, folder);
  if (!value) return null;
  const digest = digestOf(value);
  const seen = seenFile(folder, digest);
  try {
    if (makeOnce(seen, { seenAt: new Date(wallClock()).toISOString() }))
      readInRun.set(digest, { wall: wallClock(), mono: monotonic() });
  } catch {
    return null;
  }
  const at = seenTime(seen);
  if (at === null) return null;
  if (!readInRun.has(digest))
    readInRun.set(digest, { wall: wallClock(), mono: monotonic() });
  const run = readInRun.get(digest)!;
  const end = at + RELEASE_MINUTES * 60_000;
  const now = wallClock();
  // D4: a clock that went back closes it; within one run the monotonic clock
  // counts too, and the earlier end of the two holds.
  if (now < at || now >= end) return null;
  const leftInRun = end - run.wall - (monotonic() - run.mono);
  if (leftInRun <= 0) return null;
  try {
    fs.lstatSync(usedFile(folder, digest));
    return null;
  } catch {
    // not used
  }
  return {
    digest,
    seenAt: new Date(at).toISOString(),
    until: new Date(end).toISOString(),
  };
}

/** Wrong phrases at the first key before the showing closes in this run. */
export const WRONG_PHRASES = 5;
const wrongInRun = new Map<string, number>();

/**
 * The first key has no sign-in behind it (core-dev's FIRST-KEY 2-4; the Lead,
 * 30 December): the page sends the release itself, and it is compared by its
 * digest, so the first visitor inside the window gets nothing. After
 * WRONG_PHRASES wrong ones the showing is closed until the next start. A
 * wrong phrase uses nothing up and is answered like no release at all.
 */
export function phraseOpens(open: OpenRelease, phrase: unknown): boolean {
  const wrong = wrongInRun.get(open.digest) ?? 0;
  if (wrong >= WRONG_PHRASES) return false;
  const value = typeof phrase === 'string' ? phrase.trim() : '';
  // No phrase is no guess: the page's first try sends none, and it would
  // cost the owner one of the five.
  if (!value) return false;
  const right =
    value.length >= RELEASE_MIN_LENGTH &&
    value.length <= 1024 &&
    crypto.timingSafeEqual(
      Buffer.from(digestOf(value), 'hex'),
      Buffer.from(open.digest, 'hex')
    );
  if (!right) wrongInRun.set(open.digest, wrong + 1);
  return right;
}

export const RELEASE_USED = 'key_release_used';

/**
 * Use the release up, after every other check and before the showing (D2).
 * Two at once: one passes, the other is refused.
 */
export function useRelease(
  open: OpenRelease,
  /** Whose keys are shown: a company's id, for the owner's Companies page. */
  company: string,
  env: NodeJS.ProcessEnv = process.env
): { shownAt: string } {
  const folder = dir(env);
  const still = openRelease(env);
  const shownAt = new Date(wallClock()).toISOString();
  if (
    !folder ||
    !still ||
    still.digest !== open.digest ||
    !makeOnce(usedFile(folder, open.digest), { usedAt: shownAt, company })
  )
    throw new HttpError(
      403,
      RELEASE_USED,
      'The one-time permission was already used or has expired. This attempt showed no keys and changed nothing. Follow ‘Show keys once’ with a new permission, then try again.'
    );
  open.spent = true;
  return { shownAt };
}

/**
 * The act failed after its release was used up: no key was shown. Only for
 * the request that used it (another one's may have shown a key). Where the
 * record can't be made, it stays told as shown: the safe way round.
 */
export function releaseNotShown(
  open: OpenRelease | null,
  env: NodeJS.ProcessEnv = process.env
): void {
  const folder = dir(env);
  if (!folder || !open?.spent) return;
  try {
    makeOnce(notShownFile(folder, open.digest), {
      at: new Date(wallClock()).toISOString(),
    });
  } catch {
    // Told as shown.
  }
}

/**
 * For pages behind the owner's sign-in only (D3): until when a release is
 * open, and when keys were shown through a web server in the last
 * SHOWN_DAYS, newest first. Never on a page that is open without the sign-in.
 */
export function releaseForOwner(env: NodeJS.ProcessEnv = process.env): {
  openUntil: string | null;
  shownThroughWebServer: { at: string; company: string }[];
} {
  const folder = dir(env);
  if (!folder) return { openUntil: null, shownThroughWebServer: [] };
  const shown: { at: string; company: string }[] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(folder);
  } catch {
    names = [];
  }
  const used = `${RELEASE_FILE}.used-`;
  const oldest = wallClock() - SHOWN_DAYS * 24 * 60 * 60_000;
  for (const name of names)
    if (
      name.startsWith(used) &&
      !names.includes(`${RELEASE_FILE}.not-shown-${name.slice(used.length)}`)
    )
      try {
        const r = JSON.parse(
          fs.readFileSync(path.join(folder, name), 'utf8')
        ) as { usedAt?: unknown; company?: unknown };
        if (typeof r.usedAt === 'string' && !(Date.parse(r.usedAt) <= oldest))
          shown.push({
            at: r.usedAt,
            company: typeof r.company === 'string' ? r.company : '',
          });
      } catch {
        // A record this version can't read says nothing.
      }
  return {
    openUntil: openRelease(env)?.until ?? null,
    shownThroughWebServer: shown.sort((a, b) => b.at.localeCompare(a.at)),
  };
}

/** Specs only: forget what this run read. */
export function forgetReleaseRun(): void {
  readInRun.clear();
  wrongInRun.clear();
}
