/**
 * Spike 03 / WP1.2: repair of return postings when a pre-fix file is opened.
 *
 * The pre-fix file is tests/fixtures/legacy-returns/legacy-returns.books.db,
 * built by generate.ts with the models of 6624e829 (upstream v0.37.0 return
 * posting). The expected result is the same documents built again, in the
 * same order, by the current models (`buildLegacyReturns`).
 */
import { DatabaseManager } from 'backend/database/manager';
import { createHash } from 'crypto';
import fs from 'fs-extra';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import {
  planReturnRepair,
  planReturnRepairOnConnection,
} from 'models/posting/returnRepair';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { registerPostingGate } from 'models/posting/gate';
import { postingContentHash } from 'models/posting/postingContent';
import { stockValueTie } from 'models/inventory/stockReads';
import { ModelNameEnum } from 'models/types';
import { assertBooksSound } from 'tests/booksSound';
import os from 'os';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import {
  buildLegacyReturns,
  LEGACY_COMPANY,
} from 'tests/fixtures/legacy-returns/generate';
import {
  allowAllPostingGateForTests,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { Doc } from 'fyo/model/doc';
import repairReturnPostings, {
  registerReturnRepairPlanner,
} from '../repairReturnPostings';

const FIXTURE = path.join(
  __dirname,
  '../../../tests/fixtures/legacy-returns/legacy-returns.books.db'
);
const RETURNS = [
  'SINV-1002',
  'SINV-1004',
  'SINV-1006',
  'SINV-1008',
  'SINV-1010',
  'PINV-1002',
];

type Row = Record<string, unknown>;

// Every database this spec opens, closed again in cleanup: a test that
// throws before its own close would leave a knex pool open, and tape would
// never exit (lead r10 follow-up: a failing spec hung the matrix).
const opened = new Set<DatabaseManager>();
const connect = DatabaseManager.prototype._connect;
DatabaseManager.prototype._connect = function (
  this: DatabaseManager,
  ...args: Parameters<typeof connect>
) {
  opened.add(this);
  return connect.apply(this, args);
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-repair-'));
let copies = 0;

function copyFixture() {
  const dir = path.join(tmp, String(++copies));
  fs.ensureDirSync(dir);
  const dbPath = path.join(dir, 'legacy.books.db');
  fs.copyFileSync(FIXTURE, dbPath);
  return dbPath;
}

function demuxWith(options: {
  backup: boolean;
  capture?: (dm: DatabaseManager) => void;
}) {
  return class extends DatabaseManager {
    constructor() {
      super();
      this.backupInTests = options.backup;
      options.capture?.(this);
    }
  };
}

async function open(dbPath: string, backup = true) {
  const fyo = new Fyo({
    DatabaseDemux: demuxWith({ backup }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await initializeInstance(dbPath, false, '', fyo);
  return fyo;
}

async function buildFresh() {
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await setupInstance(':memory:', LEGACY_COMPANY, fyo);
  // The fixture's invoices were posted before #122 (tax on the lines before
  // an invoice discount): the fresh build posts them the same way, so the
  // comparison is about the returns' repair, not the tax base.
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const was = proto.taxBaseWay;
  proto.taxBaseWay = async function (this: Invoice) {
    return this.keepsStoredAmounts ? await was.call(this) : 'old';
  };
  try {
    await buildLegacyReturns(fyo);
  } finally {
    proto.taxBaseWay = was;
  }
  return fyo;
}

async function ledger(fyo: Fyo): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'name',
      'date',
      'party',
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'reverted',
      'reverts',
    ],
    orderBy: 'name',
    order: 'asc',
  })) as Row[];
}

/** A document's rows as sorted "account Dr x Cr y [reverted]" strings. */
function signature(fyo: Fyo, rows: Row[], referenceName: string) {
  return rows
    .filter((r) => r.referenceName === referenceName)
    .map(
      (r) =>
        `${String(r.account)} Dr ${fyo.pesa(r.debit as string).round(2)} ` +
        `Cr ${fyo.pesa(r.credit as string).round(2)}${
          r.reverted ? ' reverted' : ''
        }`
    )
    .sort();
}

