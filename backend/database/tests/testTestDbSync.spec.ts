/**
 * Brief 10 H4′ (core r107): a company file opened inside the test runner is
 * written without an fsync per statement (`PRAGMA synchronous = OFF`); one
 * opened any other way keeps SQLite's default (FULL, 2).
 *
 * The switch is the test harness's own hook (tests/harness/isolate.ts, which
 * only scripts/test.sh loads, with tape -r). No env variable turns it on, so
 * the Local App, rta:check, the CLIs and the server keep their durability
 * however they are started, IS_TEST included.
 */
import { execFileSync, spawnSync } from 'child_process';
import DatabaseCore from 'backend/database/core';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const KEY = Symbol.for('pacioli.test.dbConnected');
const made: string[] = [];
const scratch = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-dbsync-'));
  made.push(dir);
  return dir;
};

async function synchronousOf(dbPath: string): Promise<number> {
  const db = new DatabaseCore(dbPath);
  await db.connect();
  try {
    const rows = (await db.knex!.raw('PRAGMA synchronous')) as {
      synchronous: number;
    }[];
    return rows[0].synchronous;
  } finally {
    await db.close();
  }
}

test('in the test runner, a company file opens with synchronous = OFF (0)', async (t) => {
  t.equal(
    typeof (globalThis as Record<symbol, unknown>)[KEY],
    'function',
    'the harness registered its hook'
  );
  const file = path.join(scratch(), 'company.db');
  t.equal(await synchronousOf(file), 0, 'synchronous = 0 (OFF)');
  t.end();
});

test('without the harness hook, the same open keeps SQLite default (FULL, 2)', async (t) => {
  const g = globalThis as Record<symbol, unknown>;
  const hook = g[KEY];
  delete g[KEY];
  try {
    const file = path.join(scratch(), 'company.db');
    t.equal(await synchronousOf(file), 2, 'synchronous = 2 (FULL)');
  } finally {
    g[KEY] = hook;
  }
  t.end();
});

test('a process started the product way (runner.sh, no harness) keeps FULL even with IS_TEST set', (t) => {
  const dir = scratch();
  const probe = path.join(dir, 'probe.js');
  const out = path.join(dir, 'out.json');
  fs.writeFileSync(
    probe,
    [
      `const DatabaseCore = require(${JSON.stringify(
        path.join(ROOT, 'backend', 'database', 'core')
      )}).default;`,
      "const fs = require('fs');",
      '(async () => {',
      `  const db = new DatabaseCore(${JSON.stringify(
        path.join(dir, 'product.db')
      )});`,
      '  await db.connect();',
      "  const rows = await db.knex.raw('PRAGMA synchronous');",
      '  await db.close();',
      `  fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify(rows));`,
      '})().catch((e) => { console.error(e); process.exit(1); });',
    ].join('\n')
  );
  const run = spawnSync(path.join(ROOT, 'scripts', 'runner.sh'), [probe], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, IS_TEST: 'true', TMPDIR: dir },
  });
  t.equal(run.status, 0, `the probe ran (${run.stderr.slice(-300)})`);
  const rows = JSON.parse(fs.readFileSync(out, 'utf8')) as {
    synchronous: number;
  }[];
  t.equal(rows[0].synchronous, 2, 'synchronous = 2 (FULL)');
  t.end();
});

test('only the test harness sets the hook, and only scripts/test.sh loads the harness', (t) => {
  // Tracked files, and this spec (tracked once committed).
  const self = path.relative(ROOT, __filename).split(path.sep).join('/');
  const files = [
    ...new Set([
      // Throws when git can't be read; spawnSync would cut a long list short.
      ...execFileSync('git', ['ls-files', '-z'], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      })
        .split('\0')
        .filter((f) => /\.(ts|js|cjs|mjs|sh|json)$/.test(f)),
      self,
    ]),
  ];
  const naming = files.filter((f) => {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    return text.includes("Symbol.for('pacioli.test.dbConnected')");
  });
  t.deepEqual(
    naming.sort(),
    [
      'backend/database/core.ts',
      'backend/database/tests/testTestDbSync.spec.ts',
      'tests/harness/isolate.ts',
    ],
    'the symbol is in the reader (backend), the harness and this spec only'
  );
  // Code lines only: a comment may name the harness (server/core.ts does).
  const code = (f: string) =>
    fs
      .readFileSync(path.join(ROOT, f), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\/?\*|#)/.test(l))
      .join('\n');
  const loading = files.filter(
    (f) => !/(^|\/)tests\//.test(f) && code(f).includes('harness/isolate')
  );
  t.deepEqual(
    loading.sort(),
    ['scripts/test.sh', 'scripts/testShards.js'],
    'outside the tests, only the test runner (scripts/test.sh and its sharder) loads the harness: not local-app/, server/, scripts/rta'
  );
  t.end();
});

