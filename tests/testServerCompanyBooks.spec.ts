/**
 * Pacioli (#54, lead r40): the books-sound check (tests/booksSound.ts) on
 * server companies, the ones createServerFyo makes (a started server,
 * rta:check's companies, the Local App's).
 *
 * - In the test runner (scripts/test.sh, which exports IS_TEST=true and
 *   loads tests/harness/isolate.ts with `tape -r`), the harness registers
 *   the hook createServerFyo calls, and a damaged company of the run fails
 *   at its close.
 * - The check takes a company only when IS_TEST is "true" and its file is
 *   in memory or under the run's own temp folder; never under ~/.pacioli.
 * - A file under ~/.pacioli is refused outright, before anything is read.
 * - Only the harness registers the hook, and only createServerFyo reads it:
 *   no script or app file names it or loads the check. (rta:check and the
 *   Local App are also watched running, under a spy: testRtaBackfill and
 *   testPluginStart.)
 *
 * Synthetic companies only (shared rule 9); nothing under the real home is
 * created or opened.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import { Fyo } from 'fyo';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { createServerFyo } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { VN_CHART } from 'tests/vietnam';
import {
  assertBooksSound,
  booksProblems,
  isRunCompany,
  SERVER_COMPANY_HOOK,
  underPacioliHome,
} from './booksSound';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const ROOT = path.join(__dirname, '..');
// The harness points TMPDIR at the run's own folder.
const runTmp = fs.realpathSync(os.tmpdir());
const made: string[] = [];
const scratch = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const fake = (dbPath: string) => ({ db: { dbPath } } as unknown as Fyo);

/** Sets env for the length of fn, then puts it back as found (unset stays unset). */
async function withEnv<T>(
  values: Record<string, string | undefined>,
  fn: () => Promise<T> | T
): Promise<T> {
  const before: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(values)) {
    before[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('the test runner: IS_TEST is "true" and the harness registered the hook', (t) => {
  t.equal(process.env.IS_TEST, 'true', 'IS_TEST=true (scripts/test.sh)');
  t.equal(
    typeof (globalThis as Record<symbol, unknown>)[SERVER_COMPANY_HOOK],
    'function',
    'the hook is registered (tests/harness/isolate.ts)'
  );
  t.ok(
    path.basename(runTmp).startsWith('pacioli-run-'),
    `TMPDIR is the run's own folder (${path.basename(runTmp)})`
  );
  t.end();
});

test('a server company of the run: sound, then damaged, fails at its close', async (t) => {
  const dir = scratch('pacioli-server-books-');
  const dbPath = path.join(dir, 'server.books.db');
  const fyo = createServerFyo();
  await setupInstance(
    dbPath,
    {
      logo: null,
      companyName: 'Server Books Test',
      country: 'Vietnam',
      fullname: 'Test',
      email: 'test@example.invalid',
      bankName: 'Test',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: VN_CHART,
    },
    fyo
  );
  t.ok(isRunCompany(fyo, runTmp), 'a company of this run');
  t.deepEqual(await booksProblems(fyo), [], 'sound when made');
  const income = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
      limit: 1,
    })) as Any[]
  )[0].name as string;
  // Damage the one way the ledger guard allows: an audited migration.
  await runLedgerMigration(
    fyo,
    {
      name: 'server-books-self-test',
      reason: 'damage for the server-company check',
      by: 'testServerCompanyBooks',
    },
    async (w) => {
      await w.insert({
        name: 'ZZ-SERVER-1',
        date: '2026-01-15',
        account: income,
        debit: 0,
        credit: 10,
        reverted: false,
        referenceType: 'JournalEntry',
        referenceName: 'JV-ZZS1',
        createdBy: 'testServerCompanyBooks',
        modifiedBy: 'testServerCompanyBooks',
        created: '2026-01-15T00:00:00.000Z',
        modified: '2026-01-15T00:00:00.000Z',
      } as Any);
    }
  );
  let closed = false;
  const dbClose = fyo.db.close.bind(fyo.db);
  fyo.db.close = async () => {
    closed = true;
    await dbClose();
  };
  let thrown = '';
  await withEnv({ BOOKS_SOUND: 'on' }, async () => {
    try {
      await fyo.close();
    } catch (e) {
      thrown = (e as Error).message;
    }
  });
  t.ok(
    /books not sound/.test(thrown) && thrown.includes('R1'),
    `close: ${thrown}`
  );
  t.ok(closed, 'the company closed all the same');
});

