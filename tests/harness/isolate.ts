/**
 * #55: every spec file runs as if it were alone in the tape process.
 *
 * `scripts/test.sh` loads this with `tape -r`. tape then loads the spec files
 * one at a time and only afterwards runs every test, in the order they were
 * registered. So this module brackets each file's tests with two tests of
 * its own:
 *
 * - `[file] …`, before the file's tests: the process is put back to the
 *   state it had when the run started (the baseline), plus what the file
 *   itself changed while it was loaded (its module-level setup, such as a
 *   prototype patched for its own tests or an env variable it sets);
 * - `[file done] …`, after them: what the file left changed is named in a
 *   comment and put back to the baseline.
 *
 * What is isolated:
 * - `process.env`, the umask and the working folder;
 * - the methods and accessors on the classes the repo's own modules export
 *   (prototype and static), as they were when each module first loaded;
 * - temp folders: the run has its own TMPDIR, so what a file leaves in it
 *   is that file's, removed after its tests; the folder goes at exit.
 *
 * Leaks are comments, not failures: the next file is protected either way,
 * and the comment names the file to tidy.
 */
import fs from 'fs';
import http from 'http';
import Module from 'module';
import os from 'os';
import path from 'path';
import test from 'tape';
import { ledgerFindings } from './ledgerRecords';

const root = path.resolve(__dirname, '..', '..');
const inRepo = (file: string) =>
  file.startsWith(root + path.sep) &&
  !file.includes(`${path.sep}node_modules${path.sep}`);
/** A file tape's bin loads itself: a spec file named on the command line. */
const fromTape = (parent: unknown) =>
  ((parent as { filename?: string } | null)?.filename ?? '').includes(
    `${path.sep}tape${path.sep}bin${path.sep}`
  );
const rel = (file: string) => path.relative(root, file);

/* ------------------------------------------------------------------ */
/* Where the run is                                                    */
/* ------------------------------------------------------------------ */

/**
 * With PACIOLI_TEST_AT set (scripts/testShards.js sets it), the file that the
 * run is loading or testing now, written at once. A shard that dies prints
 * nothing any more, so this is how the run says where. Not for the processes
 * that a spec starts.
 */
const atFile = process.env.PACIOLI_TEST_AT;
delete process.env.PACIOLI_TEST_AT;
function noteAt(step: 'loading' | 'testing', file: string) {
  if (!atFile) return;
  try {
    fs.writeFileSync(atFile, JSON.stringify({ step, file: rel(file) }));
  } catch {
    // it only helps to read a crash
  }
}

/* ------------------------------------------------------------------ */
/* The run's own temp folder                                           */
/* ------------------------------------------------------------------ */

const runTmp = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-run-'))
);
for (const k of ['TMPDIR', 'TMP', 'TEMP']) process.env[k] = runTmp;
/**
 * Pacioli (#54, lead r40): the test runner's own marker. Only this harness
 * registers the hook server/core.ts's createServerFyo calls, so a server
 * company's books are checked at close in a test run and never elsewhere.
 * The check module loads only when a server company is made.
 */
(globalThis as Record<symbol, unknown>)[
  Symbol.for('pacioli.test.serverCompany')
] = (company: unknown) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const books = require('../booksSound') as typeof import('../booksSound');
  books.checkServerCompany(company as never, runTmp);
};
// Issue 401: a write outside its company's queue is refused (server/oneQueue.ts).
(globalThis as Record<symbol, unknown>)[
  Symbol.for('pacioli.test.refuseUnqueuedWrites')
] = true;
/**
 * Issue 303: a server looks for e-invoices to send in every company each
 * minute, an act of its own. A spec that lasts longer and reads the file
 * directly would meet it now and then, and be refused. Here it looks when the
 * spec says so (server/einvoice.ts wakeAll).
 */
process.env.PACIOLI_EINVOICE_SWEEP_MS ??= '86400000';
/**
 * Brief 10 H4′ (core r107): a company file this run opens is written
 * without an fsync per statement (backend/database/core.ts connect reads
 * this hook). A test db is a temp file; a crash mid-run loses nothing kept.
 * Only this harness registers it, so nothing outside the runner gets it,
 * and only for a file under the run's temp folder (core-verify r69 S4): a
 * file a spec opens elsewhere keeps FULL. Told that the pragma failed (a
 * file that isn't a database), it logs that once per file, so a db left on
 * FULL is never silent (lead, core r107).
 */
