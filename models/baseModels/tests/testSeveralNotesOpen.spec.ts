/**
 * A company file with a discounted invoice and two or more credit or debit
 * notes never finished opening: a posted note with a discount counted the
 * invoice's notes by loading them while it loaded itself, and they did the
 * same with it (Invoice.returnRounding). Two more ways led back to a note that
 * was still loading: whether an earlier one, which lost its line's discount,
 * gave back too much (returnLimit.overpaidBy), and which of two notes that
 * posted nothing came first (Invoice.returnsBefore).
 *
 * Files made by Frappe Books v0.31.0 and v0.37.0 and by Pacioli v0.4.18
 * (tests/fixtures/several-notes/generate.ts), and the same documents made by
 * today's models. A loop like that one never lets a timer run, so what stops
 * it here is a load that starts again inside itself, not a time.
 */
import { AsyncLocalStorage } from 'async_hooks';
import Database from 'better-sqlite3';
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs-extra';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import 'models/posting/returnRepair';
import { registerPostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import type tape from 'tape';
import {
  buildSeveralNotes,
  SEVERAL_NOTES_COMPANY,
} from 'tests/fixtures/several-notes/generate';
import type { SeveralNotes } from 'tests/fixtures/several-notes/generate';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { gunzipSync } from 'zlib';

const FILES = ['books-v0.31.0', 'books-v0.37.0', 'pacioli-v0.4.18'];
const FOLDER = path.join(__dirname, '../../../tests/fixtures/several-notes');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-several-notes-'));
const opened: Fyo[] = [];

/** What is loading now, how often each loaded, and what asked for all notes. */
const loading = new AsyncLocalStorage<string[]>();
const loads = new Map<string, number>();
let within: string[] = [];
/** What loaded again inside itself: a formula swallows the error. */
const again: string[] = [];
const { load, getSubmittedReturns } = Invoice.prototype;
Invoice.prototype.load = async function (this: Invoice) {
  const outer = loading.getStore() ?? [];
  const own = `${this.schemaName} ${this.name!}`;
  if (outer.includes(own)) {
    again.push([...outer, own].join(' > '));
    throw new Error(`loads itself again: ${[...outer, own].join(' > ')}`);
  }
  loads.set(own, (loads.get(own) ?? 0) + 1);
  return await loading.run([...outer, own], () => load.call(this));
};
Invoice.prototype.getSubmittedReturns = async function (this: Invoice, except) {
  const outer = loading.getStore();
  if (outer) within.push(outer.join(' > '));
  return await getSubmittedReturns.call(this, except);
};

/** An old file's notes are repaired as it opens, after a backup. */
class Demux extends DatabaseManager {
  constructor() {
    super();
    this.backupInTests = true;
  }
}

function newFyo() {
  const fyo = new Fyo({
    DatabaseDemux: Demux,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, allowAllPostingGateForTests);
  opened.push(fyo);
  return fyo;
}

async function openFile(dbPath: string) {
  const fyo = newFyo();
  await initializeInstance(dbPath, false, '', fyo);
  return fyo;
}

/** Each invoice with its notes, as the file has them. */
async function documentsOf(fyo: Fyo): Promise<SeveralNotes[]> {
  const out: SeveralNotes[] = [];
  for (const schemaName of ['SalesInvoice', 'PurchaseInvoice']) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'returnAgainst'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string; returnAgainst: string | null }[];
    for (const { name, returnAgainst } of rows)
      if (!returnAgainst)
        out.push({
          schemaName,
          name,
          what: '',
          notes: rows
            .filter((row) => row.returnAgainst === name)
            .map((row) => row.name),
        });
  }
  return out;
}

/** What is read off a posted document: its totals, and what it posts. */
async function figures(doc: Invoice) {
  const posting = await doc.getPosting();
  return JSON.stringify([
    doc.name,
    doc.netTotal!.store,
    doc.grandTotal!.store,
    doc.outstandingAmount!.store,
    doc.getTotalDiscount().store,
    (doc.taxes ?? []).map((tax) => tax.amount!.store),
    posting!.entries.map((row) => [
      row.account,
      row.debit!.store,
      row.credit!.store,
    ]),
  ]);
}

/**
 * Whether a document's taxable amounts are its own, which the VAT lists show:
 * without tax its total, and nothing where all of each line is taken off.
 * A last note from Frappe Books gave its own lines, not what an earlier one left:
 * there it is those to the cent, with tax as well (issue 133).
 */
