/**
 * Issue 413: credit and debit notes whose total Frappe Books worked out
 * wrongly, in files that its released versions made (tests/fixtures/old-notes).
 * Every amount here is worked out by hand: goods of 100.00 come back, less the
 * discount, with the tax that the note has.
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import { DatabaseManager } from 'backend/database/manager';
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { registerPostingGate } from 'models/posting/gate';
import { noteTotal } from 'models/posting/noteTotal';
import 'models/posting/returnRepair';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { gunzipSync } from 'zlib';

const FILES = path.join(__dirname, '../../../tests/fixtures/old-notes');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-note-total-'));
const opened: Fyo[] = [];
let copies = 0;

type Row = Record<string, string | number | null>;

/** A copy of the file. */
function unpack(version: string) {
  const file = path.join(tmp, `${++copies}.books.db`);
  const packed = fs.readFileSync(path.join(FILES, `${version}.books.db.gz`));
  fs.writeFileSync(file, gunzipSync(packed));
  return file;
}

/** Changes the closed file, outside Pacioli. */
function change(file: string, ...statements: [string, ...unknown[]][]) {
  const db = new BetterSQLite3(file);
  try {
    for (const [sql, ...values] of statements)
      if (db.prepare(sql).run(...values).changes !== 1)
        throw new Error(`not one row: ${sql}`);
  } finally {
    db.close();
  }
}

/** Opens it as Pacioli does: migration, backup and repair. */
async function open(file: string) {
  const fyo = new Fyo({
    DatabaseDemux: class extends DatabaseManager {
      constructor() {
        super();
        this.backupInTests = true;
      }
    },
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await initializeInstance(file, false, '', fyo);
  opened.push(fyo);
  return fyo;
}

const schemaOf = (party: string) =>
  party.startsWith('supplier') ? 'PurchaseInvoice' : 'SalesInvoice';

async function noteOf(fyo: Fyo, party: string) {
  const all = (await fyo.db.getAllRaw(schemaOf(party), {
    fields: ['name', 'returnAgainst'],
    filters: { party },
  })) as { name: string; returnAgainst: string | null }[];
  const { name, returnAgainst } = all.find((row) => row.returnAgainst)!;
  const load = async (its: string) =>
    (await fyo.doc.getDoc(schemaOf(party), its)) as Invoice;
  return { note: await load(name), invoice: await load(returnAgainst!) };
}

/** What the note's rows give the party, and what they put on Rounded Off. */
async function rowsOf(fyo: Fyo, note: Invoice) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceType: note.schemaName, referenceName: note.name! },
  })) as Row[];
  const on = (account?: string) =>
    Number(
      rows
        .filter((row) => row.account === account)
        .reduce((sum, row) => sum + Number(row.debit) - Number(row.credit), 0)
        .toFixed(4)
    );
  return {
    party: on(note.account),
    rounded: on(
      fyo.singles.AccountingSettings!.roundOffAccount as string | undefined
    ),
  };
}

const partyOwes = async (fyo: Fyo, name: string) =>
  Number(
    (
      (await fyo.db.getAllRaw('Party', {
        fields: ['outstandingAmount'],
        filters: { name },
      })) as Row[]
    )[0].outstandingAmount
  );

const recordsOf = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['referenceName', 'before', 'after'],
    filters: { kind: 'NoteTotal' },
  })) as Row[];

test('v0.31: a note that is proven wrong gets its right total when the file is opened', async (t) => {
  const fyo = await open(unpack('v031'));
  const records = await recordsOf(fyo);
  // [party, the paper, right, on the party's account, left on the invoice]
  const mended: [string, number, number, number, number][] = [
    ['two taxes', 100, -118, -118, 354],
    ['three taxes', -101, -119, -119, 357],
    ['two taxes, 10 off', 90, -108, -108, 354],
    ['dollars', 100, -118, -9818.78, 29456.34],
    ['paid and refunded', 100, -118, -118, 0],
    ['paid the rest', 100, -118, -118, 0],
    ['supplier', 100, -118, 118, 354],
  ];
  for (const [party, paper, right, booked, left] of mended) {
    const { note, invoice } = await noteOf(fyo, party);
    t.equal(note.grandTotal!.float, right, `${party}: total ${right}`);
    t.deepEqual(
      await rowsOf(fyo, note),
      { party: booked, rounded: 0 },
      `${party}: ${booked} on the party's account, nothing on Rounded Off`
    );
    t.equal(invoice.outstandingAmount!.float, left, `${party}: open ${left}`);
    t.deepEqual(await noteTotal(note), { kind: 'right' }, `${party}: right`);
    const { before, after } = records.find(
      (row) => row.referenceName === note.name
    )!;
    const total = (json: unknown) =>
      Number((JSON.parse(String(json)) as Row).grandTotal);
    t.deepEqual(
      [total(before), total(after)],
      [paper, right],
      `${party}: the record has both totals`
    );
  }
  t.equal(records.length, mended.length, 'no other note is changed');

  // 100 went out on a note over 118, or 372 came in on an invoice over 472.
  for (const party of ['paid and refunded', 'paid the rest']) {
    const { note } = await noteOf(fyo, party);
    t.equal(note.outstandingAmount!.float, -18, `${party}: 18 is left`);
    t.equal(await partyOwes(fyo, party), -18, `${party}: still theirs`);
  }
  t.end();
});