async function outstandings(fyo: Fyo) {
  const result: Record<string, string> = {};
  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
    ModelNameEnum.Party,
  ]) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'outstandingAmount'],
    })) as Row[];
    for (const r of rows) {
      result[`${schemaName} ${String(r.name)}`] = fyo
        .pesa((r.outstandingAmount ?? 0) as string)
        .round(2);
    }
  }
  return result;
}

async function audit(fyo: Fyo): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: [
      'name',
      'run',
      'kind',
      'referenceType',
      'referenceName',
      'targetType',
      'targetName',
      'before',
      'after',
      'note',
      'backupPath',
    ],
    orderBy: 'name',
    order: 'asc',
  })) as Row[];
}

async function tableDump(fyo: Fyo) {
  const dump: Record<string, unknown> = {};
  dump.ledger = await ledger(fyo);
  dump.audit = await audit(fyo);
  dump.outstanding = await outstandings(fyo);
  dump.setting = await fyo.db.getSingleValues({
    fieldname: 'requirePostingApproval',
    parent: ModelNameEnum.AccountingSettings,
  });
  return JSON.stringify(dump);
}

function sha256(file: string) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** The fixture's ledger, read on a raw connection (no patches run). */
/**
 * `rows` on the columns of `reference`. Pacioli (Spike 04 / WP1.3): opening
 * a file adds the ledger's foreign-currency columns (`currency`,
 * `foreignDebit`, `foreignCredit`, null on legacy rows) before any patch
 * runs, so "unchanged" compares the columns the file had.
 */
function onColumnsOf(rows: Row[], reference: Row[]): Row[] {
  const columns = Object.keys(reference[0] ?? {});
  return rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]])));
}

/** The columns a legacy file did not have are null on its rows. */
function addedColumnsNull(rows: Row[], reference: Row[]): boolean {
  const columns = new Set(Object.keys(reference[0] ?? {}));
  return rows.every((row) =>
    Object.keys(row)
      .filter((c) => !columns.has(c))
      .every((c) => row[c] === null)
  );
}

async function legacyLedger(): Promise<Row[]> {
  return await rawLedger(FIXTURE);
}

async function rawLedger(dbPath: string): Promise<Row[]> {
  const dm = new DatabaseManager();
  await dm._connect(dbPath);
  const rows = (await dm.db!.knex!('AccountingLedgerEntry')
    .select()
    .orderBy('name')) as Row[];
  await dm.db!.close();
  return rows;
}

let repaired: Fyo;
let fresh: Fyo;
let repairedPath: string;

test('repair: a pre-fix file opens with its returns posted as the fixed code posts them', async (t) => {
  const before = await legacyLedger();
  t.ok(
    before.some((r) => Number(r.credit) < 0 || Number(r.debit) < 0),
    'the fixture holds negative return amounts'
  );

  repairedPath = copyFixture();
  repaired = await open(repairedPath);
  fresh = await buildFresh();

  const rows = await ledger(repaired);
  const freshRows = await ledger(fresh);
  const names = new Set(freshRows.map((r) => r.referenceName as string));
  t.equal(
    new Set(rows.map((r) => r.referenceName as string)).size,
    names.size,
    'same documents in the ledger'
  );

  for (const name of names) {
    t.deepEqual(
      signature(repaired, rows, name),
      signature(fresh, freshRows, name),
      `${name}: ledger equals what the fixed code posts`
    );
  }

  t.notOk(
    rows.some(
      (r) =>
        repaired.pesa(r.debit as string).isNegative() ||
        repaired.pesa(r.credit as string).isNegative()
    ),
    'no negative amount left in the ledger'
  );

  const roundOff = rows.filter(
    (r) => r.referenceName === 'SINV-1008' && r.account === 'Round Off'
  );
  t.equal(
    roundOff.length,
    0,
    'SINV-1008 (discounted) no longer posts to Round Off'
  );
});

