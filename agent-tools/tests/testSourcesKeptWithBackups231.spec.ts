/**
 * Issue 231 part 2 (LEAD-OK-231b): Pacioli's backups keep the attached
 * source files, and a company that lost them gets them back on opening.
 *
 * - The core's backup at every open copies the files of `sources/` into
 *   `backups/sources/`, each once (local-app/backupSources.js); the
 *   launcher's backup before a new build does the same, per company folder.
 * - Opening a company puts a missing file back from there, only when the
 *   kept copy matches its hash and never over a file that is there; one
 *   AuditRecord (SourceFilesPutBack) says which.
 * - list_sources marks a file not there `missing: true`; the period-close
 *   check lists those (`missingSourceFiles`) and the files no backup keeps
 *   yet (`sourceFilesNotKept`), as reminders.
 * - Retention never touches `backups/sources/`; a backup before anything is
 *   attached makes no folder; a copy that fails never stops the open.
 *
 * Synthetic company (India), files under a scratch folder.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
import BetterSQLite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { pruneBackups } from 'backend/database/backupRetention';
import { keepSourcesWithBackups } from 'backend/database/backupSources';
import { openCompanyFyo } from 'server/core';
import test from 'tape';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const root = path.resolve(__dirname, '..', '..');
const launcher = require(path.join(root, 'local-app', 'backup.js'));

const scratch = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-231b-'))
);
const who = { agentId: 'backup-agent', reason: 'backups keep sources test' };
let seq = 0;
const k = (label: string) => `kept231-${label}-${++seq}`;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
async function pdfBytes(text: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 200]).drawText(text);
  return Buffer.from(await pdf.save());
}

async function run(fyo: Fyo, tool: string, input: Record<string, unknown>) {
  return (await invokeAgentTool(fyo, tool, input)).result as Any;
}

/** Opens the company as the server does, its open-time backup taken. */
async function openWithBackup(dbPath: string): Promise<Fyo> {
  const was = process.env.IS_TEST;
  delete process.env.IS_TEST;
  try {
    return await openCompanyFyo(dbPath);
  } finally {
    process.env.IS_TEST = was;
  }
}

const COMPANY = {
  companyName: 'Kept Sources Company',
  country: 'India',
  currency: 'INR',
  chartOfAccounts: 'India - Chart of Accounts',
  fiscalYearStart: '2026-04-01',
  fiscalYearEnd: '2027-03-31',
};

/** A new company in `dir` with a draft purchase invoice; returns its name. */
async function companyWithDraft(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, 'company.books.db');
  const fyo = await openCompanyFyo(dbPath, COMPANY);
  await run(fyo, 'create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: 'Kept Supplier',
    role: 'Supplier',
  });
  await run(fyo, 'create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: 'Kept Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
    rate: '100',
  });
  const d = await run(fyo, 'create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Kept Supplier',
    date: '2026-06-01',
    items: [{ item: 'Kept Service', quantity: 1, rate: '100', tax: null }],
  });
  return { fyo, dbPath, draft: d.name as string };
}

async function attach(
  fyo: Fyo,
  draft: string,
  fileName: string,
  bytes: Buffer,
  mediaType: string
) {
  await run(fyo, 'attach_source', {
    idempotencyKey: k('a'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: draft,
    fileName,
    mediaType,
    contentBase64: bytes.toString('base64'),
  });
}

const list = async (fyo: Fyo, draft: string) =>
  (
    await run(fyo, 'list_sources', {
      schemaName: 'PurchaseInvoice',
      name: draft,
    })
  ).sources as Any[];
const closeCheck = (fyo: Fyo) =>
  run(fyo, 'get_period_close_check', {
    fromDate: '2026-06-01',
    toDate: '2026-06-30',
  });
const holds = (file: string, hash: string) =>
  fs.existsSync(file) && sha(fs.readFileSync(file)) === hash;
const putBackRecords = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'after', 'note'],
    filters: { kind: 'SourceFilesPutBack' },
  })) as Any[];

