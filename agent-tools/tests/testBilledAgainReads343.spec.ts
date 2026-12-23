/**
 * Issue 343: what reads the bills of a receipt, when a supplier billed some of
 * its units again after a debit note. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { duplicatesForPeriod } from '../controls/duplicates';
import { wrongAmountList } from '../wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { goods, METHODS } from './vatGoods287';

/** 10 received and billed, some sold and used, a note for 4 of them. */
async function noted(method: Any, sold: number, used = 0, line: Any = {}) {
  const g = (await goods(method, 'household')) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const bill = await g.billOf(r, '2026-12-02', { [a]: line });
  if (sold) await g.ship(a, '2026-12-03', sold);
  if (used) await g.issue(a, '2026-12-03', used);
  const note = await g.noteOf(bill, '2026-12-05', { [a]: 4 });
  const list = (to = '2026-12-31') => wrongAmountList(g.fyo, to);
  return { g, a, r, bill, note, list };
}
const said = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};

for (const method of METHODS) {
  test(`${method}: goods in the wrong place, with a new bill`, async (t) => {
    for (const [sold, used] of [
      [0, 0],
      [10, 0],
      [8, 0],
      [5, 5],
      [0, 10],
    ]) {
      const { g, a, r, list } = await noted(method, sold, used);
      const what = `${sold} sold, ${used} used`;
      t.equal(await list(), null, `${what}: the note`);
      await g.billOf(r, '2027-01-08', { [a]: {} });
      t.equal(await list(), null, `${what}: billed again in January, 2026`);
      t.equal(await list('2027-12-31'), null, `${what}: 2027`);
      const { ties, receipts } = await receivedNotBilled(g.fyo, '2027-12-31');
      t.ok(ties);
      t.deepEqual(receipts, [], `${what}: nothing is left to bill`);
      await g.ties(t, what);
    }
  });

  test(`${method}: with a new bill, what is wrong is still found`, async (t) => {
    // As without the note and the new bill: a sale dated before the bill.
    const g = (await goods(method, 'household')) as Any;
    const a = (await g.item()) as string;
    const r = (await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    )) as Doc;
    const bill = await g.billOf(r, '2026-12-14', { [a]: {} });
    await g.ship(a, '2026-12-06', 4);
    const read = async () => {
      const found = await wrongAmountList(g.fyo, '2026-12-31');
      return found?.lines.map((l) => ({
        state: l.state,
        stock: l.stock.map((s) => [s.units, Number(s.booked), Number(s.right)]),
        cost: l.cost.map((c) => Number(c.amount)),
      }));
    };
    const before = await read();
    t.deepEqual(before, [
      { state: 'open', stock: [[6, 700000, 660000]], cost: [-40000] },
    ]);
    await g.noteOf(bill, '2026-12-15', { [a]: 2 });
    await g.billOf(r, '2026-12-16', { [a]: {} });
    t.deepEqual(await read(), before);
  });

  test(`${method}: goods billed again don't go back for the old note`, async (t) => {
    const back = (x: Any) =>
      x.g.write('draft_stock_return_for_note', {
        invoiceType: 'PurchaseInvoice',
        note: x.note.name,
        date: '2026-12-10',
      });
    const all = await noted(method, 0);
    const next = await all.g.billOf(all.r, '2026-12-08', { [all.a]: {} });
    t.ok(
      (await said(() => back(all))).includes(
        `4 of ${all.a} are billed again (${next.name})`
      )
    );
    const some = await noted(method, 0);
    await some.g.billOf(some.r, '2026-12-08', { [some.a]: { quantity: 3 } });
    const { drafts, notReturned } = await back(some);
    t.deepEqual(
      drafts.map((d: Any) => d.items.map((l: Any) => Math.abs(l.quantity))),
      [[1]],
      'the one that no bill is for'
    );
    t.equal(notReturned[0].quantity, 3);
    t.ok(await said(() => back(some)), 'and only once');
  });

  test(`${method}: two bills of one receipt aren't the same bill twice`, async (t) => {
    const { g, a, r } = await noted(method, 0);
    await g.billOf(r, '2026-12-08', { [a]: {} });
    const { bills } = await duplicatesForPeriod(
      g.fyo,
      '2026-12-01',
      '2026-12-31'
    );
    t.deepEqual(bills.findings, []);
  });
}

test('close', closeAll);