test('v0.31: a paper that gave too much stays, and so does what is right or cancelled', async (t) => {
  const fyo = await open(unpack('v031'));
  // [party, the paper, on the party's account, what the function says]
  const kept: [string, number, number, number | null][] = [
    ['one tax, 10 off', -117.25, -117.25, -97.25],
    ['three taxes, 10 off', -111, -111, -109],
    ['supplier, 10 off', -117.25, 117.25, -97.25],
    ['one tax', -107.25, -107.25, null],
    ['cancelled', 100, 0, -118],
  ];
  for (const [party, paper, booked, right] of kept) {
    const { note } = await noteOf(fyo, party);
    t.equal(note.grandTotal!.float, paper, `${party}: total ${paper}`);
    t.equal((await rowsOf(fyo, note)).party, booked, `${party}: ${booked}`);
    const its = (await noteTotal(note))!;
    t.equal(
      its.kind === 'wrong' ? its.right.float : null,
      right,
      `${party}: ${right === null ? 'nothing wrong' : `${right} is right`}`
    );
    if (its.kind === 'wrong')
      t.equal(its.gaveTooMuch, party !== 'cancelled', `${party}: which way`);
  }
  t.end();
});

test('v0.31: two discounts of the same cent are not taken for none', async (t) => {
  const fyo = await open(unpack('v031-more'));
  // 5% of 100.00 off the line, 5.00 off the whole of 400.00. Note: 100 + 6.8875
  // - 5 - 5 = 96.8875; it says 106.8875, the total without any discount.
  const { note } = await noteOf(fyo, 'discounts of the same cent');
  t.equal(note.grandTotal!.float, -106.8875, 'the paper');
  const its = await noteTotal(note);
  t.deepEqual(
    its?.kind === 'wrong' && [its.right.float, its.gaveTooMuch],
    [-96.8875, true],
    'it gave 10.00 too much'
  );
  t.equal((await rowsOf(fyo, note)).party, -106.8875, 'and nothing is changed');
  const plain = await noteOf(fyo, 'none on the invoice');
  t.deepEqual(await noteTotal(plain.note), { kind: 'right' }, 'no discount');

  // The invoice was posted without its discounts: so was the note.
  const file = unpack('v031-more');
  change(file, [
    `UPDATE SalesInvoice SET grandTotal = '427.55', baseGrandTotal = '427.55' WHERE party = 'discounts of the same cent' AND returnAgainst IS NULL`,
  ]);
  const off = await noteOf(await open(file), 'discounts of the same cent');
  t.deepEqual(await noteTotal(off.note), { kind: 'right' }, 'they were off');
  t.end();
});

test('v0.31: a total changed by hand is not proven, and is left as it is', async (t) => {
  const file = unpack('v031');
  change(file, [
    'UPDATE SalesInvoice SET grandTotal = ?, baseGrandTotal = ? WHERE party = ? AND returnAgainst IS NOT NULL',
    '-90.00000000000',
    '-90.00000000000',
    'changed by hand',
  ]);
  const fyo = await open(file);
  const { note } = await noteOf(fyo, 'changed by hand');
  t.equal(note.grandTotal!.float, -90, 'its total stays');
  t.deepEqual(
    await rowsOf(fyo, note),
    { party: -90, rounded: -17.25 },
    'its rows go by it, the difference on Rounded Off, as before'
  );
  const its = await noteTotal(note);
  t.equal(its?.kind, 'unproven', 'neither formula gives it');
  t.equal(
    its?.kind === 'unproven' && its.right.float,
    -107.25,
    'its goods and tax'
  );
  t.end();
});

