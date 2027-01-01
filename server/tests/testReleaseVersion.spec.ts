/**
 * Pacioli (release v0.1): Pacioli's own version and the internal version.
 *
 * `package.json` `version` stays at Frappe Books' 0.37.0: the patch runner
 * compares it with the version stored in each company file (a patch runs
 * only if it never ran and `stored version <= patch version`). Pacioli's
 * release version is `pacioliVersion`. See docs/versioning.md.
 *
 * 1. The versions: internal 0.37.0, Pacioli 0.4.100, the Local App manifest
 *    matches, and every Pacioli patch is versioned at or above the internal
 *    version (so no file at 0.37.0 can skip it).
 * 2. A company file made by this code (the same code path and version as
 *    master) is closed and opened again: no patch runs, the stored version
 *    stays 0.37.0, PatchRun is unchanged, and both health routes report
 *    Pacioli 0.4.100.
 * 3. A file at 0.37.0 that lacks a patch versioned 0.37.0 runs it on open,
 *    once.
 *
 * Patch runs are counted by wrapping each patch's `execute`: PatchRun alone
 * can't show a re-run, because runPatch ignores a failed (duplicate) insert.
 */
import BetterSQLite3 from 'better-sqlite3';
import { execFileSync } from 'child_process';
import patches from 'backend/patches';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startServer, RunningServer } from 'server/app';
import test from 'tape';
import { Version } from 'utils/version';
import packageJson from '../../package.json';
import manifest from '../../rtx-manifest.json';

const INTERNAL_VERSION = '0.37.0';
const PACIOLI_VERSION = '0.4.100';

/** Patches that came with Frappe Books; they keep their own versions. */
const FRAPPE_PATCHES = new Set([
  'testPatch',
  'updateSchemas',
  'addUOMs',
  'fixRoundOffAccount',
  'createInventoryNumberSeries',
  'setPaymentReferenceType',
  'fixLedgerDateTime',
  'fixItemHSNField',
  'createPaymentMethods',
]);

/**
 * Pacioli's own, but only for a file that was never opened to the end by
 * Frappe Books v0.21.1 or newer, nor by Pacioli (issue 418). One stored at
 * 0.37.0 is in use and stays as its owner knows it, so it must not run there.
 */
const ONLY_FOR_OLDER_FILES = 'reversalDays';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-version-'));
const dbPath = path.join(tmpDir, 'version.books.db');
const newCompany = { companyName: 'Example Co', country: 'United States' };

let running: RunningServer | undefined;
const runs: string[] = [];

for (const p of patches) {
  const execute = p.patch.execute.bind(p.patch);
  p.patch.execute = async (dm) => {
    runs.push(p.name);
    return await execute(dm);
  };
}

interface PatchRunRow {
  name: string;
  version: string;
  failed: number;
  modified: string;
}

function readFile() {
  const raw = new BetterSQLite3(dbPath, { readonly: true });
  const patchRun = raw
    .prepare(
      'select name, version, failed, modified from PatchRun order by name'
    )
    .all() as PatchRunRow[];
  const stored = raw
    .prepare(
      `select value from SingleValue
       where parent = 'SystemSettings' and fieldname = 'version'`
    )
    .get() as { value: string } | undefined;
  raw.close();
  return { patchRun, stored: stored?.value };
}

async function getJson(url: string) {
  const res = await fetch(url);
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
  };
}

test('version: internal 0.37.0, Pacioli 0.4.100', (t) => {
  t.equal(
    packageJson.version,
    INTERNAL_VERSION,
    'package.json version stays 0.37.0: it decides which patches run (docs/versioning.md)'
  );
  t.equal(packageJson.pacioliVersion, PACIOLI_VERSION, 'pacioliVersion 0.4.100');
  t.equal(
    manifest.version,
    packageJson.pacioliVersion,
    'rtx-manifest.json shows the Pacioli version'
  );

  const own = patches.filter((p) => !FRAPPE_PATCHES.has(p.name));
  t.ok(
    own.length >= 1,
    `Pacioli patches: ${own.map((p) => p.name).join(', ')}`
  );
  for (const p of own.filter(({ name }) => name !== ONLY_FOR_OLDER_FILES)) {
    t.ok(
      Version.gte(p.version, packageJson.version),
      `${p.name} (${p.version}) is at or above ${packageJson.version}, so a file stored at ${packageJson.version} runs it`
    );
  }

  // Why option (a), package version 0.1.0, is unsafe: a file stored at
  // 0.37.0 (every Frappe Books 0.37.0 and Pacioli file today) would skip a
  // new patch versioned below 0.37.0, e.g. 0.2.0.
  t.notOk(
    Version.lte('0.37.0', '0.2.0'),
    'a 0.2.0 patch would be skipped by a 0.37.0 file'
  );
  t.end();
});