const syncFailed = new Set<string>();
(globalThis as Record<symbol, unknown>)[
  Symbol.for('pacioli.test.dbConnected')
] = (dbPath: string, failed?: unknown): boolean => {
  const file = path.resolve(dbPath);
  if (failed !== undefined) {
    if (!syncFailed.has(file)) {
      syncFailed.add(file);
      console.error(
        `isolate: PRAGMA synchronous = OFF failed on ${file}; it stays on SQLite's default (FULL): ${String(
          (failed as { message?: unknown })?.message ?? failed
        )}`
      );
    }
    return false;
  }
  let dir: string;
  try {
    dir = fs.realpathSync(path.dirname(file));
  } catch {
    return false;
  }
  return dir === runTmp || dir.startsWith(runTmp + path.sep);
};
/**
 * When every test is done and the process still hasn't ended, something is
 * open: a company never closed (its pool's timer), a server, a child. Say
 * what and fail, instead of a job that is silent until it is cancelled
 * (v0.4.43 on macOS). The timer never holds the process open itself.
 *
 * Registered with the first spec file, not at load: it makes tape's harness,
 * whose exit handler removes every other one, so ours below must be first.
 */
const STILL_OPEN_MS =
  Number(process.env.PACIOLI_TEST_STILL_OPEN_MS) || 3 * 60_000;
let watching = false;
function nameWhatIsStillOpen() {
  setTimeout(() => {
    const open = (
      process as unknown as { getActiveResourcesInfo: () => string[] }
    ).getActiveResourcesInfo();
    console.error(
      `isolate: every test is done, but the process hasn't ended after ${
        STILL_OPEN_MS / 1000
      } s. Still open: ${open.join(
        ', '
      )}. "Timeout" alone is most often a company that was never closed (fyo.close()).`
    );
    process.exit(1);
  }, STILL_OPEN_MS).unref();
}
process.on('exit', () => {
  try {
    fs.rmSync(runTmp, { recursive: true, force: true });
  } catch {
    // nothing more to do on the way out
  }
});
/**
 * The run's temp folder as it is now. Lead tools-task r41: if it is gone
 * (something outside this run removed or moved it; on 2026-12-01 another
 * session's clean-up moved a live run's folder away), it is made again so
 * the run goes on, and the file whose hook found it gone fails by name
 * instead of the whole run crashing on ENOENT.
 */
let vanished = false;
function tmpNow(): Set<string> {
  try {
    return new Set(fs.readdirSync(runTmp));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    vanished = true;
    fs.mkdirSync(runTmp, { recursive: true, mode: 0o700 });
    return new Set<string>();
  }
}

/** A named failure for the file whose hook found the folder gone. */
function reportVanished(t: test.Test, when: string, file: string) {
  if (!vanished) return;
  vanished = false;
  t.fail(
    `isolate: the run's temp folder ${runTmp} was gone ${when} ${rel(
      file
    )} (something outside this run removed it); made again`
  );
}

/* ------------------------------------------------------------------ */
/* Servers made in a test run: keep-alive outlasts a blocked loop      */
/* ------------------------------------------------------------------ */

/**
 * imac-fetch-reset: the suite's clients (the global fetch, http.request)
 * and its servers (server/app.ts startServer) share this one process.
 * Node 24's server closes a keep-alive connection left idle for
 * keepAliveTimeout (5 s) plus keepAliveTimeoutBuffer (1 s). The client stops
 * reusing an idle one sooner, but by a timer too. While a long synchronous
 * step blocks the event loop (opening a company, a page compiling, a GC near
 * the heap ceiling), neither timer runs: the next request goes out on the
 * idle connection, then the server's timer closes it under the request
 * ("fetch failed", ECONNRESET). Seen on the macOS runner in testApprovalUi,
 * testHealthBootWindow and testWorkspaceBinding; testCompanies and
 * testSources resend for the same race.
 *
 * So a server made in a test run keeps an idle connection for 10 minutes,
 * longer than any step blocks; the clients pool as before. Its close()
 * ends what it holds, so a closed server never holds the run open: idle
 * connections at once, one still answering soon after its answer is out
 * (keepAliveTimeout 1 ms, plus the 1 s buffer), and one that goes idle
 * later with the 10-minute timer it already had (its answer went out
 * before close(), the rest of its upload after) by a check every 50 ms
 * until the server has closed. Not
 * "connection: close" on the clients: a server that answers before it has
 * read a large body (a 413) then closes the connection under the upload,
 * and the client meets the reset instead of the answer.
 */
