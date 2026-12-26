/**
 * ui r149 (brief 10, H3c): the UI's and the gallery's builds, made once and
 * reused. testApprovalUi built the UI once per run and testGallery the
 * gallery four times; each build is the same files for the same sources.
 *
 * `prebuilt(kind, dest)` puts a build of `kind` in `dest` (a new folder):
 * a copy of the one already made for these exact sources, else a build
 * made now and kept for the next caller. The key is a hash of every file
 * the build reads (ui/ but its tests and outputs, the one type file it
 * imports from agent-tools, package.json and yarn.lock) with the build's
 * kind and Node's version: a changed source is a new key, never an old
 * build. Kept in os.tmpdir()/pacioli-build-cache/<kind>-<key>, written
 * under another name and renamed into place, so runs side by side (the
 * suite's shards, other worktrees) never read half a build.
 *
 * The fallback: PACIOLI_PREBUILT=0 builds into `dest` every time, as
 * before; so does any failure of the cache (a full disk, a folder that
 * can't be read): the spec still gets a fresh build.
 *
 * CI (.github/workflows/test-leg.yml) warms the cache in a step of its own
 * before `yarn test` (`./scripts/runner.sh ui/tests/prebuilt.ts warm`), so
 * the shards copy instead of building.
 */
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

export type BuildKind = 'ui' | 'gallery';

const root = path.resolve(__dirname, '..', '..');
const SCRIPTS: Record<BuildKind, string> = {
  ui: path.join(root, 'ui', 'build.mjs'),
  gallery: path.join(root, 'ui', 'gallery', 'build.mjs'),
};
/** Not read by either build: the specs, and the builds' own outputs. */
export const SKIP = [
  'ui/tests',
  'ui/dist',
  'ui/gallery/dist',
  'ui/node_modules',
];
/** What the builds read outside ui/. */
export const OUTSIDE = [
  'agent-tools/viewTypes.ts',
  'package.json',
  'yarn.lock',
];

function files(dir: string, skip: Set<string>): string[] {
  if (skip.has(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return files(p, skip);
      return e.isFile() ? [p] : [];
    });
}

/**
 * The build's key: its kind, Node's version and every input's bytes (and
 * names). `base`: the repository (another only in this file's own test).
 */
export function buildKey(kind: BuildKind, base = root): string {
  const h = createHash('sha256');
  h.update(`${kind}\0${process.version}\0`);
  const skip = new Set(SKIP.map((p) => path.join(base, p)));
  const inputs = [
    ...files(path.join(base, 'ui'), skip),
    ...OUTSIDE.map((p) => path.join(base, p)).filter((p) => fs.existsSync(p)),
  ];
  for (const p of inputs) {
    h.update(path.relative(base, p));
    h.update('\0');
    h.update(fs.readFileSync(p));
    h.update('\0');
  }
  return h.digest('hex').slice(0, 24);
}

export const cacheDir = () => path.join(os.tmpdir(), 'pacioli-build-cache');

function buildInto(kind: BuildKind, out: string) {
  execFileSync(process.execPath, [SCRIPTS[kind], '--out', out, '--quiet'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

/** The kept build for these sources, made now if there is none. */
/**
 * ui r151 (verifier-2 r108 S4): the cache keeps only the newest few source
 * states of each kind. A state is newest by when it was last built or used
 * (a hit touches it), so a worktree switching between two branches keeps
 * both. The folders being built (`.kind-…`) are never touched.
 */
export const KEEP_STATES = 3;

export function evictOld(
  kind: BuildKind,
  dir = cacheDir(),
  keep = KEEP_STATES
): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.startsWith(`${kind}-`));
  } catch {
    return [];
  }
  const states = names
    .map((n) => {
      try {
        return { n, at: fs.statSync(path.join(dir, n)).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((x): x is { n: string; at: number } => !!x)
    .sort((a, b) => b.at - a.at || (a.n < b.n ? -1 : 1));
  const gone = states.slice(keep).map((x) => x.n);
  for (const n of gone)
    fs.rmSync(path.join(dir, n), { recursive: true, force: true });
  return gone;
}

function touch(dir: string) {
  const now = new Date();
  try {
    fs.utimesSync(dir, now, now);
  } catch {
    // Another run evicted it meanwhile: the copy then fails and builds.
  }
}

export function cached(kind: BuildKind): string {
  const dir = path.join(cacheDir(), `${kind}-${buildKey(kind)}`);
  if (fs.existsSync(path.join(dir, 'index.html'))) {
    touch(dir);
    evictOld(kind);
    return dir;
  }
  fs.mkdirSync(cacheDir(), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(cacheDir(), `.${kind}-`));
  const out = path.join(tmp, 'out');
  try {
    buildInto(kind, out);
    try {
      fs.renameSync(out, dir);
    } catch {
      // Another run put the same build there first: theirs is used.
      if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error(dir);
    }
  } finally {
    // Only this call's own folder: empty after the rename, else its build.
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  touch(dir);
  evictOld(kind);
  return dir;
}

/** How the last `prebuilt` call got its files (the specs say it). */
export let lastHow: 'copied' | 'built' = 'built';

/**
 * A build of `kind` in `dest` (which must not exist yet or be empty): a
 * copy of the kept one, or a fresh build (PACIOLI_PREBUILT=0, or the
 * cache failed).
 */
export function prebuilt(kind: BuildKind, dest: string): string {
  if (process.env.PACIOLI_PREBUILT !== '0')
    try {
      const from = cached(kind);
      fs.cpSync(from, dest, { recursive: true, errorOnExist: true });
      lastHow = 'copied';
      return dest;
    } catch {
      // The fallback below, into `dest` as the caller made it: a copy cut
      // short is taken out first (the caller's own new folder).
      fs.rmSync(dest, { recursive: true, force: true });
    }
  if (fs.existsSync(dest) && !fs.readdirSync(dest).length) fs.rmdirSync(dest);
  buildInto(kind, dest);
  lastHow = 'built';
  return dest;
}

/** `./scripts/runner.sh ui/tests/prebuilt.ts warm`: CI's one build. */
if (require.main === module && process.argv.includes('warm')) {
  for (const kind of ['ui', 'gallery'] as const) {
    const started = Date.now();
    const dir = cached(kind);
    // eslint-disable-next-line no-console -- the CLI's own output: CI's warm step prints where each build is and how long it took.
    console.log(`${kind}: ${dir} (${Date.now() - started} ms)`);
  }
}