test('repair: the books balance and outstanding amounts match the fixed code', async (t) => {
  // #54: every row, no `reverted` filter, on purpose: the company's Dr = Cr
  // holds with or without reversals (the per-return and per-party sums below
  // read live rows).
  const rows = await ledger(repaired);
  let debit = repaired.pesa(0);
  let credit = repaired.pesa(0);
  for (const r of rows) {
    debit = debit.add(r.debit as string);
    credit = credit.add(r.credit as string);
  }
  t.ok(
    debit.eq(credit),
    `company debits ${debit.round(2)} = credits ${credit.round(2)}`
  );

  for (const name of RETURNS) {
    const own = rows.filter((r) => r.referenceName === name && !r.reverted);
    const d = own.reduce((a, r) => a.add(r.debit as string), repaired.pesa(0));
    const c = own.reduce((a, r) => a.add(r.credit as string), repaired.pesa(0));
    t.ok(d.eq(c), `${name} balances (${d.round(2)})`);
  }

  t.deepEqual(
    await outstandings(repaired),
    await outstandings(fresh),
    'every invoice, return and party outstanding equals the fixed code'
  );

  // Each party's outstanding equals its receivable/payable ledger balance.
  for (const party of [
    'Acme',
    'Beta',
    'Gamma',
    'Delta',
    'Epsilon',
    'Zeta',
    'Eta',
  ]) {
    const own = rows.filter((r) => r.party === party && !r.reverted);
    const net = own
      .filter((r) => r.account === 'Debtors' || r.account === 'Creditors')
      .reduce(
        (a, r) =>
          r.account === 'Debtors'
            ? a.add(r.debit as string).sub(r.credit as string)
            : a.sub(r.credit as string).add(r.debit as string),
        repaired.pesa(0)
      );
    const stored = (await repaired.getValue(
      ModelNameEnum.Party,
      party,
      'outstandingAmount'
    )) as ReturnType<Fyo['pesa']>;
    const expected = party === 'Delta' ? net.neg() : net;
    t.equal(
      stored.round(2),
      expected.round(2),
      `${party}: outstanding = ledger balance`
    );
  }
});

test('repair: backup, audit record, approval setting', async (t) => {
  const backups = fs
    .readdirSync(path.join(path.dirname(repairedPath), 'backups'))
    .sort();
  t.equal(backups.length, 2, `two backups (${backups.join(', ')})`);
  const kept = backups.find((b) => b.includes('_before-return-repair_'));
  t.ok(kept, `the repair kept its own copy (${String(kept)})`);
  const backupPath = path.join(
    path.dirname(repairedPath),
    'backups',
    kept ?? ''
  );
  t.deepEqual(
    await rawLedger(backupPath),
    await legacyLedger(),
    'the kept backup holds the ledger as it was'
  );

  const before = new Map(
    (await legacyLedger()).map((r) => [r.name as string, r])
  );
  const after = new Map(
    (await ledger(repaired)).map((r) => [r.name as string, r])
  );
  const records = await audit(repaired);
  const byTarget = new Map(
    records
      .filter((r) => r.targetType === ModelNameEnum.AccountingLedgerEntry)
      .map((r) => [r.targetName as string, r])
  );

  const changed: string[] = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(name);
    const a = after.get(name);
    const same =
      !!a &&
      !!b &&
      repaired.pesa(a.debit as string).eq(b.debit as string) &&
      repaired.pesa(a.credit as string).eq(b.credit as string) &&
      a.account === b.account;
    if (!same) {
      changed.push(name);
    }
  }
  t.ok(changed.length > 0, `${changed.length} ledger rows changed`);
  t.deepEqual(
    [...byTarget.keys()].sort(),
    changed.sort(),
    'the audit record lists exactly the changed ledger rows'
  );

  for (const name of changed) {
    const record = byTarget.get(name)!;
    const b = before.get(name);
    const a = after.get(name);
    const recordedBefore = record.before
      ? (JSON.parse(record.before as string) as Row)
      : null;
    const recordedAfter = record.after
      ? (JSON.parse(record.after as string) as Row)
      : null;
    t.equal(
      recordedBefore
        ? `${String(recordedBefore.debit)}|${String(recordedBefore.credit)}`
        : null,
      b ? `${String(b.debit)}|${String(b.credit)}` : null,
      `${name} (${String(record.kind)}): before as stored`
    );
    t.ok(
      recordedAfter
        ? repaired.pesa(recordedAfter.debit as string).eq(a!.debit as string) &&
            repaired
              .pesa(recordedAfter.credit as string)
              .eq(a!.credit as string)
        : !a,
      `${name}: after as now stored`
    );
    t.equal(record.backupPath, backupPath, `${name}: names the backup`);
  }

  const outstandingRecords = records.filter(
    (r) => r.kind === 'OutstandingChanged'
  );
  t.ok(
    outstandingRecords.some((r) => r.referenceName === 'SINV-1001'),
    'outstanding changes are recorded (SINV-1001 220 → 0)'
  );

  const setting = records.find((r) => r.kind === 'SettingChanged');
  t.ok(setting, 'the approval setting is noted');
  t.match(
    String(setting?.note),
    /turned it on|default, on/,
    String(setting?.note)
  );
  const value = await repaired.getValue(
    ModelNameEnum.AccountingSettings,
    'requirePostingApproval'
  );
  t.equal(!!value, true, 'posting approval is on');

  t.equal(
    records.filter((r) => r.kind === 'RunCompleted').length,
    1,
    'one run'
  );
  t.ok(
    records.every(
      (r) => r.referenceName !== 'SINV-1011' || r.kind === 'RunCompleted'
    ),
    'the control invoice is not touched'
  );
});