export const TEST_KEEP_ALIVE_MS = 10 * 60_000;

export const keepAliveInTests = (server: http.Server): http.Server => {
  server.keepAliveTimeout = TEST_KEEP_ALIVE_MS;
  const close = server.close;
  server.close = function (this: http.Server, ...args: unknown[]) {
    // 1, not 0: 0 turns the timeout off, and the connection stays.
    this.keepAliveTimeout = 1;
    const listening = this.listening;
    const closed = close.apply(this, args as never);
    // Node 19+ does this in close() too; the repo's @types/node (17) has no type.
    const idle = () =>
      (this as { closeIdleConnections?: () => void }).closeIdleConnections?.();
    idle();
    if (listening) {
      const every = setInterval(idle, 50);
      every.unref();
      this.once('close', () => clearInterval(every));
    }
    return closed;
  } as typeof server.close;
  return server;
};

const createServer = http.createServer;
http.createServer = function (this: unknown, ...args: unknown[]) {
  return keepAliveInTests(createServer.apply(this, args as never));
} as typeof http.createServer;

/* ------------------------------------------------------------------ */
/* env, umask, cwd                                                     */
/* ------------------------------------------------------------------ */

type Env = Record<string, string | undefined>;
const envNow = (): Env => ({ ...process.env });
const umaskNow = () => {
  const u = process.umask(0o022);
  process.umask(u);
  return u;
};

/** The keys that differ from `a` to `b`, with `b`'s value (undefined: gone). */
function envDelta(a: Env, b: Env): Env {
  const out: Env = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (a[k] !== b[k]) out[k] = b[k];
  return out;
}

function setEnv(target: Env) {
  for (const k of Object.keys(process.env))
    if (target[k] === undefined) delete process.env[k];
  for (const [k, v] of Object.entries(target))
    if (v !== undefined && process.env[k] !== v) process.env[k] = v;
}

/* ------------------------------------------------------------------ */
/* Methods and accessors on the repo's exported classes                */
/* ------------------------------------------------------------------ */

type Members = Map<PropertyKey, PropertyDescriptor>;
type MemberDelta = Map<PropertyKey, PropertyDescriptor | null>;

/** Only methods and accessors: data members (caches, counters) are state. */
function membersOf(o: object): Members {
  const out: Members = new Map();
  for (const k of Reflect.ownKeys(o)) {
    if (k === 'prototype') continue;
    const d = Object.getOwnPropertyDescriptor(o, k)!;
    if (d.get || d.set || typeof d.value === 'function') out.set(k, d);
  }
  return out;
}

const watched = new Map<object, { name: string; pristine: Members }>();

function watchExports(file: string, exports: unknown) {
  if (!exports || !['object', 'function'].includes(typeof exports)) return;
  const values: [string, unknown][] =
    typeof exports === 'function' ? [['(module)', exports]] : [];
  for (const [k, d] of Object.entries(
    Object.getOwnPropertyDescriptors(exports)
  ))
    if ('value' in d) values.push([k, d.value]); // never call a getter
  for (const [k, v] of values) {
    if (typeof v !== 'function' || !v.prototype) continue;
    const proto = v.prototype as object;
    if (!watched.has(proto))
      watched.set(proto, {
        name: `${rel(file)} ${k}.prototype`,
        pristine: membersOf(proto),
      });
    if (!watched.has(v))
      watched.set(v, { name: `${rel(file)} ${k}`, pristine: membersOf(v) });
  }
}

const same = (a: PropertyDescriptor, b: PropertyDescriptor) =>
  a.value === b.value &&
  a.get === b.get &&
  a.set === b.set &&
  a.writable === b.writable &&
  a.enumerable === b.enumerable &&
  a.configurable === b.configurable;

function diffMembers(was: Members, now: Members): MemberDelta {
  const out: MemberDelta = new Map();
  for (const k of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(k);
    const b = now.get(k);
    if (!a || !b || !same(a, b)) out.set(k, b ?? null);
  }
  return out;
}

/** The pristine members with a file's own load-time changes on top. */
function expected(o: object, own?: MemberDelta): Members {
  const m = new Map(watched.get(o)!.pristine);
  for (const [k, d] of own ?? []) {
    if (d) m.set(k, d);
    else m.delete(k);
  }
  return m;
}

