/**
 * Pacioli (#18, lead core2-task r7 items 3–5): one valuation rule, stock
 * movements in the books, the method as a company setting.
 *
 * For a Vietnam (TT133, VND) and a United States company, under FIFO and
 * under moving average: receipts at two rates, a shipment, a material
 * issue and receipt, a transfer, a shipment return, a purchase return and
 * a cancel. At each month end stock in hand's ledger balance equals the
 * stock balance's value exactly (stockValueTie). The shipment's cost is
 * pinned per method (VND, rounded to the đồng). Also: same-day order (a
 * receipt and a shipment on one day, in posting order), the default
 * adjustment accounts, a line's own account, the refusals, a manufacture
 * netting to 0, and the method locked after the first stock posting.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { stockBalance, stockValueTie } from 'models/inventory/stockReads';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { stockTieAsAt } from 'tests/stockTie';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const day = (d: string) => new Date(`${d}T00:00:00`);

async function company(fyo: Fyo, country: 'Vietnam' | 'United States', method: string) {
  const options = await resolveSetupWizardOptions(
    fyo,
    country === 'Vietnam'
      ? { country, companyName: 'Công ty TNHH Kho Thử', currency: 'VND', chartOfAccounts: VN_CHART, fiscalYearStart: '2026-01-01' }
      : { country, companyName: 'Corvale Stock Co', fiscalYearStart: '2026-01-01' }
  );
  await setupInstance(':memory:', options, fyo);
  const settings = await fyo.doc.getDoc('InventorySettings');
  if (!settings.stockReceivedButNotBilled) {
    // TT133 has no "received but not billed" account type: use 331.
    const ap = (await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: '331' } })) as Any[];
    await settings.set('stockReceivedButNotBilled', ap[0].name);
  }
  await settings.set('valuationMethod', method);
  await settings.sync();
  await fyo.doc.getNewDoc('Party', { name: 'Kho Supplier', role: 'Supplier' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Kho Customer', role: 'Customer' }).sync();
  const byNumber = async (n: string) =>
    (((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: n } })) as Any[])[0]?.name as string) ?? undefined;
  const accounts =
    country === 'Vietnam' ? { incomeAccount: await byNumber('5111'), expenseAccount: await byNumber('632') } : {};
  for (const name of ['Bolt', 'Nut', 'Frame', 'Pin']) {
    await fyo.doc.getNewDoc('Item', { name, rate: 1, for: 'Both', trackItem: true, ...accounts }).sync();
  }
  for (const name of ['Kho A', 'Kho B']) {
    await fyo.doc.getNewDoc('Location', { name }).sync();
  }
}

async function post(fyo: Fyo, schemaName: string, values: Any, items: Any[]): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, values);
  for (const i of items) await doc.append('items', { ...i });
  await doc.sync();
  await doc.submit();
  return doc;
}

async function returnOf(doc: Doc, date: string, quantity: number): Promise<Doc> {
  const ret = (await (doc as Any).getReturnDoc()) as Doc;
  await ret.set('date', day(date));
  await ((ret.items as Doc[])[0]).set('quantity', quantity);
  await ret.sync();
  await ret.submit();
  return ret;
}

const ledgerOf = async (fyo: Fyo, name: string) =>
  ((await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['account', 'debit', 'credit'], filters: { referenceName: name, reverted: false } })) as Any[]);

for (const country of ['Vietnam', 'United States'] as const) {
  for (const method of ['FIFO', 'MovingAverage']) {
    const fyo = getTestFyo();
    const vn = country === 'Vietnam';
    // Rates: VND whole đồng (133,333 makes moving average round); USD cents.
    const [r1, r2, r3] = vn ? [100000, 133333, 90000] : [10, 13.33, 9];
    const label = `${country} ${method}`;
    const ties = async (t: Any, date: string) => {
      const tie = await stockValueTie(fyo, date);
      t.ok(tie.ties, `${label} ${date}: stock ${tie.stockValue.round(2)} = stock in hand ${tie.ledger.round(2)}`);
      await tiesFromRaw(t, date, tie);
    };
    // #54 (lead r63): the same tie from raw rows (tests/stockTie.ts), so
    // stockValueTie is checked against something other than itself.
    const tiesFromRaw = async (t: Any, date: string, tie: Awaited<ReturnType<typeof stockValueTie>>) => {
      const raw = await stockTieAsAt(fyo, date);
      t.deepEqual(
        [raw.stock.round(2), raw.ledger.round(2), tie.stockValue.round(2), tie.ledger.round(2)],
        [raw.stock.round(2), raw.stock.round(2), raw.stock.round(2), raw.stock.round(2)],
        `${label} ${date}: from raw rows, stock ${raw.stock.round(2)} = ledger ${raw.ledger.round(2)}, and stockValueTie reads the same`
      );
    };

    test(`${label}: a month of stock, the tie at each month end`, async (t) => {
      await company(fyo, country, method);
      const pr1 = await post(fyo, 'PurchaseReceipt', { party: 'Kho Supplier', date: day('2026-01-05') }, [{ item: 'Bolt', location: 'Kho A', quantity: 10, rate: r1 }]);
      await post(fyo, 'PurchaseReceipt', { party: 'Kho Supplier', date: day('2026-01-20') }, [{ item: 'Bolt', location: 'Kho A', quantity: 10, rate: r2 }]);
      const shp = await post(fyo, 'Shipment', { party: 'Kho Customer', date: day('2026-01-25') }, [{ item: 'Bolt', location: 'Kho A', quantity: 15, rate: vn ? 200000 : 20 }]);
      const cogs = (await ledgerOf(fyo, shp.name!)).reduce((a, r) => a + Number(r.debit), 0);
      const expected = vn
        ? method === 'FIFO'
          ? 10 * 100000 + 5 * 133333 // 1,666,665
          : Math.round((1000000 + 1333330) * 15 / 20) // 1,749,997.5 → 1,749,998
        : method === 'FIFO'
        ? 100 + 5 * 13.33 // 166.65
        : Math.round(((100 + 133.3) * 15 / 20) * 100) / 100; // 174.975 → 174.98
      t.equal(Number(cogs.toFixed(2)), Number(expected.toFixed(2)), `${label}: the shipment's cost ${expected} (${method})`);
      const issue = await post(fyo, 'StockMovement', { movementType: 'MaterialIssue', date: day('2026-01-28') }, [{ item: 'Bolt', fromLocation: 'Kho A', quantity: 2, rate: r1 }]);
      await post(fyo, 'StockMovement', { movementType: 'MaterialReceipt', date: day('2026-01-30') }, [{ item: 'Bolt', toLocation: 'Kho A', quantity: 3, rate: r3 }]);
      await ties(t, '2026-01-31');

      await post(fyo, 'StockMovement', { movementType: 'MaterialTransfer', date: day('2026-02-03') }, [{ item: 'Bolt', fromLocation: 'Kho A', toLocation: 'Kho B', quantity: 4, rate: r1 }]);
      await returnOf(shp, '2026-02-10', -5);
      // Lead r10 item 1: a purchase return goes out at its receipt's rate.
      // FIFO: from its lot, and pr1's 10 went out with the shipment, so it
      // is refused. Moving average (lead r11 decision 2, ERPNext's check):
      // up to pr1's 10 less its returns, so it is allowed, at r1.
      const fromPr1 = await returnOf(pr1, '2026-02-15', -1).then(
        (d) => d,
        (e: Error) => e.message
      );
      if (method === 'FIFO') {
        t.ok(String(fromPr1).includes(`${pr1.name!} has 0 of Bolt left to return`), `${label}: a return from pr1 (all issued) refused`);
      } else {
        const out = (await ledgerOf(fyo, (fromPr1 as Doc).name!)).reduce((a, r) => a + Number(r.credit), 0);
        t.equal(Number(out.toFixed(2)), r1, `${label}: a return from pr1 allowed (its 10 less 0 returned), at pr1's ${r1}`);
      }
      const pr3 = await post(fyo, 'PurchaseReceipt', { party: 'Kho Supplier', date: day('2026-02-12') }, [{ item: 'Bolt', location: 'Kho A', quantity: 2, rate: r1 }]);
      await returnOf(pr3, '2026-02-15', -1);
      await (issue as Any).cancel();
      await ties(t, '2026-01-31');
      await ties(t, '2026-02-28');
      const bal = await stockBalance(fyo, { asOf: '2026-02-28', item: 'Bolt' });
      t.equal(
        bal.rows.reduce((a, r) => a + r.quantity, 0),
        10 + 10 - 15 + 3 + 5 + 2 - 1 - (method === 'FIFO' ? 0 : 1),
        `${label}: ${method === 'FIFO' ? 14 : 13} Bolts in stock at 28 February (the issue cancelled)`
      );
    });

    test(`${label}: a receipt and a shipment on one day, in posting order`, async (t) => {
      await post(fyo, 'PurchaseReceipt', { party: 'Kho Supplier', date: day('2026-03-02') }, [{ item: 'Nut', location: 'Kho A', quantity: 5, rate: r3 }]);
      const shp = await post(fyo, 'Shipment', { party: 'Kho Customer', date: day('2026-03-02') }, [{ item: 'Nut', location: 'Kho A', quantity: 5, rate: r1 }]);
      const cogs = (await ledgerOf(fyo, shp.name!)).reduce((a, r) => a + Number(r.debit), 0);
      t.equal(Number(cogs.toFixed(2)), Number((5 * r3).toFixed(2)), `${label}: the same day's receipt counts (posting order): ${5 * r3}`);
      await ties(t, '2026-03-31');
    });

    test(`${label}: the adjustment accounts; a line's own account; refusals`, async (t) => {
      const s = await fyo.doc.getDoc('InventorySettings');
      const num = async (name: string) => String(await fyo.getValue('Account', name, 'accountNumber') ?? '');
      if (vn) {
        t.deepEqual([await num(s.stockReceiptAdjustment as string), await num(s.stockIssueAdjustment as string)], ['3381', '1381'], 'Vietnam: receipt → 3381, issue → 1381');
      } else {
        t.deepEqual([s.stockReceiptAdjustment, s.stockIssueAdjustment], ['Stock Adjustment', 'Stock Adjustment'], 'Standard chart: both → Stock Adjustment');
      }
      const expense = vn
        ? ((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: '6422' } })) as Any[])[0].name
        : 'Office Maintenance Expenses';
      const own = await post(fyo, 'StockMovement', { movementType: 'MaterialIssue', date: day('2026-03-05') }, [
        { item: 'Bolt', fromLocation: 'Kho B', quantity: 1, rate: r1, account: expense },
      ]);
      t.ok((await ledgerOf(fyo, own.name!)).some((r) => r.account === expense && Number(r.debit) > 0), `${label}: an issue naming ${expense} posts to it`);
      const refused = async (account: string | null, setting?: string) => {
        if (setting) {
          await s.set(setting, null);
          await s.sync();
        }
        const d = fyo.doc.getNewDoc('StockMovement', { movementType: 'MaterialIssue', date: day('2026-03-06') });
        await d.append('items', { item: 'Bolt', fromLocation: 'Kho B', quantity: 1, rate: r1, ...(account ? { account } : {}) });
        try {
          await d.sync();
          await d.submit();
          return 'posted';
        } catch (e) {
          return String((e as Error).message);
        }
      };
      const group = vn ? ((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: '642' } })) as Any[])[0].name : 'Indirect Expenses';
      t.ok(/group account/.test(await refused(group)), `${label}: a group account refused`);
      t.ok(/stock in hand account itself/.test(await refused(String(s.stockInHand))), `${label}: stock in hand itself refused`);
      t.ok(/stockIssueAdjustment/.test(await refused(null, 'stockIssueAdjustment')), `${label}: no line account and no setting: refused, naming the setting`);
      await ties(t, '2026-03-31');
    });

    test(`${label}: a manufacture nets to 0; the method is locked`, async (t) => {
      const before = (await stockValueTie(fyo, '2026-03-31')).stockValue;
      const m = await post(fyo, 'StockMovement', { movementType: 'Manufacture', date: day('2026-03-10') }, [
        { item: 'Bolt', fromLocation: 'Kho A', quantity: 2, rate: r1 },
        { item: 'Frame', toLocation: 'Kho A', quantity: 1, rate: r1 },
      ]);
      t.equal((await ledgerOf(fyo, m.name!)).length, 0, `${label}: a manufacture posts nothing to the ledger`);
      const after = await stockValueTie(fyo, '2026-03-31');
      t.deepEqual([after.stockValue.round(2), after.ties], [before.round(2), true], `${label}: the stock value unchanged; ties`);
      await tiesFromRaw(t, '2026-03-31', after);
      const s = await fyo.doc.getDoc('InventorySettings');
      await s.set('valuationMethod', method === 'FIFO' ? 'MovingAverage' : 'FIFO');
      let msg = 'saved';
      try {
        await s.sync();
      } catch (e) {
        msg = String((e as Error).message);
      }
      t.ok(/cannot change/.test(msg), `${label}: changing the method after stock posted: refused`);
    });

    test(`${label}: a back-dated shipment can't take stock a later one took (verifier-2 r21)`, async (t) => {
      await post(fyo, 'PurchaseReceipt', { party: 'Kho Supplier', date: day('2026-05-01') }, [{ item: 'Pin', location: 'Kho A', quantity: 10, rate: r1 }]);
      const a = await post(fyo, 'Shipment', { party: 'Kho Customer', date: day('2026-05-10') }, [{ item: 'Pin', location: 'Kho A', quantity: 10, rate: r1 }]);
      await post(fyo, 'PurchaseReceipt', { party: 'Kho Supplier', date: day('2026-05-20') }, [{ item: 'Pin', location: 'Kho A', quantity: 10, rate: r2 }]);
      let msg = 'posted';
      try {
        await post(fyo, 'Shipment', { party: 'Kho Customer', date: day('2026-05-05') }, [{ item: 'Pin', location: 'Kho A', quantity: 5, rate: r1 }]);
      } catch (e) {
        msg = String((e as Error).message);
      }
      t.ok(
        msg.includes(`Shipment ${a.name!}`) && /short by 5/.test(msg),
        `${label}: B (5 on 05-05) refused: ${a.name} (05-10) already took the 05-01 lot (${msg.split('\n')[1]?.slice(0, 90)})`
      );
      await post(fyo, 'Shipment', { party: 'Kho Customer', date: day('2026-05-25') }, [{ item: 'Pin', location: 'Kho A', quantity: 5, rate: r1 }]);
      const mid = await stockBalance(fyo, { asOf: '2026-05-15', item: 'Pin' });
      t.equal(mid.rows.reduce((q, r) => q + r.quantity, 0), 0, `${label}: B dated 05-25 posts; stock at 05-15 is 0, never negative`);
      await ties(t, '2026-05-31');
    });

    test(`${label}: cleanup`, async () => {
      await fyo.close();
    });
  }
}