test('v0.37: both discounts cancel each other out in part; nothing is changed', async (t) => {
  const fyo = await open(unpack('v037'));
  t.deepEqual(await recordsOf(fyo), [], 'no total is changed');

  const plain = await noteOf(fyo, 'two taxes');
  t.equal(plain.note.grandTotal!.float, -118, 'two taxes: 118');
  t.deepEqual(await noteTotal(plain.note), { kind: 'right' }, 'and right');

  // Invoice: 400 - 10% = 360, 5% of it is 18, but only 5% of 40 = 2 came off.
  // Note: 100 + 6.525 - 10 - a quarter of the 2 = 96.025; it says 97.025.
  const both = await noteOf(fyo, 'two percentages');
  const its = await noteTotal(both.note);
  t.equal(both.note.grandTotal!.float, -97.025, 'the paper');
  t.deepEqual(
    its?.kind === 'discountsCancel' && [its.diff.float, its.invoiceShort.float],
    [1, 16],
    'the note gave back 1.00 too much, its invoice took 16.00 too little off'
  );

  // The invoice is right. Note: 100 + 7.105 - 2 - 5% of 98 = 100.205.
  const fixed = await noteOf(fyo, 'fixed and a percentage');
  const other = await noteTotal(fixed.note);
  t.equal(fixed.note.grandTotal!.float, -104.205, 'the paper');
  t.deepEqual(
    other?.kind === 'wrong' && [other.right.float, other.gaveTooMuch],
    [-100.205, true],
    'the note gave 4.00 too much, its invoice is right'
  );
  t.end();
});

test('a file that was opened before: nothing posted changes, and the register is right', async (t) => {
  const file = unpack('v031');
  const first = await open(file);
  const { note } = await noteOf(first, 'two taxes');
  // As an earlier Pacioli left it: the paper's total, and its rows by it.
  await first.close();
  change(
    file,
    [
      'UPDATE SalesInvoice SET grandTotal = ?, baseGrandTotal = ? WHERE name = ?',
      '100',
      '100',
      note.name,
    ],
    [
      'UPDATE AccountingLedgerEntry SET debit = ?, credit = ? WHERE referenceName = ? AND account = ?',
      '100',
      '0',
      note.name,
      note.account,
    ]
  );

  const fyo = await open(file);
  const again = (await noteOf(fyo, 'two taxes')).note;
  t.equal(again.grandTotal!.float, 100, 'its total stays');
  t.equal((await rowsOf(fyo, again)).party, 100, 'and so do its rows');
  const its = await noteTotal(again);
  t.equal(its?.kind === 'wrong' && its.right.float, -118, 'but it is known');

  const { rows } = (
    await invokeAgentTool(fyo, 'get_gst_register', {
      kind: 'sales',
      // The note's day goes by the time zone: 30 November in UTC.
      fromDate: '2025-11-01',
      toDate: '2025-12-31',
    })
  ).result as { rows: { invoice: string; invoiceValue: string }[] };
  const valueOf = (name?: string) =>
    rows.find((row) => row.invoice === name)?.invoiceValue;
  t.equal(valueOf(again.name), '-118.00', 'the register has its right value');
  t.equal(
    valueOf((await noteOf(fyo, 'one tax, 10 off')).note.name),
    '-117.25',
    'and the paper of one that gave too much'
  );

  // What was posted here never had these formulas (core-dev, C2).
  await fyo.db.insert('AgentApproval', {
    name: 'used-413',
    action: 'submit',
    status: 'Consumed',
    referenceType: 'SalesInvoice',
    referenceName: again.name,
    contentHash: 'x',
    snapshot: '{}',
    requestedBy: 'agent',
    requestReason: 'test',
    consumedAt: new Date('2025-12-02T00:00:00.000Z'),
    created: new Date('2025-12-02T00:00:00.000Z'),
    modified: new Date('2025-12-02T00:00:00.000Z'),
    createdBy: 'test',
    modifiedBy: 'test',
  });
  t.equal((await noteTotal(again))?.kind, 'unproven', 'never one posted here');
  t.end();
});

test('close', async () => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  fs.removeSync(tmp);
});