function setMembers(o: object, target: Members) {
  const rec = o as Record<PropertyKey, unknown>;
  for (const k of membersOf(o).keys())
    if (!target.has(k)) {
      try {
        delete rec[k];
      } catch {
        // non-configurable: leave it
      }
    }
  for (const [k, d] of target) {
    const now = Object.getOwnPropertyDescriptor(o, k);
    if (now && same(now, d)) continue;
    try {
      Object.defineProperty(o, k, d);
    } catch {
      // non-configurable: leave it
    }
  }
}

/* ------------------------------------------------------------------ */
/* The browser's globals the ui specs stand in for                     */
/* ------------------------------------------------------------------ */

/**
 * ui r154 (the lead; core-dev-2 at a76d92c1): a ui spec puts `window` (with
 * its own localStorage), `document`, `navigator` … on globalThis for its
 * pages. One that leaves them makes the next file read its stores:
 * testOwnerPages76's two localStorage checks failed after testUiR142 or
 * testUiR143, which add a window and never take it back. These names are
 * put back with the rest of the process.
 */
const BROWSER_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'location',
  'HTMLElement',
  'CSS',
  'getComputedStyle',
  'requestAnimationFrame',
  // Task ck1 (#152): a file's own clock (tests/pinClock.ts).
  'Date',
] as const;
/**
 * Named in the file's leak comment: the stores and the browser's identity,
 * whose leftovers change what the next file reads. `document`, `CSS` and
 * `HTMLElement` are put back too but not named: ui/tests/sfc.ts's
 * mountPage stubs them, the same each time, on every mount.
 */
const NAMED_GLOBALS = new Set([
  'Date',
  'window',
  'navigator',
  'localStorage',
  'sessionStorage',
  'location',
]);
type Globals = Map<string, PropertyDescriptor | null>;
const globalsNow = (): Globals =>
  new Map(
    BROWSER_GLOBALS.map(
      (k) =>
        [k, Object.getOwnPropertyDescriptor(globalThis, k) ?? null] as const
    )
  );
const sameGlobal = (
  a: PropertyDescriptor | null,
  b: PropertyDescriptor | null
) => (a === null || b === null ? a === b : same(a, b));
/** The names whose descriptor differs from `a` to `b`, with `b`'s. */
function globalsDelta(a: Globals, b: Globals): Globals {
  const out: Globals = new Map();
  for (const [k, d] of b) if (!sameGlobal(a.get(k) ?? null, d)) out.set(k, d);
  return out;
}
function setGlobals(target: Globals) {
  const g = globalThis as Record<string, unknown>;
  for (const [k, d] of target) {
    const now = Object.getOwnPropertyDescriptor(globalThis, k) ?? null;
    if (sameGlobal(now, d)) continue;
    try {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete g[k];
    } catch {
      // non-configurable: leave it
    }
  }
}

/* ------------------------------------------------------------------ */
/* The ui's shared session                                             */
/* ------------------------------------------------------------------ */

/**
 * Task ck1 (Refs #152; ga4 verdict B-v1): ui/src/lib/session.ts keeps one
 * `session` for the whole process: who is signed in, the company and its
 * view, the language. A spec that signs in and never takes it back
 * (ui/tests/takeBack.ts) leaves the next file signed in, or in Polish:
 * testSettingsRow failed 11 tests after testOverdueRefusedSw1 once the
 * shards put them together. So the session is put back with the rest of
 * the process: to what it was when the module first loaded, plus what the
 * file itself set while it loaded. A spec's own takeBack still works; this
 * only stops what it forgets from reaching the next file.
 */
const SESSION = path.join(root, 'ui', 'src', 'lib', 'session.ts');
type SessionState = Record<string, unknown>;
interface SessionModule {
  session: SessionState;
}
/**
 * The module, or the one last seen: a spec can forget it (forgetPageMocks in
 * ui/tests/sfc.ts), and the files after it, which loaded before any test ran,
 * still hold its session.
 */
let lastSessionModule: SessionModule | null = null;
const sessionModule = (): SessionModule | null =>
  (lastSessionModule =
    (require.cache[SESSION]?.exports as SessionModule | undefined) ??
    lastSessionModule);
/** Plain data only (strings, numbers, null, plain objects): a deep copy. */
const sessionNow = (): SessionState | null => {
  const m = sessionModule();
  return m ? (JSON.parse(JSON.stringify(m.session)) as SessionState) : null;
};
/**
 * Put back but not named in the leak comment: signOut keeps the last name
 * (a spec's takeBack leaves it too), so naming it would name every ui spec.
 */