async function besideItsTotal(doc: Invoice) {
  if (doc.discountPercent || doc.setDiscountAmount) return null;
  if (path.basename(doc.fyo.db.dbPath!).startsWith('books-')) {
    const its = (await doc.postedBases()).map((base) =>
      Number(base.abs().round(2))
    );
    const lines = doc.items!.map((item) =>
      Number(item.amount!.abs().sub(doc.getDiscountAmount(item).abs()).round(2))
    );
    checked.push(doc.name!);
    return String(its) === String(lines)
      ? null
      : `${doc.name!}: ${String(lines)}, but taxable ${String(its)}`;
  }
  const free = doc.items!.every((item) => item.itemDiscountPercent === 100);
  if (doc.taxes?.length && !free) return null;
  const taxable = (await doc.postedBases()).reduce((a, b) => a + b.float, 0);
  const own = free ? 0 : doc.grandTotal!.float;
  checked.push(doc.name!);
  return Math.abs(taxable - own) < 0.02
    ? null
    : `${doc.name!}: ${own}, but taxable ${taxable}`;
}
const checked: string[] = [];

/** Loads the documents in this order, none of them known before. */
async function loadAll(
  fyo: Fyo,
  { schemaName, name, notes }: SeveralNotes,
  order: 'invoice first' | 'last note first' | 'all at once'
) {
  const names = [name, ...notes];
  for (const each of names) fyo.doc.removeFromCache(schemaName, each);
  const get = async (each: string) =>
    (await fyo.doc.getDoc(schemaName, each)) as Invoice;
  let docs: Invoice[] = [];
  if (order === 'all at once') docs = await Promise.all(names.map(get));
  else {
    if (order === 'last note first') names.reverse();
    for (const each of names) docs.push(await get(each));
    if (order === 'last note first') docs.reverse();
  }
  const out: string[] = [];
  for (const doc of docs) out.push(await figures(doc));
  return out;
}

/** Every table's rows, but what an opening always writes. */
async function everyRow(fyo: Fyo) {
  const out: Record<string, string> = {};
  for (const table of [
    'SalesInvoice',
    'SalesInvoiceItem',
    'PurchaseInvoice',
    'PurchaseInvoiceItem',
    'TaxSummary',
    ModelNameEnum.AccountingLedgerEntry,
    ModelNameEnum.AuditRecord,
  ])
    out[table] = JSON.stringify(
      await fyo.db.getAllRaw(table, {
        fields: ['*'],
        orderBy: 'name',
        order: 'asc',
      })
    );
  return out;
}

/** The notes whose total the first opening put right (issue 413). */
function totalsMended(dbPath: string) {
  const db = new Database(dbPath, { readonly: true });
  const rows = db
    .prepare(`select referenceName from AuditRecord where kind = 'NoteTotal'`)
    .all() as { referenceName: string }[];
  db.close();
  return new Set(rows.map((row) => row.referenceName));
}

/** Each document's total in the file, whatever its sign there; read only. */
function totalsIn(dbPath: string) {
  const db = new Database(dbPath, { readonly: true });
  const rows = ['SalesInvoice', 'PurchaseInvoice'].flatMap(
    (table) =>
      db
        .prepare(`select name, grandTotal from ${table} order by name`)
        .all() as { name: string; grandTotal: string }[]
  );
  db.close();
  return rows.map((row) => ({
    name: row.name,
    total: Math.abs(Number(row.grandTotal)),
  }));
}

async function checkDocuments(t: tape.Test, fyo: Fyo) {
  const wrong: string[] = [];
  checked.length = 0;
  const all = await documentsOf(fyo);
  t.deepEqual(
    [2, 3, 4].filter((n) => !all.some((doc) => doc.notes.length === n)),
    [],
    'invoices with two, three and four notes'
  );
  for (const doc of all) {
    within = [];
    const first = await loadAll(fyo, doc, 'invoice first');
    t.deepEqual(
      await loadAll(fyo, doc, 'last note first'),
      first,
      `${doc.name}, ${doc.notes.length} notes: the same, the last one first`
    );
    t.deepEqual(
      await loadAll(fyo, doc, 'all at once'),
      first,
      `${doc.name}: the same, all at once`
    );
    t.deepEqual(within, [], `${doc.name}: no load loads all the notes`);
    for (const name of [doc.name, ...doc.notes]) {
      const found = await besideItsTotal(
        (await fyo.doc.getDoc(doc.schemaName, name)) as Invoice
      );
      if (found) wrong.push(found);
    }
  }
  t.deepEqual(wrong, [], 'taxable amounts are those of its own lines');
  t.ok(checked.length > 10, `taxable amounts looked at: ${checked.length}`);
  if (path.basename(fyo.db.dbPath!).startsWith('books-')) return;
  // Pacioli's last note takes the rest: 59.99 less 30.00.
  for (const { schemaName, name, notes } of all) {
    const get = async (each: string) =>
      (await fyo.doc.getDoc(schemaName, each)) as Invoice;
    const line = (await get(name)).items![0];
    if (line.itemDiscountPercent !== 10 || notes.length !== 2) continue;
    if ((await get(name)).setDiscountAmount) continue;
    const last = (await (await get(notes[1])).postedBases())[0];
    t.equal(last.round(2), '-29.99', `${notes[1]} takes the rest`);
  }
}

