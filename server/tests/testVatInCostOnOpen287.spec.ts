/**
 * Issue 287 (task wo1): an older Pacioli drops `PurchaseInvoice.vatPostedTo`
 * when it opens a file. Opened again, each bill whose VAT is in its cost is
 * marked so from its ledger; one posted to 133 isn't. A debit note then takes
 * the VAT off where its bill put it. A second open writes nothing.
 *
 * By hand: a service at 1,000,000 with 10% VAT. In the cost: 6422 1,100,000.
 * As before: 6422 1,000,000 and 1331 100,000.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { setMicroTaxGroup } from 'agent-tools/micro';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { restoreVatInCost } from 'models/baseModels/Invoice/vatInCost';
import { ModelNameEnum } from 'models/types';
import { MICRO_GROUPS } from 'regional/vnMicro';
import { openCompanyFyo, resolveSetupWizardOptions } from 'server/core';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const PI = ModelNameEnum.PurchaseInvoice;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-vat-cost-'));
const dbPath = path.join(tmpDir, 'vat.books.db');
const names: Record<string, string> = {};

const raw = <T>(run: (db: Database.Database) => T): T => {
  const db = new Database(dbPath);
  try {
    return run(db);
  } finally {
    db.close();
  }
};
const marks = () =>
  raw((db) =>
    Object.fromEntries(
      (
        db.prepare(`select name, vatPostedTo as v from ${PI}`).all() as {
          name: string;
          v: string | null;
        }[]
      ).map((r) => [
        Object.keys(names).find((k) => names[k] === r.name) ?? r.name,
        r.v,
      ])
    )
  );
const ledger = () =>
  raw((db) =>
    db.prepare('select * from AccountingLedgerEntry order by name').all()
  );
const accountOf = async (fyo: Fyo, accountNumber: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber },
    })) as { name: string }[]
  )[0].name;
const bill = async (
  fyo: Fyo,
  date: string,
  tax: string | null = 'VAT-10-IN',
  submit = true
) => {
  const d = fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    date: parseCalendarDate(date),
    account: await accountOf(fyo, '331'),
  });
  await d.append('items', {
    item: 'Dịch vụ',
    quantity: 1,
    rate: fyo.pesa(1000000),
    account: await accountOf(fyo, '6422'),
    tax,
  });
  await d.sync();
  if (submit) await d.submit();
  return d.name!;
};
const posted = async (fyo: Fyo, name: string) => {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceType: PI, referenceName: name },
  })) as Record<string, string>[];
  const out: Record<string, number> = {};
  for (const r of rows)
    out[r.account.split(' ')[0]] = Number(r.debit) - Number(r.credit);
  return out;
};

test('a file whose bills lost the mark in an older build', async (t) => {
  const fyo = getTestFyo();
  await setupInstance(
    dbPath,
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Mẫu',
      bankName: 'Ngân hàng Mẫu',
      currency: 'VND',
      fiscalYearStart: '2026-07-01',
      fiscalYearEnd: '2027-06-30',
      organizationType: 'micro',
    } as never),
    fyo
  );
  for (const [n, effectiveFrom] of [
    [3, '2026-07-01'],
    [2, '2026-08-01'],
  ] as const)
    await setMicroTaxGroup(fyo, {
      vat: MICRO_GROUPS[n - 1].vat,
      cit: MICRO_GROUPS[n - 1].cit,
      effectiveFrom,
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'test',
    } as never);
  await fyo.doc.getNewDoc('Party', { name: 'NCC', role: 'Supplier' }).sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ',
      for: 'Both',
      itemType: 'Service',
      rate: fyo.pesa(1),
      incomeAccount: await accountOf(fyo, '5113'),
      expenseAccount: await accountOf(fyo, '6422'),
    })
    .sync();
  names.before = await bill(fyo, '2026-07-10');
  names.cost = await bill(fyo, '2026-08-10');
  names.gone = await bill(fyo, '2026-08-11');
  await (await fyo.doc.getDoc(PI, names.gone)).cancel();
  names.noVat = await bill(fyo, '2026-08-12', null);
  names.draft = await bill(fyo, '2026-08-13', 'VAT-10-IN', false);
  await fyo.close();
  t.deepEqual(marks(), {
    before: null,
    cost: 'Cost',
    gone: 'Cost',
    noVat: 'Cost',
    draft: null,
  });
  raw((db) => db.exec(`alter table ${PI} drop column vatPostedTo`));
});

test('opened again: marked from the ledger, and nothing else', async (t) => {
  const before = ledger();
  await (await openCompanyFyo(dbPath)).close();
  t.deepEqual(
    marks(),
    { before: null, cost: 'Cost', gone: 'Cost', noVat: null, draft: null },
    'one with VAT and nothing on 133; without VAT it makes no difference'
  );
  t.deepEqual(ledger(), before, 'no ledger row changes');
  const again = await openCompanyFyo(dbPath);
  t.deepEqual(await restoreVatInCost(again), [], 'nothing left to mark');
  await again.close();
});

test('a debit note takes the VAT off where its bill put it', async (t) => {
  const fyo = getTestFyo();
  await initializeInstance(
    dbPath,
    false,
    await fyo.db.connectToDatabase(dbPath),
    fyo
  );
  const noteOn = async (name: string) => {
    const note = withReturnReason(
      (await (
        (await fyo.doc.getDoc(PI, name)) as Invoice
      ).getReturnDoc()) as Doc
    ) as Doc;
    await note.set('date', parseCalendarDate('2026-08-20'));
    await note.sync();
    await note.submit();
    return posted(fyo, note.name!);
  };
  t.deepEqual(await noteOn(names.cost), { 331: 1100000, 6422: -1100000 });
  t.deepEqual(await noteOn(names.before), {
    331: 1100000,
    6422: -1000000,
    1331: -100000,
  });
  await fyo.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