const UNNAMED_SESSION = new Set(['name']);
/** The session as the module made it, the first time it loaded. */
let sessionPristine: SessionState | null = null;
/** The keys whose value differs from `a` to `b`, with `b`'s. */
function sessionDelta(a: SessionState, b: SessionState): SessionState {
  const out: SessionState = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k];
  return out;
}
function setSession(target: SessionState) {
  const s = sessionModule()?.session;
  if (!s) return;
  const now = sessionNow()!;
  for (const [k, v] of Object.entries(sessionDelta(now, target))) {
    const was = s[k];
    // A nested object (the decider) is filled in place, as signOut does,
    // so a watcher on it still sees it.
    if (
      was &&
      v &&
      typeof was === 'object' &&
      typeof v === 'object' &&
      !Array.isArray(v)
    ) {
      const inPlace = was as Record<string, unknown>;
      for (const key of Object.keys(inPlace))
        if (!(key in v)) delete inPlace[key];
      Object.assign(inPlace, JSON.parse(JSON.stringify(v)));
    } else s[k] = v === undefined ? v : JSON.parse(JSON.stringify(v));
  }
}

/** Task ck1: the env a file's own clock sets (tests/pinClock.ts). */
const CLOCK_ENV = [
  'PACIOLI_TEST_NOW',
  'PACIOLI_TEST_CLOCK_OFFSET',
  'NODE_OPTIONS',
] as const;

/* ------------------------------------------------------------------ */
/* Each spec file, bracketed                                           */
/* ------------------------------------------------------------------ */

const baseline = {
  env: envNow(),
  umask: umaskNow(),
  cwd: process.cwd(),
  globals: globalsNow(),
};

interface Setup {
  env: Env;
  umask: number;
  cwd: string;
  members: Map<object, MemberDelta>;
  /** ui r154: the browser globals the file set while it loaded. */
  globals: Globals;
  /** Task ck1: what the file set on the ui's session while it loaded. */
  session: SessionState;
}

/* ------------------------------------------------------------------ */
/* What a file's ended tests hold                                      */
/* ------------------------------------------------------------------ */

/**
 * imac-spec-leaks: tape keeps every test it ran until the process exits
 * (its harness's _tests; it reads them only at exit, to end any test that
 * never ended). Each test keeps its function, _cb, and that function holds
 * the spec file's module scope: its companies' Fyo instances (closed ones
 * still hold their caches and documents), servers and fixtures. With every
 * spec file in one process, the heap was 2.8 GB at the end of the suite;
 * releasing them, it peaks at about 1 GB. So [file done] swaps the _cb of
 * each of the file's tests that has ended for one empty function. Tape calls
 * _cb only to run a test, and an empty one (rather than none) leaves what
 * tape reports as it was: with none, a second t.end() would also report
 * "# TODO". A test that hasn't ended keeps its own. Tape runs one test at a
 * time and [file done] after the file's tests, so that is only a test that
 * never ran (another file's test.only). These are tape's internals (tape
 * 5.6.1): if a later tape keeps no harness._tests or no _cb, nothing is
 * released, and one comment says so.
 */
interface TapeTest {
  ended?: boolean;
  _cb?: unknown;
}
// eslint-disable-next-line @typescript-eslint/no-empty-function
const released = function released() {};
/** Swaps _cb for `released` on tests[from, to) that have ended; how many. */
export function releaseEnded(
  tests: TapeTest[],
  from: number,
  to: number
): number {
  let n = 0;
  for (let i = from; i < to; i++) {
    const t = tests[i];
    if (t?.ended !== true || t._cb === released) continue;
    t._cb = released;
    n++;
  }
  return n;
}
/** tape's own list of the tests it has, or null if this tape keeps none. */
const tapeTests = (): TapeTest[] | null => {
  const harness = (
    test as unknown as { getHarness?: () => { _tests?: unknown } }
  ).getHarness?.();
  return Array.isArray(harness?._tests)
    ? (harness?._tests as TapeTest[])
    : null;
};
let releaseSkipped = false;