let pdf: Buffer;
test('setup: a synthetic PDF', async (t) => {
  pdf = await pdfBytes('Synthetic supplier invoice, kept with the backups');
  t.ok(pdf.length > 100);
});

test('231b fail-before: a backup, sources/ lost, the company opened again: the files come back from the backups', async (t) => {
  const dir = path.join(scratch, 'lost');
  const { fyo, dbPath, draft } = await companyWithDraft(dir);
  await attach(fyo, draft, 'supplier-invoice.pdf', pdf, 'application/pdf');
  await attach(fyo, draft, 'receipt-photo.png', PNG, 'image/png');
  await fyo.close();

  const backedUp = await openWithBackup(dbPath);
  await backedUp.close();
  const kept = path.join(dir, 'backups', 'sources');
  t.deepEqual(
    [
      holds(path.join(kept, sha(pdf)), sha(pdf)),
      holds(path.join(kept, sha(PNG)), sha(PNG)),
    ],
    [true, true],
    'the open-time backup kept both files with the backups'
  );
  t.equal(
    (fs.statSync(kept).mode & 0o777).toString(8),
    '700',
    'the folder is the owner’s only'
  );

  // Lost: the whole sources/ folder.
  fs.renameSync(
    path.join(dir, 'sources'),
    path.join(scratch, 'lost-sources-aside')
  );
  const again = await openCompanyFyo(dbPath);
  try {
    t.deepEqual(
      [
        holds(path.join(dir, 'sources', sha(pdf)), sha(pdf)),
        holds(path.join(dir, 'sources', sha(PNG)), sha(PNG)),
      ],
      [true, true],
      'both files are back in sources/'
    );
    t.deepEqual(
      (await list(again, draft)).map((s) => [s.fileName, s.missing ?? false]),
      [
        ['receipt-photo.png', false],
        ['supplier-invoice.pdf', false],
      ],
      'list_sources: none missing'
    );
    const records = await putBackRecords(again);
    t.equal(records.length, 1, 'one AuditRecord for the open');
    t.deepEqual(
      JSON.parse(records[0]?.after ?? 'null'),
      { putBack: [sha(pdf), sha(PNG)].sort(), missing: [] },
      'naming the files put back'
    );
    t.match(String(records[0]?.note), /^2 source file\(s\)/, 'and how many');
  } finally {
    await again.close();
  }
});

test('231b: restored from the backups folder alone, in another folder: the files come back', async (t) => {
  const dir = path.join(scratch, 'from');
  const { fyo, dbPath, draft } = await companyWithDraft(dir);
  await attach(fyo, draft, 'supplier-invoice.pdf', pdf, 'application/pdf');
  await fyo.close();
  await (await openWithBackup(dbPath)).close();

  const to = path.join(scratch, 'restored');
  fs.mkdirSync(to);
  fs.cpSync(path.join(dir, 'backups'), path.join(to, 'backups'), {
    recursive: true,
  });
  const backup = fs
    .readdirSync(path.join(to, 'backups'))
    .filter((f) => f.endsWith('.books.db'))
    .sort()
    .pop()!;
  const restored = path.join(to, 'company.books.db');
  fs.copyFileSync(path.join(to, 'backups', backup), restored);
  const opened = await openCompanyFyo(restored);
  try {
    t.ok(
      holds(path.join(to, 'sources', sha(pdf)), sha(pdf)),
      'the file is in the restored company’s sources/'
    );
    t.deepEqual(
      (await list(opened, draft)).map((s) => s.missing ?? false),
      [false],
      'list_sources: not missing'
    );
  } finally {
    await opened.close();
  }
});

