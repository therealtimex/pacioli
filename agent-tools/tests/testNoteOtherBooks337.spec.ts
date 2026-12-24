/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 337 is about VAT and discounts on goods. Where a bill puts neither on
 * them, in another country or in a Vietnamese company that deducts its VAT,
 * goods at two prices follow issue 358. Synthetic (shared rule 9).
 */
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import type { DocValueMap } from 'fyo/core/types';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

const BOOKS: Record<string, DocValueMap> = {
  'United States': {
    country: 'United States',
    currency: 'USD',
    chartOfAccounts: 'Standard Chart of Accounts',
  },
  Vietnam: { country: 'Vietnam', currency: 'VND', chartOfAccounts: VN_CHART },
};
const D = (n: number) => day(`2026-03-${String(n).padStart(2, '0')}`);

/** 5 at 100,000 and 5 at `second`; `B` the bill, `R` 2 back, `N` the note. */
async function run(
  books: string,
  method: string,
  second: number,
  order: string,
  line: number
): Promise<number[]> {
  const fyo = getTestFyo() as Any;
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      ...BOOKS[books],
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    fyo
  );
  await fyo.doc.getNewDoc('Location', { name: 'Yard' }).sync();
  await fyo.singles.InventorySettings.setAndSync('valuationMethod', method);
  const account = async (filters: DocValueMap) =>
    (
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })
    )[0].name as string;
  const {
    stockReceivedButNotBilled: received,
    stockInHand,
    costOfGoodsSold,
  } = fyo.singles.InventorySettings;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Brick',
      for: 'Both',
      trackItem: true,
      incomeAccount: await account({ rootType: 'Income' }),
    })
    .sync();
  for (const role of ['Supplier', 'Customer'])
    await fyo.doc.getNewDoc('Party', { name: role, role }).sync();
  const post = async (schemaName: string, head: Any, rows: Any[]) => {
    const doc = fyo.doc.getNewDoc(schemaName, head);
    for (const r of rows) await doc.append('items', { item: 'Brick', ...r });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const prices = [100000, second];
  const at = { location: 'Yard' };
  const receipt = await post(
    'PurchaseReceipt',
    { party: 'Supplier', date: D(1) },
    prices.map((rate) => ({ ...at, quantity: 5, rate }))
  );
  await post('Shipment', { party: 'Customer', date: D(2) }, [
    { ...at, quantity: 3, rate: 200000 },
  ]);
  const payable = await account({ accountType: 'Payable' });
  let bill: Any;
  for (const [i, step] of [...order].entries()) {
    const date = D(3 + i);
    if (step === 'R')
      await post(
        'PurchaseReceipt',
        { party: 'Supplier', date, returnAgainst: receipt.name },
        [{ ...at, quantity: -2, rate: 100000 }]
      );
    else if (step === 'B')
      bill = await post(
        'PurchaseInvoice',
        {
          party: 'Supplier',
          date,
          account: payable,
          backReference: receipt.name,
        },
        prices.map((rate) => ({ account: received, rate, quantity: 5 }))
      );
    else {
      const note = withReturnReason(await bill.getReturnDoc()) as Any;
      await note.set('date', date);
      await note.remove('items', 1 - line);
      await note.items[0].set('quantity', -2);
      await note.sync();
      await note.submit();
    }
  }
  const sums = new Map<string, number>();
  for (const r of await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
  }))
    sums.set(
      r.account,
      (sums.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
    );
  await fyo.close();
  return [costOfGoodsSold, stockInHand, received].map((a) =>
    Math.round(sums.get(a) ?? 0)
  );
}

// 3 of the first line are sold, 2 go back, and the note says of which line.
for (const books of Object.keys(BOOKS))
  test(`${books}, no VAT in the cost`, async (t) => {
    for (const order of ['BRN', 'RBN', 'BNR'])
      for (const line of [0, 1]) {
        const label = `${order}, line ${line + 1}`;
        t.deepEqual(
          await run(books, 'FIFO', 120000, order, line),
          [300000, line ? 560000 : 600000, 0],
          `two prices, ${label}`
        );
        t.deepEqual(
          await run(books, 'FIFO', 0, order, line),
          [300000, line ? 200000 : 0, 0],
          `free goods, ${label}`
        );
      }
    t.deepEqual(
      await run(books, 'MovingAverage', 120000, 'BRN', 1),
      [322500, 537500, 0],
      'at average cost: 860,000 for 8, sold or not'
    );
  });

test('a household: the VAT and the price follow the line', async (t) => {
  const FIFO = METHODS.find((m) => m === 'FIFO')!;
  // 5 at 100,000 with 10% and 5 at 120,000 without. 2 go back, the note is for
  // the second line. They went at the price of the return's line, the first:
  // the note puts that right, before the bill as after it (issue 358).
  for (const [order, stock, open] of [
    ['RBN', 910000, 0],
    ['BRN', 910000, 0],
  ] as [string, number, number][]) {
    const g = (await goods(FIFO, 'household')) as Any;
    const a = await g.item();
    const prices = [100000, 120000];
    const receipt = await g.receive(
      prices.map((rate) => ({ item: a, quantity: 5, rate })),
      '2026-12-01'
    );
    let bill: Any;
    for (const [i, step] of [...order].entries()) {
      const date = `2026-12-0${i + 2}`;
      if (step === 'R') await g.sendBack(receipt, a, date, 2);
      else if (step === 'B')
        bill = await g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: day(date),
            account: g.acc('331'),
            backReference: receipt.name,
          },
          prices.map((rate, k) => ({
            item: a,
            account: g.acc('3389'),
            rate,
            quantity: 5,
            ...(k ? {} : { tax: 'VAT-10-IN' }),
          }))
        );
      else {
        const note = withReturnReason(await bill.getReturnDoc()) as Any;
        await note.set('date', day(date));
        await note.remove('items', 0);
        await note.items[0].set('quantity', -2);
        await note.sync();
        await note.submit();
      }
    }
    const b = await g.balances('1561', '3389');
    t.deepEqual([b['1561'] ?? 0, b['3389'] ?? 0], [stock, open], order);
  }
});

test('close', closeAll);