function bracket(file: string, loadFile: () => unknown): unknown {
  if (!watching) {
    watching = true;
    test.onFinish(nameWhatIsStillOpen);
  }
  // imac-spec-leaks: where this file's tests ([file] and its own) start.
  const testsFrom = tapeTests()?.length ?? 0;
  const env0 = envNow();
  const umask0 = umaskNow();
  const cwd0 = process.cwd();
  const globals0 = globalsNow();
  // As the module made it: what an earlier file set while it loaded is still
  // there, and a file that sets the same would seem to have set nothing, and
  // start signed out (testRateCheck378Pages after testForeignLines318Pages).
  if (sessionPristine) setSession(sessionPristine);
  const session0 = sessionNow();
  const members0 = new Map(
    [...watched.keys()].map((o) => [o, membersOf(o)] as const)
  );
  const setup: Setup = {
    env: {},
    umask: baseline.umask,
    cwd: baseline.cwd,
    members: new Map(),
    globals: new Map(),
    session: {},
  };
  /** The globals the file's tests start from: the baseline, then its own. */
  const ownGlobals = (): Globals =>
    new Map([...baseline.globals, ...setup.globals]);
  /** The session the file's tests start from: as first loaded, then its own. */
  const ownSession = (): SessionState | null =>
    sessionPristine && { ...sessionPristine, ...setup.session };
  let tmpAtStart = new Set<string>();
  // core r103 (brief 10): the file's time, its load and its tests, for
  // scripts/testShards.js to balance the shards by.
  let loadMs = 0;
  let startedAt = 0;

  test(`[file] ${rel(file)}`, (t) => {
    startedAt = realMs();
    noteAt('testing', file);
    setEnv({ ...baseline.env, ...setup.env });
    process.umask(setup.umask);
    process.chdir(setup.cwd);
    setGlobals(ownGlobals());
    const session = ownSession();
    if (session) setSession(session);
    for (const o of watched.keys())
      setMembers(o, expected(o, setup.members.get(o)));
    tmpAtStart = tmpNow();
    reportVanished(t, 'before', file);
    forgetCompiledPages();
    t.end();
  });

  const loadStart = realMs();
  noteAt('loading', file);
  try {
    return loadFile();
  } finally {
    loadMs = realMs() - loadStart;
    setup.env = envDelta(env0, envNow());
    if (umaskNow() !== umask0) setup.umask = umaskNow();
    if (process.cwd() !== cwd0) setup.cwd = process.cwd();
    setup.globals = globalsDelta(globals0, globalsNow());
    // Task ck1 (#152): a clock the file pinned while it loaded is its
    // setup, for its own tests only: the next file loads on the run's.
    if (setup.globals.has('Date')) {
      setGlobals(new Map([['Date', globals0.get('Date') ?? null]]));
      const clockEnv: Env = {};
      for (const k of CLOCK_ENV) if (k in setup.env) clockEnv[k] = env0[k];
      setEnv({ ...envNow(), ...clockEnv });
    }
    const sessionLoaded = sessionNow();
    if (sessionLoaded && sessionPristine)
      setup.session = sessionDelta(session0 ?? sessionPristine, sessionLoaded);
    for (const o of watched.keys()) {
      const d = diffMembers(
        members0.get(o) ?? watched.get(o)!.pristine,
        membersOf(o)
      );
      if (d.size) setup.members.set(o, d);
    }
    const ownTmp = new Set([...tmpNow()].filter((n) => !tmpAtLoad.has(n)));
    for (const n of ownTmp) tmpAtLoad.add(n);
    // imac-spec-leaks: and where they end ([file done] is not one of them).
    const testsTo = tapeTests()?.length ?? 0;

    test(`[file done] ${rel(file)}`, (t) => {
      const left: string[] = [];
      const env = Object.keys(
        envDelta({ ...baseline.env, ...setup.env }, envNow())
      ).sort();
      if (env.length) left.push(`env ${env.join(', ')}`);
      if (umaskNow() !== setup.umask)
        left.push(`umask ${umaskNow().toString(8)}`);
      if (process.cwd() !== setup.cwd) left.push('cwd');
      const globals = [
        ...globalsDelta(ownGlobals(), globalsNow()).keys(),
      ].filter((k) => NAMED_GLOBALS.has(k));
      if (globals.length) left.push(`globals ${globals.sort().join(', ')}`);
      const session = ownSession();
      const sessionLeft = session
        ? Object.keys(sessionDelta(session, sessionNow()!))
            .filter((k) => !UNNAMED_SESSION.has(k))
            .sort()
        : [];
      if (sessionLeft.length) left.push(`session ${sessionLeft.join(', ')}`);
      for (const o of watched.keys())
        if (diffMembers(expected(o, setup.members.get(o)), membersOf(o)).size)
          left.push(`patched ${watched.get(o)!.name}`);
      // Its own: made during its tests, or while it loaded.
      const tmp = [...tmpNow()]
        .filter((n) => !tmpAtStart.has(n) || ownTmp.has(n))
        .sort();
      // Issue 361: ledger rows that Pacioli wrote and didn't record.
      for (const words of ledgerFindings(rel(file)))
        t.fail(`ledger record: ${words}`);
      reportVanished(t, 'after', file);
      if (tmp.length) left.push(`temp ${tmp.join(', ')}`);

      setEnv(baseline.env);
      process.umask(baseline.umask);
      process.chdir(baseline.cwd);
      setGlobals(baseline.globals);
      if (sessionPristine) setSession(sessionPristine);
      for (const o of watched.keys()) setMembers(o, watched.get(o)!.pristine);
      for (const n of tmp)
        fs.rmSync(path.join(runTmp, n), { recursive: true, force: true });
      if (left.length)
        t.comment(`isolate: ${rel(file)} left ${left.join('; ')}`);
      recordTime(rel(file), (loadMs + realMs() - startedAt) / 1000);
      const tests = tapeTests();
      if (tests?.slice(testsFrom, testsTo).every((x) => '_cb' in x))
        releaseEnded(tests, testsFrom, testsTo);
      else if (!releaseSkipped) {
        releaseSkipped = true;
        t.comment(
          "isolate: this tape keeps no harness._tests with _cb (a tape upgrade?): finished tests aren't released, so each file's scope stays to the end of the run"
        );
      }
      t.end();
    });
  }
}