test('repair: a second open changes nothing', async (t) => {
  const first = await tableDump(repaired);
  await repaired.close();

  // The open's own backup is named by day: a later open the same day writes
  // the repaired file over it. Do that here whether or not this open would.
  const backupDir = path.join(path.dirname(repairedPath), 'backups');
  const daily = fs
    .readdirSync(backupDir)
    .filter((b) => !b.includes('_before-return-repair_'));
  t.equal(daily.length, 1, `the open's backup (${daily[0]})`);
  fs.copyFileSync(repairedPath, path.join(backupDir, daily[0]));

  repaired = await open(repairedPath);
  t.equal(
    await tableDump(repaired),
    first,
    'ledger, audit, outstanding and setting unchanged'
  );

  const recorded = new Set(
    (await audit(repaired)).map((r) => r.backupPath as string | null)
  );
  t.equal(recorded.size, 1, 'every audit record names the same backup');
  const [recordedPath] = [...recorded];
  t.ok(
    recordedPath && fs.existsSync(recordedPath),
    `the named backup exists (${String(recordedPath)})`
  );
  t.deepEqual(
    await rawLedger(recordedPath!),
    await legacyLedger(),
    'after a second open the same day, the named backup still holds the ' +
      'ledger as it was before the repair'
  );

  const plan = await planReturnRepair(repaired);
  t.equal(
    plan.ledger.length + plan.outstanding.length,
    0,
    'nothing left to repair'
  );
  // Pacioli (#54): the repaired books, and the fresh company's, are sound
  // (the legacy fixture before the repair is unsound by design).
  await assertBooksSound(repaired, 'testRepairReturnPostings.spec.ts');
  await assertBooksSound(fresh, 'testRepairReturnPostings.spec.ts');
  await repaired.close();
  await fresh.close();
});

