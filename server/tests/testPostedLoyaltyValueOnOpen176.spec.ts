/**
 * Task ly1 (Refs #176): opening a company file from before
 * `SalesInvoice.postedLoyaltyValue` (the column dropped, as a build without
 * it leaves the file) fills it from each redemption's ledger, after the
 * discounting (pd1), and a second open writes nothing. India, synthetic: a
 * 200 sale at GST 18 with 10 points worth 10 posts a tax base of 191.53; once
 * the point value is halved it read 195.76.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { openCompanyFyo } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const SI = ModelNameEnum.SalesInvoice;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-points-'));
const dbPath = path.join(tmpDir, 'points.books.db');
let name = '';
/** A draft wholly in points, untaxed: 100 points worth 100. */
let waiting = '';
let session = '';

const raw = <T>(run: (db: Database.Database) => T): T => {
  const db = new Database(dbPath);
  try {
    return run(db);
  } finally {
    db.close();
  }
};
const stored = (of = name) =>
  raw(
    (db) =>
      db
        .prepare(
          `select postedLoyaltyValue as points, postedDiscounting as discounting,
                  modified, grandTotal from SalesInvoice where name = ?`
        )
        .get(of) as Record<string, string | null>
  );
const ledger = () =>
  raw((db) =>
    db.prepare('select * from AccountingLedgerEntry order by name').all()
  );
const taxBase = async (fyo: Fyo) => {
  const d = (await fyo.doc.getDoc(SI, name)) as Invoice;
  return d.basesOf(await d.loadTaxBase()).map((m) => m.round(2));
};

test('a company file with a redemption, then its point value halved', async (t) => {
  // Posted by the test company (the server's own posts only what is approved).
  const fyo = getTestFyo();
  await setupInstance(
    dbPath,
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Co (synthetic)',
      country: 'India',
      currency: 'INR',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as never,
    fyo
  );
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false } as never,
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);
  const expenses = (await leaf({ rootType: 'Expense' })).filter(
    (n) => !/round|discount/i.test(n)
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sample Item',
      rate: fyo.pesa(200),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: (await leaf({ rootType: 'Income' }))[0],
      expenseAccount: expenses[0],
    })
    .sync();
  const program = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Sample Points',
    isEnabled: true,
    fromDate: parseCalendarDate('2026-01-01'),
    toDate: parseCalendarDate('2026-12-31'),
    expiryDuration: 365,
    conversionFactor: 1,
    expenseAccount: expenses[1],
  });
  await program.append('collectionRules', {
    tierName: 'Member',
    collectionFactor: 1,
    minimumTotalSpent: 0,
  });
  await program.sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Sample Member',
      role: 'Customer',
      loyaltyProgram: 'Sample Points',
    })
    .sync();
  for (const points of [0, 10]) {
    const d = fyo.doc.getNewDoc(SI, {
      party: 'Sample Member',
      account: (await leaf({ accountType: 'Receivable' }))[0],
      date: parseCalendarDate('2026-09-15'),
      items: [
        {
          item: 'Sample Item',
          tax: 'GST-18',
          quantity: 1,
          rate: fyo.pesa(200),
        },
      ],
    } as DocValueMap) as Invoice;
    if (points) {
      await d.set('redeemLoyaltyPoints', true);
      await d.set('loyaltyPoints', points);
    }
    await d.runFormulas();
    await d.sync();
    await d.submit();
    name = d.name!;
  }
  const d = fyo.doc.getNewDoc(SI, {
    party: 'Sample Member',
    account: (await leaf({ accountType: 'Receivable' }))[0],
    date: parseCalendarDate('2026-09-16'),
    items: [{ item: 'Sample Item', quantity: 1, rate: fyo.pesa(100) }],
  } as DocValueMap) as Invoice;
  await d.set('redeemLoyaltyPoints', true);
  await d.set('loyaltyPoints', 100);
  await d.runFormulas();
  await d.sync();
  waiting = d.name!;
  ({ session } = await openTillSession(fyo, {
    cashier: 'Dee',
    openingCount: [{ denomination: 1, count: 100 }],
  }));
  t.deepEqual(await taxBase(fyo), ['191.53'], 'posted on 191.53');
  await program.setAndSync('conversionFactor', 0.5);
  await fyo.close();
  t.equal(Number(stored().points), 10, 'its submit kept 10');
  t.end();
});

test('opened from before the column: filled, as posted; a second open writes nothing', async (t) => {
  const was = stored();
  const rows = ledger();
  raw((db) => {
    db.exec('alter table SalesInvoice drop column postedLoyaltyValue');
    db.exec('alter table SalesInvoice drop column postedDiscounting');
  });

  const fyo = await openCompanyFyo(dbPath);
  const read = await taxBase(fyo).finally(() => fyo.close());
  t.deepEqual(read, ['191.53'], 'reads 191.53 (was 195.76)');
  t.equal(stored().points, was.points, 'the value its submit had kept');
  t.deepEqual(
    [stored().modified, stored().grandTotal],
    [was.modified, was.grandTotal],
    'nothing else of the sale moved'
  );
  t.deepEqual(ledger(), rows, 'no ledger row moved');

  // A set value is never worked out again.
  raw((db) =>
    db
      .prepare('update SalesInvoice set postedLoyaltyValue = ? where name = ?')
      .run('9', name)
  );
  await (await openCompanyFyo(dbPath)).close();
  t.equal(stored().points, '9', 'a second open leaves it alone');
  t.end();
});

test('task lp1 (issue 178): a till sale waiting when the company opens keeps what its points were worth', async (t) => {
  // As a build before this left it: no value kept.
  raw((db) => {
    db.pragma('foreign_keys = OFF');
    db.prepare('update SalesInvoice set tillSession = ? where name = ?').run(
      session,
      waiting
    );
  });
  t.deepEqual(
    [Number(stored(waiting).grandTotal), stored(waiting).points],
    [0, null],
    'saved at 0.00, no value kept'
  );
  await (await openCompanyFyo(dbPath)).close();
  t.equal(Number(stored(waiting).points), 100, 'kept by the open, not 50');
  t.end();
});

test('clean up', (t) => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.end();
});