test('231b: each file is copied once; a file changed on disk is not kept; a bad kept copy stays out and the file is reported missing', async (t) => {
  const dir = path.join(scratch, 'checks');
  const { fyo, dbPath, draft } = await companyWithDraft(dir);
  await attach(fyo, draft, 'supplier-invoice.pdf', pdf, 'application/pdf');
  await attach(fyo, draft, 'receipt-photo.png', PNG, 'image/png');
  // Nothing kept yet: the period-close check says so, ready unchanged.
  const before = await closeCheck(fyo);
  t.deepEqual(
    before.sourceFilesNotKept?.files.map((f: Any) => [f.fileName, f.sha256]),
    [
      ['receipt-photo.png', sha(PNG)],
      ['supplier-invoice.pdf', sha(pdf)],
    ],
    'files no backup keeps yet: named'
  );
  t.equal(before.missingSourceFiles, undefined, 'none missing');
  await fyo.close();

  const sources = path.join(dir, 'sources');
  const backups = path.join(dir, 'backups');
  const logs: string[] = [];
  const first = keepSourcesWithBackups(sources, backups, {
    log: (m) => logs.push(m),
  });
  t.deepEqual(
    [first.kept.length, first.already],
    [2, 0],
    'the first backup keeps both'
  );
  const second = keepSourcesWithBackups(sources, backups, {
    log: (m) => logs.push(m),
  });
  t.deepEqual(
    [second.kept, second.already],
    [[], 2],
    'the next copies nothing: each file once'
  );

  // A file in sources/ that no longer matches its name is never kept.
  const odd = sha(Buffer.from('another file'));
  fs.writeFileSync(path.join(sources, odd), 'not what the name says');
  const third = keepSourcesWithBackups(sources, backups, {
    log: (m) => logs.push(m),
  });
  t.deepEqual(third.skipped, [odd], 'a changed file is left out');
  t.notOk(fs.existsSync(path.join(backups, 'sources', odd)), 'not kept');
  t.ok(
    logs.some((m) => m.includes(odd) && /no longer matches/.test(m)),
    'and named in the log'
  );
  fs.rmSync(path.join(sources, odd));

  // The PNG lost, its kept copy damaged: not put back, reported missing.
  fs.rmSync(path.join(sources, sha(PNG)));
  fs.writeFileSync(path.join(backups, 'sources', sha(PNG)), 'damaged');
  // The PDF damaged in sources/: never overwritten from the backups.
  fs.writeFileSync(path.join(sources, sha(pdf)), 'changed on disk');
  const opened = await openCompanyFyo(dbPath);
  try {
    t.notOk(
      fs.existsSync(path.join(sources, sha(PNG))),
      'a bad copy stays out'
    );
    t.equal(
      fs.readFileSync(path.join(sources, sha(pdf)), 'utf8'),
      'changed on disk',
      'a file that is there is never overwritten'
    );
    t.deepEqual(
      (await list(opened, draft)).map((s) => [s.fileName, s.missing ?? false]),
      [
        ['receipt-photo.png', true],
        ['supplier-invoice.pdf', true],
      ],
      'list_sources: both missing (one gone, one changed)'
    );
    t.deepEqual(
      await putBackRecords(opened),
      [],
      'nothing put back, no record'
    );
    const check = await closeCheck(opened);
    t.deepEqual(
      [
        check.missingSourceFiles?.count,
        check.missingSourceFiles?.files.map((f: Any) => [
          f.schemaName,
          f.name,
          f.date,
          f.fileName,
        ]),
      ],
      [
        2,
        [
          ['PurchaseInvoice', draft, '2026-06-01', 'receipt-photo.png'],
          ['PurchaseInvoice', draft, '2026-06-01', 'supplier-invoice.pdf'],
        ],
      ],
      'the period-close check lists them'
    );
    for (const [fromDate, toDate] of [
      ['2026-07-01', '2026-07-31'],
      ['2026-05-01', '2026-05-31'],
    ]) {
      const outside = await run(opened, 'get_period_close_check', {
        fromDate,
        toDate,
      });
      t.deepEqual(
        [outside.missingSourceFiles, outside.sourceFilesNotKept],
        [undefined, undefined],
        `${fromDate}: a period before or after them: neither key`
      );
    }
  } finally {
    await opened.close();
  }
});