/**
 * core r103: the ui specs' compiled pages (`ui/tests/sfc.ts`) are forgotten
 * before each file. A page compiled by one file binds the modules that file
 * mocked, or the real ones; kept, a later file's mocks don't reach it
 * (`forgetCompiled`). In one alphabetical process some file in between
 * often recompiled the page; in a shard that file may be elsewhere
 * (testUiR147 after testCashFlowBroughtIn, MacBook 12-10).
 */
const SFC = path.join(root, 'ui', 'tests', 'sfc.ts');
function forgetCompiledPages() {
  const sfc = require.cache[SFC]?.exports as
    | { forgetCompiled?: () => number; forgetPageMocks?: () => number }
    | undefined;
  sfc?.forgetCompiled?.();
  // Task set1: and the page mocks an earlier file's still-mounted pages kept
  // answering imports with (testDonors' focusHeading in testGstF5Page120).
  sfc?.forgetPageMocks?.();
}

/**
 * Task ci2: milliseconds that a spec can't move. Date.now() can be a day the
 * spec chose (tests/clock.cjs), and then a file seemed to take years.
 */
const realMs = () => Number(process.hrtime.bigint() / BigInt(1e6));

/**
 * core r103: with PACIOLI_TEST_TIMES set (scripts/testShards.js sets it),
 * one JSON line a file: `{ file, seconds }`. Read at the start of the run,
 * so a file that changes the env can't turn it off.
 */
const timesFile = process.env.PACIOLI_TEST_TIMES;
function recordTime(file: string, seconds: number) {
  if (!timesFile) return;
  try {
    fs.appendFileSync(timesFile, JSON.stringify({ file, seconds }) + '\n');
  } catch {
    // timing is a help to the shard plan, never a reason to fail
  }
}

/** The temp folders made while the spec files loaded, so far. */
const tmpAtLoad = new Set<string>();

type Load = (request: string, parent: unknown, isMain: boolean) => unknown;
const M = Module as unknown as {
  _load: Load;
  _resolveFilename: (r: string, p: unknown, m: boolean) => string;
};
const load = M._load;
const seen = new Set<string>();

M._load = function (this: unknown, request, parent, isMain) {
  let file: string | null = null;
  try {
    file = M._resolveFilename(request, parent, isMain);
  } catch {
    // the real loader reports it
  }
  if (!file || !inRepo(file) || seen.has(file))
    return load.call(this, request, parent, isMain);
  seen.add(file);
  const loadFile = () => load.call(this, request, parent, isMain);
  if (fromTape(parent)) return bracket(file, loadFile);
  const exports = loadFile();
  watchExports(file, exports);
  if (file === SESSION && !sessionPristine) sessionPristine = sessionNow();
  return exports;
};