test('which companies the hook takes (isRunCompany)', async (t) => {
  const dir = scratch('pacioli-server-which-');
  const inRun = path.join(dir, 'a.books.db');
  fs.writeFileSync(inRun, '');
  t.ok(isRunCompany(fake(inRun), runTmp), 'a file under the run folder');
  t.ok(isRunCompany(fake(':memory:'), runTmp), 'in memory');
  t.notOk(
    isRunCompany(fake(path.join(ROOT, 'package.json')), runTmp),
    'a file outside the run folder'
  );
  t.notOk(
    isRunCompany(fake(path.join(dir, 'missing.books.db')), runTmp),
    'a file that is not there'
  );
  t.notOk(isRunCompany({ db: {} } as unknown as Fyo, runTmp), 'no file');
  for (const value of [undefined, '1', 'false']) {
    t.notOk(
      await withEnv({ IS_TEST: value }, () =>
        isRunCompany(fake(inRun), runTmp)
      ),
      `IS_TEST ${value === undefined ? 'unset' : `"${value}"`}: no`
    );
  }
  // A scratch HOME inside the run folder: its ~/.pacioli is still refused,
  // as a path and through a link.
  const home = path.join(dir, 'home');
  const inHome = path.join(home, '.pacioli', 'rta', 'pacioli.books.db');
  fs.mkdirSync(path.dirname(inHome), { recursive: true });
  fs.writeFileSync(inHome, '');
  const link = path.join(dir, 'link.books.db');
  fs.symlinkSync(inHome, link);
  await withEnv({ HOME: home }, () => {
    t.ok(underPacioliHome(inHome), 'a scratch HOME: its ~/.pacioli');
    t.ok(underPacioliHome(link), 'a link into it');
    t.notOk(isRunCompany(fake(inHome), runTmp), 'not taken');
    t.notOk(isRunCompany(fake(link), runTmp), 'nor through the link');
    t.notOk(underPacioliHome(inRun), 'the run folder is not');
  });

  // verifier-2 r58 note 1: a file that isn't there yet, named through a link
  // to the folder (from outside it): only resolving its folder finds it.
  const folderLink = path.join(dir, 'lnk');
  fs.symlinkSync(path.join(home, '.pacioli'), folderLink);
  const notThere = path.join(folderLink, 'not-there.books.db');
  await withEnv({ HOME: home }, async () => {
    t.notOk(fs.existsSync(notThere), 'the file is not there');
    t.ok(
      underPacioliHome(notThere),
      'a missing file through a folder link into ~/.pacioli: under it'
    );
    t.notOk(isRunCompany(fake(notThere), runTmp), 'not taken');
    const { modes, reads } = await refusalOf(notThere);
    t.deepEqual(
      modes,
      { on: 'refused', report: 'refused', off: 'refused' },
      'refused in on, report and off'
    );
    t.deepEqual(reads, [], 'nothing read');
  });
});

/** assertBooksSound on a company whose reads are recorded: the refusal, per mode. */
async function refusalOf(dbPath: string) {
  const reads: string[] = [];
  const spy = new Proxy(
    { dbPath, isConnected: true },
    {
      get(target, key) {
        if (key in target) return target[key as keyof typeof target];
        reads.push(String(key));
        return () => {
          throw new Error(`read ${String(key)}`);
        };
      },
    }
  );
  const company = { db: spy, schemaMap: {} } as unknown as Fyo;
  const modes: Record<string, string> = {};
  for (const mode of ['on', 'report', 'off']) {
    await withEnv({ BOOKS_SOUND: mode }, async () => {
      try {
        await assertBooksSound(company, 'self');
        modes[mode] = 'not refused';
      } catch (e) {
        modes[mode] = (e as Error).message.startsWith('books-sound: refused,')
          ? 'refused'
          : (e as Error).message;
      }
    });
  }
  return { modes, reads };
}

