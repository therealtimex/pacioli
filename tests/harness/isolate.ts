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
import type net from 'net';
import os from 'os';
import path from 'path';
import test from 'tape';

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
/* Requests to this computer: a connection each                        */
/* ------------------------------------------------------------------ */

/**
 * imac-fetch-reset: the suite's clients (the global fetch, and http.request
 * through Node's global agent) and its servers (server/app.ts startServer)
 * share this one process. Node 24's server closes a keep-alive socket left
 * idle for keepAliveTimeout (5 s) plus keepAliveTimeoutBuffer (1 s). The
 * client stops reusing an idle socket sooner, but by a timer too. While a
 * long synchronous step blocks the event loop (opening a company, a page
 * compiling, a GC near the heap ceiling), neither timer runs: the next
 * request goes out on the idle socket, then the server's timer closes it
 * under the request ("fetch failed", ECONNRESET). Seen on the macOS runner
 * in testApprovalUi, testHealthBootWindow and testWorkspaceBinding;
 * testCompanies.spec.ts resends its reads for the same race. So a request
 * to this computer asks for a connection of its own ("connection: close",
 * unless the caller set its own), and the global agent keeps no socket to
 * this computer: no socket is left idle to reuse, and nothing is sent twice.
 * Requests elsewhere are left as they are.
 */
const LOOPBACK_HOSTS = new Set(['localhost', '::1', '[::1]']);
export const isLoopback = (host: string | undefined): boolean =>
  !!host &&
  (LOOPBACK_HOSTS.has(host) ||
    /^127\./.test(host) ||
    /^::ffff:127\./.test(host));

const urlOf = (input: string | URL | Request) =>
  typeof input === 'string'
    ? input
    : input instanceof URL
    ? input.href
    : input.url;

/** `base` with "connection: close" on requests to this computer. */
export const ownConnections =
  (base: typeof fetch): typeof fetch =>
  (input, init) => {
    let host = '';
    try {
      host = new URL(urlOf(input)).hostname;
    } catch {
      // not a URL: the base fetch reports it
    }
    if (!isLoopback(host)) return base(input, init);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    if (!headers.has('connection')) headers.set('connection', 'close');
    return base(input, { ...init, headers });
  };

type KeepingAgent = http.Agent & {
  keepSocketAlive(socket: net.Socket): boolean;
};
/** `agent`, keeping no socket to this computer once its request is done. */
export const noLoopbackKeepAlive = (agent: http.Agent): http.Agent => {
  const a = agent as KeepingAgent;
  const keep = a.keepSocketAlive;
  a.keepSocketAlive = function (this: KeepingAgent, socket: net.Socket) {
    return isLoopback(socket.remoteAddress) ? false : keep.call(this, socket);
  };
  return agent;
};

globalThis.fetch = ownConnections(globalThis.fetch);
noLoopbackKeepAlive(http.globalAgent);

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
] as const;
/**
 * Named in the file's leak comment: the stores and the browser's identity,
 * whose leftovers change what the next file reads. `document`, `CSS` and
 * `HTMLElement` are put back too but not named: ui/tests/sfc.ts's
 * mountPage stubs them, the same each time, on every mount.
 */
const NAMED_GLOBALS = new Set([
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
}

function bracket(file: string, loadFile: () => unknown): unknown {
  const env0 = envNow();
  const umask0 = umaskNow();
  const cwd0 = process.cwd();
  const globals0 = globalsNow();
  const members0 = new Map(
    [...watched.keys()].map((o) => [o, membersOf(o)] as const)
  );
  const setup: Setup = {
    env: {},
    umask: baseline.umask,
    cwd: baseline.cwd,
    members: new Map(),
    globals: new Map(),
  };
  /** The globals the file's tests start from: the baseline, then its own. */
  const ownGlobals = (): Globals =>
    new Map([...baseline.globals, ...setup.globals]);
  let tmpAtStart = new Set<string>();
  // core r103 (brief 10): the file's time, its load and its tests, for
  // scripts/testShards.js to balance the shards by.
  let loadMs = 0;
  let startedAt = 0;

  test(`[file] ${rel(file)}`, (t) => {
    startedAt = Date.now();
    setEnv({ ...baseline.env, ...setup.env });
    process.umask(setup.umask);
    process.chdir(setup.cwd);
    setGlobals(ownGlobals());
    for (const o of watched.keys())
      setMembers(o, expected(o, setup.members.get(o)));
    tmpAtStart = tmpNow();
    reportVanished(t, 'before', file);
    forgetCompiledPages();
    t.end();
  });

  const loadStart = Date.now();
  try {
    return loadFile();
  } finally {
    loadMs = Date.now() - loadStart;
    setup.env = envDelta(env0, envNow());
    if (umaskNow() !== umask0) setup.umask = umaskNow();
    if (process.cwd() !== cwd0) setup.cwd = process.cwd();
    setup.globals = globalsDelta(globals0, globalsNow());
    for (const o of watched.keys()) {
      const d = diffMembers(
        members0.get(o) ?? watched.get(o)!.pristine,
        membersOf(o)
      );
      if (d.size) setup.members.set(o, d);
    }
    const ownTmp = new Set([...tmpNow()].filter((n) => !tmpAtLoad.has(n)));
    for (const n of ownTmp) tmpAtLoad.add(n);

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
      for (const o of watched.keys())
        if (diffMembers(expected(o, setup.members.get(o)), membersOf(o)).size)
          left.push(`patched ${watched.get(o)!.name}`);
      // Its own: made during its tests, or while it loaded.
      const tmp = [...tmpNow()]
        .filter((n) => !tmpAtStart.has(n) || ownTmp.has(n))
        .sort();
      reportVanished(t, 'after', file);
      if (tmp.length) left.push(`temp ${tmp.join(', ')}`);

      setEnv(baseline.env);
      process.umask(baseline.umask);
      process.chdir(baseline.cwd);
      setGlobals(baseline.globals);
      for (const o of watched.keys()) setMembers(o, watched.get(o)!.pristine);
      for (const n of tmp)
        fs.rmSync(path.join(runTmp, n), { recursive: true, force: true });
      if (left.length)
        t.comment(`isolate: ${rel(file)} left ${left.join('; ')}`);
      recordTime(rel(file), (loadMs + Date.now() - startedAt) / 1000);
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
    | { forgetCompiled?: () => number }
    | undefined;
  sfc?.forgetCompiled?.();
}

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
  return exports;
};
