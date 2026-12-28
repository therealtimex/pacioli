/**
 * Issue 302 (task wo1): an older Pacioli drops
 * `PurchaseInvoice.discountPostedTo` when it opens a file. Opened again, a
 * bill whose discount went where its goods were is marked so from its rows;
 * one whose goods are all in stock reads the same either way. No ledger row
 * changes, a debit note goes back to where its bill put it, and a second open
 * writes nothing.
 *
 * By hand: 10 units at 100,000 and 10% off: 10,000 a unit.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { restoreDiscountOnGoods } from 'models/inventory/receiptDiscount';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { ModelNameEnum } from 'models/types';
import { openCompanyFyo, resolveSetupWizardOptions } from 'server/core';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const PI = ModelNameEnum.PurchaseInvoice;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-discount-'));
const dbPath = path.join(tmpDir, 'discount.books.db');
const names: Record<string, string> = {};
const opened: Fyo[] = [];

const closeAll = async () => {
  for (const fyo of opened.splice(0)) await fyo.close();
};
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
        db.prepare(`select name, discountPostedTo as v from ${PI}`).all() as {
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
  raw((db) => [
    db.prepare('select * from AccountingLedgerEntry order by name').all(),
    db.prepare('select * from StockLedgerEntry order by name').all(),
  ]);
const accountOf = async (fyo: Fyo, accountNumber: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber },
    })) as { name: string }[]
  )[0].name;
const posted = async (fyo: Fyo, name: string) => {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceType: PI, referenceName: name },
  })) as Record<string, string>[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = r.account.split(' ')[0];
    out[k] = (out[k] ?? 0) + Number(r.debit) - Number(r.credit);
  }
  return out;
};

test('a file whose bills lost the mark in an older build', async (t) => {
  const fyo = getTestFyo();
  opened.push(fyo);
  await setupInstance(
    dbPath,
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Mẫu',
      bankName: 'Ngân hàng Mẫu',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as never),
    fyo
  );
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC',
      role: 'Supplier',
      defaultAccount: await accountOf(fyo, '331'),
    })
    .sync();
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({
    enableDiscounting: true,
    discountAccount: await accountOf(fyo, '711'),
  });
  const at = fyo.singles.InventorySettings!.defaultLocation as string;
  const post = async (
    schemaName: string,
    head: DocValueMap,
    row: DocValueMap
  ) => {
    const d = fyo.doc.getNewDoc(schemaName, head);
    await d.append('items', row);
    await d.sync();
    await d.submit();
    return d;
  };
  const billed = async (item: string, used: number) => {
    await fyo.doc
      .getNewDoc('Item', {
        name: item,
        for: 'Both',
        trackItem: true,
        rate: fyo.pesa(1),
        incomeAccount: await accountOf(fyo, '5111'),
      })
      .sync();
    const r = await post(
      'PurchaseReceipt',
      { party: 'NCC', date: parseCalendarDate('2026-08-01') },
      { item, location: at, quantity: 10, rate: 100000 }
    );
    if (used)
      await post(
        'StockMovement',
        {
          movementType: 'MaterialIssue',
          date: parseCalendarDate('2026-08-05'),
        },
        {
          item,
          fromLocation: at,
          quantity: used,
          rate: 100000,
          account: await accountOf(fyo, '6422'),
        }
      );
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'PurchaseReceipt',
      transfer: r.name!,
      date: '2026-08-10',
    });
    const bill = (await fyo.doc.getDoc(PI, d.name)) as Invoice;
    await (bill.items as Doc[])[0].setMultiple({
      tax: null,
      itemDiscountPercent: 10,
    });
    await bill.sync();
    await bill.submit();
    return bill.name!;
  };
  names.used = await billed('Hàng Một', 4);
  names.stock = await billed('Hàng Hai', 0);
  t.deepEqual(await posted(fyo, names.used), {
    331: -900000,
    3389: 1000000,
    1561: -60000,
    6422: -40000,
  });
  await closeAll();
  t.deepEqual(marks(), { used: 'Goods', stock: 'Goods' });
  raw((db) => db.exec(`alter table ${PI} drop column discountPostedTo`));
});

test('opened again: marked from the rows, and nothing else', async (t) => {
  const before = ledger();
  await (await openCompanyFyo(dbPath)).close();
  t.deepEqual(marks(), { used: 'Goods', stock: null });
  t.deepEqual(ledger(), before, 'no ledger row changes');
  const again = await openCompanyFyo(dbPath);
  opened.push(again);
  t.deepEqual(await restoreDiscountOnGoods(again), [], 'nothing left to mark');
  await closeAll();
});

// Issue 323: but for units still in stock, which keep it until they go back.
test('a debit note puts it back where its bill took it from', async (t) => {
  // As documents post here, without an approval: the posting's own test.
  const fyo = getTestFyo();
  opened.push(fyo);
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
  // In the session that marks the bill, too: it was in memory without it.
  await fyo.db.update(PI, { name: names.used, discountPostedTo: null });
  fyo.doc.removeFromCache(PI, names.used);
  t.deepEqual(await restoreDiscountOnGoods(fyo), [names.used], 'marked again');
  t.deepEqual(await noteOn(names.used), {
    331: 900000,
    3389: -940000,
    6422: 40000,
  });
  t.deepEqual(await noteOn(names.stock), {
    331: 900000,
    3389: -900000,
  });
});

test('close', async () => {
  await closeAll();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