for (const file of FILES) {
  const dbPath = path.join(tmp, `${file}.books.db`);
  test(`${file}: the file opens, and each note loads`, async (t) => {
    fs.writeFileSync(
      dbPath,
      gunzipSync(fs.readFileSync(path.join(FOLDER, `${file}.db.gz`)))
    );
    const made = totalsIn(dbPath);
    loads.clear();
    const fyo = await openFile(dbPath);
    const most = Math.max(0, ...loads.values());
    // Twice: once by the repair of old postings, once by what reads it next.
    t.ok(most <= 2, `opened; no document was loaded more than twice: ${most}`);
    const now = totalsIn(dbPath);
    t.deepEqual(
      now.map(({ name }) => name),
      made.map(({ name }) => name),
      'the same documents'
    );
    // To the cent: Frappe Books stored fractions of one.
    const mended = totalsMended(dbPath);
    t.deepEqual(
      now.filter(
        ({ name, total }, i) =>
          !mended.has(name) && Math.abs(total - made[i].total) > 0.00501
      ),
      [],
      'each total is what the older program stored, or was put right'
    );
    t.equal(mended.size, file === 'books-v0.31.0' ? 16 : 0, 'and only those');
    await checkDocuments(t, fyo);
  });

  test(`${file}: the next opening changes nothing`, async (t) => {
    const before = await everyRow(opened[opened.length - 1]);
    await opened.pop()!.close();
    const fyo = await openFile(dbPath);
    const after = await everyRow(fyo);
    for (const table of Object.keys(before))
      t.equal(after[table], before[table], `${table} is as it was`);
  });
}

// Nine of ten came back in Frappe Books. What is left has the note's own rows,
// and its own lines alone would come to 134.91.
test('a last note posted here takes the rest, as its draft said', async (t) => {
  const dbPath = path.join(tmp, 'here.books.db');
  fs.writeFileSync(
    dbPath,
    gunzipSync(fs.readFileSync(path.join(FOLDER, 'books-v0.37.0.db.gz')))
  );
  const fyo = await openFile(dbPath);
  const sale = (await documentsOf(fyo)).find((doc) => doc.notes.length === 9)!;
  const get = async (name: string) =>
    (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name)) as Invoice;
  const bases = async (doc: Invoice) =>
    (await doc.postedBases()).map((base) => base.round(2));
  const note = (await (await get(sale.name)).getReturnDoc())!;
  note.returnReason = 'Goods returned (test)';
  await note.runFormulas();
  await note.sync();
  t.deepEqual(await bases(note), ['-3.06', '-134.95'], 'the draft');
  await note.submit();
  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, note.name!);
  const posted = await get(note.name!);
  t.ok(posted.submitted, `${note.name!} is posted`);
  t.deepEqual(await bases(posted), ['-3.06', '-134.95'], 'and once posted');
});

// No program is known that leaves a posted note without ledger rows: even one
// of nothing has its row of 0.00. So they are taken out of the file here.
test('notes of nothing, without ledger rows', async (t) => {
  const dbPath = path.join(tmp, 'books-no-rows.books.db');
  fs.writeFileSync(
    dbPath,
    gunzipSync(fs.readFileSync(path.join(FOLDER, 'books-v0.37.0.db.gz')))
  );
  const db = new Database(dbPath);
  const { changes } = db
    .prepare(
      `delete from AccountingLedgerEntry where referenceName in
       (select name from SalesInvoice
        where returnAgainst is not null and grandTotal + 0 = 0)`
    )
    .run();
  db.close();
  t.ok(changes >= 18, `rows of notes taken out: ${changes}`);
  await checkDocuments(t, await openFile(dbPath));
});

test('the same documents, made by today’s models', async (t) => {
  const fyo = newFyo();
  const dbPath = path.join(tmp, 'today.books.db');
  await setupInstance(dbPath, SEVERAL_NOTES_COMPANY, fyo);
  const made = await buildSeveralNotes(fyo);
  t.ok(made.length > 30, `made ${made.length}`);
  await checkDocuments(t, fyo);
  await opened.pop()!.close();
  await checkDocuments(t, await openFile(dbPath));
});

test('close', async (t) => {
  t.deepEqual(again, [], 'nothing loaded again inside itself');
  Object.assign(Invoice.prototype, { load, getSubmittedReturns });
  for (const fyo of opened) await fyo.close();
  fs.removeSync(tmp);
});
