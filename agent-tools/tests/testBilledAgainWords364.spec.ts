/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 364 (findings R and S of a check of v0.4.52): a bill after a debit note
 * says apart what the note took off and what was never billed; and Month end
 * doesn't call right books unclear because a customer brought goods back.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { billedAgainNote } from '../billedAgainNote';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

type Any = any;

async function start(method: Any, kind: Any) {
  const g = (await goods(method, kind)) as Any;
  const a = (await g.item()) as string;
  const receipt = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const line = (quantity: number) => ({
    item: a,
    account: g.acc('3389'),
    rate: 100000,
    tax: VAT,
    quantity,
  });
  const head = (date: string) => ({
    party: 'NCC',
    date: day(date),
    account: g.acc('331'),
    backReference: receipt.name,
  });
  const bill = (quantity: number, date: string) =>
    g.post('PurchaseInvoice', head(date), [line(quantity)]);
  /** What a draft bill for these units says. */
  const draft = async (quantity: number) => {
    const d = g.fyo.doc.getNewDoc('PurchaseInvoice', {
      ...head('2026-12-20'),
      items: [line(quantity)],
    });
    await d.sync();
    const note = await billedAgainNote(d);
    await d.delete();
    return note;
  };
  return { g, a, receipt, bill, draft };
}

for (const method of METHODS)
  for (const kind of ['household', 'tt133']) {
    test(`R, ${method}, ${kind}: noted and never billed, apart`, async (t) => {
      const { g, a, receipt, bill, draft } = await start(method, kind);
      const first = await bill(6, '2026-12-02');
      t.equal(await draft(4), null, 'no note: nothing is billed again');
      await g.noteOf(first, '2026-12-04', { [a]: 2 });
      const both = (await draft(6))!;
      t.deepEqual(both.neverBilled, [{ item: a, quantity: 4 }]);
      t.ok(
        both.words.en.includes(
          `Of these goods, 2 × ${a} were taken off a bill by debit notes`
        ) && both.words.en.includes(`and 4 × ${a} were never billed`),
        both.words.en
      );
      await bill(3, '2026-12-06');
      const untold = (await draft(3))!;
      t.equal(untold.neverBilled, undefined, "the bill didn't say which");
      t.ok(untold.words.en.includes('may never have been billed'));
      await g.sendBack(receipt, a, '2026-12-08', 1);
      t.ok((await draft(2))!.words.en.includes('may never have been billed'));
    });

    test(`R, ${method}, ${kind}: all billed before, or goods back`, async (t) => {
      const one = await start(method, kind);
      const whole = await one.bill(10, '2026-12-02');
      await one.g.noteOf(whole, '2026-12-04', { [one.a]: 4 });
      const again = (await one.draft(4))!;
      t.equal(again.neverBilled, undefined);
      t.ok(again.words.en.startsWith('Billed again from'), again.words.en);

      const two = await start(method, kind);
      await two.g.sendBack(two.receipt, two.a, '2026-12-02', 3);
      const some = await two.bill(5, '2026-12-03');
      await two.g.noteOf(some, '2026-12-04', { [two.a]: 1 });
      t.deepEqual(
        (await two.draft(3))!.neverBilled,
        [{ item: two.a, quantity: 2 }],
        'what went back is on no bill, and is not to be billed'
      );
    });

    test(`S, ${method}, ${kind}: a customer's goods after a debit note`, async (t) => {
      const { g, a, bill } = await start(method, kind);
      const whole = await bill(10, '2026-12-02');
      const sale = await g.ship(a, '2026-12-03', 5);
      await g.noteOf(whole, '2026-12-04', { [a]: 2 });
      const before = await wrongAmounts(g.fyo, '2026-12-31');
      t.deepEqual(before, [], 'right before');
      await g.post(
        'Shipment',
        {
          party: 'KH',
          date: day('2026-12-06'),
          returnAgainst: sale.name,
        },
        [{ item: a, location: g.location, quantity: -3, rate: 200000 }]
      );
      t.deepEqual(
        await wrongAmounts(g.fyo, '2026-12-31'),
        [],
        'and nothing to look at after it'
      );
    });
  }

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    test(`S, ${method}, ${kind}: several notes, and other goods on the receipt`, async (t) => {
      const g = (await goods(method, kind)) as Any;
      const [a, b] = [await g.item(), await g.item()];
      const both = [
        [a, 100000],
        [b, 200000],
      ];
      const receipt = await g.receive(
        both.map(([item, rate]) => ({ item, quantity: 100, rate })),
        '2026-12-01'
      );
      const whole = await g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: day('2026-12-02'),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        both.map(([item, rate]) => ({
          item,
          rate,
          account: g.acc('3389'),
          tax: VAT,
          quantity: 100,
        }))
      );
      const sale = await g.ship(a, '2026-12-03', 10);
      for (const date of ['2026-12-04', '2026-12-05', '2026-12-06'])
        await g.noteOf(whole, date, { [a]: 1 });
      await g.noteOf(whole, '2026-12-07', { [a]: 5 });
      await g.sendBack(receipt, a, '2026-12-08', 5);
      const customer = (date: string) =>
        g.post(
          'Shipment',
          { party: 'KH', date: day(date), returnAgainst: sale.name },
          [{ item: a, location: g.location, quantity: -3, rate: 200000 }]
        );
      t.deepEqual(await wrongAmounts(g.fyo, '2026-12-31'), [], 'before');
      await customer('2026-12-10');
      t.deepEqual(await wrongAmounts(g.fyo, '2026-12-31'), [], 'after one');
      await customer('2026-12-11');
      await g.ship(a, '2026-12-12', 4);
      t.deepEqual(await wrongAmounts(g.fyo, '2026-12-31'), [], 'and more');
    });

test('close', closeAll);
