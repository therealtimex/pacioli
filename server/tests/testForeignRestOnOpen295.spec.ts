/**
 * Issue 295: an older Pacioli drops `foreignRest` when it opens a file. Opened
 * again, each posted return gets it back from its own ledger rows, and nothing
 * else in the file changes. A second open writes nothing.
 *
 * By hand: 30.00 EUR at 1.1115 is 33.35. Three returns of 10.00 EUR: 11.12,
 * 11.12 and 11.11. In dong, 10.10 USD at 26,055 is 263,156 (263,155.50), and
 * three of them 789,467 (789,466.50): the last takes 263,155.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { LedgerPosting } from 'models/Transactional/LedgerPosting';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import os from 'os';
import path from 'path';
import { openCompanyFyo, resolveSetupWizardOptions } from 'server/core';
import { fillForeignRest } from 'server/foreignRestOnOpen';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { exemptBooksRule } from 'tests/booksSound';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const TABLES = ['SalesInvoice', 'PurchaseInvoice'];
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-rest-'));
type Row = Record<string, unknown>;

for (const [country, currency, exchangeRate, rate, totals, rest] of [
  ['United States', 'EUR', 1.1115, 10, [33.35, -11.12, -11.12, -11.11], '0.01'],
  ['Vietnam', 'USD', 26055, 10.1, [789467, -263156, -263156, -263155], '1'],
] as [string, string, number, number, number[], string][]) {
  const dbPath = path.join(tmpDir, `${currency}.books.db`);
  const raw = <T>(run: (db: Database.Database) => T): T => {
    const db = new Database(dbPath);
    try {
      return run(db);
    } finally {
      db.close();
    }
  };
  const all = (table: string) =>
    raw((db) =>
      db.prepare(`select * from ${table} order by name`).all()
    ) as Row[];
  /** Every value of every table, for "nothing else changed". */
  const dump = () =>
    raw((db) => {
      const out: Record<string, Row[]> = {};
      for (const { name } of db
        .prepare(
          `select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`
        )
        .all() as { name: string }[])
        out[name] = (db.prepare(`select * from "${name}"`).all() as Row[])
          // The app counts its openings there.
          .filter((r) => !(name === 'SingleValue' && r.parent === 'Misc'))
          .map((r) => JSON.stringify(r) as never);
      return out;
    });
  const rests = () =>
    TABLES.flatMap((t) => all(t).map((r) => (r.foreignRest as string) || null));

  test(`${country}: posted, then the field is lost`, async (t) => {
    const fyo = getTestFyo();
    await setupInstance(
      dbPath,
      await resolveSetupWizardOptions(fyo, {
        country,
        companyName: 'Rest Co',
        fiscalYearStart: '2026-01-01',
      } as never),
      fyo
    );
    const leaf = async (filters: Row) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { isGroup: false, ...filters } as never,
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      )[0].name;
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Work',
        for: 'Both',
        itemType: 'Service',
        rate: fyo.pesa(1),
        incomeAccount: await leaf({ rootType: 'Income' }),
        expenseAccount: await leaf({ rootType: 'Expense' }),
      })
      .sync();
    for (const [schemaName, role, accountType] of [
      ['SalesInvoice', 'Customer', 'Receivable'],
      ['PurchaseInvoice', 'Supplier', 'Payable'],
    ]) {
      const account = await leaf({ accountType });
      await fyo.doc.getNewDoc('Party', { name: role, role, currency }).sync();
      const invoice = fyo.doc.getNewDoc(schemaName, {
        party: role,
        account,
        currency,
        exchangeRate,
        date: parseCalendarDate('2026-03-01'),
        items: [{ item: 'Work', quantity: 3, rate: fyo.pesa(rate), tax: null }],
      }) as Invoice;
      await invoice.runFormulas();
      await invoice.sync();
      await invoice.submit();
      for (let i = 0; i < 3; i++) {
        const ret = withReturnReason(
          (await invoice.getReturnDoc()) as Doc
        ) as Invoice;
        await ret.items![0].set('quantity', -1);
        await ret.set('date', parseCalendarDate('2026-03-02'));
        await ret.runFormulas();
        await ret.sync();
        await ret.submit();
      }
    }
    await fyo.close();
    for (const table of TABLES)
      t.deepEqual(
        all(table).map((r) => Number(r.baseGrandTotal)),
        totals,
        `${table}: the last takes what is left`
      );
    const text = `{"lines":{"0":"${rest}"},"taxes":{}}`;
    t.deepEqual(rests(), [null, null, null, text, null, null, null, text]);
    t.end();
  });

  test(`${country}: opened again, filled from the ledger`, async (t) => {
    const were = rests();
    await (await openCompanyFyo(dbPath)).close();
    const before = dump();
    raw((db) => {
      for (const table of TABLES)
        db.exec(`alter table ${table} drop column foreignRest`);
    });
    await (await openCompanyFyo(dbPath)).close();
    t.deepEqual(rests(), were, 'each has its own again');
    const after = dump();
    const changed = Object.keys(before).filter(
      (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])
    );
    const withoutField = (rows: Row[]) =>
      rows.map((r) =>
        Object.entries(JSON.parse(r as never) as Row)
          .filter(([k]) => k !== 'foreignRest')
          .map(([k, v]) => `${k}=${String(v)}`)
          .sort()
          .join('|')
      );
    t.deepEqual(
      changed.filter(
        (k) =>
          !TABLES.includes(k) ||
          JSON.stringify(withoutField(before[k])) !==
            JSON.stringify(withoutField(after[k]))
      ),
      [],
      'no ledger row, no notice, no other value changes'
    );

    const fyo: Fyo = await openCompanyFyo(dbPath);
    t.deepEqual(await fillForeignRest(fyo), [], 'nothing left to fill');
    // Read as posted, and a cancel reverses exactly that.
    for (const schemaName of TABLES) {
      const name = all(schemaName)[3].name as string;
      const doc = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
      const { entries } = (await doc.buildPosting()) as LedgerPosting;
      t.deepEqual(
        entries.map((e) => Math.abs(e.debit!.sub(e.credit!).float)),
        [-totals[3], -totals[3]],
        `${name} reads as it posted`
      );
    }
    await fyo.close();
    t.end();
  });

  test(`${country}: a ledger that says more than rounding is left alone`, async (t) => {
    raw((db) => {
      const name = all('SalesInvoice')[3].name;
      db.prepare(`update SalesInvoice set foreignRest = null`).run();
      // Made up: a file whose rows were changed outside Pacioli.
      db.prepare(
        `update AccountingLedgerEntry set debit = '999.00' where referenceName = ? and cast(debit as real) > 0`
      ).run(name);
      db.prepare(
        `update AccountingLedgerEntry set credit = '999.00' where referenceName = ? and cast(credit as real) > 0`
      ).run(name);
    });
    const fyo = await openCompanyFyo(dbPath);
    exemptBooksRule(fyo, 'R4', 'a ledger falsified on purpose');
    await fyo.close();
    t.equal(all('SalesInvoice')[3].foreignRest, null, 'not filled, not hidden');
    t.end();
  });
}

test('the folder is taken away', (t) => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.end();
});
