/**
 * Issue 358: Month end names a receipt whose goods went back and left an amount
 * on goods received, not yet invoiced, that no document will clear. Until all
 * is billed and credited it says nothing, nor once an accountant's entry with
 * the receipt's number has cleared it. Synthetic (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { openAfterReturns } from 'models/inventory/openAfterReturns';
import test from 'tape';
import { periodCloseCheck } from '../tools/periodClose';
import type { ToolContext } from '../types';
import { company, COUNTRIES, METHODS } from './linePrices358';
import type { Country, Line } from './linePrices358';

const TWO: Line[] = [
  [2, 100000],
  [5, 120000],
];
const LAST = '2026-12-31';

for (const country of Object.keys(COUNTRIES) as Country[])
  for (const method of METHODS)
    test(`${country}, ${method}: right books aren't named`, async (t) => {
      const c = await company(country, method);
      const named = async () => (await openAfterReturns(c.fyo, LAST)).length;
      await c.receive(TWO);
      const bill = await c.bill(TWO);
      await c.sell(2);
      await c.send([[2, 120000]]);
      t.notEqual((await c.now())[2], 0, 'the debit note has still to come');
      t.equal(await named(), 0, 'so nothing is said');
      await c.credit(bill, [1, 1]);
      t.equal((await c.now())[2], 0);
      t.equal(await named(), 0, 'nor when it is in');
      await c.close();
    });

test('an amount that stays is named, until an entry clears it', async (t) => {
  const c = await company('United States', 'FIFO');
  const { fyo } = c;
  const named = async (day = LAST) =>
    (await openAfterReturns(fyo, day)).map((x) => [
      x.receipt,
      x.items,
      x.amount.float,
    ]);
  const receipt = await c.receive(TWO);
  const bill = await c.bill(TWO);
  // Goods of both prices sold; the customer brings 2 back at their average.
  const sale = await c.sell(3);
  await c.back(sale, 2);
  await c.send([[3, 100000]]);
  await c.credit(bill, [0, 2]);
  t.deepEqual(await named(), [], 'one unit is still to be credited');
  await c.credit(bill, [1, 0]);
  const [, , open] = await c.now();
  t.equal(open, 6666.67);
  t.deepEqual(await named(), [[receipt.name, ['X'], 6666.67]]);
  t.deepEqual(await named('2026-03-06'), [], 'not before the last note');

  const { stockReceivedButNotBilled, costOfGoodsSold } =
    fyo.singles.InventorySettings;
  const monthEnd = async () => {
    const all = await periodCloseCheck({ fyo } as ToolContext, {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
    });
    return all.openAfterReturns;
  };
  const list = await monthEnd();
  t.equal(list?.count, 1, 'Month end has it');
  t.equal(list?.account, stockReceivedButNotBilled);
  t.equal(list?.cost, costOfGoodsSold);
  t.equal(Number(list?.receipts[0].amount), open);
  const entry = async (userRemark: string) => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      date: new Date('2026-03-20T00:00:00'),
      entryType: 'Journal Entry',
      userRemark,
    }) as Doc;
    await doc.append('accounts', { account: costOfGoodsSold, debit: open });
    await doc.append('accounts', {
      account: stockReceivedButNotBilled,
      credit: open,
    });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const other = await entry('A difference in price');
  t.equal((await named()).length, 1, 'an entry without its number: still');
  await other.cancel();
  await entry(`Difference on ${String(receipt.name)}`);
  t.deepEqual(await named(), [], 'cleared');
  t.equal(await monthEnd(), undefined, 'and gone from Month end');
  t.equal((await named('2026-03-19')).length, 1, 'not before the entry');
  await c.close();
});

test('free goods that went back need no debit note, nor a bill', async (t) => {
  const FREE: Line[] = [
    [10, 100000],
    [2, 0],
  ];
  for (const [label, billed, back, count] of [
    ['all on the bill', FREE, 0, 1],
    ['no bill for them', FREE.slice(0, 1), 0, 1],
    ['paid ones went back', FREE, 100000, 0],
  ] as [string, Line[], number, number][]) {
    const c = await company('United States', 'FIFO');
    const { fyo } = c;
    const named = async () => (await openAfterReturns(fyo, LAST)).length;
    const receipt = await c.receive(FREE);
    await c.bill(billed);
    await c.send([[2, back]]);
    t.equal(await named(), 0, `${label}: nothing is left`);
    // An amount that stays, whatever put it there.
    const { stockReceivedButNotBilled, costOfGoodsSold } =
      fyo.singles.InventorySettings;
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      date: new Date('2026-03-20T00:00:00'),
      entryType: 'Journal Entry',
      userRemark: String(receipt.name),
    }) as Doc;
    await doc.append('accounts', {
      account: stockReceivedButNotBilled,
      debit: 5,
    });
    await doc.append('accounts', { account: costOfGoodsSold, credit: 5 });
    await doc.sync();
    await doc.submit();
    t.equal(await named(), count, label);
    await c.close();
  }
});