test('231b L-1: a copy that fails never stops the open, and the period-close check names the files not kept', async (t) => {
  const dir = path.join(scratch, 'fails');
  const { fyo, dbPath, draft } = await companyWithDraft(dir);
  await attach(fyo, draft, 'supplier-invoice.pdf', pdf, 'application/pdf');
  await fyo.close();
  // backups/sources can't be made: a file has its name.
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'backups', 'sources'), 'in the way');
  const opened = await openWithBackup(dbPath);
  try {
    t.ok(
      fs
        .readdirSync(path.join(dir, 'backups'))
        .some((f) => f.endsWith('.books.db')),
      'the company opened, its database backed up'
    );
    const check = await closeCheck(opened);
    t.deepEqual(
      check.sourceFilesNotKept?.files.map((f: Any) => f.sha256),
      [sha(pdf)],
      'the file not kept is named'
    );
    t.equal(
      typeof check.ready,
      'boolean',
      'a reminder: ready is answered as before'
    );
  } finally {
    await opened.close();
  }
});

test('231b: a backup before anything is attached makes no folder', async (t) => {
  const dir = path.join(scratch, 'none');
  const { fyo, dbPath } = await companyWithDraft(dir);
  await fyo.close();
  await (await openWithBackup(dbPath)).close();
  t.ok(
    fs
      .readdirSync(path.join(dir, 'backups'))
      .some((f) => f.endsWith('.books.db')),
    'backed up'
  );
  t.notOk(
    fs.existsSync(path.join(dir, 'backups', 'sources')),
    'no backups/sources/'
  );
});

test('231b: retention never touches backups/sources/', (t) => {
  const folder = path.join(scratch, 'retention', 'backups');
  fs.mkdirSync(path.join(folder, 'sources'), { recursive: true });
  const kept = sha(Buffer.from('kept file'));
  fs.writeFileSync(path.join(folder, 'sources', kept), 'kept file');
  const names = Array.from(
    { length: 12 },
    (_, i) =>
      `company_0.4.32_${2014 + i}-01-01T00-00-00-000Z_${'a'.repeat(
        12
      )}.books.db`
  );
  for (const n of names) fs.writeFileSync(path.join(folder, n), n);
  // Issue 362: nothing goes unless the new copy is a whole database.
  const written = path.join(
    folder,
    `company_0.4.32_2026-12-18T00-00-00-000Z_${'b'.repeat(12)}.books.db`
  );
  const db = new BetterSQLite3(written);
  db.exec('create table a (b text)');
  db.close();
  const removed = pruneBackups(folder, written, {
    env: {},
    now: new Date('2026-12-18T00:00:00Z'),
    log: () => undefined,
  });
  t.equal(removed.length, 3, 'the three oldest backups pruned');
  t.deepEqual(
    fs.readdirSync(path.join(folder, 'sources')),
    [kept],
    'backups/sources/ as it was'
  );
  t.end();
});

test("231b: the launcher's backup keeps each company's files with its own backups; nothing crosses", async (t) => {
  const dataDir = path.join(scratch, 'launcher');
  const build = path.join(scratch, 'build-cccc3333');
  fs.mkdirSync(build, { recursive: true });
  fs.writeFileSync(
    path.join(build, '.pacioli-plugin.json'),
    JSON.stringify({ version: '0.4.33', sha: 'cccc3333', abi: '137' })
  );
  const company = (dir: string, content: string) => {
    fs.mkdirSync(path.join(dir, 'sources'), { recursive: true });
    const db = new BetterSQLite3(path.join(dir, 'pacioli.books.db'));
    db.exec('create table t (id integer primary key)');
    db.close();
    const bytes = Buffer.from(content);
    fs.writeFileSync(path.join(dir, 'sources', sha(bytes)), bytes);
    return sha(bytes);
  };
  const mainSha = company(dataDir, 'main company file');
  const acmeSha = company(
    path.join(dataDir, 'companies', 'acme'),
    'acme company file'
  );
  const main = await launcher.backupBeforeOpen({
    dataDir,
    dbPath: path.join(dataDir, 'pacioli.books.db'),
    appRoot: build,
    Database: BetterSQLite3,
  });
  t.ok(main.backup, 'main backed up');
  const done = await launcher.backupCompanyFolders({
    dataDir,
    appRoot: build,
    Database: BetterSQLite3,
  });
  t.deepEqual(
    done.map((d: Any) => [d.id, !!d.backup]),
    [['acme', true]],
    'acme backed up'
  );
  const keptIn = (dir: string) =>
    fs.readdirSync(path.join(dir, 'backups', 'sources')).sort();
  t.deepEqual(
    keptIn(dataDir),
    [mainSha],
    "main's backups keep main's file only"
  );
  t.deepEqual(
    keptIn(path.join(dataDir, 'companies', 'acme')),
    [acmeSha],
    "acme's keep acme's only"
  );
});