test('version: a new company file, then reopened: no patch runs', async (t) => {
  // yarn test runs every spec in one process: count from here only.
  runs.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany });
  t.equal(running.core.created, true, 'company created');
  t.equal(
    running.core.pacioliVersion,
    PACIOLI_VERSION,
    'core reports Pacioli 0.4.100'
  );
  t.equal(
    running.core.appVersion,
    INTERNAL_VERSION,
    'core reports internal 0.37.0'
  );
  const createdRuns = [...runs];
  t.equal(
    createdRuns.length,
    patches.length,
    `a new file runs every patch once (${createdRuns.length})`
  );
  await running.close();
  running = undefined;

  const before = readFile();
  t.equal(before.stored, INTERNAL_VERSION, 'stored version 0.37.0');
  t.equal(before.patchRun.length, patches.length, 'PatchRun has every patch');

  runs.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.equal(running.core.created, false, 'opened, not re-created');
  t.deepEqual(runs, [], 'no patch ran on reopen');
  t.equal(running.core.dbVersion, INTERNAL_VERSION, 'dbVersion still 0.37.0');

  const local = await getJson(`${running.url}/api/health`);
  t.equal(local.status, 200, '/api/health 200');
  t.equal(
    local.body.version,
    PACIOLI_VERSION,
    '/api/health version is Pacioli 0.4.100'
  );
  const health = await getJson(`${running.url}/health`);
  t.equal(
    health.body.pacioliVersion,
    PACIOLI_VERSION,
    '/health pacioliVersion 0.4.100'
  );
  t.equal(
    health.body.appVersion,
    INTERNAL_VERSION,
    '/health appVersion 0.37.0'
  );
  t.equal(health.body.dbVersion, INTERNAL_VERSION, '/health dbVersion 0.37.0');

  await running.close();
  running = undefined;
  const after = readFile();
  t.deepEqual(
    after.patchRun,
    before.patchRun,
    'PatchRun unchanged (names, versions, timestamps)'
  );
  t.equal(after.stored, INTERNAL_VERSION, 'stored version still 0.37.0');
});

test('version: a 0.37.0 file without a 0.37.0 patch runs it once', async (t) => {
  const raw = new BetterSQLite3(dbPath);
  raw
    .prepare('delete from PatchRun where name in (?, ?)')
    .run('repairReturnPostings', ONLY_FOR_OLDER_FILES);
  raw.close();

  runs.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    runs,
    ['repairReturnPostings'],
    'only the missing patch ran, not the one for older files'
  );
  await running.close();
  running = undefined;

  const after = readFile();
  const row = after.patchRun.find((r) => r.name === 'repairReturnPostings');
  t.equal(row?.version, INTERNAL_VERSION, 'recorded against 0.37.0');
  t.equal(row?.failed, 0, 'not failed');

  runs.length = 0;
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(runs, [], 'and not again on the next open');
});

/*
 * core r102 (verifier r53 note 4, 12-08): a released CHANGELOG section is
 * never edited. A clean merge can move an Unreleased line into the newest
 * released section; push-gated refuses that at push, and this catches it
 * at the merge's own suite. Each tag's section, from its heading to the
 * file's end, must be byte for byte what the tag has. Only a checkout
 * without tags, or without git, skips it.
 *
 * v0.4.41's CI (12-22): the CHANGELOG grew past Node's default maxBuffer of
 * 1 MiB, `git show` threw, and the tag was passed over without a word. A tag
 * that can't be read fails here, and so does one without its own section,
 * except those named below.
 */
const TAGS_WITHOUT_SECTION = new Set([
  'v0.4.14', // tagged on the commit before its section was written
]);

test('version: every released CHANGELOG section is as its tag has it', (t) => {
  const root = path.resolve(__dirname, '..', '..');
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
  const tags = fs.existsSync(path.join(root, '.git'))
    ? git('tag', '-l', 'v*', '--merged', 'HEAD').split('\n').filter(Boolean)
    : [];
  if (!tags.length) {
    t.skip('no release tags in this checkout');
    t.end();
    return;
  }
  const from = (text: string, v: string) => {
    // `## v0.4.1 ` with its space: a bare prefix would find v0.4.10 first.
    const i = text
      .split('\n')
      .findIndex((l) => l === `## ${v}` || l.startsWith(`## ${v} `));
    return i === -1 ? null : text.split('\n').slice(i).join('\n');
  };
  const now = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  let checked = 0;
  for (const v of tags) {
    let then: string;
    try {
      then = git('show', `${v}:CHANGELOG.md`);
    } catch (error) {
      t.fail(`${v}: its CHANGELOG.md can't be read: ${String(error)}`);
      continue;
    }
    const tagged = from(then, v);
    if (tagged === null) {
      t.ok(
        TAGS_WITHOUT_SECTION.has(v),
        `${v}: its CHANGELOG has no section of its own, so nothing to compare (only the tags named in this spec may)`
      );
      continue;
    }
    checked += 1;
    t.equal(from(now, v), tagged, `${v}: its section as tagged`);
  }
  t.ok(checked > 0, `${checked} of ${tags.length} released sections checked`);
  t.end();
});

test('version: cleanup', async (t) => {
  await running?.close();
  running = undefined;
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.end();
});