// core r107 (the dgx full run hung in shard 2): testCompanies' a-bad, a file
// that isn't a database. The test pragma threw inside connect(), and
// DatabaseCore.getCountryCode's own connection was never closed.
test("a file that isn't a database: the pragma's failure goes to the hook, and the open goes on as without it", async (t) => {
  const g = globalThis as Record<symbol, unknown>;
  const hook = g[KEY];
  const calls: unknown[][] = [];
  g[KEY] = (...args: unknown[]) => {
    calls.push(args);
    return true;
  };
  const bad = path.join(scratch(), 'pacioli.books.db');
  fs.writeFileSync(bad, 'not a company file', { mode: 0o600 });
  try {
    t.equal(
      await DatabaseCore.getCountryCode(bad),
      'in',
      "getCountryCode reads no country, as without the hook (it didn't throw)"
    );
    const db = new DatabaseCore(bad);
    let threw: unknown = null;
    try {
      await db.connect();
    } catch (e) {
      threw = e;
    }
    t.equal(threw, null, 'connect() does not throw on the pragma');
    if (!threw) await db.close();
    t.deepEqual(
      calls.map((c) => [c[0], c.length > 1 ? String(c[1]) : undefined]),
      [
        [bad, undefined],
        [bad, calls[1]?.[1] === undefined ? '' : String(calls[1][1])],
        [bad, undefined],
        [bad, calls[3]?.[1] === undefined ? '' : String(calls[3][1])],
      ],
      'each open: asked, then told of the failure'
    );
    t.match(
      String(calls[1]?.[1]),
      /not a database/,
      'the failure told is the pragma error'
    );
  } finally {
    g[KEY] = hook;
  }
  t.end();
});

test('connect() that throws closes the connection it made', async (t) => {
  const g = globalThis as Record<symbol, unknown>;
  const hook = g[KEY];
  g[KEY] = () => {
    throw new Error('hook failed');
  };
  const db = new DatabaseCore(path.join(scratch(), 'company.db'));
  try {
    let threw: unknown = null;
    try {
      await db.connect();
    } catch (e) {
      threw = e;
    }
    t.match(String(threw), /hook failed/, 'connect() rethrows');
    t.equal(
      (db.knex as unknown as { client: { pool?: unknown } }).client.pool,
      undefined,
      'its knex is destroyed (no pool left to hold the process)'
    );
  } finally {
    g[KEY] = hook;
  }
  t.end();
});

test("the harness hook: only files under the run's temp folder; a failure logged once per file", (t) => {
  const hook = (globalThis as Record<symbol, unknown>)[KEY] as (
    dbPath: string,
    failed?: unknown
  ) => unknown;
  const inside = path.join(scratch(), 'company.db');
  fs.writeFileSync(inside, '');
  t.equal(hook(inside), true, 'a file in the run temp folder: OFF');
  // core r109 (core-verify r69 S3-1): folders that exist, so the folder
  // test itself decides (a missing folder gives false before it).
  t.ok(fs.existsSync(ROOT), 'the repo folder exists');
  t.equal(
    hook(path.join(ROOT, 'company.db')),
    false,
    'a file outside it (the repo, an existing folder): keeps FULL'
  );
  const parent = path.dirname(fs.realpathSync(os.tmpdir()));
  t.equal(
    hook(path.join(parent, 'company.db')),
    false,
    "the run temp folder's parent (exists): keeps FULL"
  );
  t.equal(
    hook(path.join(path.sep, 'nowhere', 'company.db')),
    false,
    'a folder that does not exist: keeps FULL'
  );
  const lines: string[] = [];
  const error = console.error;
  console.error = (...a: unknown[]) => {
    lines.push(a.map(String).join(' '));
  };
  try {
    const failed = new Error('file is not a database');
    t.equal(hook(inside, failed), false, 'told of a failure: returns false');
    hook(inside, failed);
  } finally {
    console.error = error;
  }
  t.equal(lines.length, 1, 'logged once for the file');
  t.ok(
    lines[0]?.includes(inside) &&
      lines[0].includes('FULL') &&
      lines[0].includes('file is not a database'),
    `the line names the file, FULL and the error: ${lines[0]}`
  );
  t.end();
});

test('teardown: scratch folders', (t) => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
  t.end();
});