test("231b S4 (verifier's byte flip): a kept copy damaged even at its own size is repaired at the next backup; until then the period-close check names it; a cancelled document's files aren't listed", async (t) => {
  const dir = path.join(scratch, 'repair');
  const { fyo, dbPath, draft } = await companyWithDraft(dir);
  await attach(fyo, draft, 'supplier-invoice.pdf', pdf, 'application/pdf');
  await attach(fyo, draft, 'receipt-photo.png', PNG, 'image/png');
  await fyo.close();
  await (await openWithBackup(dbPath)).close();
  const kept = path.join(dir, 'backups', 'sources');

  // The PDF's kept copy: one byte flipped, the same size. The PNG's: another size.
  const flipped = fs.readFileSync(path.join(kept, sha(pdf)));
  flipped[flipped.length - 10] ^= 0xff;
  fs.writeFileSync(path.join(kept, sha(pdf)), flipped);
  t.equal(
    fs.statSync(path.join(kept, sha(pdf))).size,
    pdf.length,
    'the damaged copy keeps its size'
  );
  fs.writeFileSync(path.join(kept, sha(PNG)), 'damaged');

  let opened = await openCompanyFyo(dbPath);
  try {
    const before = await closeCheck(opened);
    t.deepEqual(
      before.sourceFilesNotKept?.files.map((f: Any) => f.fileName),
      ['receipt-photo.png', 'supplier-invoice.pdf'],
      'until the next backup, a damaged kept copy is not kept: both named'
    );
    // A cancelled document's files: not listed (marked so directly).
    await opened.db.update('PurchaseInvoice', { name: draft, cancelled: true });
    const cancelled = await closeCheck(opened);
    t.deepEqual(
      [cancelled.sourceFilesNotKept, cancelled.missingSourceFiles],
      [undefined, undefined],
      "a cancelled document's files are not listed"
    );
    await opened.db.update('PurchaseInvoice', {
      name: draft,
      cancelled: false,
    });
  } finally {
    await opened.close();
  }

  opened = await openWithBackup(dbPath);
  try {
    t.deepEqual(
      [
        holds(path.join(kept, sha(pdf)), sha(pdf)),
        holds(path.join(kept, sha(PNG)), sha(PNG)),
      ],
      [true, true],
      'the next backup repaired both kept copies, the same-size one too'
    );
    t.equal(
      (await closeCheck(opened)).sourceFilesNotKept,
      undefined,
      'and the reminder clears'
    );
  } finally {
    await opened.close();
  }

  // So a loss after it is recovered.
  fs.renameSync(path.join(dir, 'sources'), path.join(scratch, 'repair-aside'));
  opened = await openCompanyFyo(dbPath);
  try {
    t.deepEqual(
      [
        holds(path.join(dir, 'sources', sha(pdf)), sha(pdf)),
        holds(path.join(dir, 'sources', sha(PNG)), sha(PNG)),
      ],
      [true, true],
      'sources/ lost: both put back from the repaired copies'
    );
  } finally {
    await opened.close();
  }
});