test('letter case: where the disk ignores it, ~/.PACIOLI is ~/.pacioli and refused (verifier-2 r57)', async (t) => {
  // A scratch HOME in the run folder, never the real one.
  const dir = scratch('pacioli-server-case-');
  const home = path.join(dir, 'home');
  const file = path.join(home, '.pacioli', 'rta', 'pacioli.books.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  const upper = path.join(home, '.PACIOLI', 'rta', 'pacioli.books.db');
  const mixed = path.join(home, '.Pacioli', 'rta', 'pacioli.books.db');
  const missing = path.join(home, '.Pacioli', 'rta', 'not-there.books.db');
  // Whether this disk ignores case: the same file under the other spelling.
  const sameFile = fs.existsSync(upper);
  const caseless =
    process.platform === 'darwin' || process.platform === 'win32';
  // Refused where case doesn't count (macOS and Windows, by platform; any
  // other disk that shows the same file, through realpathSync.native). On a
  // case-sensitive disk ~/.PACIOLI is another folder, not the companies'.
  const expected = caseless || sameFile;
  t.comment(
    `platform ${process.platform}; this disk ${
      sameFile ? 'ignores' : 'keeps'
    } case`
  );
  const link = path.join(dir, 'link.books.db');
  if (sameFile) fs.symlinkSync(mixed, link);
  await withEnv({ HOME: home }, async () => {
    for (const [label, p] of [
      ['.PACIOLI', upper],
      ['.Pacioli', mixed],
    ]) {
      t.equal(
        underPacioliHome(p),
        expected,
        `${label}: ${expected ? 'under' : 'not under'} ~/.pacioli`
      );
      if (expected) {
        // Under the run folder, so before the fix the hook took it.
        t.notOk(
          isRunCompany(fake(p), runTmp),
          `${label}: never taken by the hook`
        );
      }
      if (expected) {
        const { modes, reads } = await refusalOf(p);
        t.deepEqual(
          modes,
          { on: 'refused', report: 'refused', off: 'refused' },
          `${label}: refused in on, report and off`
        );
        t.deepEqual(reads, [], `${label}: nothing read from the company`);
      }
    }
    if (caseless) {
      t.ok(
        underPacioliHome(missing),
        'a file not there, named as .Pacioli: refused as written'
      );
      // Each layer alone. Comparing without case: a path in folders not
      // there, which no realpath can resolve.
      t.ok(
        underPacioliHome(path.join(home, '.Pacioli', 'nope', 'deeper', 'x.db')),
        'named as .Pacioli in folders not there: refused, by comparing without case'
      );
    }
    if (sameFile) {
      // Following links in the folder's own case (realpathSync.native), with
      // the comparison kept case-sensitive: the disk's own answer.
      t.ok(
        underPacioliHome(upper, false),
        ".PACIOLI compared with case: refused all the same, by the folder's own case"
      );
    }
    if (sameFile) {
      t.ok(underPacioliHome(link), 'a link into .Pacioli: refused');
      t.notOk(isRunCompany(fake(link), runTmp), 'and not taken');
      const { modes, reads } = await refusalOf(link);
      t.deepEqual(
        [modes, reads],
        [{ on: 'refused', report: 'refused', off: 'refused' }, []],
        'the link: refused in every mode, nothing read'
      );
    }
  });
});

test('a file under ~/.pacioli is refused outright, before anything is read', async (t) => {
  // The user's own home, whatever HOME says. Named only: no file there is
  // created, opened or looked at.
  const real = path.join(
    os.userInfo().homedir,
    '.pacioli',
    'rta',
    'pacioli.books.db'
  );
  const reads: string[] = [];
  const spy = new Proxy(
    { dbPath: real, isConnected: true },
    {
      get(target, key) {
        if (key in target) return target[key as keyof typeof target];
        reads.push(String(key));
        return () => {
          throw new Error(`read ${String(key)}`);
        };
      },
    }
  );
  const company = { db: spy, schemaMap: {} } as unknown as Fyo;
  for (const mode of ['on', 'report', 'off']) {
    let thrown = '';
    await withEnv({ BOOKS_SOUND: mode }, async () => {
      try {
        await assertBooksSound(company, 'self');
      } catch (e) {
        thrown = (e as Error).message;
      }
    });
    t.ok(
      thrown.startsWith('books-sound: refused,') &&
        thrown.includes('Nothing was read'),
      `BOOKS_SOUND=${mode}: refused (${thrown})`
    );
  }
  await withEnv({ HOME: path.join(runTmp, 'some-scratch-home') }, () => {
    t.ok(underPacioliHome(real), 'with a scratch HOME too');
  });
  t.deepEqual(reads, [], 'nothing read from the company');
  t.notOk(isRunCompany(fake(real), runTmp), 'and never taken by the hook');
});

/** The repo's own source files, outside tests and node_modules. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        ['node_modules', '.git', 'dist', 'dist_electron', 'tests'].includes(
          entry.name
        )
      ) {
        continue;
      }
      sources(file, out);
    } else if (
      /\.(ts|js|cjs|mjs|vue|sh)$/.test(entry.name) &&
      !entry.name.endsWith('.spec.ts')
    ) {
      out.push(file);
    }
  }
  return out;
}

test('only the harness registers the hook; only createServerFyo reads it', (t) => {
  const files = sources(ROOT).map((f) => path.relative(ROOT, f));
  t.ok(
    files.includes(path.join('scripts', 'rta', 'check.ts')),
    'rta:check scanned'
  );
  t.ok(
    files.includes(path.join('local-app', 'start.js')),
    'the Local App scanned'
  );
  const naming = (re: RegExp) =>
    files.filter((f) => re.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  t.deepEqual(
    naming(/pacioli\.test\.serverCompany/),
    [path.join('server', 'core.ts')],
    'the hook is named by server/core.ts alone'
  );
  t.deepEqual(naming(/booksSound/), [], 'no source loads the check');
  t.deepEqual(
    naming(/-r \.\/tests\/harness\/isolate/),
    [path.join('scripts', 'test.sh')],
    'the harness is loaded by scripts/test.sh alone'
  );
  const runner = fs.readFileSync(path.join(ROOT, 'scripts', 'test.sh'), 'utf8');
  t.ok(
    /^export IS_TEST=true$/m.test(runner),
    'scripts/test.sh exports IS_TEST=true'
  );
  t.ok(
    runner.includes('-r ./tests/harness/isolate.ts'),
    'and loads the harness with tape -r'
  );
  const harness = fs.readFileSync(
    path.join(ROOT, 'tests', 'harness', 'isolate.ts'),
    'utf8'
  );
  t.ok(
    harness.includes("Symbol.for('pacioli.test.serverCompany')"),
    'the harness registers it'
  );
  t.end();
});

test('the spy (tests/serverCompanySpy.cjs) sees a load, a call, a read and a registration', (t) => {
  // Its control: testRtaBackfill and testPluginStart pass only when it
  // sees none of these but the load, so it must be able to see each.
  const dir = scratch('pacioli-spy-');
  const probe = path.join(dir, 'probe.js');
  const spyOut = path.join(dir, 'spy.jsonl');
  fs.writeFileSync(
    probe,
    [
      `const books = require(${JSON.stringify(
        path.join(ROOT, 'tests', 'booksSound')
      )});`,
      "books.underPacioliHome('/nowhere');",
      "const key = Symbol.for('pacioli.test.serverCompany');",
      'void globalThis[key];',
      'globalThis[key] = () => undefined;',
    ].join('\n')
  );
  const run = spawnSync(path.join(ROOT, 'scripts', 'runner.sh'), [probe], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      NODE_OPTIONS: `--require ${JSON.stringify(
        path.join(ROOT, 'tests', 'serverCompanySpy.cjs')
      )}`,
      PACIOLI_SPY_OUT: spyOut,
      TMPDIR: dir,
    },
  });
  t.equal(run.status, 0, `the probe ran ${run.stderr ?? ''}`.trim());
  const events = fs
    .readFileSync(spyOut, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Record<string, string>)
    .map(({ event, fn, hook }) => [event, fn ?? hook ?? ''].join(' '));
  t.deepEqual(
    events,
    [
      'loaded ',
      'called underPacioliHome',
      'read undefined',
      'registered function',
    ],
    events.join(', ')
  );
  t.end();
});

test('cleanup', (t) => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
  t.notOk(
    made.some((d) => fs.existsSync(d)),
    'scratch folders removed'
  );
  t.end();
});