test('repair: refuses to open without the backup, and changes nothing', async (t) => {
  const dbPath = copyFixture();
  const hash = sha256(dbPath);
  let dm: DatabaseManager | undefined;
  const fyo = new Fyo({
    DatabaseDemux: demuxWith({ backup: false, capture: (d) => (dm = d) }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });

  let error: unknown;
  try {
    await initializeInstance(dbPath, false, '', fyo);
  } catch (e) {
    error = e;
  }
  t.ok(error instanceof Error, 'the open fails');
  t.match(
    String((error as Error)?.message),
    /backup .* was not made/,
    String((error as Error)?.message)
  );

  const rows = (await dm!.db!.knex!('AccountingLedgerEntry').select()) as Row[];
  t.deepEqual(
    rows.map((r) => `${String(r.name)} ${String(r.debit)} ${String(r.credit)}`),
    (await legacyLedger()).map(
      (r) => `${String(r.name)} ${String(r.debit)} ${String(r.credit)}`
    ),
    'ledger unchanged'
  );
  const run = (await dm!.db!.knex!('PatchRun').where({
    name: 'repairReturnPostings',
  })) as Row[];
  t.equal(run.length, 0, 'not recorded as run: the next open tries again');
  await dm!.db!.close();
  t.notEqual(sha256(dbPath), '', `file readable (was ${hash.slice(0, 8)})`);
});

test('repair: a failed check rolls everything back and refuses to open', async (t) => {
  const dbPath = copyFixture();
  // An unrelated, unbalanced row: the company no longer balances, so the
  // repair's final check fails.
  const raw = new DatabaseManager();
  await raw._connect(dbPath);
  await raw.db!.knex!('AccountingLedgerEntry').insert({
    name: '000000999',
    date: '2026-06-15T00:00:00.000Z',
    party: 'Eta',
    account: 'Cash',
    debit: '1.00000000000',
    credit: '0.00000000000',
    referenceType: 'SalesInvoice',
    referenceName: 'SINV-1011',
    reverted: 0,
    createdBy: 'test',
    modifiedBy: 'test',
    created: '2026-06-15T00:00:00.000Z',
    modified: '2026-06-15T00:00:00.000Z',
  });
  const ledgerBefore = (await raw.db!.knex!('AccountingLedgerEntry')
    .select()
    .orderBy('name')) as Row[];
  const invoicesBefore = (await raw.db!.knex!('SalesInvoice')
    .select('name', 'outstandingAmount')
    .orderBy('name')) as Row[];
  await raw.db!.close();

  let dm: DatabaseManager | undefined;
  const fyo = new Fyo({
    DatabaseDemux: demuxWith({ backup: true, capture: (d) => (dm = d) }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  let error: unknown;
  try {
    await initializeInstance(dbPath, false, '', fyo);
  } catch (e) {
    error = e;
  }
  const message = String((error as Error)?.message);
  t.ok(error instanceof Error, 'the open fails');
  t.match(message, /total debits .* do not equal/, message);
  t.match(message, /rolled back/, 'says it was rolled back');
  t.match(message, /backup is at/, 'names the backup');

  const knex = dm!.db!.knex!;
  const ledgerAfter = (await knex('AccountingLedgerEntry')
    .select()
    .orderBy('name')) as Row[];
  t.deepEqual(
    onColumnsOf(ledgerAfter, ledgerBefore),
    ledgerBefore,
    'ledger unchanged'
  );
  t.ok(
    addedColumnsNull(ledgerAfter, ledgerBefore),
    'columns added on open are null'
  );
  t.deepEqual(
    (await knex('SalesInvoice')
      .select('name', 'outstandingAmount')
      .orderBy('name')) as Row[],
    invoicesBefore,
    'outstanding amounts unchanged'
  );
  t.equal(
    ((await knex('AuditRecord').select()) as Row[]).length,
    0,
    'no audit record'
  );
  t.equal(
    ((await knex('PatchRun').where({ name: 'repairReturnPostings' })) as Row[])
      .length,
    0,
    'not recorded as run'
  );
  await dm!.db!.close();
});

test('repair: a process without the models (Electron main) refuses the file', async (t) => {
  const dbPath = copyFixture();
  let dm: DatabaseManager | undefined;
  const fyo = new Fyo({
    DatabaseDemux: demuxWith({ backup: true, capture: (d) => (dm = d) }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerReturnRepairPlanner(null);
  let error: unknown;
  try {
    await initializeInstance(dbPath, false, '', fyo);
  } catch (e) {
    error = e;
  } finally {
    registerReturnRepairPlanner(planReturnRepairOnConnection);
  }
  const message = String((error as Error)?.message);
  t.match(message, /Open the file once with the Pacioli server/, message);
  const legacy = await legacyLedger();
  const after = (await dm!.db!.knex!('AccountingLedgerEntry')
    .select()
    .orderBy('name')) as Row[];
  t.deepEqual(onColumnsOf(after, legacy), legacy, 'ledger unchanged');
  t.ok(addedColumnsNull(after, legacy), 'columns added on open are null');
  await dm!.db!.close();
});

test('repair: a new company runs the patch and changes nothing', async (t) => {
  const fyo = await buildFresh();
  t.equal((await audit(fyo)).length, 0, 'no audit record');
  const plan = await planReturnRepair(fyo);
  t.equal(plan.ledger.length + plan.outstanding.length, 0, 'nothing to repair');
  await fyo.close();
});

test('repair: execute() on an already repaired connection is a no-op', async (t) => {
  const dbPath = copyFixture();
  let dm: DatabaseManager | undefined;
  const fyo = new Fyo({
    DatabaseDemux: demuxWith({ backup: true, capture: (d) => (dm = d) }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  await initializeInstance(dbPath, false, '', fyo);
  const first = await tableDump(fyo);
  await repairReturnPostings.execute(dm!);
  t.equal(await tableDump(fyo), first, 'unchanged');
  await fyo.close();
});

test('repair: returned shipments and receipts (stock) are repaired too', async (t) => {
  let dm: DatabaseManager | undefined;
  const fyo = new Fyo({
    DatabaseDemux: demuxWith({ backup: false, capture: (d) => (dm = d) }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: 'Store' }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Pen',
      rate: fyo.pesa(50),
      unit: 'Unit',
      for: 'Both',
      trackItem: true,
    })
    .sync();

  const transfer = async (
    schemaName: string,
    quantity: number,
    day: string
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: 'Acme',
      date: parseCalendarDate(day),
      items: [{ item: 'Pen', location: 'Store', quantity, rate: fyo.pesa(50) }],
    }) as Doc & { getReturnDoc(): Promise<Doc> };
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const returnOf = async (
    doc: Doc & { getReturnDoc(): Promise<Doc> },
    day: string
  ) => {
    const ret = withReturnReason(await doc.getReturnDoc());
    ret.date = parseCalendarDate(day);
    await ret.sync();
    await ret.submit();
    return ret;
  };

  // core2 r10 item 1 refuses a purchase return of more than its receipt's
  // lot has left; a posted one can still be over it, and repair and reads
  // must not re-run the rule. The receipt's 4 are returned while its lot
  // has them all; another receipt (06-17) lets a shipment of 2 be
  // back-dated to 06-16, which takes them from the receipt's lot (FIFO),
  // so at 06-18 the lot has 2 and the posted return took 4. (The customer
  // return is dated 06-19: since r12 it puts its units back into the
  // receipt's lot, which would otherwise refill it before 06-18.)
  const prec = await transfer(ModelNameEnum.PurchaseReceipt, 4, '2026-06-15');
  const precReturn = await returnOf(prec, '2026-06-18');
  await transfer(ModelNameEnum.PurchaseReceipt, 2, '2026-06-17');
  const shpm = await transfer(ModelNameEnum.Shipment, 2, '2026-06-16');
  const shpmReturn = await returnOf(shpm, '2026-06-19');
  const returns = [shpmReturn.name!, precReturn.name!];

  let over = '';
  try {
    const draft = withReturnReason(await prec.getReturnDoc());
    draft.date = parseCalendarDate('2026-06-17');
    await (draft.items as Doc[])[0].set('quantity', -3);
    await draft.sync();
  } catch (e) {
    over = String((e as Error).message);
  }
  t.ok(
    over.includes(`${prec.name!} has 2 of Pen left to return (3 returned)`),
    `the lot has 2 before the posted return of 4: ${over}`
  );

  const knex = dm!.db!.knex!;
  // As the code before the rule stored it: no lot on the return's entry.
  await knex('StockLedgerEntry')
    .where({ referenceName: precReturn.name! })
    .update({ lot: null });
  const readPosted = async () => {
    const doc = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseReceipt,
      precReturn.name!,
      { skipDocumentCache: true }
    )) as Doc & { getPostingAmount(): Promise<{ float: number }> };
    return [postingContentHash(doc), (await doc.getPostingAmount()).float];
  };
  const postedBefore = await readPosted();
  t.equal(postedBefore[1], 200, 'the posted return reads its stored 200');
  const fixed = (await knex('AccountingLedgerEntry')
    .whereIn('referenceName', returns)
    .orderBy('name')) as Row[];
  t.equal(fixed.length, 4, 'two rows per return');

  // The pre-fix posting (6624e829, StockTransfer.getPosting): the same rows
  // with the negative amount, i.e. each amount negated in place.
  for (const row of fixed) {
    await knex('AccountingLedgerEntry')
      .where({ name: row.name })
      .update({
        debit: fyo.pesa(row.debit as string).neg().store,
        credit: fyo.pesa(row.credit as string).neg().store,
      });
  }

  // :memory: has no backup; stand in with a copy of a file.
  dm!.backupPath = copyFixture();
  dm!.openedAt = new Date().toISOString();
  await repairReturnPostings.execute(dm!);

  const after = (await knex('AccountingLedgerEntry')
    .whereIn('referenceName', returns)
    .orderBy('name')) as Row[];
  t.deepEqual(
    after.map((r) => [
      r.name,
      r.account,
      fyo.pesa(r.debit as string).round(2),
      fyo.pesa(r.credit as string).round(2),
    ]),
    fixed.map((r) => [
      r.name,
      r.account,
      fyo.pesa(r.debit as string).round(2),
      fyo.pesa(r.credit as string).round(2),
    ]),
    'stock returns are back to the fixed posting'
  );
  const records = (await knex('AuditRecord').where({
    kind: 'LedgerEntryChanged',
  })) as Row[];
  t.equal(records.length, 4, 'four changed rows recorded');
  t.deepEqual(
    await readPosted(),
    postedBefore,
    'after the repair the return over its lot still reads, unchanged'
  );
  const tie = await stockValueTie(fyo, '2026-06-30');
  t.deepEqual(
    [tie.ties, tie.stockValue.float],
    [true, 100],
    'the ledger replays past it (2 left at 50) and the tie holds'
  );
  await fyo.close();
});

test('repair: a repaired note that still posts to Round Off is recorded', async (t) => {
  // A legacy note whose stored grand total the current formulas would not
  // give (as with finding 6): the repair posts it as stored, and the
  // difference goes to Round Off. The audit says so.
  let dm: DatabaseManager | undefined;
  const fyo = new Fyo({
    DatabaseDemux: demuxWith({ backup: false, capture: (d) => (dm = d) }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await setupInstance(':memory:', getTestSetupWizardOptions(), fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Pen',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  const si = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Acme',
    account: 'Debtors',
    date: parseCalendarDate('2026-06-15'),
    items: [{ item: 'Pen', rate: fyo.pesa(100), quantity: 2 }],
  }) as Doc & { getReturnDoc(): Promise<Doc> };
  await si.sync();
  await si.submit();
  const note = withReturnReason(await si.getReturnDoc());
  note.date = parseCalendarDate('2026-06-16');
  await note.sync();
  await note.submit();

  const knex = dm!.db!.knex!;
  const roundOff = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'roundOffAccount'
  )) as string;
  // Stored grand total off by 4 (−196 instead of −200), and the ledger as
  // the pre-fix code posted it: amounts negated in place, Debtors at −196.
  await knex('SalesInvoice')
    .where({ name: note.name })
    .update({
      grandTotal: fyo.pesa(-196).store,
      baseGrandTotal: fyo.pesa(-196).store,
    });
  const rows = (await knex('AccountingLedgerEntry').where({
    referenceName: note.name,
  })) as Row[];
  for (const row of rows) {
    const isDebtors = row.account === 'Debtors';
    await knex('AccountingLedgerEntry')
      .where({ name: row.name })
      .update({
        debit: fyo.pesa(row.debit as string).neg().store,
        credit: isDebtors
          ? fyo.pesa(-196).store
          : fyo.pesa(row.credit as string).neg().store,
      });
  }
  await knex('AccountingLedgerEntry').insert({
    ...rows[0],
    name: 'LEGACY-ROUNDOFF',
    account: roundOff,
    debit: fyo.pesa(-4).store,
    credit: fyo.pesa(0).store,
  });

  dm!.backupPath = copyFixture();
  dm!.openedAt = new Date().toISOString();
  await repairReturnPostings.execute(dm!);

  const residue = (await knex('AuditRecord').where({
    kind: 'RepairedWithResidue',
  })) as Row[];
  t.deepEqual(
    residue.map((r) => r.referenceName),
    [note.name],
    'the note is recorded as repaired with a residue'
  );
  t.match(String(residue[0]?.note), /4\.00 on /, String(residue[0]?.note));
  const [run] = (await knex('AuditRecord').where({
    kind: 'RunCompleted',
  })) as Row[];
  t.deepEqual(
    (JSON.parse(run.note as string) as { repairedWithResidue: string[] })
      .repairedWithResidue,
    [`SalesInvoice ${note.name!}`],
    'and listed on the run'
  );
  const negative = (await knex('AccountingLedgerEntry')
    .where({ referenceName: note.name })
    .andWhere((q) =>
      q
        .whereRaw('CAST(debit AS REAL) < 0')
        .orWhereRaw('CAST(credit AS REAL) < 0')
    )) as Row[];
  t.equal(negative.length, 0, 'no negative rows left');
  await fyo.close();
});

// Spike 06 WP10: the repair rebuilds an invoice's outstanding from what
// settled it. A journal entry line against the invoice is counted, like a
// payment, so its settlement is not lost.
test('repair: a journal entry that settles the returned invoice is kept', async (t) => {
  const dbPath = copyFixture();
  let dm: DatabaseManager | undefined;
  const first = new Fyo({
    DatabaseDemux: demuxWith({ backup: false, capture: (d) => (dm = d) }),
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  try {
    await initializeInstance(dbPath, false, '', first);
  } catch {
    // Refused (no backup) after migrate: the new columns exist, nothing
    // is repaired yet.
  }

  // As if JV-9001 (Dr 131 Beta 200 on account, Cr 131 Beta 200 against
  // SINV-1003) had been submitted: its ledger rows and SINV-1003 550 → 350.
  const knex = dm!.db!.knex!;
  const meta = {
    createdBy: 'Admin',
    modifiedBy: 'Admin',
    created: '2026-11-26T00:00:00.000Z',
    modified: '2026-11-26T00:00:00.000Z',
  };
  await knex('JournalEntry').insert({
    name: 'JV-9001',
    numberSeries: 'JV-',
    entryType: 'Journal Entry',
    date: '2026-06-20',
    submitted: 1,
    cancelled: 0,
    ...meta,
  });
  const line = (idx: number, debit: number, credit: number, ref: boolean) => ({
    name: `jv9001-${idx}`,
    parent: 'JV-9001',
    parentSchemaName: 'JournalEntry',
    parentFieldname: 'accounts',
    idx,
    account: 'Debtors',
    party: 'Beta',
    debit,
    credit,
    referenceType: ref ? 'SalesInvoice' : null,
    referenceName: ref ? 'SINV-1003' : null,
  });
  await knex('JournalEntryAccount').insert([
    line(0, 200, 0, false),
    line(1, 0, 200, true),
  ]);
  const [{ last }] = (await knex('AccountingLedgerEntry').max({
    last: 'name',
  })) as { last: string }[];
  const next = (n: number) => String(Number(last) + n).padStart(9, '0');
  const ledgerRow = (n: number, debit: number, credit: number) => ({
    name: next(n),
    date: '2026-06-20T00:00:00.000Z',
    party: 'Beta',
    account: 'Debtors',
    debit,
    credit,
    referenceType: 'JournalEntry',
    referenceName: 'JV-9001',
    reverted: 0,
    ...meta,
  });
  await knex('AccountingLedgerEntry').insert([
    ledgerRow(1, 200, 0),
    ledgerRow(2, 0, 200),
  ]);
  await knex('SalesInvoice')
    .where({ name: 'SINV-1003' })
    .update({ outstandingAmount: 350 });
  await dm!.db!.close();

  const fyo = await open(dbPath);
  const result = await outstandings(fyo);
  t.equal(
    result['SalesInvoice SINV-1003'],
    '240.00',
    'SINV-1003: 550 − 200 settled by the entry − 110 returned'
  );
  t.equal(result['SalesInvoice SINV-1004'], '0.00', 'the return is applied');

  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { party: 'Beta', reverted: false },
  })) as Row[];
  const net = rows.reduce(
    (a, r) =>
      r.account === 'Debtors' || r.account === 'Creditors'
        ? a.add(r.debit as string).sub(r.credit as string)
        : a,
    fyo.pesa(0)
  );
  t.equal(
    result['Party Beta'],
    net.round(2),
    `Beta: outstanding = ledger balance (${net.round(2)})`
  );
  await fyo.close();
});

test('cleanup', async () => {
  for (const dm of opened) {
    await dm.db?.knex?.destroy();
  }
  fs.removeSync(tmp);
});
